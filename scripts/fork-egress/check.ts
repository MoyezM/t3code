// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/global-timers, effecttsgo/global-date -- standalone script with no Effect runtime: runs system tools and the packaged app, prints progress
// M3 Code fork only. Runs the packaged Linux app and the `t3` server in a network namespace of
// their own, records every packet that leaves it, and compares the hosts with allowlist.ts.
//
// The namespace's only way out is one virtual cable, and the recorder sits on that cable. So a
// native library or a child process that opens its own socket is seen as well, whatever its
// proxy settings. It covers what drive.ts does and nothing else.
//
// Writes report.json and a summary, and the `verdict` output: clean, unexpected or not-checked.
// Exit code 1 means an unexpected host. Everything that kept the check from running is
// "not-checked" with exit code 0: that never blocks a release, and is never called clean.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeUtil from "node:util";

import { ALLOWLIST } from "./allowlist.ts";
import {
  decide,
  limitToSteps,
  observeHosts,
  parseConnects,
  TSHARK_FIELDS,
  TSHARK_FILTER,
  type Step,
} from "./analyze.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    appimage: { type: "string" },
    "cli-archive": { type: "string" },
    out: { type: "string", default: "egress-check" },
    /** Seconds the open app is left alone at the end. */
    idle: { type: "string", default: "120" },
    /** Also contact this unlisted `host:port` from a child process, to prove the check fails. */
    plant: { type: "string" },
  },
});

const NAMESPACE = "m3egress";
const CABLE = "m3egress0";
const HOST_IP = "10.213.7.1";
const APP_IP = "10.213.7.2";
const APP_IP6 = "fd13:7a11::2";
// A documentation host and a documentation address, neither on the list.
const CONTROL_HOST = "example.com";
const CONTROL_ADDRESS = "192.0.2.1:4443";

const out = NodePath.resolve(values.out);
NodeFS.mkdirSync(out, { recursive: true });
const scratch = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "m3-egress-"));

// What the app receives over TCP says nothing about whom it contacted, and a model download is large
// enough to make the recorder drop packets. So only its own packets and the answers to its lookups are kept.
const CAPTURE_FILTER = `src host ${APP_IP} or src host ${APP_IP6} or port 53`;

const run = (command: string, args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: 1 << 30,
    stdio: ["ignore", "pipe", "inherit"],
  });
const sudo = (...args: string[]) => run("sudo", args);

function upstreamNameserver() {
  // The stub at 127.0.0.53 does not exist inside the namespace, so use the server behind it.
  for (const file of ["/run/systemd/resolve/resolv.conf", "/etc/resolv.conf"]) {
    if (!NodeFS.existsSync(file)) continue;
    const found = NodeFS.readFileSync(file, "utf8")
      .split("\n")
      .map((line) => /^nameserver\s+(\d+\.\d+\.\d+\.\d+)\s*$/.exec(line)?.[1])
      .find((ip) => ip !== undefined && !ip.startsWith("127."));
    if (found) return found;
  }
  throw new Error("Found no nameserver to use inside the namespace.");
}

function openNamespace(nameserver: string) {
  sudo("ip", "netns", "add", NAMESPACE);
  sudo("ip", "link", "add", CABLE, "type", "veth", "peer", "name", "eth0", "netns", NAMESPACE);
  sudo("ip", "addr", "add", `${HOST_IP}/30`, "dev", CABLE);
  sudo("ip", "link", "set", CABLE, "up");
  const inside = (...args: string[]) => sudo("ip", "-n", NAMESPACE, ...args);
  inside("addr", "add", `${APP_IP}/30`, "dev", "eth0");
  inside("link", "set", "lo", "up");
  inside("link", "set", "eth0", "up");
  inside("route", "add", "default", "via", HOST_IP);
  // IPv6 leads onto the cable and no further, so an attempt is recorded even though the runner
  // has no IPv6. The lookup rules still prefer IPv4 for the app's ordinary connections.
  inside("-6", "addr", "add", `${APP_IP6}/64`, "dev", "eth0", "nodad");
  inside("-6", "route", "add", "default", "via", "fd13:7a11::1");
  sudo("ip", "-6", "addr", "add", "fd13:7a11::1/64", "dev", CABLE, "nodad");
  sudo("ip6tables", "-I", "FORWARD", "-i", CABLE, "-j", "REJECT");
  sudo("sysctl", "-qw", "net.ipv4.ip_forward=1", "net.ipv6.conf.all.forwarding=1");
  sudo("iptables", "-I", "FORWARD", "-i", CABLE, "-j", "ACCEPT");
  sudo("iptables", "-I", "FORWARD", "-o", CABLE, "-j", "ACCEPT");
  sudo("iptables", "-t", "nat", "-A", "POSTROUTING", "-s", `${APP_IP}/32`, "-j", "MASQUERADE");
  const resolv = NodePath.join(scratch, "resolv.conf");
  NodeFS.writeFileSync(resolv, `nameserver ${nameserver}\n`);
  sudo("mkdir", "-p", `/etc/netns/${NAMESPACE}`);
  sudo("cp", resolv, `/etc/netns/${NAMESPACE}/resolv.conf`);
}

interface Recording {
  readonly packets: string;
  readonly problems: ReadonlyArray<string>;
}

async function startRecorder(name: string) {
  // dumpcap gives up root's right to write anywhere, so it needs a folder that root owns.
  const directory = sudo("mktemp", "-d", "/tmp/m3-egress-record-XXXXXX").trim();
  const file = NodePath.join(directory, `${name}.pcap`);
  const recorder = NodeChildProcess.spawn(
    "sudo",
    ["dumpcap", "-q", "-i", CABLE, "-B", "256", "-f", CAPTURE_FILTER, "-w", file],
    {
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let running = true;
  const closed = new Promise<void>((resolve) =>
    recorder.once("exit", () => {
      running = false;
      resolve();
    }),
  );
  let log = "";
  recorder.stderr.on("data", (chunk: Buffer) => (log += chunk.toString()));
  const deadline = Date.now() + 15_000;
  while (!/File: /.test(log)) {
    if (!running || Date.now() > deadline)
      throw new Error(`The recorder did not start: ${log.trim()}`);
    await NodeTimersPromises.setTimeout(100);
  }
  /** Ends the recording and reads what it holds. A gap is a problem, and never hides the rest. */
  return async (): Promise<Recording> => {
    const problems: string[] = [];
    if (running) await NodeTimersPromises.setTimeout(1_000);
    if (running) {
      try {
        sudo("pkill", "-INT", "-x", "dumpcap");
      } catch (error) {
        // It may have ended by itself just now. If it is still there, there is no file to trust.
        await NodeTimersPromises.setTimeout(1_000);
        if (running) throw error;
        problems.push(`The recorder stopped early: ${log.trim()}`);
      }
      await closed;
    } else problems.push(`The recorder stopped early: ${log.trim()}`);
    const dropped = /dropped on interface[^:]*: \d+\/(\d+)/.exec(log)?.[1];
    if (dropped !== undefined && Number(dropped) > 0)
      problems.push(`The recorder dropped ${dropped} packets.`);
    sudo("chown", "-R", String(process.getuid?.()), directory);
    const fields = TSHARK_FIELDS.flatMap((field) => ["-e", field]);
    // tshark prints every whole packet of a file that was cut short, then exits with an error.
    const read = NodeChildProcess.spawnSync(
      "tshark",
      ["-n", "-r", file, "-Y", TSHARK_FILTER, "-T", "fields", "-E", "separator=/t", ...fields],
      { encoding: "utf8", maxBuffer: 1 << 30 },
    );
    if (read.status !== 0)
      problems.push(
        `The recording could not be read to its end: ${(read.error?.message ?? read.stderr).trim().slice(-300)}`,
      );
    return { packets: read.stdout ?? "", problems };
  };
}

/** Runs a command inside the namespace as this user, with a plain desktop user's environment. */
function runInside(command: ReadonlyArray<string>, timeoutMs: number) {
  const user = NodeOS.userInfo();
  const env = {
    HOME: NodePath.join(scratch, "home"),
    USER: user.username,
    LOGNAME: user.username,
    SHELL: "/bin/bash",
    LANG: "en_US.UTF-8",
    // The CI machine's own Azure CLI, which the app asks for its status, reports its use.
    AZURE_CORE_COLLECT_TELEMETRY: "no",
    // The display's file socket and cookie work across the namespace.
    ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}),
    ...(process.env.XAUTHORITY ? { XAUTHORITY: process.env.XAUTHORITY } : {}),
    PATH: `${NodePath.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`,
  };
  // Not the runner's own environment: many libraries stay quiet when they see CI=true.
  const args = ["ip", "netns", "exec", NAMESPACE, "sudo", "-u", user.username, "env", "-i"];
  for (const [key, value] of Object.entries(env)) args.push(`${key}=${value}`);
  return new Promise<{ code: number | null; timedOut: boolean }>((resolve, reject) => {
    let timedOut = false;
    const child = NodeChildProcess.spawn("sudo", [...args, ...command], {
      stdio: ["ignore", "inherit", "inherit"],
    });
    const timer = setTimeout(() => {
      timedOut = true;
      console.error("The run took too long; stopping it.");
      try {
        killInside();
      } catch {}
    }, timeoutMs);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut });
    });
  });
}

function killInside() {
  const pids = sudo("ip", "netns", "pids", NAMESPACE).split(/\s+/).filter(Boolean);
  if (pids.length > 0) sudo("kill", "-KILL", ...pids);
}

const nodeConnect = (target: string) => {
  const [host, port] = target.split(":");
  const code = `const s=require("node:net").connect(${port},${JSON.stringify(host)});s.on("error",()=>{});setTimeout(()=>process.exit(),3000)`;
  // An unusable proxy: a recorder that only watched a proxy would miss this.
  return ["env", "HTTPS_PROXY=http://127.0.0.1:9", process.execPath, "-e", code];
};

const recorderProblems: string[] = [];
let packetsMissing = false;
let steps: Step[] = [];
let hosts: ReturnType<typeof observeHosts> = [];
try {
  NodeFS.mkdirSync(NodePath.join(scratch, "home"));
  const nameserver = upstreamNameserver();
  openNamespace(nameserver);
  const observe = (packets: string, connects: ReturnType<typeof parseConnects>) =>
    observeHosts({
      packets,
      connects,
      appAddresses: [APP_IP, APP_IP6],
      nameservers: [nameserver],
      allowlist: [
        ...ALLOWLIST,
        { host: NodeOS.hostname().toLowerCase(), reason: "this computer's own name" },
        // The app looks itself up by name and tries its SSH port, to offer "open over SSH".
        ...Object.values(NodeOS.networkInterfaces())
          .flatMap((entries) => entries ?? [])
          .map(({ address }) => ({
            host: `${address}:22`,
            reason: "this computer's own SSH port",
          })),
      ],
    });

  // Control: two direct sockets the recorder has to see, or its silence means nothing.
  const stopControl = await startRecorder("control");
  await runInside(nodeConnect(`${CONTROL_HOST}:443`), 20_000);
  await runInside(nodeConnect(CONTROL_ADDRESS), 20_000);
  const recordedControl = await stopControl();
  const control = observe(recordedControl.packets, []);
  for (const expected of [CONTROL_HOST, CONTROL_ADDRESS]) {
    if (!control.some((host) => host.host === expected && host.reason === undefined))
      throw new Error(`The control connection to ${expected} was not recorded.`);
  }
  console.log("Control passed: direct connections to unlisted hosts are recorded and refused.");

  const stop = await startRecorder("app");
  const traceDir = NodePath.join(scratch, "trace");
  NodeFS.mkdirSync(traceDir);
  const drive = runInside(
    [
      process.execPath,
      NodePath.join(import.meta.dirname, "drive.ts"),
      ...(values.appimage ? ["--appimage", NodePath.resolve(values.appimage)] : []),
      ...(values["cli-archive"] ? ["--cli-archive", NodePath.resolve(values["cli-archive"])] : []),
      "--trace-dir",
      traceDir,
      "--out",
      out,
      "--idle",
      values.idle,
    ],
    (15 * 60 + Number(values.idle)) * 1000,
  );
  if (values.plant) {
    await NodeTimersPromises.setTimeout(10_000);
    await runInside(nodeConnect(values.plant), 20_000);
  }
  const driverExit = await drive;
  if (driverExit.timedOut) recorderProblems.push("The run of the app took too long.");
  else if (driverExit.code !== 0)
    recorderProblems.push(
      `The run of the app broke off (${driverExit.code === null ? "stopped by a signal" : `exit code ${driverExit.code}`}).`,
    );
  killInside();
  const recording = await stop();
  recorderProblems.push(...recording.problems);
  packetsMissing = recording.problems.length > 0;
  NodeFS.writeFileSync(NodePath.join(out, "packets.tsv"), recording.packets);

  // These two only name processes and steps. A damaged file must not hide a recorded host.
  const readOr = <T>(fallback: T, what: string, read: () => T) => {
    try {
      return read();
    } catch {
      recorderProblems.push(`${what} could not be read.`);
      return fallback;
    }
  };
  const connects = NodeFS.readdirSync(traceDir)
    .filter((name) => name.endsWith(".strace"))
    .flatMap((name) => {
      const file = NodePath.join(traceDir, name);
      const names = readOr<Record<string, string>>({}, `The process names of ${name}`, () =>
        JSON.parse(NodeFS.readFileSync(`${file}.names.json`, "utf8")),
      );
      return parseConnects(NodeFS.readFileSync(file, "utf8"), (pid) => names[pid]);
    });
  hosts = observe(recording.packets, connects);
  const stepsFile = NodePath.join(out, "steps.json");
  if (NodeFS.existsSync(stepsFile))
    steps = readOr<Step[]>([], "The list of steps", () =>
      JSON.parse(NodeFS.readFileSync(stepsFile, "utf8")),
    );
  hosts = limitToSteps(hosts, steps, ALLOWLIST);
} catch (error) {
  recorderProblems.push(error instanceof Error ? error.message : String(error));
}
try {
  killInside();
} catch {}

const { verdict, problems } = decide({ recorderProblems, packetsMissing, steps, hosts });
NodeFS.writeFileSync(
  NodePath.join(out, "report.json"),
  `${JSON.stringify({ verdict, problems, hosts, steps }, null, 2)}\n`,
);

const cell = (text: string) => text.replaceAll("|", "\\|");
// A listed host can still be unexpected: contacted outside the one step that may contact it.
const unexpectedWhy = (host: string) => {
  const during = ALLOWLIST.find((entry) => entry.host === host)?.onlyDuring;
  return during === undefined ? "**not on the list**" : `**allowed only during: ${during}**`;
};
const summary = [
  "## Network check (Linux desktop app and t3 server)",
  "",
  {
    clean: "Clean: every host contacted in this run is on the list.",
    unexpected: "**Unexpected host contacted.** This release is not published.",
    "not-checked": "**Not checked.** This says nothing about what the app contacts.",
  }[verdict],
  "",
  ...problems.map((problem) => `- ${problem}`),
  "",
  "| Host | Expected for | Process | Address |",
  "|---|---|---|---|",
  ...hosts.map(
    (host) =>
      `| ${host.host} | ${cell(host.reason ?? unexpectedWhy(host.host))} | ${cell(host.processes.join(", ") || "unknown")} | ${host.destinations.slice(0, 4).join(", ") || "looked up only"} |`,
  ),
  "",
  "What ran:",
  ...steps.map(
    (step) =>
      `- ${step.ok ? "done" : "NOT done"}: ${step.name}${step.detail ? ` (${step.detail})` : ""}`,
  ),
  "",
].join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  NodeFS.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (process.env.GITHUB_OUTPUT)
  NodeFS.appendFileSync(process.env.GITHUB_OUTPUT, `verdict=${verdict}\n`);

for (const host of verdict === "unexpected"
  ? hosts.filter((entry) => entry.reason === undefined)
  : []) {
  console.log(
    `::error title=Unexpected host::${host.host} contacted by ${host.processes.join(", ") || "an unknown process"}. Find out what sends it. Remove it if it reports usage, crashes, traces or an id; otherwise add it to scripts/fork-egress/allowlist.ts with its reason.`,
  );
}
if (verdict === "not-checked") {
  console.log(`::warning title=Network not checked::${problems.join(" ")}`);
}
process.exitCode = verdict === "unexpected" ? 1 : 0;
