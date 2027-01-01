// M3 Code fork only. Every outside host the release check may see, with what the app wants there.
// Add one only after finding the code that contacts it. Anything that reports usage, crashes,
// traces or a lasting id is removed from the app instead.
import type { AllowedHost } from "./analyze.ts";

/** The step of drive.ts that begins to sign in to T3 Connect. */
export const SIGN_IN_STEP = "open T3 Connect's sign-in";

export const ALLOWLIST: ReadonlyArray<AllowedHost> = [
  { host: "github.com", reason: "update check, and the dictation cleanup model" },
  { host: "release-assets.githubusercontent.com", reason: "files of GitHub releases" },
  {
    host: "raw.githubusercontent.com",
    reason: "T3 Code's public model list and LiteLLM's public price list",
  },
  { host: "api.github.com", reason: "the price list again, when raw.githubusercontent.com fails" },
  {
    host: "clerk.t3.codes",
    reason: "T3 Connect's sign-in page, only once someone opens it (startClerkOnSignIn.ts)",
    onlyDuring: SIGN_IN_STEP,
  },
  {
    host: "img.clerk.com",
    reason: "the pictures on that sign-in page, from Clerk, the company that runs it",
    onlyDuring: SIGN_IN_STEP,
  },
  { host: "redirector.gvt1.com", reason: "Chromium's spell-check dictionaries, from Google" },
  { host: "*.gvt1.com", reason: "Google's download servers for those dictionaries" },
  { host: "t2.gstatic.com", reason: "Google's icon service, for the icon beside a web link" },
  { host: "huggingface.co", reason: "the speech model this check downloads" },
  { host: "*.hf.co", reason: "Hugging Face's download servers for that model" },
  { host: "api.cursor.com", reason: "Cursor, which this check turns on with a made-up key" },
  { host: "api2.cursor.sh", reason: "Cursor's chat service, with the same made-up key" },
  {
    host: "azcliprod.blob.core.windows.net",
    reason: "the CI machine's own Azure CLI looks for its updates when the app asks for its status",
  },
];

/** The same for the Android app (phone.ts). */
export const PHONE_ALLOWLIST: ReadonlyArray<AllowedHost> = [
  { host: "10.0.2.2:3773", reason: "the t3 server this check pairs the app with" },
  { host: "u.expo.dev", reason: "Expo's update check, with a fixed id in place of the phone's" },
  {
    host: "t3.codes",
    reason: "T3's legal documents, shown by Settings > About > Legal",
    onlyDuring: "open settings/legal",
  },
  { host: "github.com", reason: "the check for a newer APK" },
  { host: "release-assets.githubusercontent.com", reason: "files of GitHub releases" },
  { host: "t2.gstatic.com", reason: "Google's icon service, for the icon beside a web link" },
];
