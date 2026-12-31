import { describe, expect, it, vi } from "vite-plus/test";

import { readSavedSignIn } from "./startClerkOnSignIn";

const read = (getToken: (key: string) => Promise<string | null>) =>
  readSavedSignIn({ tokenCache: { getToken, clearToken: async () => undefined } });

describe("readSavedSignIn", () => {
  it("is false only when the saved sign-in was read and is missing", async () => {
    expect(await read(async () => null)).toBe(false);
    expect(await read(async (key) => (key === "__clerk_client_jwt" ? "token" : null))).toBe(true);
    expect(await read(() => Promise.reject(new Error("locked")))).toBe(true);
  });

  it("does not wait for a system that never answers", async () => {
    vi.useFakeTimers();
    try {
      const saved = read(() => new Promise(() => undefined));
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await saved).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
