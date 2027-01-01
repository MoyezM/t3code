// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-fetch -- standalone script with no Effect runtime: spawns the packaged app, prints progress, uses plain deadlines
// M3 Code fork only. Installs an older published desktop app, lets it find, download and install
// the newest release through its own buttons, and checks what comes back. The app is told nothing
// about where the update is: it reads this repository's releases, as an installed copy does.
// Windows x64 (NSIS installer) and Linux x64 (AppImage). Unsigned Mac builds cannot install updates.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { compareSemverVersions } from "@t3tools/shared/semver";
import { chromium, type Browser, type Page } from "playwright-core";

const { values } = NodeUtil.parseArgs({
  options: {
    // The older release's installer or AppImage.
    installer: { type: "string" },
    from: { type: "string" },
    // A newer release may appear while this runs, so anything from this version on is right.
    to: { type: "string" },
    out: { type: "string", default: "app-update-check" },
  },
});
const { installer, from, to } = values;
if (!installer || !from || !to)
  throw new Error("Usage: check.ts --installer <file> --from <version> --to <version> [--out dir]");

// oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone Node tooling has no Effect runtime.
const windows = process.platform === "win32";
const FIXTURE_DB = NodePath.resolve(
  import.meta.dirname,
  "../fixtures/desktop-launch/statev2.sqlite",
);
const THREAD_TITLE = "Release launch check";
const THREAD_MESSAGE = "The release opens and shows this thread.";
const DEBUG_PORT = 9333;
const MINUTE = 60_000;

const out = NodePath.resolve(values.out);
NodeFS.mkdirSync(out, { recursive: true });

// The Windows installer reopens the app without our environment, so there the app has to use the
// user's real home. Never do that on a computer that someone uses M3 Code on.
const home = windows
  ? NodeOS.homedir()
  : NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "m3-update-"));
const userdata = NodePath.join(home, ".t3/userdata");
if (NodeFS.existsSync(NodePath.join(home, ".t3")))
  throw new Error(`${home} already has M3 Code data. Run this on a throwaway machine only.`);
NodeFS.mkdirSync(userdata, { recursive: true });
NodeFS.copyFileSync(FIXTURE_DB, NodePath.join(userdata, "statev2.sqlite"));
const env = windows
  ? process.env
  : {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: NodePath.join(home, ".config"),
      XDG_CACHE_HOME: NodePath.join(home, ".cache"),
      XDG_DATA_HOME: NodePath.join(home, ".local/share"),
    };

const pause = (ms: number) => NodeTimersPromises.setTimeout(ms);
const started = Date.now();
const say = (text: string) =>
  console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${text}`);

async function until<T>(what: string, ms: number, test: () => T | Promise<T>) {
  const deadline = Date.now() + ms;
  for (;;) {
    const result = await test();
    if (result) return result;
    if (Date.now() > deadline) throw new Error(`Timed out after ${ms / 1000}s waiting for ${what}`);
    await pause(500);
  }
}

let step = "";
const begin = (name: string) => {
  step = name;
  say(name);
};

/** Installs the older release the way a user does, and returns the program to start. */
function install(file: string) {
  if (!windows) {
    const target = NodePath.join(home, "Applications/M3-Code-Linux-x64.AppImage");
    NodeFS.mkdirSync(NodePath.dirname(target));
    NodeFS.copyFileSync(file, target);
    NodeFS.chmodSync(target, 0o755);
    return target;
  }
  NodeChildProcess.execFileSync(file, ["/S"], { timeout: 5 * MINUTE, stdio: "inherit" });
  return installedOnWindows();
}

/** The one installed copy. Builds up to 0.1.1096 went to another folder, so an update can move it. */
function installedOnWindows() {
  const programs = NodePath.join(process.env.LOCALAPPDATA!, "Programs");
  const found = NodeFS.readdirSync(programs).flatMap((folder) =>
    NodeFS.readdirSync(NodePath.join(programs, folder))
      .filter((entry) => /^M3 Code.*\.exe$/.test(entry))
      .map((entry) => NodePath.join(programs, folder, entry)),
  );
  if (found.length !== 1)
    throw new Error(`Expected one M3 Code under ${programs}, found: ${found.join(", ") || "none"}`);
  return found[0]!;
}

interface Backend {
  readonly pid: number;
  readonly version: string;
}

/** The app's own server, once it answers. It carries the app's version. */
async function runningBackend(): Promise<Backend | undefined> {
  try {
    const { pid, origin } = JSON.parse(
      NodeFS.readFileSync(NodePath.join(userdata, "server-runtime.json"), "utf8"),
    ) as { pid: number; origin: string };
    const response = await fetch(new URL("/.well-known/t3/environment", origin), {
      signal: AbortSignal.timeout(5_000),
    });
    const { serverVersion } = (await response.json()) as { serverVersion: string };
    return { pid, version: serverVersion };
  } catch {
    return undefined;
  }
}

function appProcesses(program: string) {
  if (windows) {
    const name = NodePath.basename(program, ".exe").replaceAll("'", "''");
    return NodeChildProcess.spawnSync(
      "powershell.exe",
      ["-NoProfile", "-Command", `(Get-Process -Name '${name}' -ErrorAction Ignore).Id`],
      { encoding: "utf8" },
    )
      .stdout.split(/\s+/)
      .filter(Boolean)
      .map(Number);
  }
  return NodeFS.readdirSync("/proc")
    .filter((pid) => {
      try {
        return (
          /^\d+$/.test(pid) &&
          /(^|\/)t3code$/.test(NodeFS.readlinkSync(`/proc/${pid}/exe`).replace(/ \(deleted\)$/, ""))
        );
      } catch {
        return false;
      }
    })
    .map(Number);
}

function signal(pid: number, name: NodeJS.Signals) {
  try {
    process.kill(pid, name);
  } catch (error) {
    // Closing one of the app's processes ends others, so this one may be gone already.
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

async function closeApp(program: string) {
  if (appProcesses(program).length === 0) return;
  if (windows)
    NodeChildProcess.spawnSync("taskkill", ["/IM", NodePath.basename(program)], {
      stdio: "ignore",
    });
  else for (const pid of appProcesses(program)) signal(pid, "SIGTERM");
  await until("the app to close", 15_000, () => appProcesses(program).length === 0).catch(() => {
    for (const pid of appProcesses(program)) signal(pid, "SIGKILL");
  });
  await until("the app to end", 15_000, () => appProcesses(program).length === 0);
}

/** What is on the screen, taken from outside the app. */
function screenshot(name: string) {
  const file = NodePath.join(out, `${name}.png`);
  const taken = windows
    ? NodeChildProcess.spawnSync("powershell.exe", [
        "-NoProfile",
        "-Command",
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file.replaceAll("'", "''")}')`,
      ])
    : NodeChildProcess.spawnSync("import", ["-window", "root", file]);
  if (taken.status !== 0) say(`no screenshot of ${name}`);
}

/** Whether the app shows a window, seen from outside. Undefined when this machine cannot tell. */
function showsWindow(program: string) {
  if (windows) {
    const name = NodePath.basename(program, ".exe").replaceAll("'", "''");
    const titles = NodeChildProcess.spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `(Get-Process -Name '${name}' -ErrorAction Ignore).MainWindowTitle`,
      ],
      { encoding: "utf8" },
    ).stdout;
    return titles.trim() !== "";
  }
  const tree = NodeChildProcess.spawnSync("xwininfo", ["-root", "-tree"], { encoding: "utf8" });
  if (tree.status !== 0) return undefined;
  // The app's first window is far larger than the helper windows every Electron app makes.
  return tree.stdout
    .split("\n")
    .some((line) => /M3 Code/.test(line) && Number(/ (\d+)x\d+\+/.exec(line)?.[1] ?? 0) > 400);
}

let browser: Browser | undefined;
let page: Page | undefined;

async function start(program: string) {
  const log = NodeFS.openSync(NodePath.join(out, "app.log"), "a");
  const child = NodeChildProcess.spawn(program, [`--remote-debugging-port=${DEBUG_PORT}`], {
    env,
    stdio: ["ignore", log, log],
  });
  child.on("error", (error) => say(`could not start the app: ${error.message}`));
  browser = await until("the app's window", 2 * MINUTE, () => {
    if (child.exitCode !== null) throw new Error(`The app exited with code ${child.exitCode}`);
    return chromium
      .connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`, { timeout: 5_000 })
      .catch(() => undefined);
  });
  const context = browser.contexts()[0]!;
  page = context.pages()[0] ?? (await context.waitForEvent("page", { timeout: MINUTE }));
  return page;
}

async function openThread(view: Page) {
  await view
    .locator("li[data-thread-item]", { hasText: THREAD_TITLE })
    .click({ timeout: 2 * MINUTE });
  await view.getByText(THREAD_MESSAGE).waitFor({ timeout: MINUTE });
}

const readState = (view: Page) =>
  view.evaluate(() =>
    (
      window as unknown as { desktopBridge: { getUpdateState(): Promise<DesktopUpdateState> } }
    ).desktopBridge.getUpdateState(),
  );

const describe = (state: DesktopUpdateState) =>
  `status ${state.status}, offered ${state.availableVersion}, downloaded ${state.downloadedVersion}` +
  (state.message ? `, message: ${state.message}` : "");

/** Follows the app's update state until it fits, and fails with the app's own words on an error. */
async function untilState(
  view: Page,
  what: string,
  ms: number,
  fits: (state: DesktopUpdateState) => boolean,
) {
  let last = "";
  const state = await until(what, ms, async () => {
    const state = await readState(view);
    const now = describe(state);
    if (now !== last) say(`  ${now}`);
    last = now;
    return fits(state) || failed(state) ? state : undefined;
  }).catch((error: unknown) => {
    throw new Error(`${error instanceof Error ? error.message : error} (${last})`);
  });
  return state;
}

const failed = (state: DesktopUpdateState) =>
  state.errorContext === "download" || state.errorContext === "install";

const updateButton = (view: Page) => view.locator("[data-sidebar-update] button").first();

let failure: string | undefined;
let program = "";
let result = "";
let windowUnchecked = false;
try {
  begin(`installing ${from}`);
  program = install(NodePath.resolve(installer));
  say(`  ${program}`);

  begin(`opening ${from} and its thread`);
  let view = await start(program);
  await openThread(view);
  const older = await until("the app's server", MINUTE, runningBackend);
  const before = await readState(view);
  if (before.currentVersion !== from)
    throw new Error(`Expected version ${from}, the app says ${before.currentVersion}`);

  begin("waiting for the app to find the update");
  // The app looks 15 seconds after it starts, and once more two minutes after a failed look.
  const found = await untilState(
    view,
    "the update to be offered",
    4 * MINUTE,
    (state) => state.availableVersion !== null,
  );
  if (compareSemverVersions(found.availableVersion!, to) < 0)
    throw new Error(`The app offers ${found.availableVersion}, but ${to} is published`);
  await updateButton(view).waitFor({ timeout: MINUTE });
  await view.screenshot({ path: NodePath.join(out, "1-found.png") });

  begin("downloading the update");
  // Only a computer that is always on downloads by itself; others wait for this click.
  if (found.status === "available") await updateButton(view).click({ timeout: MINUTE });
  const download = () =>
    untilState(view, "the download", 10 * MINUTE, (state) => state.status === "downloaded");
  let ready = await download();
  if (failed(ready)) {
    // The button then says "Click to retry". Once, for a connection that broke off.
    say("  the download failed, clicking the button again");
    await updateButton(view).click({ timeout: MINUTE });
    await until("the second try", MINUTE, async () => !failed(await readState(view)));
    ready = await download();
    if (failed(ready)) throw new Error(`The app reports, twice: ${describe(ready)}`);
  }
  await view.screenshot({ path: NodePath.join(out, "2-downloaded.png") });

  begin("clicking the button that installs the update");
  await updateButton(view).click({ timeout: MINUTE });
  const dialog = view.getByRole("alertdialog");
  await dialog.waitFor({ timeout: MINUTE });
  await view.screenshot({ path: NodePath.join(out, "3-confirm.png") });
  await dialog.getByRole("button", { name: /^(Confirm|Update)$/ }).click({ timeout: MINUTE });
  const clicked = Date.now();

  begin("waiting for the app to install the update and reopen by itself");
  const target = ready.downloadedVersion!;
  const reopened = await until("the updated app to reopen", 6 * MINUTE, async () => {
    const backend = await runningBackend();
    if (backend === undefined || backend.pid === older.pid) return undefined;
    if (backend.version !== target)
      throw new Error(`Installed ${target}, but the app came back as ${backend.version}`);
    return backend;
  });
  const seconds = Math.round((Date.now() - clicked) / 1000);
  say(`  reopened as ${reopened.version}, ${seconds}s after the click`);
  await browser?.close().catch(() => undefined);
  await pause(10_000);
  screenshot("4-reopened");
  if (windows) program = installedOnWindows();
  say(`  ${program}`);
  const shown = showsWindow(program);
  if (shown === false) throw new Error("The updated app runs again, but shows no window");
  windowUnchecked = shown === undefined;
  if (windowUnchecked) say("  this machine cannot tell whether a window is shown");
  if ((await runningBackend())?.pid !== reopened.pid)
    throw new Error("The updated app reopened, but its server did not stay up");

  // The reopened app has no debugging port, so it is closed and opened once more to look inside.
  begin("opening the updated app and its thread");
  await closeApp(program);
  view = await start(program);
  await openThread(view);
  const after = await readState(view);
  if (after.currentVersion !== target)
    throw new Error(`Expected version ${target}, the app says ${after.currentVersion}`);

  begin("checking for updates again");
  await view.evaluate(() => (window.location.hash = "/settings/about"));
  const again = view.getByRole("button", { name: /^(Check for Updates|Up to Date)$/ });
  // The app also looks by itself, 15 seconds after it starts. When that finds a release newer than
  // this one, the button says Download or Install instead, and there is nothing left to click.
  const offered = (state: DesktopUpdateState) =>
    state.availableVersion !== null ? state : undefined;
  let final = await until("the check button", 2 * MINUTE, async () => {
    const offer = offered(await readState(view));
    if (offer) return { offer };
    return (await again.isVisible()) && (await again.isEnabled()) ? { offer } : undefined;
  }).then(({ offer }) => offer);
  if (!final) {
    const before = await readState(view);
    final = offered(before);
    // An offer that arrives from here on is an answer too, even when the click adds nothing to it.
    final ??= await again.click({ timeout: 10_000 }).then(
      () => undefined,
      async (error: unknown) => {
        const offer = offered(await readState(view));
        if (offer) return offer;
        throw error;
      },
    );
    final ??= await untilState(
      view,
      "the second check",
      4 * MINUTE,
      (state) =>
        state.availableVersion !== null ||
        (state.checkedAt !== before.checkedAt && state.status === "up-to-date"),
    );
  }
  await pause(1_000);
  await view.screenshot({ path: NodePath.join(out, "5-checked-again.png") });
  if (final.notAppliedVersion !== undefined)
    throw new Error(`The app says that update ${final.notAppliedVersion} did not apply`);
  if (final.status !== "up-to-date" && compareSemverVersions(final.availableVersion!, target) <= 0)
    throw new Error(`After updating to ${target} the app still offers ${final.availableVersion}`);
  const end =
    final.status === "up-to-date"
      ? "then said it was up to date"
      : `then offered ${final.availableVersion}, released meanwhile`;
  result = `${from} updated itself to ${target}, reopened ${seconds}s after the click, kept its thread, ${end}.${windowUnchecked ? " Whether it showed a window when it reopened was not checked." : ""}`;
} catch (error) {
  failure = `Failed while ${step}: ${error instanceof Error ? error.message : error}`;
  await page
    ?.screenshot({ path: NodePath.join(out, "failed-window.png"), timeout: 10_000 })
    .catch(() => undefined);
  screenshot("failed-screen");
} finally {
  if (program) await closeApp(program).catch((error: unknown) => say(`could not close: ${error}`));
  await browser?.close().catch(() => undefined);
  const logs = NodePath.join(userdata, "logs");
  if (NodeFS.existsSync(logs))
    NodeFS.cpSync(logs, NodePath.join(out, "app-logs"), { recursive: true });
}

const line = `${windows ? "Windows" : "Linux"}: ${failure ?? result}`;
console.log(
  `::${failure ? "error" : windowUnchecked ? "warning" : "notice"} title=App update check::${line.replaceAll("%", "%25").replace(/\r?\n/g, "%0A")}`,
);
if (process.env.GITHUB_STEP_SUMMARY)
  NodeFS.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
process.exit(failure ? 1 : 0);
