import { useAuth, useClerk } from "@clerk/react";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";

const LOGIN_SERVICE = "clerk.example.test";
const publishableKey = `pk_live_${btoa(`${LOGIN_SERVICE}$`)}`;

const client = {
  response: { object: "client", id: "client_1", sessions: [], sign_in: null, sign_up: null },
};
const environment = {
  auth_config: { object: "auth_config", id: "1", single_session_mode: true },
  display_config: { object: "display_config", id: "1", instance_environment_type: "production" },
  user_settings: { attributes: {}, social: {}, sign_in: {}, sign_up: {} },
  organization_settings: {},
};

/** Everything the page asked the login service for: script and preload tags, and API calls. */
function watchLoginService() {
  const asked: string[] = [];
  const note = (url: string) => void (url.includes(LOGIN_SERVICE) && asked.push(url));
  const observer = new MutationObserver((records) => {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node instanceof HTMLScriptElement) note(node.src);
      if (node instanceof HTMLLinkElement) note(node.href);
    }
  });
  observer.observe(document, { childList: true, subtree: true });
  const realFetch = window.fetch;
  window.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes(LOGIN_SERVICE)) return realFetch(input, init);
    note(url);
    return Response.json(url.includes("/v1/environment") ? environment : client);
  };
  onTestFinished(() => {
    observer.disconnect();
    window.fetch = realFetch;
  });
  return asked;
}

it("a signed-out start leaves T3 Connect's login service alone until someone signs in", async () => {
  const asked = watchLoginService();
  Object.assign(window, {
    __clerk_internal_electron: {
      tokenCache: {
        getToken: async () => null,
        saveToken: async () => undefined,
        clearToken: async () => undefined,
      },
    },
  });
  const openModal = vi.fn();
  // Stands in for Clerk's screens, which come from the login service.
  class ClerkUI {
    ensureMounted = async () => ({ openModal, updateProps: () => undefined });
  }

  let clerk: ReturnType<typeof useClerk> | undefined;
  function App() {
    clerk = useClerk();
    const { isLoaded, isSignedIn } = useAuth();
    return <p>{isLoaded ? (isSignedIn ? "signed in" : "signed out") : "loading"}</p>;
  }
  const { default: Shell } = await import("./ElectronManagedAuthShell");
  const screen = await render(
    <Shell publishableKey={publishableKey}>
      <App />
    </Shell>,
  );
  await expect.element(screen.getByText("signed out")).toBeVisible();
  // Clerk has been handed over by now, and without the hold its script tags are in the page.
  await vi.waitFor(() => expect(window).toHaveProperty("Clerk"));
  expect(asked).toEqual([]);
  expect(clerk?.loaded).toBe(false);

  // Signing in still works: Clerk loads, and then opens the sign-in that was asked for.
  act(() => clerk?.openSignIn());
  await vi.waitFor(() => expect(asked.some((url) => url.includes("/@clerk/ui@"))).toBe(true));
  Object.assign(window, { __internal_ClerkUICtor: ClerkUI });
  await vi.waitFor(() => expect(openModal).toHaveBeenCalledWith("signIn", expect.anything()), {
    timeout: 10_000,
  });
  expect(asked.some((url) => url.includes("/v1/client"))).toBe(true);
  await expect.element(screen.getByText("signed out")).toBeVisible();
});
