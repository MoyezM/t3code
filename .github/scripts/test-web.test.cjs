const assert = require("node:assert/strict");
const { test } = require("node:test");

const { filesToRetry, warning } = require("./test-web.cjs");

const failure = (file, name = "opens") => ({
  project: "browser",
  file,
  test: name,
  reason: "late",
});
const report = (failures, unhandledErrors = 0) => ({ failures, unhandledErrors });

test("runs each failed browser file once more", () => {
  const failures = [
    failure("src/a.browser.test.tsx"),
    failure("src/a.browser.test.tsx", "closes"),
    failure("src/b.browser.test.ts"),
  ];
  assert.deepEqual(filesToRetry(report(failures)), {
    files: ["src/a.browser.test.tsx", "src/b.browser.test.ts"],
  });
});

test("keeps the failure when a second run could hide a real fault", () => {
  const browser = failure("src/a.browser.test.tsx");
  const many = ["a", "b", "c", "d"].map((name) => failure(`src/${name}.browser.test.tsx`));
  for (const refused of [
    null,
    report([]),
    report([browser], 1),
    report([browser, failure("src/a.test.ts")]),
    report(many),
  ]) {
    const { files, refusal } = filesToRetry(refused);
    assert.deepEqual(files, []);
    assert.ok(refusal);
  }
});

test("names the test in one warning line", () => {
  const line = warning({ ...failure("src/a.browser.test.tsx", "shows 100%"), reason: "one\ntwo" });
  assert.equal(
    line,
    "::warning file=apps/web/src/a.browser.test.tsx,title=Retried test::apps/web/src/a.browser.test.tsx > shows 100%25%0AFailed, then passed when its file ran again. First failure: one%0Atwo",
  );
});
