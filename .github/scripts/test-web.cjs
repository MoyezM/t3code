// Runs a failed browser test file once more, alone, so one slow runner does not turn main red.
// Not Vitest's `retry`: it reuses the page, and some tests then fail on what their first try left.
// Failing twice fails the job; passing leaves a warning titled "Retried test" on the run.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const web = path.resolve(__dirname, "../../apps/web");
// Written by apps/web/test/failedTestsReporter.ts.
const reportPath = path.join(web, "node_modules/.vite/failed-tests.json");
// More than this at once is a real fault, not one slow test.
const MAX_FILES = 3;

/** The browser test files worth a second run, or why there is none. */
function filesToRetry(report) {
  if (!report || report.failures.length === 0) {
    return { files: [], refusal: "the run failed without naming a failed test" };
  }
  if (report.unhandledErrors > 0) {
    return { files: [], refusal: "the run also had errors outside any test" };
  }
  if (report.failures.some(({ file }) => !/\.browser\.test\.tsx?$/.test(file))) {
    return { files: [], refusal: "a test that runs without a browser failed" };
  }
  const files = [...new Set(report.failures.map(({ file }) => file))];
  if (files.length > MAX_FILES) {
    return { files: [], refusal: `${files.length} browser test files failed` };
  }
  return { files };
}

const escapeMessage = (text) =>
  text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escapeProperty = (text) => escapeMessage(text).replace(/:/g, "%3A").replace(/,/g, "%2C");

/** A GitHub warning for a test that failed and then passed. */
function warning({ file, test, reason }) {
  const where = `apps/web/${file}`;
  const message = `${where} > ${test}\nFailed, then passed when its file ran again. First failure: ${reason}`;
  return `::warning file=${escapeProperty(where)},title=Retried test::${escapeMessage(message)}`;
}

function readReport() {
  try {
    return JSON.parse(fs.readFileSync(reportPath, "utf8"));
  } catch {
    return null;
  }
}

function run(args, cwd) {
  const { status, error } = spawnSync("vp", args, { cwd, stdio: "inherit" });
  if (error) throw error;
  return status ?? 1;
}

function main(args) {
  // A report left by an earlier run must not stand in for one this run failed to write.
  fs.rmSync(reportPath, { force: true });
  const status = run(["run", "--filter", "@t3tools/web", "test", ...args], process.cwd());
  if (status === 0) return 0;

  const report = readReport();
  const { files, refusal } = filesToRetry(report);
  if (refusal) {
    console.log(`\nNot running failed web tests again: ${refusal}.`);
    return status;
  }

  console.log(`\nRunning again, alone: ${files.join(", ")}`);
  const retryStatus = run(["test", "run", "--project", "browser", ...files], web);
  if (retryStatus !== 0) {
    console.log("\nFailed twice, so this is not one slow run.");
    return retryStatus;
  }
  for (const failure of report.failures) console.log(warning(failure));
  return 0;
}

module.exports = { filesToRetry, warning };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
