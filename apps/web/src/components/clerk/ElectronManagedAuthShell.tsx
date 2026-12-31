import { passkeys } from "@clerk/electron/passkeys";
import { ClerkProvider, useClerk } from "@clerk/electron/react";
import { clerkUIScriptUrl } from "@clerk/react/internal";
import { type ComponentProps, type ReactNode, use, useEffect } from "react";

import { ManagedRelayAuthProvider } from "../../cloud/managedAuth";
import { clerkAppearance } from "./clerkAppearance";
import { forgetSignedOutClient } from "./forgetSignedOutClient";
import { preloadClerkScript } from "./preloadClerkScript";
import { clerkBridge, holdClerk, readSavedSignIn, startClerkOnSignIn } from "./startClerkOnSignIn";

const savedSignIn = readSavedSignIn().then((saved) => {
  if (!saved) holdClerk();
  return saved;
});

// Clerk's own way to say "signed out" before it has loaded. It says "loading" otherwise.
const SIGNED_OUT = { userId: null, sessionId: null } as unknown as NonNullable<
  ComponentProps<typeof ClerkProvider>["initialState"]
>;

function ForgetSignedOutClient() {
  const clerk = useClerk();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches Clerk's answers for the provider's lifetime
  useEffect(() => {
    startClerkOnSignIn(clerk);
    const bridge = clerkBridge();
    return bridge && forgetSignedOutClient(clerk, bridge.tokenCache.clearToken);
  }, [clerk]);
  return null;
}

/** Load only lazily inside desktop; clerk-js is statically bundled and would otherwise enter every
 * client's startup graph. */
export default function ElectronManagedAuthShell({
  publishableKey,
  children,
}: {
  readonly publishableKey: string;
  readonly children: ReactNode;
}) {
  // M3 Code (fork): T3 Connect's login service hears nothing until someone signs in.
  const signedOut = !use(savedSignIn);
  if (!signedOut) preloadClerkScript(clerkUIScriptUrl({ publishableKey }));
  return (
    <ClerkProvider
      appearance={clerkAppearance}
      publishableKey={publishableKey}
      passkeys={passkeys}
      {...(signedOut ? { initialState: SIGNED_OUT } : {})}
    >
      <ForgetSignedOutClient />
      <ManagedRelayAuthProvider>{children}</ManagedRelayAuthProvider>
    </ClerkProvider>
  );
}
