/**
 * Where M3 Code is published. A fork of T3 Code must not send anyone to upstream's downloads: they
 * would replace M3 Code with a different app. Every install, download and update link in the apps
 * comes from here.
 */
export const M3_CODE_REPOSITORY = "MoyezM/t3code";
export const M3_CODE_REPOSITORY_URL = `https://github.com/${M3_CODE_REPOSITORY}`;
/** What M3 Code sends and to whom, in place of T3 Code's privacy policy. */
export const M3_CODE_PRIVACY_URL = `${M3_CODE_REPOSITORY_URL}/blob/main/docs/user/telemetry.md`;
/** T3's own documents. They apply to T3 Connect, which T3 Tools runs, and to nothing else here. */
export const T3_CONNECT_LEGAL_URL = "https://t3.codes/legal";
/** GitHub redirects this to the newest desktop release. */
export const M3_CODE_DOWNLOAD_URL = `${M3_CODE_REPOSITORY_URL}/releases/latest`;
/** Files here keep their names, so each link leads to the newest release that is out. */
export const M3_CODE_LATEST_FILES_URL = `${M3_CODE_DOWNLOAD_URL}/download`;
export const macDownloadUrl = (arch: string) =>
  `${M3_CODE_LATEST_FILES_URL}/M3-Code-macOS-${arch === "arm64" ? "arm64" : "x64"}.dmg`;
/** fork-mobile-test-builds.yml replaces this file on each phone build. */
export const M3_CODE_ANDROID_APK_URL = `${M3_CODE_REPOSITORY_URL}/releases/download/m3code-android/M3-Code-Android.apk`;

/** Releases are tagged with this and the version, not upstream's plain `v`. */
export const M3_CODE_DESKTOP_TAG_PREFIX = "m3code-desktop-v";

/** Follows "<version> cannot be downloaded" when its release has no archive for this machine. */
export const M3_CODE_NO_CLI_DOWNLOAD = `There is no t3 download of that version for this kind of computer. The desktop app includes t3: install or update M3 Code from ${M3_CODE_DOWNLOAD_URL}.`;
