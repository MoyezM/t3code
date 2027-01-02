<p align="center">
  <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="M3 Code icon" />
</p>

<h1 align="center">M3 Code</h1>

<p align="center">Run your coding agents from one app, with no telemetry.</p>

<p align="center">
  <a href="https://github.com/MoyezM/t3code/releases/latest"><strong>Download</strong></a> ·
  <a href="./docs/user/install.md">Install guide</a> ·
  <a href="./docs/user/README.md">Docs</a>
</p>

> [!IMPORTANT]
> M3 Code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with, endorsed by or supported by T3 Tools, Inc.

M3 Code drives the coding agents already set up on your computer: Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, GitHub Copilot, and any [ACP](./docs/user/providers-acp.md) agent. You sign in with your own subscriptions or API keys.

## How it differs from T3 Code

- **No telemetry.** M3 Code sends no usage data, crash reports or traces. [Telemetry](./docs/user/telemetry.md) has the details.
- **Its own name, icon and builds.** Downloads and update links lead here, never to T3 Code's app.
- **Otherwise the same.** Changes from T3 Code are merged in regularly.

M3 Code uses T3 Code's data folder (`~/.t3`). You can install both apps, and they show the same threads, but only one can be open at a time. M3 Code can also upgrade the shared data to a version T3 Code cannot open until it is updated. [Use M3 Code beside T3 Code](./docs/user/install.md#use-m3-code-beside-t3-code) has the details.

## Install

| Platform              | Download                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| macOS (Apple silicon) | [M3-Code-macOS-arm64.dmg](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-macOS-arm64.dmg)             |
| macOS (Intel)         | [M3-Code-macOS-x64.dmg](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-macOS-x64.dmg)                 |
| Windows (x64)         | [M3-Code-Windows-x64-Setup.exe](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-Windows-x64-Setup.exe) |
| Linux (x64)           | [M3-Code-Linux-x64.AppImage](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-Linux-x64.AppImage)       |

The builds are not signed, so your system warns you the first time:

- **macOS**: Drag the app into Applications and open it once. macOS says that it blocked it; choose **Done**, not **Move to Trash**. Then open **System Settings → Privacy & Security**, scroll down to **Security** and choose **Open Anyway**. macOS asks once more: choose **Open Anyway** again, not the highlighted **Move to Trash**, and enter your password. Or skip all that with one command in Terminal: `xattr -dr com.apple.quarantine "/Applications/M3 Code (Beta).app"`. Each new dmg needs this again.
- **Windows**: On the SmartScreen prompt, choose **More info**, then **Run anyway**.
- **Linux**: Make the file executable first: `chmod +x M3-Code-Linux-x64.AppImage`.

Windows and Linux installs update themselves. On macOS, the app says when a new version is out. Download the new dmg and replace the app. Mac apps from before this notice was added need [one manual download](./docs/user/updating.md#update-the-desktop-app).

### The `t3` command

The desktop app includes the `t3` command and sets it up on first launch. On a computer without the desktop app, such as a server, install it on its own:

```bash
curl -fsSL https://raw.githubusercontent.com/MoyezM/t3code/main/scripts/install.sh | sh
```

`npx t3`, the `t3` npm package and T3 Code's install scripts give you T3 Code instead. [Command line](./docs/user/install.md#command-line) has Windows and the details.

### Phone

M3 Code is not in the App Store or Google Play.

- **Android**: [Download the test build (APK)](https://github.com/MoyezM/t3code/releases/download/m3code-android/M3-Code-Android.apk). It does not update itself.
- **iPhone**: [Download the test build](https://github.com/MoyezM/t3code/releases/download/m3code-iphone/M3-Code-iPhone.ipa) and [install it from a computer with a free Apple ID](./docs/user/install.md#iphone-without-a-paid-apple-membership). It has to be signed again every 7 days and has no push notifications or widgets.

### Sign in to an agent

M3 Code needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`. [Provider setup](./docs/user/install.md#providers) covers each agent.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [FAQ](./docs/user/faq.md)

[All user guides](./docs/user/README.md#documentation-index) has the full list, and the [development runbook](./docs/operations/00_development.md#first-checkout) covers building from source.

## License and attribution

M3 Code is built on [T3 Code](https://github.com/pingdotgg/t3code) by T3 Tools, Inc. and its contributors. The source code is under the [MIT License](./LICENSE).

T3 Code's name, logos and icons belong to T3 Tools, Inc. [TRADEMARK.md](./TRADEMARK.md) is their trademark policy.
