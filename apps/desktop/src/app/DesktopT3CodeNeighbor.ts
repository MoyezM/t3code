// oxlint-disable effecttsgo/node-builtin-import -- Runs before Electron is ready, where the notice needs a throwaway profile path.
/**
 * M3 Code fork: what this app does when T3 Code, which it is a fork of, is on the same computer.
 * Both use one T3 home and one Electron profile, so only one of them can be open at a time.
 */
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Electron from "electron";
import { msg } from "gt-i18n";

import * as DesktopHomeOwner from "../backend/DesktopHomeOwner.ts";
import * as ElectronDialog from "../electron/ElectronDialog.ts";
import { applyLanguage, m } from "../i18n/messages.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";

/** What T3 Code writes in the `t3` launcher, where M3 Code writes its own name. */
const T3_CODE_LAUNCHER_MARKER = "Written by T3 Code: runs the desktop app's bundled t3 CLI.";
const ACCEPTED_FILE = "m3code-shares-t3-home";

/** Another app that asked for this profile says which one it is; T3 Code and older M3 Code builds do not. */
export const requestingAppName = (launch: {
  readonly app?: string | undefined;
  readonly execPath: string;
}): string => launch.app ?? (/M3[ -]Code/iu.test(launch.execPath) ? "M3 Code" : "T3 Code");

/** The app a `t3` launcher starts, or null when T3 Code did not write it. */
export const t3CodeLauncherApp = (launcher: string): string | null => {
  if (!launcher.includes(T3_CODE_LAUNCHER_MARKER)) return null;
  const windows = /^if exist "(.+)" goto run\r?$/mu.exec(launcher)?.[1];
  if (windows !== undefined) return windows.replaceAll("%%", "%");
  const unix = /^app='(.+)'$/mu.exec(launcher)?.[1];
  return unix === undefined ? "" : unix.replaceAll(`'"'"'`, "'");
};

/** Whether T3 Code wrote this launcher and is gone from where it was, so the launcher starts nothing. */
export const isLeftByRemovedT3Code = Effect.fn("desktop.t3CodeNeighbor.isLeftByRemoved")(function* (
  launcher: string,
) {
  const app = t3CodeLauncherApp(launcher);
  if (!app) return false;
  const fs = yield* FileSystem.FileSystem;
  return !(yield* fs.exists(app).pipe(Effect.orElseSucceed(() => true)));
});

const isLink = (argument: string) =>
  /^(?:t3code|t3code-dev|https?|file):/iu.test(argument) || /\.x?html?$/iu.test(argument);

/**
 * For a launch refused the profile because another app holds it. T3 Code only brings its own window
 * forward, so without this a person who opens M3 Code sees T3 Code and no reason why. Silent when
 * M3 Code itself is open, and for a link, which the open app receives.
 */
export const explainOpenT3Code = Effect.fn("desktop.t3CodeNeighbor.explainOpen")(
  function* (args: readonly string[]) {
    if (args.slice(1).some(isLink)) return;
    const owner = Option.getOrUndefined(yield* DesktopHomeOwner.readLiveHomeOwner());
    if (!owner || owner.serviceManaged === true || !DesktopHomeOwner.isT3CodeServer(owner)) return;
    yield* Effect.promise(async () => {
      // Chromium opens its databases when it gets ready, and T3 Code is using the ones in the profile.
      const profile = NodePath.join(NodeOS.tmpdir(), `m3code-notice-${NodeOS.userInfo().username}`);
      NodeFS.mkdirSync(profile, { recursive: true });
      Electron.app.setPath("userData", profile);
      await Electron.app.whenReady();
    });
    yield* applyLanguage("system");
    yield* Effect.promise(() =>
      Electron.dialog.showMessageBox({
        type: "info",
        // This runs before the app is given its name, so Windows would title it with the package name.
        title: "M3 Code",
        message: m(msg("T3 Code is open")),
        detail: m(
          msg(
            "M3 Code and T3 Code share the same threads and settings, so only one of them can be open at a time. Quit T3 Code, then open M3 Code again.",
          ),
        ),
      }),
    );
  },
  (notice) => Effect.ignoreCause(notice),
);

/**
 * Asks once, before M3 Code first opens threads T3 Code has been using. M3 Code may upgrade their
 * database, and a T3 Code release that does not know the upgrade refuses to start until it is updated.
 * Returns false when the person would rather not.
 */
export const confirmSharingT3CodeThreads = Effect.fn("desktop.t3CodeNeighbor.confirmSharing")(
  function* (launcherPath: string, prepareLanguage: Effect.Effect<void>) {
    const fs = yield* FileSystem.FileSystem;
    const { path, stateDir } = yield* DesktopEnvironment.DesktopEnvironment;
    const acceptedPath = path.join(stateDir, ACCEPTED_FILE);
    const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));
    const launcher = yield* fs.readFileString(launcherPath).pipe(Effect.orElseSucceed(() => ""));
    if (
      !t3CodeLauncherApp(launcher) ||
      (yield* isLeftByRemovedT3Code(launcher)) ||
      (yield* exists(acceptedPath)) ||
      !(yield* exists(path.join(stateDir, "statev2.sqlite")))
    ) {
      return true;
    }
    yield* prepareLanguage;
    const dialog = yield* ElectronDialog.ElectronDialog;
    const { response } = yield* dialog.showMessageBox({
      type: "question",
      message: m(msg("Open your T3 Code threads in M3 Code?")),
      detail: m(
        msg(
          "M3 Code and T3 Code share the same threads and settings on this computer. M3 Code may upgrade the thread database. If it does, T3 Code won't start until it gets a version that knows the upgrade. Your threads are kept.",
        ),
      ),
      buttons: [m(msg("Open M3 Code")), m(msg({ context: "button, quits the app" })`Quit`)],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return false;
    yield* fs.writeFileString(acceptedPath, "").pipe(Effect.ignore);
    return true;
  },
);

/** Windows updates to builds from before M3 Code had its own folder left their downloads in T3 Code's. */
export const removeOldUpdateDownloads = Effect.fn("desktop.t3CodeNeighbor.removeOldDownloads")(
  function* (localAppData: string | undefined) {
    const { path, platform, isPackaged } = yield* DesktopEnvironment.DesktopEnvironment;
    if (platform !== "win32" || !isPackaged || !localAppData) return;
    const fs = yield* FileSystem.FileSystem;
    if (yield* fs.exists(path.join(localAppData, "Programs", "t3code"))) return;
    yield* fs.remove(path.join(localAppData, "t3code-updater"), { recursive: true, force: true });
  },
  (removal) => Effect.ignore(removal),
);
