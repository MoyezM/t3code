// Runs the given test command, then each test file that failed once more, alone, so one slow runner
// does not turn main red. Passing then leaves a "Retried test" warning; failing twice fails the job.
// Not Vitest's `retry`: it reuses the page, and some tests then fail on what their first try left.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
// Written by packages/shared/src/testing/failedTestsReporter.ts, one file per failed Vitest run.
const reportsPath = path.join(root, "node_modules/.vite/failed-tests");
const taskCache = path.join(root, "node_modules/.vite/task-cache");
// More than this at once is a real fault, not one slow test.
const MAX_FILES = 3;

/** How many tasks failed in a `vp run` summary, or null when that cannot be told. */
function countFailedTasks(summary) {
  if (!Array.isArray(summary?.tasks)) return null;
  let failed = 0;
  for (const { result } of summary.tasks) {
    if (result?.CacheHit || result?.Spawned?.outcome?.Success) continue;
    if (!result?.Spawned?.outcome?.Failed) return null;
    failed += 1;
  }
  return failed;
}

/** The test files worth a second run, or why there is none. */
function filesToRetry(reports, failedTasks) {
  const refuse = (refusal) => ({ files: [], refusal });
  if (reports.length === 0 || reports.some(({ failures }) => failures.length === 0)) {
    return refuse("the run failed without naming a failed test");
  }
  // A task can also fail before or without Vitest's report, such as in a crash.
  if (failedTasks !== reports.length) {
    return refuse("not every failed task named its failed tests");
  }
  if (reports.some(({ unhandledErrors }) => unhandledErrors > 0)) {
    return refuse("the run also had errors outside any test");
  }
  const files = new Map();
  for (const { directory, failures } of reports) {
    for (const { file } of failures) files.set(file, { directory, file });
  }
  if (files.size > MAX_FILES) return refuse(`${files.size} test files failed`);
  return { files: [...files.values()] };
}

const escapeMessage = (text) =>
  text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (text) => escapeMessage(text).replace(/:/g, "%3A").replace(/,/g, "%2C");

/** A GitHub warning for a test that failed and then passed. */
function warning({ file, test, reason }) {
  const message = `${file} > ${test}\nFailed, then passed when its file ran again. First failure: ${reason}`;
  return `::warning file=${escapeProperty(file)},title=Retried test::${escapeMessage(message)}`;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function readReports() {
  if (!fs.existsSync(reportsPath)) return [];
  return fs.readdirSync(reportsPath).map((name) => readJson(path.join(reportsPath, name)));
}

const summaryFiles = () =>
  fs.existsSync(taskCache)
    ? fs
        .readdirSync(taskCache)
        .map((version) => path.join(taskCache, version, "last-summary.json"))
        .filter((file) => fs.existsSync(file))
    : [];

function run([command, ...args], options) {
  const { status, error } = spawnSync(command, args, { stdio: "inherit", ...options });
  if (error) throw error;
  return status ?? 1;
}

function main(command) {
  // Leftovers of an earlier run must not stand in for something this run failed to write.
  fs.rmSync(reportsPath, { recursive: true, force: true });
  for (const file of summaryFiles()) fs.rmSync(file);
  // Without this the first failure stops the other packages' tests, and a passing second run
  // would hide that they never ran.
  const status = run(command, { env: { ...process.env, VP_RUN_BAIL: "false" } });
  if (status === 0) return 0;

  const reports = readReports();
  const summaries = summaryFiles();
  const failedTasks = summaries.length === 1 ? countFailedTasks(readJson(summaries[0])) : null;
  const { files, refusal } = filesToRetry(reports, failedTasks);
  if (refusal) {
    console.log(`\nNot running failed tests again: ${refusal}.`);
    return status;
  }

  for (const { directory, file } of files) {
    console.log(`\nRunning again, alone: ${file}`);
    const cwd = path.join(root, directory);
    // Outside `vp run`, so this result never enters the task cache.
    if (run(["vp", "test", "run", path.relative(cwd, path.join(root, file))], { cwd }) !== 0) {
      console.log(`\nFailed twice, so this is not one slow run: ${file}`);
      return 1;
    }
  }
  for (const { failures } of reports) {
    for (const failure of failures) console.log(warning(failure));
  }
  return 0;
}

module.exports = { countFailedTasks, filesToRetry, warning };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
