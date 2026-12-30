// oxlint-disable effecttsgo/node-builtin-import -- reads an installed package's source
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";

import { describe, expect, it, vi } from "vite-plus/test";

import { forgetSignedOutClient } from "./forgetSignedOutClient";

type Listener = Parameters<Parameters<typeof forgetSignedOutClient>[0]["addListener"]>[0];

function start() {
  let emit: Listener = () => undefined;
  const clearToken = vi.fn(async (_key: string) => undefined);
  forgetSignedOutClient(
    {
      addListener: (listener) => {
        emit = listener;
        return () => undefined;
      },
    },
    clearToken,
  );
  const answer = (sessions: number, id: string | undefined = "client_1") =>
    emit({ client: { id, signedInSessions: Array.from({ length: sessions }) } });
  return { answer, clearToken };
}

describe("forgetSignedOutClient", () => {
  it("drops the token once when nobody is signed in", () => {
    const { answer, clearToken } = start();
    answer(0);
    answer(0);
    expect(clearToken.mock.calls).toEqual([["__clerk_client_jwt"]]);
  });

  it("keeps the token through a sign-in and drops it after the sign-out", () => {
    const { answer, clearToken } = start();
    answer(0);
    answer(0);
    answer(1);
    expect(clearToken).toHaveBeenCalledTimes(1);
    answer(0);
    expect(clearToken).toHaveBeenCalledTimes(2);
  });

  it("keeps the token of a signed-in user, and while the service has not answered", () => {
    const { answer, clearToken } = start();
    answer(0, "");
    answer(1);
    expect(clearToken).not.toHaveBeenCalled();
  });

  it("clears the name @clerk/electron saves the token under", () => {
    const sdk = NodeModule.createRequire(import.meta.url).resolve("@clerk/electron/react");
    expect(NodeFS.readFileSync(sdk, "utf8")).toContain('"__clerk_client_jwt"');
  });
});
