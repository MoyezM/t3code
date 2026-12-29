/**
 * Where M3 Code is published. A fork of T3 Code must not send anyone to upstream's downloads: they
 * would replace M3 Code with a different app. Every install, download and update link in the apps
 * comes from here.
 */
export const M3_CODE_REPOSITORY = "MoyezM/t3code";
export const M3_CODE_REPOSITORY_URL = `https://github.com/${M3_CODE_REPOSITORY}`;
/** GitHub redirects this to the newest desktop release. */
export const M3_CODE_DOWNLOAD_URL = `${M3_CODE_REPOSITORY_URL}/releases/latest`;
/** fork-mobile-test-builds.yml replaces this file on each phone build. */
export const M3_CODE_ANDROID_APK_URL = `${M3_CODE_REPOSITORY_URL}/releases/download/m3code-android/M3-Code-Android.apk`;

/** Desktop builds tag their releases with this and the version, not upstream's plain `v`. */
export const M3_CODE_DESKTOP_TAG_PREFIX = "m3code-desktop-v";

/** Why `t3 update`, a background service, or an SSH host finds no archive to download. */
export const M3_CODE_NO_CLI_DOWNLOAD = `M3 Code does not publish the t3 command as its own download. It comes with the desktop app: install or update M3 Code from ${M3_CODE_DOWNLOAD_URL}.`;
