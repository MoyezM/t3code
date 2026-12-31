// M3 Code: checks the finished iPhone file before it is published, and writes its AltStore source.
// Usage: node check-phone-ipa.cjs <file.ipa> <build number> [source.json]
const { execFileSync } = require("node:child_process");
const { statSync, writeFileSync } = require("node:fs");

const { EXPO_CLIENT_ID } = require("./check-phone-apk.cjs");

const BUNDLE_ID = "com.moyezm.m3code.sideload";
const NAME = "M3 Code Preview";
const FILES = "https://github.com/MoyezM/t3code/releases/download/m3code-iphone";
const LC_CODE_SIGNATURE = 0x1d;
const LC_BUILD_VERSION = 0x32;
const PLATFORM_IOS = 2;

/** What a 64-bit Mach-O file says it runs on, and whether it carries a signature. */
function readMachO(file) {
  if (file.length < 32 || file.readUInt32LE(0) !== 0xfeedfacf) return null;
  const found = { arm64: file.readUInt32LE(4) === 0x0100000c, platform: null, signed: false };
  let offset = 32;
  for (let i = file.readUInt32LE(16); i > 0; i -= 1) {
    const command = file.readUInt32LE(offset);
    if (command === LC_BUILD_VERSION) found.platform = file.readUInt32LE(offset + 8);
    if (command === LC_CODE_SIGNATURE) found.signed = true;
    offset += file.readUInt32LE(offset + 4);
  }
  return found;
}

function problems({ files, info, updates, config, binary }, build) {
  const found = [];
  const expect = (ok, problem) => {
    if (!ok) found.push(problem);
  };
  expect(info.CFBundleIdentifier === BUNDLE_ID, `the bundle id is ${info.CFBundleIdentifier}`);
  expect(info.CFBundleDisplayName === NAME, `the name is ${info.CFBundleDisplayName}`);
  expect(info.CFBundleVersion === String(build), `the build number is ${info.CFBundleVersion}`);
  expect(binary?.arm64 && binary.platform === PLATFORM_IOS, "the app is not built for an iPhone");
  // Entitlements live in the signature, so an unsigned app asks a free account for none.
  expect(binary?.signed === false, "the app is signed");
  expect(!files.some((file) => file.endsWith("embedded.mobileprovision")), "it has a profile");
  // Each extension uses up one of a free account's 10 app ids a week.
  expect(!files.some((file) => /\.appex\//.test(file)), "it has an app extension");
  expect(
    files.some((file) => /^Payload\/[^/]+\.app\/main\.jsbundle$/.test(file)),
    "the JavaScript is missing, so it would look for a development server",
  );
  expect(updates.EXUpdatesEnabled === false, "it fetches updates from Expo");
  expect(
    updates.EXUpdatesRequestHeaders?.["EAS-Client-ID"] === EXPO_CLIENT_ID,
    "update checks do not replace Expo's per-phone id (updates.requestHeaders)",
  );
  expect(config.extra?.iosPersonalTeamBuild === true, "it is not the free-account variant");
  const traces = config.extra?.observability;
  // Expo writes an empty setting as {}. The app only reads text (cloud/publicConfig.ts).
  expect(
    traces && Object.values(traces).every((value) => typeof value !== "string"),
    "it can send traces",
  );
  return found;
}

/** https://faq.altstore.io/developers/make-a-source */
function altStoreSource({ info, size, date }) {
  // AltStore refuses an app whose file asks for a permission that its source does not list.
  const privacy = Object.fromEntries(
    Object.entries(info).filter(([key]) => /^NS.*UsageDescription$/.test(key)),
  );
  return {
    name: "M3 Code",
    subtitle: "Test builds of M3 Code for iPhone",
    website: "https://github.com/MoyezM/t3code",
    apps: [
      {
        name: NAME,
        bundleIdentifier: BUNDLE_ID,
        developerName: "M3 Code",
        subtitle: "Run your coding agents from your phone",
        localizedDescription:
          "A test build of M3 Code, an unofficial fork of T3 Code that is not affiliated with T3 Tools, Inc. It connects to M3 Code on your computer. Push notifications, widgets and sharing into the app are not included.",
        iconURL:
          "https://raw.githubusercontent.com/MoyezM/t3code/main/assets/nightly/nightly-ios-1024.png",
        category: "developer",
        versions: [
          {
            version: info.CFBundleShortVersionString,
            buildVersion: info.CFBundleVersion,
            date,
            downloadURL: `${FILES}/M3-Code-iPhone-${info.CFBundleVersion}.ipa`,
            size,
            minOSVersion: info.MinimumOSVersion,
          },
        ],
        appPermissions: { entitlements: [], privacy },
      },
    ],
    news: [],
  };
}

module.exports = { EXPO_CLIENT_ID, altStoreSource, problems, readMachO };

if (require.main === module) {
  const [ipa, build, source] = process.argv.slice(2);
  const options = { maxBuffer: 1024 * 1024 * 1024 };
  const files = execFileSync("unzip", ["-Z1", ipa], options).toString().split("\n");
  const app = /^Payload\/[^/]+\.app\//.exec(files.find((file) => /\.app\//.test(file)) ?? "")?.[0];
  if (!app) throw new Error(`No app in ${ipa}.`);
  const read = (name) => execFileSync("unzip", ["-p", ipa, app + name], options);
  const plist = (name) =>
    JSON.parse(
      execFileSync(
        "python3",
        [
          "-c",
          "import json,plistlib,sys; print(json.dumps(plistlib.loads(sys.stdin.buffer.read()), default=str))",
        ],
        { ...options, input: read(name) },
      ).toString(),
    );
  const info = plist("Info.plist");
  const found = problems(
    {
      files,
      info,
      updates: plist("Expo.plist"),
      config: JSON.parse(read("EXConstants.bundle/app.config").toString()),
      binary: readMachO(read(info.CFBundleExecutable)),
    },
    build,
  );
  for (const problem of found) console.log(`::error title=iPhone file::${problem}`);
  if (found.length > 0) process.exit(1);
  const { size } = statSync(ipa);
  console.log(
    `${NAME} ${info.CFBundleShortVersionString} (${info.CFBundleVersion}), ${size} bytes: arm64 iPhone app, unsigned, no extensions, no Expo updates.`,
  );
  if (source) {
    const date = new Date().toISOString();
    writeFileSync(source, `${JSON.stringify(altStoreSource({ info, size, date }), null, 2)}\n`);
  }
}
