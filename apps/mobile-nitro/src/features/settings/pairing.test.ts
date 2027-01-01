import { describe, expect, it } from "@effect/vitest";

import { extractPairingUrlFromQrPayload } from "./pairing.ts";

describe("extractPairingUrlFromQrPayload", () => {
  it.each([
    "t3code",
    "t3code-dev",
    "t3code-preview",
    "m3code",
    "m3code-dev",
    "m3code-preview",
    "t3nitro",
    "t3nitro-dev",
  ])("unwraps %s:// deep links that carry an encoded pairing url", (scheme) => {
    expect(
      extractPairingUrlFromQrPayload(
        `${scheme}://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dpairing-token`,
      ),
    ).toBe("https://remote.example.com/pair#token=pairing-token");
  });
});
