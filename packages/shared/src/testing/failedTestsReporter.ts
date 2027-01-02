// oxlint-disable effecttsgo/node-builtin-import -- a Vitest reporter, which runs outside Effect.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import type { Reporter } from "vite-plus/test/node";

const root = NodePath.resolve(import.meta.dirname, "../../../..");
// Server tests run one process per file, so each run writes a report of its own.
const reports = NodePath.join(root, "node_modules/.vite/failed-tests");

const fromRoot = (path: string) => NodePath.relative(root, path).replaceAll("\\", "/");
const firstLine = (error: { readonly message?: string } | undefined) =>
  error?.message?.split("\n")[0] ?? "no error recorded";

/** Tells .github/scripts/retry-failed-tests.cjs what failed, so CI can run those files again. */
const failedTestsReporter: Reporter = {
  onTestRunEnd(modules, unhandledErrors) {
    const failures = modules.flatMap((module) => {
      if (module.state() !== "failed") return [];
      const file = fromRoot(module.moduleId);
      const tests = [...module.children.allTests("failed")].map((test) => ({
        file,
        test: test.fullName,
        reason: firstLine(test.result().errors?.[0]),
      }));
      // A file that did not load, or whose hooks failed, has no failed test to name.
      return tests.length > 0
        ? tests
        : [{ file, test: "(whole file)", reason: firstLine(module.errors()[0]) }];
    });
    if (failures.length === 0 && unhandledErrors.length === 0) return;
    NodeFS.mkdirSync(reports, { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(reports, `${NodeCrypto.randomUUID()}.json`),
      JSON.stringify({
        directory: fromRoot(process.cwd()),
        failures,
        unhandledErrors: unhandledErrors.length,
      }),
    );
  },
};

/** Naming a reporter replaces Vitest's defaults for GitHub Actions, so those are listed too. */
export const ciReporters = () =>
  process.env.GITHUB_ACTIONS === "true"
    ? { reporters: ["default", "github-actions", failedTestsReporter] }
    : {};
