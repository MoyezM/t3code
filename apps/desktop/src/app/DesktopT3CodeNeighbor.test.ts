import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import type * as Electron from "electron";

import * as DesktopHomeOwner from "../backend/DesktopHomeOwner.ts";
import * as ElectronDialog from "../electron/ElectronDialog.ts";
import * as DesktopCliShim from "./DesktopCliShim.ts";
import * as DesktopConfig from "./DesktopConfig.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";
import * as DesktopT3CodeNeighbor from "./DesktopT3CodeNeighbor.ts";

const t3CodeLauncher = (app: string) =>
  DesktopCliShim.renderCliShim({
    target: { kind: "appimage", appImage: app, executableName: "t3code" },
    shimPath: "/home/me/.t3/bin/t3",
    t3Home: "/home/me/.t3",
  }).replaceAll("M3 Code", "T3 Code");

const withHome = <A, E, R>(run: (home: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "m3-t3-neighbor-" });
    yield* fs.makeDirectory(`${home}/userdata`, { recursive: true });
    yield* fs.makeDirectory(`${home}/bin`, { recursive: true });
    return yield* run(home).pipe(
      Effect.provide(
        DesktopEnvironment.layer({
          dirname: "/repo/apps/desktop/src",
          homeDirectory: home,
          platform: "linux",
          processArch: "x64",
          appVersion: "0.1.1100",
          appPath: "/repo",
          isPackaged: true,
          resourcesPath: "/missing/resources",
          runningUnderArm64Translation: false,
        }).pipe(
          Layer.provide(
            Layer.mergeAll(NodeServices.layer, DesktopConfig.layerTest({ T3CODE_HOME: home })),
          ),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("DesktopT3CodeNeighbor", () => {
  it("tells T3 Code's servers from M3 Code's by their version", () => {
    const isT3 = (serverVersion?: string) =>
      DesktopHomeOwner.isT3CodeServer({
        pid: 1,
        port: 1,
        ...(serverVersion === undefined ? {} : { serverVersion }),
      });
    assert.isTrue(isT3("0.1.18"));
    assert.isTrue(isT3("0.1.19-nightly.20270101.7124"));
    assert.isTrue(isT3("0.2.0"));
    assert.isFalse(isT3("0.1.1095"));
    assert.isFalse(isT3(undefined));
  });

  it("names the app that asked for the shared profile", () => {
    const name = DesktopT3CodeNeighbor.requestingAppName;
    assert.equal(name({ execPath: "/opt/app.AppImage", app: "M3 Code" }), "M3 Code");
    // M3 Code builds from before the app named itself.
    assert.equal(name({ execPath: "C:\\Programs\\t3code\\M3 Code (Beta).exe" }), "M3 Code");
    assert.equal(name({ execPath: "/home/me/M3-Code-Linux-x64.AppImage" }), "M3 Code");
    assert.equal(name({ execPath: "C:\\Programs\\t3code\\T3 Code (Beta).exe" }), "T3 Code");
  });

  it("reads the app from a launcher T3 Code wrote, and only from that", () => {
    const windows = DesktopCliShim.renderCliShim({
      target: { kind: "windows", executable: "C:\\100%\\M3 Code (Beta).exe", entry: "C:\\bin.mjs" },
      shimPath: "C:\\t3.cmd",
      t3Home: "C:\\.t3",
    });
    const read = DesktopT3CodeNeighbor.t3CodeLauncherApp;
    assert.equal(read(windows), null);
    assert.equal(read(windows.replaceAll("M3 Code", "T3 Code")), "C:\\100%\\T3 Code (Beta).exe");
    assert.equal(read(t3CodeLauncher("/home/o'me/T3.AppImage")), "/home/o'me/T3.AppImage");
    assert.equal(read("#!/bin/sh\nexec my-own-t3\n"), null);
  });

  it.effect("asks once before opening threads an installed T3 Code uses", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const asked = yield* Ref.make(0);
        let response = 1;
        const dialog = {
          showMessageBox: (_options: Electron.MessageBoxOptions) =>
            Ref.update(asked, (count) => count + 1).pipe(
              Effect.map(() => ({ response, checkboxChecked: false })),
            ),
        } as unknown as ElectronDialog.ElectronDialog["Service"];
        const launcher = `${home}/bin/t3`;
        const confirm = DesktopT3CodeNeighbor.confirmSharingT3CodeThreads(
          launcher,
          Effect.void,
        ).pipe(Effect.provideService(ElectronDialog.ElectronDialog, dialog));

        // No T3 Code, then T3 Code without threads, then one that was removed.
        yield* fs.writeFileString(`${home}/userdata/statev2.sqlite`, "");
        assert.isTrue(yield* confirm);
        const app = `${home}/T3.AppImage`;
        yield* fs.writeFileString(launcher, t3CodeLauncher(app));
        assert.isTrue(yield* confirm);
        yield* fs.writeFileString(app, "");
        yield* fs.remove(`${home}/userdata/statev2.sqlite`);
        assert.isTrue(yield* confirm);
        assert.equal(yield* Ref.get(asked), 0);

        yield* fs.writeFileString(`${home}/userdata/statev2.sqlite`, "");
        assert.isFalse(yield* confirm);
        response = 0;
        assert.isTrue(yield* confirm);
        assert.equal(yield* Ref.get(asked), 2);
        assert.isTrue(yield* confirm);
        assert.equal(yield* Ref.get(asked), 2);
      }),
    ),
  );

  it.effect("takes over T3 Code's t3 launcher only once T3 Code is gone", () =>
    withHome((home) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const launcher = `${home}/bin/t3`;
        const app = `${home}/T3.AppImage`;
        yield* fs.writeFileString(app, "");
        yield* fs.writeFileString(launcher, t3CodeLauncher(app));
        yield* DesktopCliShim.install;
        assert.include(yield* fs.readFileString(launcher), "Written by T3 Code");
        yield* fs.remove(app);
        yield* DesktopCliShim.install;
        assert.include(yield* fs.readFileString(launcher), DesktopCliShim.MARKER);
      }),
    ),
  );
});
