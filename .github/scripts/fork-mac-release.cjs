// M3 Code fork only: puts Mac builds into a release people are downloading from. So a file is
// uploaded as <name>.new, then renamed in; none is deleted before its replacement is there. A feed
// is hidden while its dmg is swapped, so it never names another dmg than the one beside it; the Mac
// app reads a missing feed as "up to date".
const { createHash } = require("node:crypto");
const { openAsBlob, readdirSync } = require("node:fs");
const path = require("node:path");

const TAG_PREFIX = "m3code-desktop-v";
const MACS = [
  { arch: "arm64", dmg: "M3-Code-macOS-arm64.dmg", feed: "latest-arm64-mac.yml" },
  { arch: "x64", dmg: "M3-Code-macOS-x64.dmg", feed: "latest-x64-mac.yml" },
];
const TRIES = 5;

// The gate job and Publish in fork-desktop-build.yml use this same wording.
const CARRIED = /^(.*carried over from the previous release: )(.*)\.(\r?)$/m;
const carried = (notes) => CARRIED.exec(notes ?? "")?.[2].split(", ") ?? [];

/** The notes once `added` no longer comes from the release before. */
function withoutCarried(notes, added) {
  const left = carried(notes).filter((name) => !added.includes(name));
  if (left.length > 0) return notes.replace(CARRIED, `$1${left.join(", ")}.$3`);
  return notes.replace(/^.*carried over from the previous release: .*\n(?:\r?\n)?/m, "");
}

const CHECKS = {
  opened: "the app was opened on a Mac of this kind before it was added here.",
  "not-opened":
    "the app was not opened on a Mac of this kind, because GitHub had none free. Its signature was checked.",
};

/** The notes with a line per added dmg that says whether its app was seen to open. */
function withChecks(notes, added, checks) {
  // An edit whose answer got lost is made again.
  const rest = notes
    .split("\n")
    .filter((line) => !added.some((name) => line.startsWith(`${name}: `)));
  const lines = added.map((name) => `${name}: ${CHECKS[checks[name]]}\n`);
  return `${rest.join("\n").trimEnd()}\n\n${lines.join("")}`;
}

function newer(a, b) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  const at = left.findIndex((part, index) => part !== right[index]);
  return at !== -1 && left[at] > right[at];
}

async function item(name, blob) {
  const hash = createHash("sha256");
  const sha512 = createHash("sha512");
  for await (const chunk of blob.stream()) {
    hash.update(chunk);
    sha512.update(chunk);
  }
  return {
    name,
    blob,
    size: blob.size,
    sha256: hash.digest("hex"),
    sha512: sha512.digest("base64"),
  };
}

const feedText = (dmg, version, now) => `version: ${version}
files:
  - url: ${dmg.name}
    sha512: ${dmg.sha512}
    size: ${dmg.size}
path: ${dmg.name}
sha512: ${dmg.sha512}
releaseDate: '${now.toISOString()}'
`;

const isCopyOf = (asset, wanted) =>
  asset.state === "uploaded" &&
  asset.size === wanted.size &&
  (!asset.digest || asset.digest === `sha256:${wanted.sha256}`);

/** Everything below works from a fresh listing, so a call that failed half-way is just tried again. */
function editor(github, releaseId, { log, wait }) {
  const list = async () => new Map((await github.assets(releaseId)).map((a) => [a.name, a]));

  async function until(what, done, act) {
    let last;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const assets = await list();
        if (done(assets)) return assets;
        if (attempt > TRIES) break;
        await act(assets);
      } catch (error) {
        last = error;
        log(`${what}: ${error.message} (try ${attempt})`);
        if (attempt > TRIES) break;
        await wait(attempt);
      }
    }
    throw new Error(`Could not ${what}`, { cause: last });
  }

  const remove = (name) =>
    until(
      `remove ${name}`,
      (assets) => !assets.has(name),
      (assets) => github.remove(assets.get(name).id),
    );

  const upload = (wanted, as = wanted.name) =>
    until(
      `upload ${as}`,
      (assets) => assets.has(as) && isCopyOf(assets.get(as), wanted),
      async (assets) => {
        // A failed upload can leave an unusable file that holds the name.
        if (assets.has(as)) await github.remove(assets.get(as).id);
        await github.upload(releaseId, as, wanted.blob);
      },
    );

  /** Swaps the uploaded <name>.new in. <name> is away only between the two renames. */
  const show = (name, id) =>
    until(
      `put the new ${name} in place`,
      (assets) => assets.get(name)?.id === id,
      async (assets) => {
        const previous = assets.get(name)?.id;
        if (previous) await github.rename(previous, `${name}.old`);
        try {
          await github.rename(id, name);
        } catch (error) {
          // Back at once, so the name is not gone while this waits to try again. It fails
          // when the rename did go through, which the next look at the list shows.
          if (previous) await github.rename(previous, name).catch(() => {});
          throw error;
        }
      },
    );

  const restore = (name) =>
    until(
      `put the previous ${name} back`,
      (assets) => assets.has(name) || !assets.has(`${name}.old`),
      (assets) => github.rename(assets.get(`${name}.old`).id, name),
    );

  /** Replaces `main`, and `feed` that describes it. A failure ends with the old pair or the new one. */
  async function replace(main, feed) {
    const names = [main, feed].filter(Boolean).map(({ name }) => name);
    // Left by a job that was killed in the middle.
    let start = await restore(main.name);
    for (const name of names) start = await remove(`${name}.old`);
    const before = start.get(main.name)?.id;
    const placed = (assets) =>
      [main, feed].filter(Boolean).every((file) => {
        const asset = assets.get(file.name);
        return asset && isCopyOf(asset, file);
      });
    try {
      await upload(main, `${main.name}.new`);
      const staged = await upload(feed ?? main, `${(feed ?? main).name}.new`);
      if (feed) {
        await until(
          `hide the previous ${feed.name}`,
          (assets) => !assets.has(feed.name),
          (assets) => github.rename(assets.get(feed.name).id, `${feed.name}.old`),
        );
      }
      await show(main.name, staged.get(`${main.name}.new`).id);
      if (feed) await show(feed.name, staged.get(`${feed.name}.new`).id);
    } catch (error) {
      let assets = await restore(main.name);
      if (feed) {
        const staged = assets.get(`${feed.name}.new`);
        // The feed goes with the dmg that is there now. When that is the new one, the old feed
        // must not come back. If this fails too, the staged files stay for the next run.
        if (assets.get(main.name)?.id === before) await restore(feed.name);
        else if (staged) assets = await show(feed.name, staged.id);
      }
      await tidy(names);
      // The last answer can get lost after everything went through.
      if (!placed(assets)) throw error;
      return;
    }
    await tidy(names);
  }

  async function tidy(names) {
    for (const name of names) {
      for (const leftover of [`${name}.old`, `${name}.new`]) {
        await remove(leftover).catch((error) => log(`::warning::${error.message}`));
      }
    }
  }

  return { list, upload, restore, replace };
}

async function addMacBuilds({
  github,
  version,
  builds,
  arm64Check = "unchecked",
  now = new Date(),
  log,
  wait,
}) {
  const options = { log, wait };
  const attempt = async (what, act) => {
    for (let tries = 1; ; tries += 1) {
      try {
        return await act();
      } catch (error) {
        log(`${what}: ${error.message} (try ${tries})`);
        if (tries === TRIES) throw error;
        await wait(tries);
      }
    }
  };
  const tag = `${TAG_PREFIX}${version}`;
  const release = await attempt("read the release", () => github.release(tag));
  const own = editor(github, release.id, options);
  const failures = [];
  const guard = async (what, act) => {
    try {
      await act();
    } catch (error) {
      failures.push(what);
      log(`::error::${what}: ${error.message}${error.cause ? ` (${error.cause.message})` : ""}`);
    }
  };

  // By name wherever it lies: download-artifact makes no folder when only one artifact matches.
  const built = readdirSync(builds, { recursive: true });
  const fresh = [];
  const checks = {};
  for (const mac of MACS) {
    const file = built.find((name) => name.endsWith(`-${mac.arch}.dmg`));
    if (!file) {
      log(`No new ${mac.dmg} in this run.`);
      continue;
    }
    // An Intel dmg that did not open fails its own build, so it never gets here.
    checks[mac.dmg] = mac.arch === "arm64" ? arm64Check : "opened";
    if (!CHECKS[checks[mac.dmg]]) {
      log(
        `::warning::${mac.dmg} did not open on a Mac, or its check was cut off, so the release keeps the one it has.`,
      );
      continue;
    }
    const dmg = await item(mac.dmg, await openAsBlob(path.join(builds, file)));
    const feed = await item(mac.feed, new Blob([feedText(dmg, version, now)]));
    fresh.push({ dmg, feed });
  }

  const added = [];
  for (const { dmg, feed } of fresh) {
    if (!carried(release.body).includes(dmg.name)) {
      log(`${tag} already has its own ${dmg.name}.`);
      continue;
    }
    await guard(`Add ${dmg.name} to ${tag}`, async () => {
      await own.replace(dmg, feed);
      added.push(dmg.name);
      log(`${tag} now has its own ${dmg.name} (sha256 ${dmg.sha256}).`);
    });
  }

  const archiveName = `t3-${version}-darwin-arm64.tar.gz`;
  const archiveFile = built.find((name) => path.basename(name) === archiveName);
  if (archiveFile) {
    await guard(`Add ${archiveName} to ${tag}`, async () => {
      // Puts the list back when a job was killed while swapping it.
      const assets = await own.restore("SHA256SUMS");
      const list = assets.get("SHA256SUMS");
      if (!list) throw new Error("the release has no SHA256SUMS");
      const sums = await attempt("read SHA256SUMS", () => github.read(list.id));
      if (sums.includes(archiveName)) return log(`${tag} already has ${archiveName}.`);
      const archive = await item(archiveName, await openAsBlob(path.join(builds, archiveFile)));
      // The archive first. Until the list names it, installers say there is none for this Mac.
      await own.upload(archive);
      const text = `${sums.trimEnd()}\n${archive.sha256}  ${archiveName}\n`;
      await own.replace(await item("SHA256SUMS", new Blob([text])));
      log(`${tag} now has ${archiveName}.`);
    });
  }

  const latest = await attempt("read the latest release", () => github.latest());
  if (added.length > 0) {
    await guard(`Correct the notes of ${tag}`, () =>
      attempt("edit the notes", async () => {
        const { body } = await github.release(tag);
        const text = withChecks(withoutCarried(body, added), added, checks);
        await github.edit(release.id, text, latest.id === release.id);
      }),
    );
  }

  // A newer release published meanwhile carried over a dmg from before this run. It gets the
  // fresher one and its notes stay: that dmg is still from an earlier release.
  const latestVersion = latest.tag_name.slice(TAG_PREFIX.length);
  if (latest.tag_name.startsWith(TAG_PREFIX) && newer(latestVersion, version)) {
    const target = editor(github, latest.id, options);
    for (const { dmg, feed } of fresh) {
      if (!carried(latest.body).includes(dmg.name)) continue;
      await guard(`Add ${dmg.name} to ${latest.tag_name}`, async () => {
        const current = (await target.list()).get(feed.name);
        const text = current ? await attempt("read the feed", () => github.read(current.id)) : "";
        const has = /^version: *(\S+)/m.exec(text)?.[1];
        if (has && !newer(version, has)) return;
        await target.replace(dmg, feed);
        log(`${latest.tag_name} now carries ${dmg.name} from ${version}.`);
      });
    }
  }
  if (failures.length > 0) throw new Error(`Not done: ${failures.join("; ")}`);
  return added;
}

function githubApi(repo, token) {
  const base = `https://api.github.com/repos/${repo}/releases`;
  const call = async (url, { method = "GET", body, accept, type } = {}) => {
    const response = await fetch(url, {
      method,
      body,
      headers: {
        Accept: accept ?? "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(type && { "Content-Type": type }),
      },
      signal: AbortSignal.timeout(5 * 60_000),
    });
    if (!response.ok) {
      const text = (await response.text()).slice(0, 300);
      throw new Error(`${method} ${url} answered ${response.status}: ${text}`);
    }
    return response;
  };
  const json = async (...args) => (await call(...args)).json();
  const patch = (url, value) => json(url, { method: "PATCH", body: JSON.stringify(value) });
  return {
    release: (tag) => json(`${base}/tags/${tag}`),
    latest: () => json(`${base}/latest`),
    assets: (id) => json(`${base}/${id}/assets?per_page=100`),
    read: async (id) =>
      (await call(`${base}/assets/${id}`, { accept: "application/octet-stream" })).text(),
    rename: (id, name) => patch(`${base}/assets/${id}`, { name }),
    remove: (id) => call(`${base}/assets/${id}`, { method: "DELETE" }),
    upload: (id, name, blob) =>
      json(
        `https://uploads.github.com/repos/${repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`,
        { method: "POST", body: blob, type: "application/octet-stream" },
      ),
    // Said both ways, so editing the notes never changes which release is the latest.
    edit: (id, body, isLatest) => patch(`${base}/${id}`, { body, make_latest: String(isLatest) }),
  };
}

module.exports = { addMacBuilds, carried, githubApi, newer, withoutCarried };

if (require.main === module) {
  addMacBuilds({
    github: githubApi(process.env.GITHUB_REPOSITORY, process.env.GH_TOKEN),
    version: process.env.VERSION,
    builds: process.argv[2],
    arm64Check: process.env.ARM64_CHECK,
    log: console.log,
    wait: (attempt) => new Promise((resolve) => setTimeout(resolve, attempt * 5_000)),
  }).catch((error) => {
    console.log(`::error::${error.message}`);
    process.exitCode = 1;
  });
}
