// M3 Code: fails when an Android build could report usage to Google or send Expo a per-phone id.
// Run on the finished APK, because these come in through libraries, not this repository's code.
const { execFileSync } = require("node:child_process");

const EXPO_CLIENT_ID = "00000000-0000-4000-8000-000000000000";

function problems(files, manifest) {
  const found = [];
  // Android stores manifest text as UTF-16 or UTF-8; dropping NUL bytes reads both.
  const text = manifest.toString("latin1").replaceAll("\0", "");
  if (!text.includes("MainActivity")) found.push("the manifest could not be read");
  for (const name of [
    "datatransport.runtime.backends.TransportBackendDiscovery",
    "datatransport.cct.CctBackendFactory",
    "mlkit.vision",
  ]) {
    if (text.includes(name)) found.push(`the manifest has ${name}`);
  }
  if (!text.includes(EXPO_CLIENT_ID)) {
    found.push("update checks do not replace Expo's per-phone id (updates.requestHeaders)");
  }
  for (const file of files) {
    if (/barhopper|mlkit_barcode|mlkit_text/i.test(file)) found.push(`ML Kit scanner file ${file}`);
  }
  return found;
}

module.exports = { problems, EXPO_CLIENT_ID };

if (require.main === module) {
  const apk = process.argv[2];
  const options = { maxBuffer: 64 * 1024 * 1024 };
  const files = execFileSync("unzip", ["-Z1", apk], options).toString().split("\n");
  const found = problems(files, execFileSync("unzip", ["-p", apk, "AndroidManifest.xml"], options));
  for (const problem of found) console.log(`::error title=Phone APK privacy::${problem}`);
  if (found.length > 0) process.exit(1);
  console.log("No Google usage reporting and no per-phone Expo id in this APK.");
}
