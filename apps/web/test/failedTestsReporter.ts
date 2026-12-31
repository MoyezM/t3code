// oxlint-disable effecttsgo/node-builtin-import -- a Vitest reporter, which runs outside Effect.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { Reporter } from "vite-plus/test/node";

// Under node_modules/.vite, which the test task's cache key already leaves out.
const REPORT = NodePath.join(import.meta.dirname, "../node_modules/.vite/failed-tests.json");

const firstLine = (error: { readonly message?: string } | undefined) =>
  error?.message?.split("\n")[0] ?? "no error recorded";

/** Tells .github/scripts/test-web.cjs what failed, so CI can run those browser files again. */
export const failedTestsReporter: Reporter = {
  onTestRunEnd(modules, unhandledErrors) {
    const failures = modules.flatMap((module) => {
      if (module.state() !== "failed") return [];
      const at = { project: module.project.name, file: module.relativeModuleId };
      const tests = [...module.children.allTests("failed")].map((test) => ({
        ...at,
        test: test.fullName,
        reason: firstLine(test.result().errors?.[0]),
      }));
      // A file that did not load, or whose hooks failed, has no failed test to name.
      return tests.length > 0
        ? tests
        : [{ ...at, test: "(whole file)", reason: firstLine(module.errors()[0]) }];
    });
    NodeFS.mkdirSync(NodePath.dirname(REPORT), { recursive: true });
    NodeFS.writeFileSync(
      REPORT,
      JSON.stringify({ failures, unhandledErrors: unhandledErrors.length }),
    );
  },
};
