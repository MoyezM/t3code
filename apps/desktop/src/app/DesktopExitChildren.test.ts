// oxlint-disable effecttsgo/node-builtin-import -- Spawns a real process tree for /proc.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import { assert, describe, it, vi } from "@effect/vitest";

import { stopZygotesBeforeExit } from "./DesktopExitChildren.ts";

const isRunning = (pid: number) => {
  try {
    const stat = NodeFS.readFileSync(`/proc/${pid}/stat`, "utf8");
    return !"ZX".includes(stat.charAt(stat.lastIndexOf(")") + 2));
  } catch {
    return false;
  }
};

describe.runIf(NodeFS.existsSync("/proc/self/task"))("stopChildProcessesBeforeExit", () => {
  it("kills zygote children before returning and leaves other helpers running", async () => {
    const spawnTitled = async (title: string) => {
      const child = NodeChildProcess.spawn("sleep", ["60"], { argv0: title, stdio: "ignore" });
      await new Promise((resolve) => child.once("spawn", resolve));
      // Vite+ file tracking starts a process through a loader, which shows its own command line
      // until it has restored the real one.
      await vi.waitFor(
        () => assert.include(NodeFS.readFileSync(`/proc/${child.pid}/cmdline`, "utf8"), title),
        { timeout: 10_000 },
      );
      return child;
    };
    // Chromium rewrites a zygote's argv into one space-separated title.
    const zygote = await spawnTitled("/opt/M3 Code/t3code --type=zygote --no-sandbox");
    const utility = await spawnTitled("/opt/M3 Code/t3code --type=utility");
    try {
      stopZygotesBeforeExit(process.pid);

      assert.isFalse(isRunning(zygote.pid!));
      assert.isTrue(isRunning(utility.pid!));
    } finally {
      zygote.kill("SIGKILL");
      utility.kill("SIGKILL");
    }
  });
});
