// M3 Code fork only: gets fork-mac-archive-build.yml onto one of GitHub's Apple silicon runners.
// When one is free it comes within seconds, and a job that waits for one ends its run as cancelled
// or red. So each try is a run of its own, given up after HOLD and deleted, and this says how it went.
const { appendFileSync } = require("node:fs");

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOLD = 45 * SECOND;
const EVERY = 3 * MINUTE;
const LONG = 100 * MINUTE;
const LONGEST_BUILD = 40 * MINUTE;
const LOOK = 10 * SECOND;
// Tries in a row that GitHub's API spoiled, before that counts as broken.
const SPOILED = 5;

const time = (ms) => new Date(ms).toISOString().slice(11, 16);

/** Returns the id of a green build, or null when no Mac came. Throws when something is broken. */
async function findMac({ github, version, log, now = Date.now, wait }) {
  const start = now();
  let tries = 0;
  let spoiled = 0;

  // Runs that an earlier try, or an earlier run of this, could not take back.
  async function sweep() {
    for (const run of await github.runs()) {
      if (run.status !== "completed") await github.cancel(run.id);
      else if (run.conclusion === "cancelled") await github.remove(run.id);
    }
  }

  async function until(length, look) {
    const end = now() + length;
    for (;;) {
      let found;
      try {
        found = await look();
      } catch (error) {
        // GitHub can answer 404 for the jobs of a run it has only just made.
        if (now() >= end) throw error;
      }
      if (found || now() >= end) return found;
      await wait(Math.min(LOOK, Math.max(end - now(), SECOND)));
    }
  }

  const ended = async (id) => {
    const run = await github.run(id);
    return run.status === "completed" && run;
  };

  async function finish(id) {
    const end = now() + LONGEST_BUILD;
    while (now() < end) {
      // A failed look decides nothing about a build that is under way.
      const run = await ended(id).catch((error) => {
        log(`Could not look at the build: ${error.message}`);
      });
      if (run) return run.conclusion;
      await wait(2 * LOOK);
    }
    return "still running";
  }

  async function attempt() {
    await sweep();
    const id = await github.start();
    const asked = now();
    const started = () => github.started(id);
    if (!(await until(HOLD, started))) {
      await github.cancel(id);
      await until(MINUTE, () => ended(id));
      // A Mac can come between the last look and the cancellation: that build is lost too.
      if (await started()) log("A Mac came just as this try was given up.");
      await github.remove(id);
      return null;
    }
    log(
      `::notice title=Mac found::Try ${tries} got a Mac after ${Math.round((now() - asked) / SECOND)} s, ${Math.round((now() - start) / MINUTE)} min after the first.`,
    );
    return { id, conclusion: await finish(id) };
  }

  while (now() - start < LONG) {
    const next = now() + EVERY;
    tries += 1;
    let build;
    try {
      build = await attempt();
      spoiled = 0;
      log(
        build
          ? `The build ended: ${build.conclusion}.`
          : `Try ${tries} at ${time(now())} UTC: no Mac.`,
      );
    } catch (error) {
      spoiled += 1;
      log(`Try ${tries} at ${time(now())} UTC failed: ${error.message}`);
      if (spoiled === SPOILED)
        throw new Error(`${SPOILED} tries in a row failed: ${error.message}`, { cause: error });
    }
    if (build?.conclusion === "success") return build.id;
    if (build)
      throw new Error(
        `The build for Apple silicon ended as "${build.conclusion}": ${github.link(build.id)}`,
      );
    // The run that a new release starts waits for this one to end.
    while (now() < next) {
      const latest = await github.latest().catch(() => version);
      if (latest !== version) {
        log(
          `::notice title=Newer release::${latest} came out after ${tries} tries without a Mac for ${version}. The next run builds for it.`,
        );
        return null;
      }
      await wait(Math.min(MINUTE, Math.max(next - now(), SECOND)));
    }
  }
  await sweep().catch((error) => log(`Could not clean up: ${error.message}`));
  log(
    `::notice title=No Mac::GitHub had no Apple silicon runner in ${tries} tries from ${time(start)} to ${time(now())} UTC. The schedule tries again.`,
  );
  return null;
}

function githubApi({ repo, token, branch, inputs }) {
  const base = `https://api.github.com/repos/${repo}`;
  const call = async (path, method = "GET", body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: AbortSignal.timeout(30 * SECOND),
    });
    const text = await response.text();
    if (!response.ok) {
      const error = new Error(
        `${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`,
      );
      error.status = response.status;
      throw error;
    }
    return text ? JSON.parse(text) : undefined;
  };
  // 409: it ended meanwhile, or is ending. 404: it is gone.
  const settled = (error) => {
    if (error.status !== 409 && error.status !== 404) throw error;
  };
  const workflow = "/actions/workflows/fork-mac-archive-build.yml";
  return {
    latest: async () => (await call("/releases/latest")).tag_name.replace("m3code-desktop-v", ""),
    runs: async () =>
      (await call(`${workflow}/runs?branch=${encodeURIComponent(branch)}&per_page=30`))
        .workflow_runs,
    run: (id) => call(`/actions/runs/${id}`),
    started: async (id) => {
      const { jobs } = await call(`/actions/runs/${id}/jobs`);
      return jobs.some((job) => job.runner_id > 0 || job.status === "in_progress");
    },
    start: async () => {
      const body = { ref: branch, inputs, return_run_details: true };
      return (await call(`${workflow}/dispatches`, "POST", body)).workflow_run_id;
    },
    cancel: (id) => call(`/actions/runs/${id}/cancel`, "POST").catch(settled),
    remove: (id) => call(`/actions/runs/${id}`, "DELETE").catch(settled),
    link: (id) => `https://github.com/${repo}/actions/runs/${id}`,
  };
}

module.exports = { findMac };

if (require.main === module) {
  const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_RUN_ID, GITHUB_OUTPUT } = process.env;
  const { GH_TOKEN, VERSION, REF } = process.env;
  findMac({
    github: githubApi({
      repo: GITHUB_REPOSITORY,
      token: GH_TOKEN,
      branch: GITHUB_REF_NAME,
      inputs: { version: VERSION, ref: REF, bundle_run: GITHUB_RUN_ID },
    }),
    version: VERSION,
    log: console.log,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  })
    .then((id) => id && appendFileSync(GITHUB_OUTPUT, `run=${id}\n`))
    .catch((error) => {
      console.log(`::error::${error.message}`);
      process.exitCode = 1;
    });
}
