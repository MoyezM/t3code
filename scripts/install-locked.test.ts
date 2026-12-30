// oxlint-disable effecttsgo/node-builtin-import -- Drives the real PowerShell installer against a local release.
// M3 Code fork only. Not run by ci.yml, which has no Windows job, and slower than the default
// test timeout. On Windows, in scripts/: vp test run --testTimeout=180000 install-locked.test.ts
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

describe.skipIf(HostProcess.Platform.defaultValue() !== "win32")("install.ps1 locked files", () => {
  // windows-2025 has both; users without PowerShell 7 run the first.
  it.each(["powershell.exe", "pwsh.exe"])(
    "waits for a program that holds t3.exe open, and never splits the install (%s)",
    async (shell) => {
      const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "t3-install-lock-"));
      const stem = "t3-1.2.3-win32-x64";
      const archive = NodePath.join(root, `${stem}.zip`);
      const packed = NodePath.join(root, stem);
      await NodeFSP.mkdir(NodePath.join(packed, "app"), { recursive: true });
      // Any program that accepts --version stands in for t3.exe.
      const system = NodePath.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
      await NodeFSP.copyFile(NodePath.join(system, "curl.exe"), NodePath.join(packed, "t3.exe"));
      await NodeFSP.writeFile(NodePath.join(packed, "app", "file.txt"), "new");
      await NodeFSP.writeFile(NodePath.join(packed, "zz.txt"), "new");
      NodeChildProcess.execFileSync(NodePath.join(system, "tar.exe"), [
        "-a",
        "-c",
        "-f",
        archive,
        "-C",
        root,
        stem,
      ]);
      const bytes = await NodeFSP.readFile(archive);
      const sums = `${NodeCrypto.createHash("sha256").update(bytes).digest("hex")}  ${stem}.zip\n`;
      const server = NodeHttp.createServer((request, response) =>
        response.end(request.url?.endsWith("/SHA256SUMS") ? sums : bytes),
      );
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Expected a TCP listener");

      const run = (command: string, args: ReadonlyArray<string>, env: NodeJS.ProcessEnv = {}) => {
        // PowerShell 7 passes its module path on, and Windows PowerShell cannot load those modules.
        const inherited = Object.fromEntries(
          Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "psmodulepath"),
        );
        const child = NodeChildProcess.spawn(command, args, { env: { ...inherited, ...env } });
        let output = "";
        child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
        child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
        const done = new Promise<{ code: number | null; output: string }>((resolve, reject) => {
          child.on("error", reject);
          child.on("close", (code) => resolve({ code, output }));
        });
        return { child, done };
      };
      /** Opens the first match without sharing deletes, like a scanner, once it can be opened. */
      const hold = (pattern: string, milliseconds: number) =>
        run("powershell.exe", [
          "-NoProfile",
          "-Command",
          `while (-not $file) { try { $file = [IO.File]::Open((Get-Item '${pattern}' -Force -ErrorAction Stop | Select-Object -First 1).FullName, 'Open', 'Read', 'Read') } catch { Start-Sleep -Milliseconds 5 } }; [Console]::WriteLine('held'); Start-Sleep -Milliseconds ${milliseconds}`,
        ]);
      const install = (home: string) =>
        run(
          shell,
          ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"].concat(
            NodePath.resolve(import.meta.dirname, "install.ps1"),
          ),
          {
            T3CODE_VERSION: "1.2.3",
            T3CODE_CHANNEL: "",
            T3CODE_HOME: home,
            T3CODE_INSTALL_BIN_DIR: NodePath.join(home, "bin"),
            T3CODE_RELEASE_BASE_URL: `http://127.0.0.1:${address.port}`,
          },
        ).done;
      const complete = [".install-complete", "app", "app\\file.txt", "t3.exe", "zz.txt"];
      const files = async (folder: string) =>
        (await NodeFSP.readdir(folder, { recursive: true })).toSorted();

      try {
        // The new t3.exe is held for a few seconds.
        const brief = NodePath.join(root, "brief");
        const briefVersions = NodePath.join(brief, "runtime", "versions");
        const briefHold = hold(NodePath.join(briefVersions, ".staging-*", "t3.exe"), 5_000);
        const first = await install(brief);
        expect(first.code, first.output).toBe(0);
        expect((await briefHold.done).output).toContain("held");
        expect(await NodeFSP.readdir(briefVersions)).toEqual(["1.2.3"]);
        expect(await files(NodePath.join(briefVersions, "1.2.3"))).toEqual(complete);

        // An unfinished install's t3.exe is held for a few seconds.
        const old = NodePath.join(root, "old");
        const oldTarget = NodePath.join(old, "runtime", "versions", "1.2.3");
        await NodeFSP.mkdir(oldTarget, { recursive: true });
        await NodeFSP.writeFile(NodePath.join(oldTarget, "t3.exe"), "partial");
        await NodeFSP.writeFile(NodePath.join(oldTarget, "stale.txt"), "old");
        const oldHold = hold(NodePath.join(oldTarget, "t3.exe"), 8_000);
        const second = await install(old);
        expect(second.code, second.output).toBe(0);
        expect((await oldHold.done).output).toContain("held");
        expect(await files(oldTarget)).toEqual(complete);

        // Held past the limit: a clear error and no version folder, and running it again works.
        const stuck = NodePath.join(root, "stuck");
        const stuckVersions = NodePath.join(stuck, "runtime", "versions");
        const stuckHold = hold(NodePath.join(stuckVersions, ".staging-*", "t3.exe"), 600_000);
        const third = await install(stuck);
        expect(third.code, third.output).not.toBe(0);
        expect(third.output.replace(/\s+/g, " ")).toContain("could not move 1.2.3 into place");
        expect(await NodeFSP.readdir(stuckVersions)).not.toContain("1.2.3");
        stuckHold.child.kill();
        expect((await stuckHold.done).output).toContain("held");
        const again = await install(stuck);
        expect(again.code, again.output).toBe(0);
        expect(await files(NodePath.join(stuckVersions, "1.2.3"))).toEqual(complete);
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        await NodeFSP.rm(root, { recursive: true, force: true, maxRetries: 10 });
      }
    },
  );
});
