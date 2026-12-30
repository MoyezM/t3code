# Telemetry

M3 Code sends no telemetry. It does not send usage data, analytics, crash reports, error reports, connection traces or performance traces to M3 Code's maintainers, to the T3 Code team or to anyone else, and no setting turns any of it on.

Only what a feature needs leaves your machine: requests to the AI provider you choose, T3 Connect traffic when you use it, and update checks. **Settings → Sharing & access → Publish agent activity** sends project and thread titles, model names and turn status to the T3 Connect relay for [mobile notifications](./mobile-notifications.md). It is a feature, not telemetry, and you can turn it off on the host.

The phone app's update checks carry the app's platform and version, and no id for the phone. On Android it reads pairing QR codes itself, without Google's scanner, and the usage reports built into Google's on-device dictation library are switched off. Dictation still runs in Google's speech service on your phone, and push notifications go through Google's: both are Google's own software, under your phone's Google settings.

On mobile, startup crashes from the last 7 days stay on the phone under **Settings → Diagnostics**. You can copy a report there and paste it into a bug report yourself; the app never sends it.

Agent feedback reports stay on the computer running M3 Code, whichever mode you pick under **Settings → Maintenance → Agent feedback**. Run `t3 feedback list` there to read them. If you connect M3 Code to a computer that runs T3 Code instead, that computer follows T3 Code's telemetry settings and can send its reports to T3 Code's developers.
