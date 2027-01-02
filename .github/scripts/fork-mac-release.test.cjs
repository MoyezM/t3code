const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const { addMacBuilds, carried, newer, withoutCarried } = require("./fork-mac-release.cjs");

const ARM = "M3-Code-macOS-arm64.dmg";
const X64 = "M3-Code-macOS-x64.dmg";
const ARCHIVE = "t3-0.1.12-darwin-arm64.tar.gz";
const DMGS = { "latest-arm64-mac.yml": ARM, "latest-x64-mac.yml": X64 };
const notes = (names) =>
  `Build.\n\nThe macOS builds are added later. Until then, carried over from the previous release: ${names.join(", ")}.\n\nWindows.\n`;
const hash = (kind, text, encoding) => createHash(kind).update(text).digest(encoding);
const feed = (dmg, version) =>
  `version: ${version}\npath: x\nsha512: ${hash("sha512", dmg, "base64")}\n`;

const dirs = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** The folders the job downloads its artifacts into. */
function run({ arm64, x64, archive } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "fork-mac-release-"));
  dirs.push(root);
  const put = (dir, name, text) => {
    mkdirSync(path.join(root, dir), { recursive: true });
    if (text) writeFileSync(path.join(root, dir, name), text);
  };
  put("builds", "", "");
  if (arm64) put("builds/desktop-mac-arm64", "M3-Code-0.1.12-arm64.dmg", arm64);
  // A lone artifact is unpacked without a folder of its own.
  if (x64)
    put(arm64 || archive ? "builds/desktop-mac-x64" : "builds", "M3-Code-0.1.12-x64.dmg", x64);
  if (archive) put("builds/cli-mac-arm64", ARCHIVE, archive);
  return { builds: path.join(root, "builds") };
}

/** GitHub's releases in memory. `fault(n)` says how the n-th call fails: "before" or "after" it took effect. */
function fakeGithub({ releases, latest, fault = () => undefined }) {
  let ids = 0;
  let calls = 0;
  let healed = false;
  const seen = [];
  const store = releases.map(({ version, body, files }, index) => ({
    id: index + 1,
    tag_name: `m3code-desktop-v${version}`,
    body,
    files: new Map(Object.entries(files).map(([name, text]) => [name, { id: ++ids, text }])),
  }));
  const texts = (release) =>
    Object.fromEntries([...release.files].map(([name, { text }]) => [name, text]));
  const find = (id) => {
    for (const release of store) {
      for (const [name, file] of release.files) if (file.id === id) return { release, name, file };
    }
    throw new Error("404");
  };
  const call =
    (act, mutates = false) =>
    async (...args) => {
      const how = healed ? undefined : fault(++calls);
      if (how === "before") throw new Error("HTTP 500");
      const result = await act(...args);
      if (mutates) seen.push(store.map(texts));
      if (how === "after") throw new Error("HTTP 502");
      return result;
    };
  const place = (release, name, file) => {
    if (release.files.has(name)) throw new Error("422 already_exists");
    release.files.set(name, file);
  };
  return {
    seen,
    calls: () => calls,
    heal: () => (healed = true),
    files: (version) => texts(store.find((r) => r.tag_name.endsWith(`-v${version}`))),
    body: (version) => store.find((r) => r.tag_name.endsWith(`-v${version}`)).body,
    release: call((tag) => ({ ...store.find((r) => r.tag_name === tag) })),
    latest: call(() => ({ ...store.find((r) => r.tag_name.endsWith(`-v${latest}`)) })),
    assets: call((id) =>
      [...store[id - 1].files].map(([name, file]) => ({
        id: file.id,
        name,
        state: "uploaded",
        size: Buffer.byteLength(file.text),
        digest: `sha256:${hash("sha256", file.text, "hex")}`,
      })),
    ),
    read: call((id) => find(id).file.text),
    rename: call((id, name) => {
      const at = find(id);
      if (at.name === name) return;
      place(at.release, name, at.file);
      at.release.files.delete(at.name);
    }, true),
    remove: call((id) => {
      const at = find(id);
      at.release.files.delete(at.name);
    }, true),
    upload: call(
      async (id, name, blob) => place(store[id - 1], name, { id: ++ids, text: await blob.text() }),
      true,
    ),
    edit: call((id, body, isLatest) => {
      store[id - 1].body = body;
      assert.equal(isLatest, store[id - 1].tag_name.endsWith(`-v${latest}`));
    }),
  };
}

const published = () => ({
  version: "0.1.12",
  body: notes([ARM, X64]),
  files: {
    [ARM]: "old arm",
    [X64]: "old x64",
    "latest-arm64-mac.yml": feed("old arm", "0.1.9"),
    "latest-x64-mac.yml": feed("old x64", "0.1.8"),
    SHA256SUMS: "aa  t3-0.1.12-linux-x64.tar.gz\n",
    "t3-0.1.12-linux-x64.tar.gz": "linux",
  },
});
const all = { arm64: "new arm", x64: "new x64", archive: "archive" };

const add = (github, folders) =>
  addMacBuilds({
    github,
    version: "0.1.12",
    arm64Check: "opened",
    ...folders,
    now: new Date(0),
    log: () => {},
    wait: async () => {},
  });

/** No feed beside a dmg it does not name, at any moment. */
function assertFeedsMatch(files) {
  for (const [name, dmg] of Object.entries(DMGS)) {
    if (!files[name] || !files[dmg]) continue;
    assert.ok(files[name].includes(`\nsha512: ${hash("sha512", files[dmg], "base64")}\n`), name);
  }
}
function assertWhole(files) {
  for (const name of [ARM, X64, "SHA256SUMS", ...Object.keys(DMGS)])
    assert.ok(files[name], `${name} is missing`);
  assertFeedsMatch(files);
  if (files.SHA256SUMS.includes(ARCHIVE)) assert.equal(files[ARCHIVE], "archive");
}

test("adds both Mac builds and the archive", async () => {
  const github = fakeGithub({ releases: [published()], latest: "0.1.12" });
  assert.deepEqual(await add(github, run(all)), [ARM, X64]);
  const files = github.files("0.1.12");
  assertWhole(files);
  assert.equal(files[ARM], "new arm");
  assert.equal(files[X64], "new x64");
  assert.match(files["latest-x64-mac.yml"], /^version: 0\.1\.12$/m);
  assert.equal(
    files.SHA256SUMS,
    `aa  t3-0.1.12-linux-x64.tar.gz\n${hash("sha256", "archive", "hex")}  ${ARCHIVE}\n`,
  );
  assert.equal(Object.keys(files).length, 7, "nothing is left over");
  assert.equal(
    github.body("0.1.12"),
    `Build.\n\nWindows.\n\n${ARM}: the app was opened on a Mac of this kind before it was added here.\n${X64}: the app was opened on a Mac of this kind before it was added here.\n`,
  );
});

test("an Apple silicon app that did not open stays out, and one nobody opened is called that", async () => {
  // A check that was cut off leaves no verdict.
  for (const arm64Check of ["failed", "unchecked", undefined]) {
    const github = fakeGithub({ releases: [published()], latest: "0.1.12" });
    assert.deepEqual(await add(github, { ...run(all), arm64Check }), [X64]);
    assertWhole(github.files("0.1.12"));
    assert.equal(github.files("0.1.12")[ARM], "old arm");
    assert.deepEqual(carried(github.body("0.1.12")), [ARM]);
  }

  const unopened = fakeGithub({ releases: [published()], latest: "0.1.12" });
  assert.deepEqual(await add(unopened, { ...run(all), arm64Check: "not-opened" }), [ARM, X64]);
  assert.match(unopened.body("0.1.12"), /arm64\.dmg: the app was not opened on a Mac/);
});

test("adds a lone archive, and nothing twice", async () => {
  const github = fakeGithub({ releases: [published()], latest: "0.1.12" });
  const folders = run({ archive: "archive" });
  assert.deepEqual(await add(github, folders), []);
  const files = github.files("0.1.12");
  assertWhole(files);
  assert.equal(files[ARCHIVE], "archive");
  assert.match(files.SHA256SUMS, new RegExp(`${ARCHIVE}\\n$`));
  assert.equal(files[ARM], "old arm");
  assert.equal(github.body("0.1.12"), notes([ARM, X64]));
  const before = github.seen.length;
  await add(github, folders);
  assert.equal(github.seen.length, before);
});

test("leaves a missing Mac build carried over, and says so", async () => {
  const github = fakeGithub({ releases: [published()], latest: "0.1.12" });
  await add(github, run({ x64: "new x64" }));
  const files = github.files("0.1.12");
  assertWhole(files);
  assert.equal(files[ARM], "old arm");
  assert.equal(files["latest-arm64-mac.yml"], feed("old arm", "0.1.9"));
  assert.deepEqual(carried(github.body("0.1.12")), [ARM]);
});

test("changes nothing without a Mac build, or when the release has its own already", async () => {
  const none = fakeGithub({ releases: [published()], latest: "0.1.12" });
  await add(none, run());
  assert.equal(none.seen.length, 0);

  const done = fakeGithub({ releases: [{ ...published(), body: "Build." }], latest: "0.1.12" });
  await add(done, run({ arm64: "again", x64: "again" }));
  assert.equal(done.seen.length, 0);
});

test("gives a newer release the fresher dmg only where it carries an older one", async () => {
  const later = published();
  later.version = "0.1.13";
  later.body = notes([ARM]);
  later.files[X64] = "x64 of 13";
  later.files["latest-x64-mac.yml"] = feed("x64 of 13", "0.1.13");
  const github = fakeGithub({ releases: [published(), later], latest: "0.1.13" });
  await add(github, run(all));
  const files = github.files("0.1.13");
  assertWhole(files);
  assert.equal(files[ARM], "new arm");
  assert.match(files["latest-arm64-mac.yml"], /^version: 0\.1\.12$/m);
  assert.equal(files[X64], "x64 of 13");
  assert.equal(files[ARCHIVE], undefined);
  assert.deepEqual(carried(github.body("0.1.13")), [ARM]);
  assert.equal(github.files("0.1.12")[X64], "new x64");
});

test("one failed call anywhere is repaired", async () => {
  const clean = fakeGithub({ releases: [published()], latest: "0.1.12" });
  await add(clean, run(all));
  const folders = run(all);
  for (const how of ["before", "after"]) {
    for (let at = 1; at <= clean.calls(); at += 1) {
      const fault = (n) => (n === at ? how : undefined);
      const github = fakeGithub({ releases: [published()], latest: "0.1.12", fault });
      await add(github, folders);
      assert.deepEqual(github.files("0.1.12"), clean.files("0.1.12"), `${how} ${at}`);
      assert.equal(github.body("0.1.12"), clean.body("0.1.12"));
      let gone = 0;
      for (const [files] of github.seen) {
        assertFeedsMatch(files);
        gone = files[ARM] && files[X64] && files.SHA256SUMS ? 0 : gone + 1;
        // One rename away from being back, or two when that rename is the call that failed.
        assert.ok(gone <= 2, `${how} ${at}: a file stayed away`);
      }
    }
  }
});

test("an outage in the middle ends with a whole release", async () => {
  const clean = fakeGithub({ releases: [published()], latest: "0.1.12" });
  await add(clean, run(all));
  const folders = run(all);
  for (const length of [3, 7, 8, 9, 12, 20]) {
    for (let at = 1; at <= clean.calls(); at += 1) {
      const fault = (n) => (n >= at && n < at + length ? "before" : undefined);
      const github = fakeGithub({ releases: [published()], latest: "0.1.12", fault });
      await add(github, folders).catch(() => {});
      for (const [files] of github.seen) assertFeedsMatch(files);
      const files = github.files("0.1.12");
      // The rollback itself gets five tries, so only an outage longer than both can leave a gap;
      // the next run then puts the file back.
      if (length <= 9) assertWhole(files);
      github.heal();
      await add(github, folders);
      assertWhole(github.files("0.1.12"));
    }
  }
});

test("reads and corrects the notes", () => {
  assert.deepEqual(carried(notes([ARM, X64])), [ARM, X64]);
  assert.deepEqual(carried("nothing here"), []);
  assert.deepEqual(carried(notes([ARM]).replaceAll("\n", "\r\n")), [ARM]);
  assert.equal(withoutCarried(notes([ARM, X64]), [ARM]), notes([X64]));
  assert.ok(newer("0.2.0", "0.1.1099"));
  assert.ok(newer("0.1.1100", "0.1.999"));
  assert.ok(!newer("0.1.12", "0.1.12"));
});
