import { afterEach, expect, it, vi } from "vite-plus/test";

import { fetchApkUpdate, installedApkBuild } from "./apkUpdate";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  [{ apkBuild: 12 }, 12],
  [{ apkBuild: null }, null],
  [{}, null],
  [undefined, null],
])("reads the installed build from %j", (extra, expected) => {
  expect(installedApkBuild(extra)).toBe(expected);
});

it.each([
  ["newer", 13, "13"],
  ["the same", 12, null],
  ["older", 11, null],
])("offers a published build only when it is newer (%s)", async (_case, build, expected) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ build }));
  vi.stubGlobal("fetch", fetch);
  expect(await fetchApkUpdate(12)).toBe(expected);
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "https://github.com/MoyezM/t3code/releases/download/m3code-android/M3-Code-Android.json",
    { credentials: "omit", signal: expect.any(AbortSignal) },
  );
});

it.each([
  ["a missing file", () => new Response("Not Found", { status: 404 })],
  ["a file it cannot read", () => Response.json({ build: "next" })],
])("rejects %s instead of reporting no update", async (_case, respond) => {
  vi.stubGlobal("fetch", async () => respond());
  await expect(fetchApkUpdate(12)).rejects.toThrow();
});

it("gives up on a lookup that never answers", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
  const lookup = expect(fetchApkUpdate(12)).rejects.toThrow("aborted");
  await vi.advanceTimersByTimeAsync(10_000);
  await lookup;
});
