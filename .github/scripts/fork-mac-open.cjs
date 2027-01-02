// M3 Code fork only: has the Apple silicon dmg of this run opened on one of GitHub's Apple silicon
// runners, when one is free. That shows within seconds, and a job that waits for one holds the
// release up and then turns it red. So each try is a run of fork-mac-open.yml, taken back and
// deleted when no Mac picks it up.
const { appendFileSync } = require("node:fs");

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOLD = 45 * SECOND;
const PAUSE = 30 * SECOND;
const TRIES = 4;
const LOOK = 10 * SECOND;
const LONGEST_CHECK = 25 * MINUTE;
// A run this old that is still waiting was left by a job that was killed.
const LEFT = 10 * MINUTE;

/**
 * "opened", "failed" when a Mac had the app and the check did not pass, or "not-opened" when none
 * had it. Trouble with GitHub's API is "not-opened" too: it says nothing about the app.
 */
async function openOnMac({ github, log, now = Date.now, wait }) {
  const ended = async (id) => {
    const run = await github.run(id);
    return run.status === "completed" && run;
  };

  async function until(length, look) {
    const end = now() + length;
    for (;;) {
      // A failed look decides nothing.
      const found = await look().catch((error) => {
        log(`Could not look: ${error.message}`);
      });
      if (found || now() >= end) return found;
      await wait(LOOK);
    }
  }

  async function takeBack(id) {
    await github.cancel(id);
    await until(MINUTE, () => ended(id));
    await github.remove(id);
  }

  async function sweep() {
    for (const run of await github.runs()) {
      if (now() - Date.parse(run.created_at) < LEFT) continue;
      if (run.status === "queued") await takeBack(run.id);
      else if (run.conclusion === "cancelled") await github.remove(run.id);
    }
  }

  await sweep().catch((error) => log(`Could not clean up: ${error.message}`));
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    if (attempt > 1) await wait(PAUSE);
    let id;
    try {
      id = await github.start();
      if (!(await until(HOLD, () => github.started(id)))) {
        await takeBack(id);
        log(`Try ${attempt}: no Mac.`);
        continue;
      }
    } catch (error) {
      log(`Try ${attempt} failed: ${error.message}`);
      continue;
    }
    log(`Try ${attempt} got a Mac: ${github.link(id)}`);
    const run = await until(LONGEST_CHECK, () => ended(id));
    if (run?.conclusion === "success") return "opened";
    log(
      `::error::The Apple silicon app did not pass its check (${run?.conclusion ?? "no result"}), so its dmg stays out of the release: ${github.link(id)}`,
    );
    return "failed";
  }
  log(
    `::notice title=Apple silicon app not opened::No Mac was free in ${TRIES} tries. The release notes say so.`,
  );
  return "not-opened";
}

function githubApi({ repo, token, branch, inputs }) {
  const call = async (path, method = "GET", body) => {
    const response = await fetch(`https://api.github.com/repos/${repo}/actions${path}`, {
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
  // Already ended, or already gone.
  const settled = (error) => {
    if (error.status !== 409 && error.status !== 404) throw error;
  };
  const workflow = "/workflows/fork-mac-open.yml";
  return {
    runs: async () => (await call(`${workflow}/runs?per_page=30`)).workflow_runs,
    run: (id) => call(`/runs/${id}`),
    started: async (id) =>
      (await call(`/runs/${id}/jobs`)).jobs.some(
        (job) => job.runner_id > 0 || job.status === "in_progress",
      ),
    start: async () =>
      (
        await call(`${workflow}/dispatches`, "POST", {
          ref: branch,
          inputs,
          return_run_details: true,
        })
      ).workflow_run_id,
    cancel: (id) => call(`/runs/${id}/cancel`, "POST").catch(settled),
    remove: (id) => call(`/runs/${id}`, "DELETE").catch(settled),
    link: (id) => `https://github.com/${repo}/actions/runs/${id}`,
  };
}

module.exports = { openOnMac };

if (require.main === module) {
  const { GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_RUN_ID, GITHUB_OUTPUT } = process.env;
  const { GH_TOKEN, VERSION, REF } = process.env;
  openOnMac({
    github: githubApi({
      repo: GITHUB_REPOSITORY,
      token: GH_TOKEN,
      branch: GITHUB_REF_NAME,
      inputs: { version: VERSION, ref: REF, build_run: GITHUB_RUN_ID },
    }),
    log: console.log,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }).then((verdict) => {
    appendFileSync(GITHUB_OUTPUT, `verdict=${verdict}\n`);
    if (verdict === "failed") process.exitCode = 1;
  });
}
