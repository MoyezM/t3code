const assert = require("node:assert/strict");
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
  config: { extra: { iosPersonalTeamBuild: true, observability: { tracesUrl: null } } },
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
  assert.equal(app.versions[0].minOSVersion, "18.0");
});
