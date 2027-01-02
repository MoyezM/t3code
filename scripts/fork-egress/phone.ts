// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-date, effecttsgo/global-fetch -- standalone script with no Effect runtime: starts an emulator and prints what it saw
// M3 Code fork only. The network check for the finished Android app: installs the APK on an
// emulator, uses it the way a new user would, and records every packet that leaves the phone
// together with the Android user id that sent it. Each app has its own id, so the app's packets
// are told apart from those of Android and Google's services. Verdicts are those of check.ts:
// "unexpected" keeps the APK from being published, "not-checked" says nothing about the app.
//
// Blind spot: what Google's services send on the app's behalf carries their id, not the app's.
// The report lists those hosts without judging them.
//
//   node scripts/fork-egress/phone.ts --apk app.apk --cli-archive t3.tar.gz --image <sdk image>
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";
import { QrCode } from "@t3tools/shared/qrCode";
import { PNG } from "pngjs";

import { PHONE_ALLOWLIST } from "./allowlist.ts";
import {
  decide,
  limitToSteps,
  observeHosts,
  splitByUid,
  TSHARK_FIELDS,
  TSHARK_FILTER,
} from "./analyze.ts";
import type { Step } from "./analyze.ts";
import { seedThread, THREAD_MESSAGE, THREAD_TITLE } from "./thread.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    apk: { type: "string" },
    "cli-archive": { type: "string" },
    /** The installed Android SDK image. It must be one that allows `adb root`. */
    image: { type: "string", default: "system-images;android-34;google_apis;x86_64" },
    out: { type: "string", default: "phone-egress-check" },
    /** Seconds the open app is left alone. */
    idle: { type: "string", default: "180" },
    /** Also contact this unlisted `host:port` as the app, to prove the check fails. */
    plant: { type: "string" },
  },
});

const PACKAGE = "com.moyezm.m3code.preview";
const SCHEME = "m3code-preview";
const SERVER_PORT = 3773;
/** The computer that runs the emulator, as the emulated phone sees it. */
const COMPUTER = "10.0.2.2";
// Documentation hosts and a documentation address, none of them on the list. Each name is used for
// one purpose only: Android remembers what it looked up, and a second contact then shows no name.
const WARM_UP_HOST = "www.example.com";
const CONTROL_HOST = "example.com";
const CONTROL_ADDRESS = "192.0.2.1:4443";
const OTHER_APP_HOST = "example.org";
const LAST_HOST = "www.example.org";
const SHELL_UID = 2000;
// Android gives the app its user id when it is installed. A first install and removal would change
// what the real first start does, so the controls use an id that no app has.
const CONTROL_UID = 19_999;
const LOG_GROUP = 51;
const TIMEOUT = 60_000;

const REPO = NodePath.resolve(import.meta.dirname, "../..");
const out = NodePath.resolve(values.out);
const shots = NodePath.join(out, "screens");
NodeFS.mkdirSync(shots, { recursive: true });
const scratch = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "m3-phone-egress-"));
const sdk = process.env.ANDROID_HOME ?? "";

const pause = (ms: number) => NodeTimersPromises.setTimeout(ms);
const run = (command: string, args: ReadonlyArray<string>, timeout = 120_000) =>
  NodeChildProcess.execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: 1 << 30,
    timeout,
    stdio: ["ignore", "pipe", "pipe"],
  });
const adb = (...args: string[]) => run(NodePath.join(sdk, "platform-tools/adb"), args);
const shell = (command: string) => adb("shell", command).replaceAll("\r", "");

async function until<T>(what: string, ms: number, test: () => T | Promise<T>) {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await pause(500);
  }
}

const children: NodeChildProcess.ChildProcess[] = [];
function start(name: string, command: string, args: ReadonlyArray<string>, env = process.env) {
  const log = NodeFS.openSync(NodePath.join(out, `${name}.log`), "w");
  const child = NodeChildProcess.spawn(command, args, { env, stdio: ["ignore", log, log] });
  children.push(child);
  return child;
}

const t3Home = NodePath.join(scratch, "server-home");
let t3 = "";
async function startServer() {
  const directory = NodePath.join(scratch, "t3-archive");
  NodeFS.mkdirSync(directory);
  run("tar", ["-xf", NodePath.resolve(values["cli-archive"]!), "-C", directory]);
  t3 = NodePath.join(directory, NodeFS.readdirSync(directory)[0]!, "t3");
  seedThread(t3Home);
  const project = NodePath.join(scratch, "project");
  NodeFS.mkdirSync(project);
  run("git", ["init", "-q", project]);
  start("server", t3, ["serve", "--port", String(SERVER_PORT), project], {
    ...process.env,
    T3CODE_HOME: t3Home,
  });
  await until("the server", TIMEOUT, () =>
    fetch(`http://127.0.0.1:${SERVER_PORT}/`).then(
      () => true,
      () => false,
    ),
  );
}

/** The server answers before it has brought its database up to date, and gives no code until then. */
async function pairingCode() {
  let refusal = "";
  return until("a pairing code", TIMEOUT, () => {
    try {
      const output = run(t3, ["auth", "pairing", "create", "--base-dir", t3Home, "--json"]);
      return (JSON.parse(output.slice(output.indexOf("{"))) as { credential: string }).credential;
    } catch (error) {
      refusal = reasonOf(error);
      return "";
    }
  }).catch((error: unknown) => {
    throw new Error(`${reasonOf(error)}: ${refusal}`);
  });
}

/** Hangs the pairing code in the room that the emulated camera looks at. */
function hangPoster(text: string) {
  const qr = QrCode.encodeText(text, QrCode.Ecc.MEDIUM);
  const scale = 24;
  const border = 6;
  const size = (qr.size + 2 * border) * scale;
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dark = qr.getModule(Math.floor(x / scale) - border, Math.floor(y / scale) - border);
      png.data.set([dark ? 0 : 255, dark ? 0 : 255, dark ? 0 : 255, 255], (y * size + x) * 4);
    }
  const resources = NodePath.join(sdk, "emulator/resources");
  NodeFS.writeFileSync(NodePath.join(resources, "custom.png"), PNG.sync.write(png));
  NodeFS.writeFileSync(
    NodePath.join(resources, "Toren1BD.posters"),
    "poster custom\nsize 1.2 1.2\nposition 0 0 -1.8\nrotation 0 0 0\ndefault custom.png\n",
  );
}

async function startPhone() {
  const avds = NodePath.join(scratch, "avd");
  NodeFS.mkdirSync(avds);
  const env = { ...process.env, ANDROID_AVD_HOME: avds };
  NodeChildProcess.execFileSync(
    NodePath.join(sdk, "cmdline-tools/latest/bin/avdmanager"),
    ["create", "avd", "-n", "check", "-k", values.image, "-d", "pixel_5"],
    { env, input: "no\n", stdio: ["pipe", "ignore", "inherit"] },
  );
  NodeFS.appendFileSync(
    NodePath.join(avds, "check.avd/config.ini"),
    "hw.camera.back=virtualscene\nhw.ramSize=4096\ndisk.dataPartition.size=6G\n",
  );
  const emulator = start(
    "emulator",
    NodePath.join(sdk, "emulator/emulator"),
    // prettier-ignore
    ["-avd", "check", "-no-window", "-no-audio", "-no-boot-anim", "-no-snapshot", "-gpu",
      "swiftshader_indirect", "-camera-back", "virtualscene", "-memory", "4096", "-cores", "4"],
    env,
  );
  const ready = () => {
    if (emulator.exitCode !== null) throw new Error("The emulator stopped.");
    try {
      return shell("getprop sys.boot_completed").trim() === "1";
    } catch {
      return false;
    }
  };
  await until("the phone to start", 300_000, ready);
  // The connection drops while it changes user, also on the way in.
  await until("adb root, which the SDK image has to allow", TIMEOUT, async () => {
    try {
      adb("root");
      await pause(3_000);
      return ready() && shell("id").includes("uid=0");
    } catch {
      return false;
    }
  });
  // Lookups stay readable: no DNS over TLS, and nothing else about the network changes.
  shell("settings put global private_dns_mode off");
  for (const scale of ["window_animation_scale", "transition_animation_scale"])
    shell(`settings put global ${scale} 0`);
  shell("svc power stayon true");
  // Right after a start the phone finds no names yet.
  await reachAs(CONTROL_UID, WARM_UP_HOST);
}

/** Has Android hand over every packet that starts a contact, with the user id that sent it. */
function openRecorder() {
  const rules = [
    "-A M3 -o lo -j RETURN",
    // Empty acknowledgements say nothing about whom the app contacted, and would flood the log.
    `-A M3 -p tcp --syn -j NFLOG --nflog-group ${LOG_GROUP}`,
    `-A M3 -p tcp -m length --length 100:65535 -j NFLOG --nflog-group ${LOG_GROUP}`,
    `-A M3 ! -p tcp -j NFLOG --nflog-group ${LOG_GROUP}`,
    "-I OUTPUT 1 -j M3",
    `-I INPUT 1 -p udp --sport 53 -j NFLOG --nflog-group ${LOG_GROUP}`,
    `-I INPUT 1 -p tcp --sport 53 -j NFLOG --nflog-group ${LOG_GROUP}`,
  ];
  for (const table of ["iptables", "ip6tables"])
    for (const rule of ["-N M3", ...rules]) shell(`${table} -w -t mangle ${rule}`);
}

interface Recording {
  /** The sender's user id, then TSHARK_FIELDS, tab separated. */
  readonly packets: string;
  readonly problems: ReadonlyArray<string>;
}

async function startRecorder(name: string) {
  const file = `/data/local/tmp/${name}.pcap`;
  const log = NodePath.join(out, `recorder-${name}.log`);
  const recorder = start(`recorder-${name}`, NodePath.join(sdk, "platform-tools/adb"), [
    "shell",
    `tcpdump -i nflog:${LOG_GROUP} -s 0 -B 8192 -U -w ${file}`,
  ]);
  await until("the recorder", 15_000, () => {
    if (recorder.exitCode !== null)
      throw new Error(`The recorder did not start: ${NodeFS.readFileSync(log, "utf8").trim()}`);
    return NodeFS.readFileSync(log, "utf8").includes("listening on");
  });
  return async (): Promise<Recording> => {
    const problems: string[] = [];
    await pause(1_000);
    if (recorder.exitCode !== null) problems.push("The recorder stopped early.");
    else {
      shell("pkill -INT tcpdump");
      await until("the recorder to stop", 15_000, () => recorder.exitCode !== null);
    }
    const said = NodeFS.readFileSync(log, "utf8");
    const dropped = /(\d+) packets dropped by kernel/.exec(said)?.[1];
    if (dropped === undefined) problems.push("The recorder did not say whether it lost packets.");
    else if (Number(dropped) > 0) problems.push(`The recorder dropped ${dropped} packets.`);
    const local = NodePath.join(scratch, `${name}.pcap`);
    adb("pull", file, local);
    const fields = ["nflog.uid", ...TSHARK_FIELDS].flatMap((field) => ["-e", field]);
    const read = NodeChildProcess.spawnSync(
      "tshark",
      ["-n", "-r", local, "-Y", TSHARK_FILTER, "-T", "fields", "-E", "separator=/t", ...fields],
      { encoding: "utf8", maxBuffer: 1 << 30 },
    );
    if (read.status !== 0)
      problems.push(
        `The recording could not be read to its end: ${(read.error?.message ?? read.stderr).trim().slice(-300)}`,
      );
    return { packets: read.stdout ?? "", problems };
  };
}

/** One direct connection made on the phone under an app's user id. Says whether it got through. */
function connectAs(uid: number, target: string) {
  const [host, port] = target.split(":");
  // 3003 is Android's group for apps that may use the network.
  return shell(
    `echo | timeout 8 su ${uid},${uid},3003 toybox nc -w 3 ${host} ${port ?? 443} 2>/dev/null && echo reached; true`,
  ).includes("reached");
}

/** The same until it gets through: on an emulator a lookup fails now and then. */
const reachAs = (uid: number, target: string) =>
  until(`the phone to reach ${target}`, 120_000, () => connectAs(uid, target));

interface Node {
  readonly label: string;
  readonly x: number;
  readonly y: number;
}

function readScreen(): Node[] {
  let xml = "";
  // It refuses while something on the screen still moves.
  for (let attempt = 0; attempt < 4 && !xml.includes("<node"); attempt++) {
    try {
      shell("rm -f /sdcard/screen.xml; uiautomator dump /sdcard/screen.xml");
      xml = adb("exec-out", "cat /sdcard/screen.xml");
    } catch {}
  }
  const unescape = (text: string) =>
    text.replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
  return [...xml.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const read = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? "";
    const bounds = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(read("bounds"));
    if (!bounds || (read("package") !== PACKAGE && read("package") !== "")) return [];
    const [left = 0, top = 0, right = 0, bottom = 0] = bounds.slice(1).map(Number);
    return [read("text"), read("content-desc")].filter(Boolean).map((text) => ({
      label: unescape(text),
      x: Math.round((left + right) / 2),
      y: Math.round((top + bottom) / 2),
    }));
  });
}
const textOf = (nodes: ReadonlyArray<Node>) => nodes.map((node) => node.label).join("\n");

function screenshot(name: string) {
  const file = `/data/local/tmp/shot.png`;
  shell(`screencap -p ${file}`);
  adb("pull", file, NodePath.join(shots, `${name}.png`));
}

const waitForText = (text: string | RegExp, ms = TIMEOUT) =>
  until(`"${text}" on the screen`, ms, () =>
    readScreen().find(({ label }) =>
      typeof text === "string" ? label.includes(text) : text.test(label),
    ),
  );

async function tap(text: string | RegExp, ms?: number) {
  const { x, y } = await waitForText(text, ms);
  shell(`input tap ${x} ${y}`);
  await pause(1_500);
}

const openLink = (path: string) =>
  shell(`am start -a android.intent.action.VIEW -d '${SCHEME}://${path}' ${PACKAGE}`);
const openApp = () =>
  shell(`monkey -p ${PACKAGE} -c android.intent.category.LAUNCHER 1 >/dev/null`);

/** One line, with what the command itself said last. */
const reasonOf = (error: unknown) => {
  const text = (error instanceof Error ? error.message : String(error)).trim();
  return text.replace(/\s*\n\s*/g, " ").slice(-400);
};

const steps: Step[] = [];
const started = Date.now();
/** Phone clock minus this computer's clock, in seconds, since the packets carry the phone's. */
let clockOffset = 0;
async function step(name: string, required: boolean, work: () => Promise<string | void>) {
  const from = Date.now() / 1000 + clockOffset;
  let ok = true;
  let detail: string | undefined;
  try {
    detail = (await work()) || undefined;
  } catch (error) {
    ok = false;
    detail = reasonOf(error);
    try {
      screenshot(`failed-${steps.length}`);
      NodeFS.writeFileSync(
        NodePath.join(shots, `failed-${steps.length}.txt`),
        textOf(readScreen()),
      );
    } catch {}
  }
  steps.push({ name, required, ok, detail, from, to: Date.now() / 1000 + clockOffset });
  const at = Math.round((Date.now() - started) / 1000);
  console.log(`[${at}s] ${ok ? "ok" : "FAILED"} ${name} ${detail ?? ""}`);
}

/** Every settings page that opens without an id, as the app's own route list names them. */
function settingsPages() {
  const source = NodeFS.readFileSync(NodePath.join(REPO, "apps/mobile/src/Stack.tsx"), "utf8");
  return [...source.matchAll(/(?:linking|path): "(settings\/[\w/-]+)"/g)].map((match) => match[1]!);
}

async function installTheApp() {
  // A phone that has just started refuses for a while.
  let refusal = "";
  await until("the phone to take the app", 180_000, () => {
    try {
      adb("install", "-g", NodePath.resolve(values.apk!));
      return true;
    } catch (error) {
      if (refusal !== (refusal = reasonOf(error))) console.log(refusal);
      return false;
    }
  }).catch((error: unknown) => {
    throw new Error(`${reasonOf(error)}: ${refusal}`);
  });
  unpackLibraries();
}

/**
 * The published APK holds code for ARM phones only. The emulator translates it, but the app then
 * looks inside the APK for libraries of the emulator's own kind and stops. It also looks in the
 * folder Android keeps for unpacked libraries, so the APK's own files are put there unchanged.
 */
function unpackLibraries() {
  const apk = NodePath.resolve(values.apk!);
  const abis = new Set(
    [...run("unzip", ["-Z1", apk]).matchAll(/^lib\/([^/]+)\//gm)].map((match) => match[1]!),
  );
  if (abis.has("x86_64") || !abis.has("arm64-v8a")) return;
  const directory = NodePath.join(scratch, "libraries");
  run("unzip", ["-q", "-j", apk, "lib/arm64-v8a/*", "-d", directory]);
  const installed = /package:(.*)\/base\.apk/.exec(shell(`pm path ${PACKAGE}`))?.[1];
  if (!installed) throw new Error("The installed app was not found.");
  const target = `${installed}/lib/arm64`;
  adb("push", directory, "/data/local/tmp/libraries");
  shell(
    `mkdir -p '${target}' && cp /data/local/tmp/libraries/* '${target}/' && chown -R system:system '${installed}/lib' && chmod -R 755 '${installed}/lib' && restorecon -R '${installed}/lib' && rm -r /data/local/tmp/libraries`,
  );
}

function userIdOfTheApp() {
  const uid = /uid:(\d+)/.exec(shell(`pm list packages -U ${PACKAGE} | grep ':${PACKAGE} '; true`));
  if (!uid) throw new Error("The app's user id was not found.");
  return Number(uid[1]);
}

async function useTheApp(code: string) {
  await step("open the app", true, async () => {
    openApp();
    await waitForText(/No environments|Add environment/);
    await pause(5_000);
    screenshot("first-start");
  });
  const openPairing = async () => {
    openLink("connections/new?mode=direct");
    await waitForText("Or enter the address and code");
  };
  await step("read a pairing QR code with the camera", false, async () => {
    await openPairing();
    await tap("Scan QR code");
    await waitForText(code, 30_000);
    screenshot("qr-read");
  });
  await step("pair with a t3 server", true, async () => {
    if (!textOf(readScreen()).includes(code)) {
      openApp();
      await openPairing();
      await tap("Address");
      shell(`input text http://${COMPUTER}:${SERVER_PORT}`);
      await tap("Code");
      shell(`input text ${code}`);
    } else await tap(code);
    // The code field's own "go" key sends the form.
    shell("input keyevent KEYCODE_ENTER");
    await until("the paired server", TIMEOUT, () => !textOf(readScreen()).includes(code));
    openLink("");
    await waitForText(THREAD_TITLE);
    screenshot("paired");
  });
  await step("open a thread", true, async () => {
    await tap(THREAD_TITLE);
    await waitForText(THREAD_MESSAGE);
    await pause(5_000);
    screenshot("thread");
  });
  let previous = "";
  const openPage = async (path: string) => {
    openLink(path);
    await pause(2_500);
    const text = textOf(readScreen());
    screenshot(path.replaceAll("/", "-"));
    if (!text) throw new Error("The app is not on the screen.");
    if (text === previous) throw new Error("It shows the same as the page before.");
    previous = text;
  };
  await step("open Settings", true, () => openPage("settings"));
  await step("open Settings > About", true, async () => {
    await openPage("settings/about");
    await waitForText("Version", 10_000);
  });
  for (const path of settingsPages())
    if (path !== "settings/about")
      await step(`open ${path}`, false, async () => {
        await openPage(path);
        // M3 Code's own statement, not T3 Code's documents from t3.codes.
        if (path === "settings/legal") await waitForText("Sends no usage data", 10_000);
      });
  await step("open the Pulls and Usage tabs", false, async () => {
    openLink("");
    await tap("Pulls");
    await pause(3_000);
    screenshot("pulls");
    await tap("Usage");
    await pause(3_000);
    screenshot("usage");
  });
  await step(`leave the app open for ${values.idle} s`, true, async () => {
    openLink("");
    await tap("Chats");
    await waitForText(THREAD_TITLE);
    await pause(Number(values.idle) * 1000);
    await waitForText(THREAD_TITLE);
  });
  await step("leave the app in the background for 60 s", true, async () => {
    shell("input keyevent KEYCODE_HOME");
    await pause(60_000);
  });
  await step("run the work it scheduled for later", true, async () => {
    // Libraries queue their reports as jobs that Android may run hours later.
    const jobs = [...shell("dumpsys jobscheduler").matchAll(/JOB #u0a\d+\/(-?\d+): \w+ (\S+)/g)]
      .filter(([, , component]) => component!.startsWith(`${PACKAGE}/`))
      .map(([, id, component]) => ({ id: id!, component: component! }));
    for (const { id } of jobs) shell(`cmd jobscheduler run -f ${PACKAGE} ${id}; true`);
    await pause(20_000);
    return jobs.length === 0
      ? "it had scheduled none"
      : jobs.map(({ component }) => component.split("/")[1]).join(", ");
  });
  await step("start once more, still paired", true, async () => {
    shell(`am force-stop ${PACKAGE}`);
    openApp();
    await waitForText(THREAD_TITLE);
    await pause(20_000);
    screenshot("second-start");
  });
}

const recorderProblems: string[] = [];
let packetsMissing = false;
let hosts: ReturnType<typeof observeHosts> = [];
let others: Array<{ host: string; senders: string[] }> = [];
/** Names that were looked up and then contacted by nobody: any app may have asked for them. */
let lookedUpOnly: string[] = [];
try {
  for (const name of ["apk", "cli-archive"] as const)
    if (!values[name]) throw new Error(`--${name} is missing.`);
  await startServer();
  const code = await pairingCode();
  hangPoster(`http://${COMPUTER}:${SERVER_PORT}/pair#token=${code}`);
  await startPhone();
  const phoneTime = Number(shell("date +%s.%N"));
  clockOffset = phoneTime - Date.now() / 1000;
  const nameservers = [
    ...new Set(
      [...shell("dumpsys connectivity").matchAll(/DnsAddresses: \[([^\]]*)\]/g)].flatMap((match) =>
        match[1]!
          .split(",")
          .map((address) => address.trim().replace(/^\//, ""))
          .filter(Boolean),
      ),
    ),
  ];
  if (nameservers.length === 0) throw new Error("Found no nameserver on the phone.");
  openRecorder();
  const observe = (packets: string, allowlist = PHONE_ALLOWLIST) =>
    observeHosts({ packets, connects: [], nameservers, allowlist });

  const stopControl = await startRecorder("control");
  await reachAs(CONTROL_UID, CONTROL_HOST);
  connectAs(CONTROL_UID, CONTROL_ADDRESS);
  await reachAs(SHELL_UID, OTHER_APP_HOST);
  const control = splitByUid((await stopControl()).packets);
  const seenBy = (uid: number) =>
    observe(control.get(uid) ?? "")
      .filter((host) => host.reason === undefined)
      .map((host) => host.host);
  for (const expected of [CONTROL_HOST, CONTROL_ADDRESS])
    if (!seenBy(CONTROL_UID).includes(expected))
      throw new Error(`The control connection to ${expected} was not recorded.`);
  if (!seenBy(SHELL_UID).includes(OTHER_APP_HOST) || seenBy(CONTROL_UID).includes(OTHER_APP_HOST))
    throw new Error("The control connection of another app was not told apart.");
  console.log("Control passed: contacts are recorded, refused, and told apart by app.");

  const stop = await startRecorder("app");
  // Whatever breaks off in here, what was recorded until then still counts.
  try {
    await installTheApp();
    await useTheApp(code);
    if (values.plant) await reachAs(userIdOfTheApp(), values.plant);
    // The recorder has to have worked until the end.
    await reachAs(SHELL_UID, LAST_HOST);
  } catch (error) {
    recorderProblems.push(reasonOf(error));
  }
  const recording = await stop();
  NodeFS.writeFileSync(NodePath.join(out, "packets.tsv"), recording.packets);
  const byUid = splitByUid(recording.packets);
  const lastSeen = observe(byUid.get(SHELL_UID) ?? "").some((host) => host.host === LAST_HOST);
  recorderProblems.push(
    ...recording.problems,
    ...(lastSeen ? [] : ["The recorder saw nothing of the last control connection."]),
  );
  packetsMissing = recording.problems.length > 0 || !lastSeen;
  const appUid = userIdOfTheApp();
  hosts = limitToSteps(observe(byUid.get(appUid) ?? ""), steps, PHONE_ALLOWLIST);
  NodeFS.writeFileSync(NodePath.join(out, "logcat.txt"), adb("logcat", "-d"));

  const packages = new Map<number, string[]>();
  for (const [, name, uid] of shell("pm list packages -U").matchAll(/package:(\S+) uid:(\d+)/g))
    packages.set(Number(uid), [...(packages.get(Number(uid)) ?? []), name!]);
  const byHost = new Map<string, Set<string>>();
  for (const [uid, packets] of byUid) {
    if (uid === appUid) continue;
    for (const { host, destinations } of observe(packets, [])) {
      // Android looks every name up itself, so a lookup does not show which app asked.
      if (destinations.length === 0) continue;
      byHost.set(
        host,
        (byHost.get(host) ?? new Set()).add(
          packages.get(uid)?.slice(0, 2).join(", ") ?? `Android (${uid})`,
        ),
      );
    }
  }
  const contacted = new Set([...hosts.map(({ host }) => host), ...byHost.keys()]);
  lookedUpOnly = [...byUid.values()]
    .flatMap((packets) => observe(packets))
    .filter(({ host, reason }) => reason === undefined && !contacted.has(host))
    .map(({ host }) => host);
  others = [...byHost]
    .map(([host, senders]) => ({ host, senders: [...senders].sort() }))
    .sort((left, right) => left.host.localeCompare(right.host));
} catch (error) {
  recorderProblems.push(error instanceof Error ? error.message : String(error));
} finally {
  for (const child of children) child.kill("SIGKILL");
}

const { verdict, problems } = decide({ recorderProblems, packetsMissing, steps, hosts });
// First of all, so that no trouble with the report can hide it.
if (process.env.GITHUB_OUTPUT)
  NodeFS.appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${verdict}\n`);
NodeFS.writeFileSync(
  NodePath.join(out, "report.json"),
  `${JSON.stringify({ verdict, problems, hosts, lookedUpOnly, others, steps }, null, 2)}\n`,
);

const cell = (text: string) => text.replaceAll("|", "\\|");
const during = (host: (typeof hosts)[number]) =>
  steps.find(({ from = 0, to = 0 }) => host.firstSeen >= from && host.firstSeen <= to)?.name ??
  "between steps";
const summary = [
  "## Network check (Android app)",
  "",
  {
    clean: "Clean: every host the app contacted in this run is on the list.",
    unexpected: "**Unexpected host contacted.** This APK is not published.",
    "not-checked": "**Not checked.** This says nothing about what the app contacts.",
  }[verdict],
  "",
  ...problems.map((problem) => `- ${problem}`),
  "",
  "| Host | Expected for | First seen | Address |",
  "|---|---|---|---|",
  ...hosts.map(
    (host) =>
      `| ${host.host} | ${cell(host.reason ?? "**not on the list**")} | ${cell(during(host))} | ${host.destinations.slice(0, 4).join(", ") || "looked up only"} |`,
  ),
  "",
  ...(lookedUpOnly.length > 0
    ? [
        `Looked up, then contacted by nobody, so the recording cannot say by which app: ${lookedUpOnly.join(", ")}.`,
        "",
      ]
    : []),
  "What ran:",
  ...steps.map(
    (step) =>
      `- ${step.ok ? "done" : "NOT done"}: ${step.name}${step.detail ? ` (${step.detail})` : ""}`,
  ),
  "",
  "<details><summary>Hosts that Android and other apps on the emulator contacted, not judged</summary>",
  "",
  "What Google's services send on the app's behalf is among these, under their name.",
  "",
  "| Host | Sent by |",
  "|---|---|",
  ...others.map(({ host, senders }) => `| ${host} | ${cell(senders.join(", "))} |`),
  "",
  "</details>",
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  NodeFS.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (verdict === "unexpected")
  for (const host of hosts.filter((entry) => entry.reason === undefined))
    console.log(
      `::error title=Unexpected host::The Android app contacted ${host.host} (${during(host)}). Find out what sends it. Remove it if it reports usage, crashes, traces or an id; otherwise add it to PHONE_ALLOWLIST in scripts/fork-egress/allowlist.ts with its reason.`,
    );
if (lookedUpOnly.length > 0)
  console.log(
    `::warning title=Looked up by an unknown app::${lookedUpOnly.join(", ")}. Nobody contacted it, so this did not count.`,
  );
if (verdict === "not-checked")
  console.log(`::warning title=Android network not checked::${problems.join(" ")}`);
process.exit(verdict === "unexpected" ? 1 : 0);
