// M3 Code fork only.
import { isClientFromClerkApi } from "@t3tools/client-runtime/relay";

// Private to @clerk/electron, which saves T3 Connect's client token under this name and sends it
// back on every later start, also when nobody ever signed in.
export const CLIENT_TOKEN_KEY = "__clerk_client_jwt";

interface ClerkClientState {
  readonly client?:
    | { readonly id?: string | undefined; readonly signedInSessions: ReadonlyArray<unknown> }
    | null
    | undefined;
}

/**
 * Drops the saved client token when the login service answers "signed out", so a computer without
 * a T3 Connect sign-in is not recognizable from one start to the next. It acts on the first answer
 * and on a sign-out only: a sign-in in progress needs the token it was just given.
 */
export function forgetSignedOutClient(
  clerk: { readonly addListener: (listener: (state: ClerkClientState) => void) => () => void },
  clearToken: (key: string) => Promise<unknown>,
): () => void {
  let settledSignedOut = false;
  return clerk.addListener(({ client }) => {
    if (!client || !isClientFromClerkApi(client)) return;
    const signedOut = client.signedInSessions.length === 0;
    if (signedOut && !settledSignedOut) void clearToken(CLIENT_TOKEN_KEY).catch(() => undefined);
    settledSignedOut = signedOut;
  });
}
