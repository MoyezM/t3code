# Install M3 Code

M3 Code runs coding agents on your computer (or server) and lets you control them from the desktop app, web app, or mobile app. Install M3 Code on the machine where your agents will run first.

## Requirements

You need at least one installed, authenticated coding agent (provider) before starting a thread. You can launch M3 Code first and set up providers from the [Welcome page](./welcome-page.md) or **Settings → Providers**.

## Desktop app

Download the build for your computer. Each link always gives you the newest release:

| Platform              | Download                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| macOS (Apple silicon) | [M3-Code-macOS-arm64.dmg](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-macOS-arm64.dmg)             |
| macOS (Intel)         | [M3-Code-macOS-x64.dmg](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-macOS-x64.dmg)                 |
| Windows (x64)         | [M3-Code-Windows-x64-Setup.exe](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-Windows-x64-Setup.exe) |
| Linux (x64)           | [M3-Code-Linux-x64.AppImage](https://github.com/MoyezM/t3code/releases/latest/download/M3-Code-Linux-x64.AppImage)       |

Package managers such as Homebrew, winget, Scoop, AUR and Nix carry T3 Code, not M3 Code.

The builds are not signed, so your system warns you the first time:

- **macOS**: Right-click the app and choose **Open**, or run `xattr -dr com.apple.quarantine "/Applications/M3 Code.app"`.
- **Windows**: On the SmartScreen prompt, choose **More info**, then **Run anyway**.
- **Linux**: Make the file executable and run it (`chmod +x ./M3-Code-Linux-x64.AppImage && ./M3-Code-Linux-x64.AppImage`). Extracted copies cannot update themselves.

Windows and Linux installs update themselves. On macOS, the app says when a new version is out. Download the new dmg and replace the app. Mac apps from before this notice was added need [one manual download](./updating.md#update-the-desktop-app).

### The `t3` command

The desktop app includes the `t3` command and sets it up on first launch, unless you already have another `t3`. Manage it under **Settings → About → t3 command**. Use **Add to PATH** if needed, then open a new terminal.

- **Open a folder in the running desktop app**: Run `t3 app` (or `t3 app ../my-project`) from a terminal, or drag folders from your file manager onto the desktop sidebar.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). M3 Code manages its own server runtime inside WSL automatically. With **WSL only** on, the `t3` command installs inside that distro, where it uses the same server and data as the app.

## Command line

The desktop app sets up `t3` for you. To install `t3` on its own, such as on a server, run the command for that computer. It goes in `~/.local/bin`:

```bash
# Linux, macOS (Apple silicon)
curl -fsSL https://raw.githubusercontent.com/MoyezM/t3code/main/scripts/install.sh | sh
```

```powershell
# Windows (x64, PowerShell)
irm https://raw.githubusercontent.com/MoyezM/t3code/main/scripts/install.ps1 | iex
```

Every release after 0.1.1052 has `t3` for Linux x64 and Windows x64. Some have none for Linux arm64 or Apple silicon. Then the command stops and says so. On a Mac, use the desktop app. Otherwise pick a version whose [release](https://github.com/MoyezM/t3code/releases) lists a `t3-` file for your computer, and run this before the install command:

```bash
# Linux, macOS
export T3CODE_VERSION=<version>
```

```powershell
# Windows
$env:T3CODE_VERSION = "<version>"
```

If the desktop app already set up a newer `t3` on macOS or Linux, the command keeps it, unless you set `T3CODE_VERSION` or `T3CODE_CHANNEL`.

The `t3` package on npm, `npx t3` and the t3.codes install scripts all install T3 Code instead.

| Task                          | Command                                                                 |
| ----------------------------- | ----------------------------------------------------------------------- |
| Start server and open web app | `t3` (or `t3 ./my-project`)                                             |
| Start server without browser  | `t3 serve`                                                              |
| Set up remote access          | `t3 up` ([Remote access](./remote-access.md))                           |
| Run in the background         | `t3 service install` ([Background service](./background-service.md))    |
| Update                        | `t3 update` ([Update M3 Code](./updating.md))                           |
| Reclaim database space        | `t3 doctor` ([Details](./background-service.md#reclaim-database-space)) |
| Uninstall                     | `t3 uninstall`                                                          |

If `t3` reports a server is already running, connect with `t3 pair` or pass a separate `--base-dir`. Run `t3 --help` for all commands.

### Intel Macs

There is no separate `t3` for Intel Macs. Use the desktop app, or build a server from source with `vp` ([development runbook](https://github.com/MoyezM/t3code/blob/main/docs/operations/00_development.md#first-checkout)):

```bash
git clone https://github.com/MoyezM/t3code
cd t3code && vp i && vp run build:desktop
node apps/server/dist/bin.mjs
```

## Mobile app

M3 Code is not in the App Store or Google Play. The apps there named T3 Code are from T3 Tools, not this project.

- **Android**: Download the [test build (APK)](https://github.com/MoyezM/t3code/releases/download/m3code-android/M3-Code-Android.apk) on your phone and allow the install. It appears as "M3 Code Preview". To update, download it again.
- **iPhone**: There is no build you can install on a phone yet, only one for the iOS Simulator.

The app connects to a server on another machine via [remote access](./remote-access.md). If it crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

## Providers

Open **Settings → Providers**, select the environment, and enable the providers you use. Installation and sign-in always happen on the **environment's machine**. The mobile app lists each account once for all your environments: tap one, then an environment, to turn it on, sign in, or change its settings and environment variables. **Add provider** adds another account or provider to the environments you choose. If Codex, Claude or Antigravity is missing on an environment, you can install it there as you sign in. The same page updates a provider that is behind, or shows the command to run when M3 Code can't update that installation.

| Provider           | Install and authenticate                                                                                                                | Guide                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**          | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**         | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**     | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**    | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**       | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**           | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**             | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**      | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**             | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **GitHub Copilot** | Install the [Copilot CLI](./providers-copilot.md) (`npm install -g @github/copilot`), then sign in from the Welcome page or Settings.   | [GitHub Copilot](./providers-copilot.md)  |
| **ACP Registry**   | Add other agents in **Settings → Providers → Add provider → More agents**.                                                              | [ACP](./providers-acp.md)                 |

- **Command**: If a CLI isn't on the server's `PATH` (common with version managers), set **Command** in the provider's settings.
- **Updates**: Select an outdated provider and click **Update** (supports Homebrew, mise `latest`, npm/pnpm/Yarn/Bun/Volta/Vite+, or the CLI's own updater; update Nix, Chocolatey, or pinned mise installs manually).
- **Multiple instances**: Add extra provider instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

### Provider check timeouts

If a working CLI times out during M3 Code's readiness check, increase its probe deadline (in milliseconds) in the server's environment (or systemd override / `service.env`) and restart:

```bash
T3CODE_CODEX_PROBE_TIMEOUT_MS=60000 T3CODE_CLAUDE_PROBE_TIMEOUT_MS=60000 t3 serve
```

| Provider       | Environment variable                   |
| -------------- | -------------------------------------- |
| Codex          | `T3CODE_CODEX_PROBE_TIMEOUT_MS`        |
| Claude         | `T3CODE_CLAUDE_PROBE_TIMEOUT_MS`       |
| Grok Build     | `T3CODE_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity    | `T3CODE_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro           | `T3CODE_KIRO_PROBE_TIMEOUT_MS`         |
| fx             | `T3CODE_FX_PROBE_TIMEOUT_MS`           |
| Pi             | `T3CODE_PI_PROBE_TIMEOUT_MS`           |
| Muse Code      | `T3CODE_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode       | `T3CODE_OPENCODE_PROBE_TIMEOUT_MS`     |
| GitHub Copilot | `T3CODE_COPILOT_PROBE_TIMEOUT_MS`      |
| ACP Registry   | `T3CODE_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

## Next steps

- [User guide index](./README.md): overview of how M3 Code works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Updating M3 Code](./updating.md): keep apps, servers, and providers up to date.
