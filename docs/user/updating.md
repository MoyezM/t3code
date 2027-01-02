# Updating M3 Code

On web or desktop hover over **Update** in the sidebar to preview affected apps, servers and providers. Check active threads before confirming. Choose **Later** to postpone desktop restart.

## Update the desktop app

- **Windows and Linux (AppImage)**: The app looks for a new release shortly after it starts and then every hour. Click the update button in the sidebar to download it, and click it again to install. The app closes, installs the update and reopens. A computer that is always on and not on a metered network downloads the update by itself, so only the second click is left. Builds older than 0.1.1021 cannot update themselves: install the [latest release](https://github.com/MoyezM/t3code/releases/latest) once by hand.
- **macOS**: The builds are not signed, so the app cannot install updates. When a new version is out, the button in the sidebar, **Settings → About** and **Check for Updates…** in the app menu say so and download the right dmg for your Mac. Quit M3 Code and drag the new app into Applications. macOS blocks the new app the first time too: [Install](./install.md#desktop-app) has the steps.

If your Mac app never shows a new version, it is from before this notice was added. Download the dmg from the [latest release](https://github.com/MoyezM/t3code/releases/latest) once. If the new app does not show the notice either, that release carried over an older dmg: the release notes say so. Try again with a later release.

The `t3` command from the desktop app updates with it.

## Update servers and agents

Use **Settings → Environments** for a single server or **Settings → Providers → Update** for one agent. Running chats keep their CLI until the session ends. On mobile use **Update all** in either section.

The Android test build says **Update available** on the thread list and in **Settings → About** when a newer one is out. Tap **Update** to download the [APK](https://github.com/MoyezM/t3code/releases/download/m3code-android/M3-Code-Android.apk), then open it to install it over the old one. The app checks GitHub about once an hour while you use it and sends nothing about you or your phone. Builds published before this was added cannot check: download the APK once by hand.

The iPhone test build does not say when a newer one is out. AltStore Classic shows new builds if you added the [M3 Code source](./install.md#iphone-without-a-paid-apple-membership). Otherwise download the file again and install it over the old one with the same Apple ID.

## Switch between Stable and Nightly

M3 Code publishes only Stable releases. The Nightly track belongs to T3 Code, so stay on Stable. The rest of this section is for builds you make yourself.

In the desktop app, change **Settings → About → Update track** to switch connected machines together.

- Moving a background service to an older Stable release requires running `t3 update --channel stable --allow-downgrade` on that host.
- A switch is blocked if the machine's database has schema changes the target track doesn't support yet. macOS desktop apps must switch on that Mac.

## Continue threads after restarts

**Settings → Maintenance → Continue threads after restarts** is enabled by default. After an update, crash, or reboot (once M3 Code starts again), supported active threads automatically resume—and threads waiting on subagents or monitors are woken and notified that background work stopped.

- Threads waiting for your approval/answer/secret—or archived, snoozed, or settled—are not auto-resumed. A settled captain is, because it keeps working.
- After 3 consecutive crash recoveries of an unfinished turn, the thread waits for your next message.

## Update a connected server manually

| Situation                 | Action                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------- |
| Desktop server            | Click **Update server** in **Settings → Environments**. The app relaunches by itself.   |
| Background service        | Click **Update server** in **Settings → Environments**, or run `t3 update` on the host. |
| `t3` installed on its own | Run `t3 update` on the host, then stop `t3 serve` and start it again.                   |
| `t3` from the desktop app | Update the desktop app on the host, then stop `t3 serve` and start it again.            |
| Built from source         | Pull the newest `main`, build again and restart the server.                             |

Each server checks npm/Homebrew/pnpm using its own local registry and proxy settings.

## Troubleshooting

> `t3` 0.1.1052 and older cannot download updates, so `t3 update` and **Update server** stop with a message and change nothing. Update the desktop app that brought it, or run the [install command](./install.md#command-line) once.

For a version mismatch, update the side named in the notice. Reload the web app. Check that only one server owns the T3 home. If desktop reports incompatible migrations, use the last build that wrote the database or a compatible update.

### Update refused: old service launcher

If the error gives a `t3 service restart` command, run it on the host including any `--base-dir`, wait for reconnect and retry the app update. Otherwise, for an unverified launcher or database timeout directing you to update manually, follow these steps.

**Manual updates make no automatic database backup.** Work from a terminal outside M3 Code. Stopping the service closes integrated terminals.

1. Identify the home with `t3 service status`. Check `T3CODE_HOME` in the systemd unit or macOS LaunchAgent, or `--base-dir` in Windows Task Scheduler. Substitute that path throughout.
2. Disconnect all desktop SSH environments for this home until recovery finishes. Stop the service without uninstalling it. Wait for both launcher and server to exit.
   - If you ran `__service-launcher` in the foreground, press `Ctrl-C` in its terminal.
   - Linux: `systemctl --user stop t3code.service` then check `systemctl --user status t3code.service` for inactive.
   - macOS: `launchctl bootout gui/$(id -u)/com.t3tools.t3code.service` then wait until `launchctl print gui/$(id -u)/com.t3tools.t3code.service` reports no service.
   - Windows: disable then end `t3code-<domain>-<user>` in Task Scheduler. Verify no `t3.exe` for this home remains.
3. Copy the database and any `-wal` and `-shm` files to a **new directory**. Verify all copies before proceeding. Before 0.1.0 use `state.sqlite`. For the default home on Linux or macOS:

   ```sh
   mkdir -m 700 ~/t3-backup && cp ~/.t3/userdata/statev2.sqlite* ~/t3-backup/
   ```

   On Windows use PowerShell:

   ```powershell
   New-Item -ItemType Directory "$HOME\t3-backup" -ErrorAction Stop | Out-Null
   Copy-Item "$HOME\.t3\userdata\statev2.sqlite*" "$HOME\t3-backup\" -ErrorAction Stop
   ```

4. Run the host's update command, typically `t3 update --yes --base-dir ~/.t3`. Use `"$HOME\.t3"` in PowerShell. Keep the correct home and add `--channel nightly` for Nightly. Follow database progress in `userdata/logs/boot-service.log`.
5. Check `t3 service status --base-dir <home>`. If stopped, disabled or missing, run `t3 service install --base-dir <home>` with the updated CLI. Reconnect SSH once running.

## Recover V1 threads

First launch copies `state.sqlite` to `statev2.sqlite`. Later changes don't sync. Messages carry over, live sessions and checkpoints don't. Repeat key constraints on the next turn.

M3 Code does not have a whole-thread export command. Before a major server update, stop the server and back up your `userdata` directory (`~/.t3/userdata` by default, or `<base-dir>/userdata`).

If a migrated transcript is missing, inspect your backup read-only without pointing a server at it:

```sh
sqlite3 -readonly /path/to/recovery-copy/state.sqlite
```

```sql
-- List legacy threads
.headers on
.mode tabs
SELECT thread_id, title, updated_at
FROM projection_threads
ORDER BY updated_at DESC;

-- Print one transcript
SELECT role, text, created_at
FROM projection_thread_messages
WHERE thread_id = '<thread-id>'
  AND role IN ('user', 'assistant')
ORDER BY created_at, message_id;
```
