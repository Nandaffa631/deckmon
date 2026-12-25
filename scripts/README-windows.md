# DeckMon on Windows

The server runs on Windows and the phone reaches it over USB with
`adb reverse`. No Wi-Fi and no firewall rule are needed, and no admin rights.

## Files

Put these in one folder, for example `C:\deckmon`:

| File | Taken from |
|------|------------|
| `deckmon.exe` | `bin/deckmon.exe` |
| `config.windows.json` | repository root |
| `start-deckmon.bat` | `scripts/` |
| `deckmon-launcher.vbs` | `scripts/` |
| `deckmon-watchdog.ps1` | `scripts/` |
| `adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll` | Android platform-tools |

Build `deckmon.exe` on Linux with `./scripts/build-web.sh` and then
`./scripts/build-windows.sh`.

`start-deckmon.bat` also finds `adb.exe` on `PATH` or in
`%LOCALAPPDATA%\Android\Sdk\platform-tools`, but the watchdog only uses the one
in its own folder.

## Phone

Turn on USB debugging, connect the phone and accept the prompt. The prompt
appears once per PC unless you copy an authorized adb key.

```bat
adb devices
```

The phone must be listed as `device`, not `unauthorized`.

The scripts look for a phone of model CPH1933. For another phone, set
`DECKMON_ADB_SERIAL` to its serial, for example with
`setx DECKMON_ADB_SERIAL <serial>`, then log out and in.

## Run

`start-deckmon.bat` sets up once: it creates the tunnel, starts
`deckmon.exe`, corrects the phone clock if it is more than two minutes off,
reloads WallPanel and then starts the watchdog.

`deckmon-launcher.vbs` starts the watchdog hidden. The watchdog runs the `.bat`
once and then checks every ten seconds. It restarts `deckmon.exe` if it stops
and recreates the tunnel after the phone is rebooted or replugged.

Logs are written to `deckmon-start.log` and `deckmon-watchdog.log`.

## Start at login

Copy `SETUP-AUTOSTART.bat` and `setup-autostart.ps1` from `windows-kit/` into
the same folder and double-click the `.bat`. It puts a shortcut to
`deckmon-launcher.vbs` in the Startup folder. If `adbkey` and `adbkey.pub` are
in the folder, it also copies them to `%USERPROFILE%\.android`, replacing the
key there.

## Buttons

These are the commands in `config.windows.json`:

| Button | Command |
|--------|---------|
| Lock | `rundll32.exe user32.dll,LockWorkStation` |
| Screenshot | `explorer.exe ms-screenclip:` |
| Terminal | `wt.exe`. Without Windows Terminal, change `cmd` to `powershell.exe`. |
| Files | `cmd.exe /c start "" %USERPROFILE%` |
| Mute | PowerShell sending the mute key. It depends on the focused window and can miss. |
| Desktop | PowerShell `ToggleDesktop()` |

## What differs from Linux

* No GPU temperature, fan speed, power or clock. GPU use is the sum of the 3D
  engine counters, so a compute job can show as low use. Video memory shows the
  total only.
* CPU temperature comes from the ACPI thermal zone. Many PCs do not provide
  one, and then no temperature is shown. Where there is one, it may be a
  motherboard sensor.
* The media panel says "Nothing playing".
* There is no load average.
* The `mounts` setting is ignored. The panel shows the first fixed drive.
* The wallpaper is not read. Set `backdrop` to the path of an image, or keep
  the built-in background.
* Swap is the Windows page file.
