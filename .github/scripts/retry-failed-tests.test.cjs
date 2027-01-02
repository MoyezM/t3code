const assert = require("node:assert/strict");
const { test } = require("node:test");

const { countFailedTasks, filesToRetry, warning } = require("./retry-failed-tests.cjs");

const failure = (file, name = "opens") => ({ file, test: name, reason: "late" });
const report = (directory, failures, unhandledErrors = 0) => ({
  directory,
  failures,
  unhandledErrors,
});
const spawned = (outcome) => ({ result: { Spawned: { outcome } } });

test("runs each failed file once more, in its own package", () => {
  const reports = [
    report("apps/web", [
      failure("apps/web/src/a.browser.test.tsx"),
      failure("apps/web/src/a.browser.test.tsx", "closes"),
    ]),
    report("packages/ssh", [failure("packages/ssh/src/b.test.ts")]),
  ];
  assert.deepEqual(filesToRetry(reports, 2), {
    files: [
      { directory: "apps/web", file: "apps/web/src/a.browser.test.tsx" },
      { directory: "packages/ssh", file: "packages/ssh/src/b.test.ts" },
    ],
  });
});

test("keeps the failure when a second run could hide a real fault", () => {
  const one = report("apps/server", [failure("apps/server/src/a.test.ts")]);
  const many = ["a", "b", "c", "d"].map((name) =>
    report("apps/server", [failure(`apps/server/src/${name}.test.ts`)]),
  );
  for (const [reports, failedTasks] of [
    [[], 1],
    [[report("apps/server", [], 1)], 1],
    [[report("apps/server", one.failures, 1)], 1],
    // Another task failed without a report, or the summary could not be read.
    [[one], 2],
    [[one], null],
    [many, 4],
  ]) {
    const { files, refusal } = filesToRetry(reports, failedTasks);
    assert.deepEqual(files, []);
    assert.ok(refusal);
  }
});

test("counts the failed tasks of a vp run", () => {
  const passed = [{ result: { CacheHit: {} } }, spawned({ Success: {} })];
  const failed = spawned({ Failed: { exit_code: 1 } });
  assert.equal(countFailedTasks({ tasks: [...passed, failed, failed] }), 2);
  assert.equal(countFailedTasks({ tasks: [failed, spawned({ SomethingNew: {} })] }), null);
  assert.equal(countFailedTasks(undefined), null);
});

test("names the test in one warning line", () => {
  const line = warning({
    ...failure("apps/web/src/a.test.tsx", "shows 100%"),
    reason: "one\ntwo",
  });
  assert.equal(
    line,
    "::warning file=apps/web/src/a.test.tsx,title=Retried test::apps/web/src/a.test.tsx > shows 100%25%0AFailed, then passed when its file ran again. First failure: one%0Atwo",
  );
});
