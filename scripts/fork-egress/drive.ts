// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-timers, effecttsgo/global-date, effecttsgo/global-fetch -- standalone script with no Effect runtime: spawns the packaged app, prints progress, uses plain deadlines
// M3 Code fork only. The part of the network check that runs inside the recorded namespace: uses
// the packaged app and the `t3` server the way a new user would, and writes down what it did.
// check.ts starts it. A step that fails is listed in steps.json; nothing here judges hosts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import { chromium, type BrowserContext, type Page } from "playwright-core";

import { SIGN_IN_STEP } from "./allowlist.ts";
import type { Step } from "./analyze.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    appimage: { type: "string" },
    "cli-archive": { type: "string" },
    "trace-dir": { type: "string", default: "" },
    out: { type: "string", default: "" },
    idle: { type: "string", default: "120" },
  },
});

const REPO = NodePath.resolve(import.meta.dirname, "../..");
const FIXTURE_DB = NodePath.join(REPO, "scripts/fixtures/desktop-launch/statev2.sqlite");
const THREAD_TITLE = "Release launch check";
const THREAD_MESSAGE = "The release opens and shows this thread.";
const LINK = "https://www.wikipedia.org/";
const TIMEOUT = 60_000;
const SPEECH_MODEL = "Canary 180M Flash";
// Not a key anyone issued. Enough to make the Cursor provider load its SDK and call Cursor.
const FAKE_CURSOR_KEY = "crsr_m3code_release_check_not_a_real_key";

const home = process.env.HOME!;
const shots = NodePath.join(values.out, "screens");
NodeFS.mkdirSync(shots, { recursive: true });

const steps: Step[] = [];
let shownPage: Page | undefined;
const started = Date.now();
async function step(name: string, required: boolean, work: () => Promise<string | void>) {
  const result: { ok: boolean; detail?: string | undefined } = { ok: true };
  const from = Date.now() / 1000;
  try {
    result.detail = (await work()) || undefined;
  } catch (error) {
    result.ok = false;
    await shownPage
      ?.screenshot({ path: NodePath.join(shots, `failed-${steps.length}.png`), timeout: 5_000 })
      .catch(() => undefined);
    const stderr = String((error as { stderr?: string }).stderr ?? "").trim();
    result.detail = [
      (error instanceof Error ? error.message : String(error)).split("\n")[0],
      stderr.split("\n").at(-1),
    ]
      .filter(Boolean)
      .join(" / ")
      .slice(0, 400);
  }
  steps.push({ name, required, ...result, from, to: Date.now() / 1000 });
  const at = Math.round((Date.now() - started) / 1000);
  console.log(`[${at}s] ${result.ok ? "ok" : "FAILED"} ${name} ${result.detail ?? ""}`);
  NodeFS.writeFileSync(NodePath.join(values.out, "steps.json"), JSON.stringify(steps, null, 2));
  return result.ok;
}

const pause = (ms: number) => NodeTimersPromises.setTimeout(ms);

async function until(what: string, ms: number, test: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await pause(250);
  }
}

/** Reads a traced process's command line while it still runs, for a readable name in the report. */
function processName(pid: string) {
  try {
    const args = NodeFS.readFileSync(`/proc/${pid}/cmdline`, "utf8").split(/[\0 ]/).filter(Boolean);
    const program = NodePath.basename(args[0] ?? "");
    const type = args.find((arg) => arg.startsWith("--type="))?.slice(7);
    const service = args.find((arg) => arg.startsWith("--utility-sub-type="))?.slice(19);
    if (type) return `${program} ${service ?? type}`;
    const entry = args.find(
      (arg, at) =>
        at > 0 && !arg.startsWith("-") && !/^(-r|--require|--import)$/.test(args[at - 1]!),
    );
    return entry ? `${program} ${NodePath.basename(entry)}` : program;
  } catch {
    return undefined;
  }
}

/** Starts a program under strace, which notes each connection with the process that opened it. */
function traced(
  name: string,
  command: string,
  args: ReadonlyArray<string>,
  options: { readonly env: Record<string, string>; readonly cwd?: string },
) {
  const file = NodePath.join(values["trace-dir"], `${name}.strace`);
  const names: Record<string, string> = {};
  NodeFS.writeFileSync(file, "");
  NodeFS.writeFileSync(`${file}.names.json`, "{}");
  const child = NodeChildProcess.spawn(
    "strace",
    // -D keeps the program our own child, so its exit and signals are not strace's.
    ["-D", "-f", "--seccomp-bpf", "-qq", "-ttt", "-Y", "-s", "0", "-e", "trace=connect"].concat([
      "-e",
      "signal=none",
      "-o",
      file,
      command,
      ...args,
    ]),
    {
      stdio: ["ignore", "pipe", "pipe"],
      cwd: options.cwd ?? home,
      env: { ...process.env, ...options.env },
    },
  );
  let output = "";
  const log = NodeFS.createWriteStream(NodePath.join(values.out, `${name}.log`));
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      log.write(chunk);
    });
  }
  let read = 0;
  const follow = setInterval(() => {
    const size = NodeFS.statSync(file).size;
    if (size === read) return;
    const chunk = Buffer.alloc(size - read);
    const fd = NodeFS.openSync(file, "r");
    NodeFS.readSync(fd, chunk, 0, chunk.length, read);
    NodeFS.closeSync(fd);
    read = size;
    for (const [, pid] of chunk.toString().matchAll(/^(\d+)[< ]/gm)) {
      if (pid === undefined || names[pid]) continue;
      const found = processName(pid);
      if (found) names[pid] = found;
    }
    NodeFS.writeFileSync(`${file}.names.json`, JSON.stringify(names));
  }, 100);
  return {
    child,
    output: () => output,
    stop: async () => {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
        await Promise.race([exited, pause(10_000)]);
        child.kill("SIGKILL");
      }
      clearInterval(follow);
    },
  };
}

/** Whether a running process has the dictation cleanup's native library in memory. */
function runsOnnx() {
  return NodeFS.readdirSync("/proc").some((pid) => {
    try {
      return (
        /^\d+$/.test(pid) && /onnxruntime/.test(NodeFS.readFileSync(`/proc/${pid}/maps`, "utf8"))
      );
    } catch {
      return false;
    }
  });
}

const execFile = NodeUtil.promisify(NodeChildProcess.execFile);

let t3: string | undefined;
if (values["cli-archive"]) {
  const directory = NodePath.join(home, "t3-archive");
  NodeFS.mkdirSync(directory);
  NodeChildProcess.execFileSync("tar", ["-xf", values["cli-archive"], "-C", directory]);
  t3 = NodePath.join(directory, NodeFS.readdirSync(directory)[0]!, "t3");
}

const project = NodePath.join(home, "project");
NodeFS.mkdirSync(project);
NodeFS.writeFileSync(NodePath.join(project, "README.md"), "# Sample\n");
NodeChildProcess.execFileSync("git", ["init", "-q", project]);

/** Cursor is off until a user turns it on. */
function turnCursorOn(t3Home: string) {
  const userdata = NodePath.join(t3Home, "userdata");
  NodeFS.mkdirSync(userdata, { recursive: true });
  NodeFS.writeFileSync(
    NodePath.join(userdata, "settings.json"),
    JSON.stringify({ providerInstances: { cursor: { driver: "cursor", enabled: true } } }),
  );
}

/** Puts a web link in the seeded answer, because the app shows a site icon beside one. */
function addLink(file: string) {
  const database = new NodeSqlite.DatabaseSync(file);
  for (const table of ["messages", "turn_items"])
    database
      .prepare(
        `UPDATE orchestration_v2_projection_${table} SET payload_json = replace(payload_json, ?, ?)`,
      )
      .run(THREAD_MESSAGE, `${THREAD_MESSAGE} See ${LINK} too.`);
  database.close();
}

/** A chat turn on the Cursor provider: starts the worker that loads Cursor's SDK. */
async function cursorTurn(t3Home: string) {
  const env = { ...process.env, T3CODE_HOME: t3Home };
  const cli = (...args: string[]) => execFile(t3!, args, { env, cwd: project, timeout: 90_000 });
  const stderrOf = (error: unknown) => String((error as { stderr?: string }).stderr);
  let answer = "";
  const start = () =>
    cli(
      "thread",
      "start",
      project,
      "Hello.",
      "--title",
      "Cursor check",
      "--provider",
      "cursor",
      "--model",
      "auto",
      "--local",
      "--wait",
    );
  try {
    // A server answers requests a moment before the command line can find it, and before it has
    // the folder as a project, so both are tried until they fit together.
    await until("the server to take the project", 60_000, async () => {
      await cli("project", "add", project).catch(() => undefined);
      try {
        answer = (await start()).stdout;
        return true;
      } catch (error) {
        if (/no running|no m3 code project/i.test(stderrOf(error))) return false;
        throw error;
      }
    });
    return answer.trim().split("\n").at(-1);
  } catch (error) {
    // The made-up key is refused, which is the expected end. Getting that far is what counts.
    const text = String((error as { stderr?: string }).stderr || error).trim();
    if (!/cursor|api key|unauthor|sign in/i.test(text)) throw error;
    return `ended as expected: ${text.split("\n").at(-1)?.slice(0, 160)}`;
  }
}

if (t3) {
  const t3Home = NodePath.join(home, "server-home");
  turnCursorOn(t3Home);
  const server = traced("server", t3, ["serve", "--port", "3877", project], {
    env: { T3CODE_HOME: t3Home, CURSOR_API_KEY: FAKE_CURSOR_KEY },
    cwd: project,
  });
  await step("start the t3 server from the command-line archive", true, () =>
    until("the server", TIMEOUT, async () => {
      if (server.child.exitCode !== null) throw new Error(`exited: ${server.output().slice(-300)}`);
      return fetch("http://127.0.0.1:3877/").then(
        () => true,
        () => false,
      );
    }),
  );
  await step("Cursor chat on the server, with a made-up key", false, () => cursorTurn(t3Home));
  await server.stop();
}

const settingsRoutes = NodeFS.readdirSync(NodePath.join(REPO, "apps/web/src/routes"))
  .map((name) => /^_chat\.settings\.([\w-]+)\.tsx$/.exec(name)?.[1])
  .filter((name) => name !== undefined);

/** Shows a page of the app, and fails when the window still shows what it showed before. */
async function open(page: Page, path: string) {
  const before = await page.locator("body").innerText();
  await page.evaluate((target) => (window.location.hash = target), path);
  await pause(1_500);
  // The desktop app keeps its route behind the "#".
  const at = await page.evaluate(() => window.location.hash.slice(1).split("?")[0]!);
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 20_000);
  await pause(1_000);
  await page.screenshot({
    path: NodePath.join(shots, `${path.replace(/^\//, "").replaceAll("/", "-") || "home"}.png`),
  });
  const text = await page.locator("body").innerText();
  if (text.trim().length < 40) throw new Error("empty screen");
  if (text === before) throw new Error(`${path} changed nothing on the screen`);
  // Some pages only exist on other systems and lead to a neighbouring one.
  if (at !== path) return `led to ${at}`;
}

/** What the app's own window asks for, so a host in the report can be traced to its request. */
function recordRequests(context: BrowserContext, start: string) {
  const file = NodePath.join(values.out, `window-requests-${start}.txt`);
  NodeFS.writeFileSync(file, "");
  context.on("response", (response) => {
    const url = new URL(response.url());
    if (!/^https?:$/.test(url.protocol) || url.hostname === "127.0.0.1") return;
    void Promise.all([response.request().allHeaders(), response.allHeaders()])
      .then(([sent, received]) => {
        // Names only: values can be sign-in tokens.
        const notes = [
          ...["authorization", "cookie"]
            .filter((name) => name in sent)
            .map((name) => `sent ${name}`),
          ...["authorization", "set-cookie"]
            .filter((name) => name in received)
            .map((name) => `received ${name}`),
          ...(received["set-cookie"] ?? "")
            .split("\n")
            .filter(Boolean)
            .map((cookie) => cookie.replace(/=[^;]*/, "").replace(/;.*?(expires=[^;]*|$)/i, " $1")),
        ];
        NodeFS.appendFileSync(
          file,
          `${response.status()} ${response.request().method()} ${url.href} ${notes.join(", ")}\n`,
        );
      })
      .catch(() => undefined);
  });
}

if (values.appimage) {
  const { appimage } = values;
  const appHome = NodePath.join(home, "app-home");
  turnCursorOn(appHome);
  const database = NodePath.join(appHome, "userdata/statev2.sqlite");
  NodeFS.copyFileSync(FIXTURE_DB, database);
  addLink(database);
  NodeFS.chmodSync(values.appimage, 0o755);
  NodeChildProcess.execFileSync(values.appimage, ["--appimage-extract"], {
    cwd: home,
    stdio: "ignore",
  });
  const speech = NodePath.join(home, "speech.wav");
  await step("make a spoken test sentence", false, async () => {
    await execFile("espeak-ng", [
      "-w",
      speech,
      "Um, please open the settings, uh, and check them.",
    ]);
  });
  const startApp = (name: string) =>
    traced(
      name,
      NodePath.join(home, "squashfs-root/t3code"),
      [
        // Linux CI runners do not allow the Chromium sandbox's user namespaces.
        "--no-sandbox",
        "--remote-debugging-port=0",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${speech}`,
      ],
      {
        env: {
          T3CODE_HOME: appHome,
          CURSOR_API_KEY: FAKE_CURSOR_KEY,
          // As the AppImage itself sets them, so the app also runs its update check.
          APPIMAGE: appimage,
          APPDIR: NodePath.join(home, "squashfs-root"),
        },
      },
    );
  const connect = async (app: ReturnType<typeof startApp>, start: string) => {
    let endpoint: string | undefined;
    await until("DevTools", TIMEOUT, () => {
      if (app.child.exitCode !== null) throw new Error(`exited: ${app.output().slice(-300)}`);
      endpoint = /DevTools listening on (ws:\/\/\S+)/.exec(app.output())?.[1];
      return endpoint !== undefined;
    });
    const browser = await chromium.connectOverCDP(endpoint!, { timeout: TIMEOUT });
    const context = browser.contexts()[0]!;
    recordRequests(context, start);
    return context.pages()[0] ?? (await context.waitForEvent("page", { timeout: TIMEOUT }));
  };
  const app = startApp("app");
  let page: Page | undefined;
  const opened = await step("open the desktop app", true, async () => {
    shownPage = page = await connect(app, "first");
  });
  if (opened && page) {
    const view = page;
    const thread = view.locator("li[data-thread-item]", { hasText: THREAD_TITLE });
    await step("open a thread", true, async () => {
      await thread.waitFor({ timeout: TIMEOUT });
      await thread.click();
      await view.getByText(THREAD_MESSAGE).waitFor({ timeout: TIMEOUT });
      // Its site icon comes from Google's icon service.
      await view.locator(`a[href="${LINK}"] img`).first().waitFor({ state: "attached" });
      await pause(1_000);
      await view.screenshot({ path: NodePath.join(shots, "thread.png") });
    });
    const threadPath = await view.evaluate(() => window.location.hash.slice(1));
    for (const name of settingsRoutes)
      await step(`open Settings > ${name}`, true, () => open(view, `/settings/${name}`));
    for (const name of ["usage", "pull-requests", "issues", "workflows"])
      await step(`open ${name}`, true, () => open(view, `/${name}`));
    if (t3)
      await step("Cursor chat in the app, with a made-up key", false, () => cursorTurn(appHome));
    await step("dictate a sentence (downloads the speech and cleanup models)", false, async () => {
      // A made-up microphone plays the sentence. The smallest English model keeps this short.
      await open(view, "/settings/voice");
      // The model list sits in the folded part of the page.
      for (const fold of await view
        .getByRole("button", { name: "Advanced", expanded: false })
        .all())
        await fold.click({ timeout: 5_000 }).catch(() => undefined);
      const models = view.getByRole("region", { name: "Transcription models" });
      const card = models.locator("> div", { hasText: SPEECH_MODEL });
      await card.scrollIntoViewIfNeeded({ timeout: 30_000 });
      await card.getByRole("button", { name: "Download" }).click({ timeout: 15_000 });
      await card.getByRole("button", { name: "Use model" }).click({ timeout: 240_000 });
      await open(view, threadPath);
      const composer = view
        .locator("[data-chat-composer] [contenteditable], [contenteditable]")
        .first();
      const dictate = async () => {
        await view.getByRole("button", { name: "Start voice input" }).click({ timeout: 60_000 });
        await pause(8_000);
        await view.getByRole("button", { name: "Stop voice input" }).click({ timeout: 60_000 });
        await view.getByRole("button", { name: "Start voice input" }).waitFor({ timeout: 120_000 });
        await pause(1_000);
        return (await composer.innerText()).trim();
      };
      // The first sentence starts the download of the cleanup model, the second one uses it.
      const first = await dictate();
      const tagger = NodePath.join(appHome, "userdata/speech/cleanup/tagger-3");
      await until("the cleanup model", 180_000, () => NodeFS.existsSync(tagger));
      const second = await dictate();
      await view.screenshot({ path: NodePath.join(shots, "dictation.png") });
      if (!runsOnnx()) throw new Error("the cleanup library was not loaded");
      // The made-up voice is not always understood. The models still ran, which is the point.
      if (second === "") return "both models ran, and heard no words in the made-up voice";
      return `"${first}" then "${second}"`;
    });
    await step(`leave the app open for ${values.idle} s`, true, async () => {
      await pause(Number(values.idle) * 1000);
      if (app.child.exitCode !== null) throw new Error("the app exited");
      return `the app ran for ${Math.round((Date.now() - started) / 1000)} s after the start`;
    });
  }
  await app.stop();
  // Nothing before this may contact T3 Connect's login service, and nothing after it.
  await step(SIGN_IN_STEP, true, async () => {
    const again = startApp("app-sign-in");
    try {
      const view = (shownPage = await connect(again, "sign-in"));
      await view.locator("li[data-thread-item]").first().waitFor({ timeout: TIMEOUT });
      await open(view, "/settings/general");
      await view.getByRole("button", { name: "Sign in to T3 Connect" }).click({ timeout: TIMEOUT });
      await view.locator(".cl-modalContent, .cl-signIn-root").first().waitFor({ timeout: TIMEOUT });
      await view.screenshot({ path: NodePath.join(shots, "t3-connect-sign-in.png") });
    } finally {
      await again.stop();
    }
  });
  // The service hands even a signed-out app a token. Kept, it would count as a sign-in at the next
  // start: see forgetSignedOutClient.ts in apps/web.
  await step("start once more, still signed out", true, async () => {
    const again = startApp("app-again");
    try {
      const view = (shownPage = await connect(again, "again"));
      await view.locator("li[data-thread-item]").first().waitFor({ timeout: TIMEOUT });
      await pause(15_000);
    } finally {
      await again.stop();
    }
  });
  const logs = NodePath.join(appHome, "userdata/logs");
  if (NodeFS.existsSync(logs))
    NodeFS.cpSync(logs, NodePath.join(values.out, "app-logs"), { recursive: true });
}
process.exit(0);
