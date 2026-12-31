// M3 Code fork only.
import type { useClerk } from "@clerk/react";
import { clerkUIScriptUrl } from "@clerk/react/internal";

import { CLIENT_TOKEN_KEY } from "./forgetSignedOutClient";
import { preloadClerkScript } from "./preloadClerkScript";

/** What @clerk/electron's preload script puts on the window; the package does not type it. */
interface ClerkBridge {
  readonly tokenCache: {
    readonly getToken: (key: string) => Promise<string | null>;
    readonly clearToken: (key: string) => Promise<void>;
  };
}

interface ClerkGlobals {
  readonly __clerk_internal_electron?: ClerkBridge;
  __internal_ClerkUICtor?: unknown;
}

const clerkGlobals = () => window as unknown as ClerkGlobals;

export const clerkBridge = () => clerkGlobals().__clerk_internal_electron;

// A saved sign-in the system is slow to unlock must not hold up the window.
const SAVED_SIGN_IN_TIMEOUT_MS = 3_000;

/**
 * Whether this computer keeps a T3 Connect sign-in, read without any request. When that cannot
 * be told it counts as one, so nobody is shown as signed out by mistake.
 */
export function readSavedSignIn(bridge = clerkBridge()): Promise<boolean> {
  if (!bridge) return Promise.resolve(true);
  return Promise.race([
    bridge.tokenCache.getToken(CLIENT_TOKEN_KEY).then(Boolean, () => true),
    new Promise<true>((resolve) => setTimeout(() => resolve(true), SAVED_SIGN_IN_TIMEOUT_MS)),
  ]);
}

let clerkIsHeld = false;

/**
 * Keeps T3 Connect's login service from being contacted. Clerk waits for its screens before its
 * first request, and takes them from this name; it now gets a promise that never settles.
 */
export function holdClerk() {
  clerkIsHeld = true;
  clerkGlobals().__internal_ClerkUICtor = new Promise(() => undefined);
}

type ClerkInstance = ReturnType<typeof useClerk>;

/** Loads Clerk after `holdClerk`; settles once it has loaded or failed to. */
export async function startClerk(clerk: ClerkInstance): Promise<void> {
  if (!clerkIsHeld) return;
  clerkIsHeld = false;
  delete clerkGlobals().__internal_ClerkUICtor;
  // Starts the load over with an address of its own, as managedAuth does after an offline start.
  const loader = clerk as ClerkInstance & {
    readonly options: { __internal_clerkUIUrl?: string };
    readonly getEntryChunks: () => Promise<void>;
  };
  const url = clerkUIScriptUrl({ publishableKey: clerk.publishableKey });
  preloadClerkScript(url);
  loader.options.__internal_clerkUIUrl = url;
  await loader.getEntryChunks();
}

/** Every way to sign in goes through `openSignIn`. Until Clerk has loaded, Clerk keeps the call. */
export function startClerkOnSignIn(clerk: ClerkInstance) {
  const { openSignIn } = clerk;
  clerk.openSignIn = (props) => {
    void startClerk(clerk);
    openSignIn(props);
  };
}
