# deckmon on Windows (dual boot)

The dashboard runs as a tiny Go server on the Windows side and is reached from
the phone over USB using `adb reverse` - no Wi-Fi, no firewall rules.

## 1. Copy three files to Windows

Copy these into one folder, e.g. `C:\deckmon\`:

| From (repo)             | To                       |
| ----------------------- | ------------------------ |
| `bin/deckmon.exe`       | `C:\deckmon\deckmon.exe` |
| `scripts/start-deckmon.bat` | `C:\deckmon\start-deckmon.bat` |
| `config.windows.json`   | `C:\deckmon\config.windows.json` |

`config.windows.json` is optional: without it the launcher falls back to
`config.json` (Linux commands will not work there). The launcher also works
straight from the repo layout (`scripts\start-deckmon.bat` with `..\bin\deckmon.exe`
and `config.windows.json` at the repo root).

## 2. Get adb

Install Android **platform-tools** (part of Android SDK, or the standalone
platform-tools zip). The launcher looks for `adb.exe` on `PATH`, then at
`%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`.

Enable **USB debugging** on the phone and plug it in. The first time, accept
the "Allow USB debugging?" prompt - **this authorization is required once per
PC**. Verify with:

```bat
adb devices
```

It must list the phone as `device` (not `unauthorized`).

## 3. Run

Double-click `start-deckmon.bat`. It:

1. runs `adb reverse tcp:8080 tcp:8080`,
2. starts `deckmon.exe` minimized with `DECKMON_CONFIG` pointing at
   `config.windows.json` (or `config.json`).

On the phone open **http://localhost:8080**. The URL never changes between
Linux and Windows: everything is tunnelled over USB to `127.0.0.1:8080`.

`adb reverse` is cleared when the cable is unplugged, the phone reboots/reconnects,
or adb restarts - just run the `.bat` again (or re-run the `adb reverse` line).

## 4. Optional: start at logon (Task Scheduler)

1. Task Scheduler -> **Create Task** (not "Basic Task").
2. General: name `deckmon`, check **Run only when user is logged on**.
3. Triggers: **New** -> Begin the task **At log on**.
4. Actions: **New** -> Start a program ->
   Program: `C:\deckmon\start-deckmon.bat`
   Start in: `C:\deckmon`
5. Conditions: uncheck "Start the task only if the computer is on AC power" if
   this is a laptop/Deck.

The phone must still be plugged in and authorized; the task only saves the
double-click.

## Buttons / config notes

* `LOCK` - `rundll32.exe user32.dll,LockWorkStation`
* `SHOT` - `explorer.exe ms-screenclip:` (Win+Shift+S snipping overlay)
* `TERM` - `wt.exe` (Windows Terminal). If it is not installed, change `cmd`
  to `powershell.exe`.
* `FILES` - `cmd.exe /c start "" "%USERPROFILE%"` (cmd expands the env var;
  `exec.Command` itself does not).
* `MUTE` - PowerShell `SendKeys([char]173)`. This is a best-effort toggle and
  can be flaky: it depends on which window has focus, so it may occasionally
  miss. There is no dependency-free reliable mute API exposed to a console app.
* `DESK` - PowerShell `Shell.Application.ToggleDesktop()` (show desktop).
* Mounts: only `C:\` is listed. Add more entries to `mounts` as needed.

## What Windows cannot report

* **GPU temperature / fan / power / clocks**: WMI and the perf counters expose
  none of these without vendor SDKs. GPU **usage** is the sum of 3D-engine
  counters and is approximate (a busy compute job may show low usage); VRAM is
  read from the driver registry key.
* **CPU temperature**: read from the ACPI thermal zone
  (`MSAcpi_ThermalZoneTemperature`) when the firmware exposes it. Many desktops
  and some laptops report nothing (shown as `0`) or a motherboard value, not a
  per-core diode.
* **Media**: no `playerctl`, so the media card shows NO PLAYER on Windows.
* **Load average**: not applicable, always `0`.
* Per-adapter link speed / Wi-Fi signal are reported as `0`.
* "Swap" is the Windows page file.

No admin rights are required: the collector runs PowerShell with
`-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand`.
