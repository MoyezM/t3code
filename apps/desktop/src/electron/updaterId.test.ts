// oxlint-disable effecttsgo/node-builtin-import -- A real HTTP server records what electron-updater sends.
import * as HostProcess from "@t3tools/shared/HostProcess";
import { AppImageUpdater, type AppUpdater, MacUpdater, NsisUpdater } from "electron-updater";
import { ElectronHttpExecutor } from "electron-updater/out/electronHttpExecutor.js";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

// electron-updater requires Electron natively. `net.request` runs over Node, so its own request
// code (ElectronHttpExecutor) produces the headers the server sees.
vi.hoisted(() => {
  const NodeModule = process.getBuiltinModule("node:module");
  const NodeEvents = process.getBuiltinModule("node:events");
  const http = process.getBuiltinModule("node:http");
  const require = NodeModule.createRequire(import.meta.url);
  const electronPath = NodeModule.createRequire(require.resolve("electron-updater")).resolve(
    "electron",
  );
  const electronModule = new NodeModule.Module(electronPath);
  electronModule.filename = electronPath;
  electronModule.loaded = true;
  electronModule.exports = {
    app: {
      getVersion: () => "0.1.1000",
      getName: () => "M3 Code",
      isPackaged: true,
      once: () => undefined,
    },
    autoUpdater: new NodeEvents.EventEmitter(),
    session: { fromPartition: () => ({}) },
    net: {
      request: ({ session: _session, ...options }: Record<string, unknown>) =>
        http.request(options),
    },
  };
  require.cache[electronPath] = electronModule;
});

// Importing the wrapper the app uses applies the change.
import "./ElectronUpdater.ts";

const arch = HostProcess.Architecture.defaultValue();
const INSTALLER = Buffer.from("new M3 Code");
const OLD_ID = "a987fbc9-4bed-5078-8f07-9141ba07c9f3";
const cleanups: Array<() => void> = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function startFeed(files: Record<string, string | Buffer>) {
  const requests: Array<{ readonly path: string; readonly headers: NodeHttp.IncomingHttpHeaders }> =
    [];
  const server = NodeHttp.createServer((request, response) => {
    const path = new URL(request.url ?? "", "http://localhost").pathname.slice(1);
    requests.push({ path, headers: request.headers });
    const body = files[path];
    response.writeHead(body === undefined ? 404 : 200);
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  return { requests, url: `http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}` };
}

function startUpdater(
  Updater: new (options: null, app: unknown) => AppUpdater,
  platform: "win32" | "linux" | "darwin",
  url: string,
) {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-updater-id-"));
  cleanups.push(() => NodeFS.rmSync(dir, { recursive: true, force: true }));
  const appUpdateConfigPath = NodePath.join(dir, "app-update.yml");
  NodeFS.writeFileSync(
    appUpdateConfigPath,
    `provider: generic\nurl: ${url}\nupdaterCacheDirName: m3-code-updater\n`,
  );
  // What an install from before this change left behind.
  NodeFS.writeFileSync(NodePath.join(dir, ".updaterId"), OLD_ID);
  vi.stubEnv("APPIMAGE", NodePath.join(dir, "M3-Code.AppImage"));
  const updater = new Updater(null, {
    version: "0.1.1000",
    name: "M3 Code",
    isPackaged: true,
    appUpdateConfigPath,
    userDataPath: dir,
    baseCachePath: dir,
    whenReady: () => Promise.resolve(),
    relaunch: () => undefined,
    quit: () => undefined,
    onQuit: () => undefined,
  });
  // electron-updater leaves the executor out when it is given an app adapter.
  Object.assign(updater, {
    httpExecutor: new ElectronHttpExecutor(),
    _testOnlyOptions: { platform },
  });
  updater.logger = null;
  updater.autoDownload = false;
  updater.disableDifferentialDownload = true;
  updater.on("error", () => undefined);
  return { updater, dir };
}

const manifest = (asset: string, extra = "") => {
  const sha512 = NodeCrypto.createHash("sha512").update(INSTALLER).digest("base64");
  return `version: 0.1.1001\nfiles:\n  - url: ${asset}\n    sha512: ${sha512}\n    size: ${INSTALLER.length}\npath: ${asset}\nsha512: ${sha512}\n${extra}`;
};

function expectNoId(
  requests: ReadonlyArray<{ readonly headers: NodeHttp.IncomingHttpHeaders }>,
  dir: string,
) {
  for (const { headers } of requests) {
    expect(headers).not.toHaveProperty("x-user-staging-id");
    expect(JSON.stringify(headers)).not.toContain(OLD_ID);
  }
  expect(NodeFS.existsSync(NodePath.join(dir, ".updaterId"))).toBe(false);
}

describe("update requests", () => {
  it.each([
    ["Windows", NsisUpdater, "win32", "latest.yml", "M3-Code-Windows-x64-Setup.exe"],
    [
      "Linux",
      AppImageUpdater,
      "linux",
      arch === "x64" ? "latest-linux.yml" : `latest-linux-${arch}.yml`,
      "M3-Code-Linux-x64.AppImage",
    ],
  ] as const)(
    "%s checks and downloads without an install id",
    async (_name, Updater, platform, feed, asset) => {
      const { requests, url } = await startFeed({ [feed]: manifest(asset), [asset]: INSTALLER });
      const { updater, dir } = startUpdater(Updater as never, platform, url);

      expect((await updater.checkForUpdates())?.isUpdateAvailable).toBe(true);
      const [downloaded] = await updater.downloadUpdate();

      expect(NodeFS.readFileSync(downloaded!)).toEqual(INSTALLER);
      expect(requests.map(({ path }) => path)).toEqual([feed, asset]);
      expectNoId(requests, dir);
    },
  );

  it("a Mac checks its architecture's feed without an install id", async () => {
    const { requests, url } = await startFeed({
      "latest-arm64-mac.yml": manifest("M3-Code-macOS-arm64.dmg"),
    });
    const { updater, dir } = startUpdater(MacUpdater as never, "darwin", url);
    updater.channel = "latest-arm64";

    expect((await updater.checkForUpdates())?.isUpdateAvailable).toBe(true);
    expect(requests.map(({ path }) => path)).toEqual(["latest-arm64-mac.yml"]);
    expectNoId(requests, dir);

    // A release without this Mac's feed. DesktopUpdates reads this code as "nothing newer".
    updater.channel = "latest-x64";
    await expect(updater.checkForUpdates()).rejects.toMatchObject({
      code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND",
    });
  });

  it("still offers a release that names a rollout share", async () => {
    const { requests, url } = await startFeed({
      "latest.yml": manifest("M3-Code-Windows-x64-Setup.exe", "stagingPercentage: 1\n"),
    });
    const { updater, dir } = startUpdater(NsisUpdater as never, "win32", url);

    expect((await updater.checkForUpdates())?.isUpdateAvailable).toBe(true);
    expectNoId(requests, dir);
  });
});
