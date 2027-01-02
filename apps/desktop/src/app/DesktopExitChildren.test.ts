// oxlint-disable effecttsgo/node-builtin-import -- Spawns a real process tree for /proc.
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import { assert, describe, it } from "@effect/vitest";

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
    await using cleanup = new AsyncDisposableStack();
    const spawnTitled = async (title: string) => {
      const child = NodeChildProcess.spawn(
        process.execPath,
        ["-e", 'process.send("ready"); setTimeout(() => {}, 60_000);'],
        { argv0: title, stdio: ["ignore", "ignore", "inherit", "ipc"] },
      );
      const exited = NodeEvents.EventEmitter.once(child, "exit");
      cleanup.defer(async () => {
        child.kill("SIGKILL");
        await exited;
      });
      // Vite+ file tracking runs children through its loader, which shows its own command line
      // for a moment after "spawn"; the first message comes from the real process.
      await Promise.race([
        NodeEvents.EventEmitter.once(child, "message"),
        exited.then(() => {
          throw new Error(`Fixture exited before it was ready: ${title}`);
        }),
      ]);
      return child;
    };
    // Chromium rewrites a zygote's argv into one space-separated title.
    const zygote = await spawnTitled("/opt/M3 Code/t3code --type=zygote --no-sandbox");
    const utility = await spawnTitled("/opt/M3 Code/t3code --type=utility");

    stopZygotesBeforeExit(process.pid);

    assert.isFalse(isRunning(zygote.pid!));
    assert.isTrue(isRunning(utility.pid!));
  });
});
