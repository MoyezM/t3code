import * as NodeFS from "node:fs";

import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({ APP_VARIANT: process.env.APP_VARIANT }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each(["preview", "production"])("sends Expo no per-phone id or crash (%s)", async (variant) => {
  expect((await loadConfig(variant)).updates?.requestHeaders).toEqual({
    "EAS-Client-ID": "00000000-0000-4000-8000-000000000000",
    "Expo-Fatal-Error": "",
  });
});

it("keeps Google's usage reports out of the Android app", async () => {
  expect((await loadConfig("production")).plugins).toContain(
    "./plugins/withAndroidNoGoogleReporting.cjs",
  );
  // patches/expo-camera@*.patch reads QR codes with ZXing. Without it ML Kit comes back.
  const gradle = NodeFS.readFileSync(
    new URL("./node_modules/expo-camera/android/build.gradle", import.meta.url),
    "utf8",
  );
  expect(gradle).toContain('implementation "com.google.zxing:core:');
  expect(gradle).not.toMatch(
    /"implementation"|(?:implementation|api) "com\.google\.(?:mlkit|android)/,
  );
});

it.each([
  [undefined, "com.moyezm.m3code"],
  ["production", "com.moyezm.m3code"],
])("keeps the iOS and Android identifiers for APP_VARIANT=%j", async (value, identifier) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  expect(config.android?.package).toBe(identifier);
  // M3 Code fork: app.t3.codes's association files list upstream's app IDs, not the fork's,
  // so only the app's own side of the link is checked here.
  const host = new URL(DEFAULT_HOSTED_APP_URL).host;
  expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);
  expect(config.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host, pathPrefix: "/threads/" },
  ]);
});
