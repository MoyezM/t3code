# Telemetry

M3 Code sends no telemetry. It does not send usage data, analytics, crash reports, error reports, connection traces or performance traces to M3 Code's maintainers, to the T3 Code team or to anyone else, and no setting turns any of it on.

Only what a feature needs leaves your machine: requests to the AI provider you choose, T3 Connect traffic when you use it, and the requests below. T3 Connect is an optional service run by T3 Tools, under [T3 Code's privacy policy](https://t3.codes/privacy-policy). **Settings → Sharing & access → Publish agent activity** sends project and thread titles, model names and turn status to the T3 Connect relay for [mobile notifications](./remote-access.md#mobile-notifications). It is a feature, not telemetry, and you can turn it off on the host.

M3 Code also makes these requests on its own. With the one exception named below, none carries an id for you or your computer, but, like any web request, each shows the other side your IP address:

- GitHub: update checks and downloads, T3 Code's public list of models, and LiteLLM's public price list.
- T3 Connect's login service (`clerk.t3.codes`): only once you open T3 Connect's sign-in, and at each start while you are signed in. The pictures on that page come from Clerk (`img.clerk.com`), the company that runs the service. The token the service hands out is deleted unless you sign in. The exception: if you begin to sign in and do not finish, the next start contacts the service once, sends that token back and deletes it.
- Google, from the desktop app on Windows and Linux: the spell checker's dictionaries, once.
- Google's icon service: the site icon shown beside a web link in a chat, and for a page open in the built-in browser's tabs. The request contains the site's name, such as `example.com`, not the full address, so Google can learn which sites your chats mention. Local and private addresses are left out.
- Hugging Face and GitHub: speech models, when you download one or use voice input.
- Providers you turn on: checks for newer versions of their command-line tools.

In the phone app, **Settings → About → Legal** says that M3 Code sends no telemetry and links to this page. Opening it contacts nobody; the links on it open in your phone's browser. In an app with T3 Connect's sign-in it also links to T3's own documents on `t3.codes`, which apply to T3 Connect. The phone app's update checks carry the app's platform and version, and no id for the phone. On Android it reads pairing QR codes itself, without Google's scanner, and the usage reports built into Google's on-device dictation library are switched off. Dictation still runs in Google's speech service on your phone, and push notifications go through Google's: both are Google's own software, under your phone's Google settings.

On mobile, startup crashes from the last 7 days stay on the phone under **Settings → Diagnostics**. You can copy a report there and paste it into a bug report yourself; the app never sends it.

Agent feedback reports stay on the computer running M3 Code, whichever mode you pick under **Settings → Maintenance → Agent feedback**. Run `t3 feedback list` there to read them. Saving a report deletes copies older than 90 days. If you connect M3 Code to a computer that runs T3 Code instead, that computer follows T3 Code's telemetry settings and can send its reports to T3 Code's developers.
