import { describe, expect, it } from "@effect/vitest";

import { extractPairingUrlFromQrPayload, parsePairingUrl } from "./pairing.ts";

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

it("reads the app link that `t3 pair` prints, pasted into the form", () => {
  expect(
    parsePairingUrl(
      "t3code://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dpairing-token",
    ),
  ).toEqual({ host: "https://remote.example.com", code: "pairing-token" });
});
