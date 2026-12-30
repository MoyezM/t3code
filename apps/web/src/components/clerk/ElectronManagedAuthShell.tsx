import { passkeys } from "@clerk/electron/passkeys";
import { ClerkProvider, useClerk } from "@clerk/electron/react";
import { clerkUIScriptUrl } from "@clerk/react/internal";
import { type ReactNode, useEffect } from "react";

import { ManagedRelayAuthProvider } from "../../cloud/managedAuth";
import { clerkAppearance } from "./clerkAppearance";
import { forgetSignedOutClient } from "./forgetSignedOutClient";
import { preloadClerkScript } from "./preloadClerkScript";

/** What @clerk/electron's preload script puts on the window; the package does not type it. */
type ClerkBridgeWindow = Window & {
  readonly __clerk_internal_electron?: {
    readonly tokenCache: { readonly clearToken: (key: string) => Promise<void> };
  };
};

function ForgetSignedOutClient() {
  const clerk = useClerk();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- watches Clerk's answers for the provider's lifetime
  useEffect(() => {
    const bridge = (window as ClerkBridgeWindow).__clerk_internal_electron;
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
  preloadClerkScript(clerkUIScriptUrl({ publishableKey }));
  return (
    <ClerkProvider appearance={clerkAppearance} publishableKey={publishableKey} passkeys={passkeys}>
      <ForgetSignedOutClient />
      <ManagedRelayAuthProvider>{children}</ManagedRelayAuthProvider>
    </ClerkProvider>
  );
}
