import { M3_CODE_ANDROID_APK_URL } from "@t3tools/shared/forkLinks";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

// M3 Code: the Android test build is an APK on a fixed GitHub link, in no store. Each build carries
// its number, and fork-mobile-test-builds.yml publishes the newest one's beside the APK.

const APK_BUILD_URL = M3_CODE_ANDROID_APK_URL.replace(/\.apk$/, ".json");
// Android's network client never gives up on a stalled answer, and About waits for this one.
const APK_LOOKUP_TIMEOUT_MS = 10_000;

const decodeInstalled = Schema.decodeUnknownOption(Schema.Struct({ apkBuild: Schema.Int }));
const decodePublished = Schema.decodeUnknownOption(Schema.Struct({ build: Schema.Int }));

/** The running APK's build number, or null for a store, development or simulator build. */
export function installedApkBuild(expoExtra: unknown): number | null {
  return Option.getOrNull(decodeInstalled(expoExtra))?.apkBuild ?? null;
}

/** The published build when it is newer than `installed`, or null. */
export async function fetchApkUpdate(installed: number): Promise<string | null> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), APK_LOOKUP_TIMEOUT_MS);
  try {
    // Without credentials GitHub gets no cookie, so nothing ties one check to the next.
    const response = await fetch(APK_BUILD_URL, { credentials: "omit", signal: deadline.signal });
    if (!response.ok) throw new Error(`APK lookup failed with ${response.status}.`);
    const published = Option.getOrThrow(decodePublished(await response.json())).build;
    return published > installed ? String(published) : null;
  } finally {
    clearTimeout(timer);
  }
}
