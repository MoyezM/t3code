const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

const { EXPO_CLIENT_ID, altStoreSource, problems, readMachO } = require("./check-phone-ipa.cjs");

/** A Mach-O header with a build version command and, when signed, a signature command. */
function machO({ platform = 2, signed = false } = {}) {
  const commands = [[0x32, 16, platform, 0], ...(signed ? [[0x1d, 16, 0, 0]] : [])].flat();
  const words = [0xfeedfacf, 0x0100000c, 0, 2, signed ? 2 : 1, commands.length * 4, 0, 0];
  const file = Buffer.alloc((words.length + commands.length) * 4);
  [...words, ...commands].forEach((word, index) => file.writeUInt32LE(word, index * 4));
  return file;
}

const info = {
  CFBundleIdentifier: "com.moyezm.m3code.sideload",
  CFBundleDisplayName: "M3 Code Preview",
  CFBundleShortVersionString: "2.6.4",
  CFBundleVersion: "12",
  MinimumOSVersion: "18.0",
  NSCameraUsageDescription: "Scan pairing codes.",
};
const good = {
  files: ["Payload/M3CodePreview.app/main.jsbundle"],
  info,
  updates: {
    EXUpdatesEnabled: false,
    EXUpdatesRequestHeaders: { "EAS-Client-ID": EXPO_CLIENT_ID },
  },
  config: {
    extra: { iosPersonalTeamBuild: true, observability: { tracesUrl: {}, tracesToken: null } },
  },
  binary: readMachO(machO()),
};

test("accepts an unsigned iPhone app", () => {
  assert.deepEqual(problems(good, "12"), []);
});

test("refuses a Simulator app, a signed app and a file that is not an app", () => {
  for (const file of [machO({ platform: 7 }), machO({ signed: true }), Buffer.from("text")]) {
    assert.notDeepEqual(problems({ ...good, binary: readMachO(file) }, "12"), []);
  }
});

test("refuses extensions, missing JavaScript, Expo updates, the full variant and another build", () => {
  const bad = {
    ...good,
    files: ["Payload/M3CodePreview.app/PlugIns/ExpoWidgetsTarget.appex/Info.plist"],
    updates: {},
    config: { extra: { observability: { tracesUrl: "https://api.axiom.co" } } },
  };
  assert.equal(problems(bad, "13").length, 7);
});

test("the AltStore source lists every permission in the file", () => {
  const [app] = altStoreSource({ info, size: 5, date: "2026-12-31T00:00:00.000Z" }).apps;
  assert.deepEqual(app.appPermissions, {
    entitlements: [],
    privacy: { NSCameraUsageDescription: "Scan pairing codes." },
  });
  assert.equal(app.versions[0].buildVersion, "12");
  assert.match(app.versions[0].downloadURL, /\/M3-Code-iPhone-12\.ipa$/);
  assert.equal(app.versions[0].minOSVersion, "18.0");
});

test("reads a whole iPhone file and writes its AltStore source", () => {
  const folder = mkdtempSync(join(tmpdir(), "phone-ipa-"));
  const ipa = join(folder, "app.ipa");
  const source = join(folder, "source.json");
  const input = JSON.stringify({
    ipa,
    info: { ...info, CFBundleExecutable: "M3CodePreview" },
    updates: good.updates,
    config: JSON.stringify(good.config),
    binary: machO().toString("base64"),
  });
  const pack = `
import base64, json, plistlib, sys, zipfile
d = json.load(sys.stdin)
app = "Payload/M3CodePreview.app/"
with zipfile.ZipFile(d["ipa"], "w") as z:
    z.writestr(app + "Info.plist", plistlib.dumps(d["info"], fmt=plistlib.FMT_BINARY))
    z.writestr(app + "Expo.plist", plistlib.dumps(d["updates"]))
    z.writestr(app + "EXConstants.bundle/app.config", d["config"])
    z.writestr(app + "M3CodePreview", base64.b64decode(d["binary"]))
    z.writestr(app + "main.jsbundle", "")
`;
  try {
    execFileSync("python3", ["-c", pack], { input });
    const script = join(__dirname, "check-phone-ipa.cjs");
    const output = execFileSync(process.execPath, [script, ipa, "12", source]).toString();
    assert.match(output, /arm64 iPhone app, unsigned/);
    assert.equal(JSON.parse(readFileSync(source)).apps[0].versions[0].buildVersion, "12");
    assert.throws(() => execFileSync(process.execPath, [script, ipa, "13"], { stdio: "pipe" }));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
