# Install M3 Code

[Download the desktop app](#desktop-app) or install the [`t3` command](#command-line) on the computer with your code. For local use, choose **Skip for now** at T3 Connect sign-in. On the Welcome page choose **Set up** for one [provider](#providers), install it if needed and sign in. Choose **Start**, open a folder and select [New thread](./thread-sidebar.md#start-a-thread).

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

- **macOS**: Drag the app into Applications and open it once. macOS says that it blocked it; choose **Done**, not **Move to Trash**. Then open **System Settings → Privacy & Security**, scroll down to **Security** and choose **Open Anyway**. macOS asks once more: choose **Open Anyway** again, not the highlighted **Move to Trash**, and enter your password. Or skip all that with one command in Terminal: `xattr -dr com.apple.quarantine "/Applications/M3 Code (Beta).app"`. Each new dmg needs this again.
- **Windows**: On the SmartScreen prompt, choose **More info**, then **Run anyway**.
- **Linux**: Make the file executable and run it (`chmod +x ./M3-Code-Linux-x64.AppImage && ./M3-Code-Linux-x64.AppImage`). Extracted copies cannot update themselves.

Windows and Linux installs update themselves. On macOS, the app says when a new version is out. Download the new dmg and replace the app. Mac apps from before this notice was added need [one manual download](./updating.md#update-the-desktop-app).

### Use M3 Code beside T3 Code

You can install both desktop apps on one computer. They share one set of threads, settings and sign-ins, so:

- **Open one at a time.** If T3 Code is open, M3 Code asks you to quit it first. If M3 Code is open and you start T3 Code, M3 Code asks whether to switch.
- **T3 Code may have to wait for an update.** M3 Code can upgrade the thread database before T3 Code's release has the same upgrade. T3 Code then says that it could not start, until you install a version that has it. Your threads are kept and open in M3 Code meanwhile. If T3 Code's desktop app is installed, M3 Code asks once before it opens its threads.
- **T3 Code's background service keeps its place.** While it runs, M3 Code cannot start its own server. M3 Code offers to open without one, and you can then connect to the service in **Settings → Environments**. It is T3 Code's server, with [T3 Code's telemetry](./telemetry.md). To use M3 Code's server instead, run `t3 service uninstall` first.
- **The `t3` command stays with the app that set it up first**, for as long as that app is installed.

On Windows, M3 Code 0.1.1096 and older and T3 Code replaced each other when installed. Newer versions don't. If one of them went missing that way, install it again. Its threads are still there.

Both apps together were tried on Windows and Linux, not on a Mac.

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

Every release after 0.1.1052 has `t3` for Linux x64 and Windows x64. The one for Apple silicon can come a few minutes after the others, or some hours later when no Mac was free to build it. Some releases have none for Linux arm64 or Apple silicon. Then the command stops and says so. On a Mac, use the desktop app. Otherwise pick a version whose [release](https://github.com/MoyezM/t3code/releases) lists a `t3-` file for your computer, and run this before the install command:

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

Run `t3` to open the web app, `t3 serve` for a headless server or [`t3 up`](./remote-access.md) for remote access. If a server already owns this data directory, use `t3 pair` to connect. See the [CLI reference](./cli.md).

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
- **iPhone**: Install the [test build](#iphone-without-a-paid-apple-membership) with a free Apple ID and a computer.

The app connects to a server on another machine via [remote access](./remote-access.md). If it crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

### iPhone without a paid Apple membership

[M3-Code-iPhone.ipa](https://github.com/MoyezM/t3code/releases/download/m3code-iphone/M3-Code-iPhone.ipa) is not signed. An installer on your Windows PC or Mac signs it with your own Apple ID and puts it on the iPhone. You do not need Xcode or the $99 membership, but you do need iOS 18 or later.

[Sideloadly](https://sideloadly.io) and [AltStore Classic](https://faq.altstore.io) do this. They are made by other people, not by M3 Code, and both ask for an Apple ID and password. You can create a separate free Apple ID for it.

With Sideloadly:

1. Install Sideloadly on your computer and download the file above. On Windows, Sideloadly also needs iTunes and iCloud from apple.com, not from the Microsoft Store.
2. Connect the iPhone with a cable, drop the file into Sideloadly, enter the Apple ID and start.
3. On the iPhone, trust the Apple ID under **Settings → General → VPN & Device Management**. Then turn on **Settings → Privacy & Security → Developer Mode**, which restarts the iPhone.

In AltStore Classic, add this source to install M3 Code and see new builds: `https://github.com/MoyezM/t3code/releases/download/m3code-iphone/M3-Code-iPhone-source.json`

It appears as "M3 Code Preview". Apple limits apps signed with a free Apple ID:

- The app stops opening after 7 days. Sign it again with the same Apple ID before then and your data stays. Sideloadly and AltStore can do this on their own while they can reach the iPhone.
- An iPhone can have 3 such apps at a time.
- Push notifications, Live Activities, widgets and sharing into M3 Code from other apps are missing.

The file is checked before it is published, and the app has been tried in the iOS Simulator. Nobody has confirmed it on a real iPhone yet.

## Providers

In **Settings → Providers**, select the machine running your agents. Choose **Add provider** for another account. If the service can't find a working CLI, set **Command** to its absolute path on that machine.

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

### Provider check timeouts

If a working CLI times out, set `T3CODE_CODEX_PROBE_TIMEOUT_MS=60000` on the server or in [`service.env`](./background-service.md#configure-the-service-environment) and restart. Replace `CODEX` with `CLAUDE`, `CURSOR` (Grok Build), `ANTIGRAVITY`, `KIRO`, `FX`, `PI`, `MUSE`, `OPENCODE`, `COPILOT` or `ACP_REGISTRY`.

## Import projects and conversations

Open **Settings → Projects → Import projects and their threads** on the right environment, or **Settings → About → Welcome page → Open**. Choose **Review all** for Claude Code, Codex and Pi sessions active in the last 30 days. Enable Pi under **Add more agents** first. For your home, Downloads or temp directory, add the folder as a project first.

Repeat for more than 100 conversations or 4 GiB per project. Import skips duplicates and inactive sessions older than 30 days. It also skips sessions over 4 GiB, 100,000 records or 32 MiB of retained history. Imported threads keep the first prompt and recent messages (200 total), omitting attachments and tool activity. For an old T3 database, see [V1 recovery](./updating.md#recover-v1-threads).
