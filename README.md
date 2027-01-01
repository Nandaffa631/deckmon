# DeckMon

DeckMon turns an Android phone into a small system monitor for a PC. The phone
sits next to the keyboard, connected by USB, and shows the clock, weather, CPU,
GPU, memory, disk, network and media, plus a column of buttons that run
commands on the PC.

The PC runs one Go program that serves the web page. The phone opens it in a
kiosk browser through `adb reverse`, so it needs no root, no Wi-Fi and no open
network port. It was built for an Oppo A5 2020 (720x1600, used in landscape)
and Linux Mint with Cinnamon. A Windows version of the server covers dual boot.

![DeckMon dashboard](https://raw.githubusercontent.com/Nandaffa631/deckmon/main/docs/dashboard.png)

Example data. A finger is pressing Terminal.

## What is on the screen

| Column | Contents |
|--------|----------|
| Left | A clock card with date and weather, and a card with the three busiest processes, disk and network |
| Middle | A card each for CPU, GPU and memory |
| Right | Media title and controls, six buttons |

It is made to sit next to a desktop in the same style: the Inter typeface, neutral
clear glass, and one colour per measure. CPU is blue, GPU orange, memory green,
disk purple and the CPU thermometer pink.

* CPU: total use, temperature, frequency, load, a 60 second graph and one bar
  per thread.
* GPU: use, temperature, fan speed, power, a 60 second graph and video memory.
  On Linux it needs a driver that provides `gpu_busy_percent` in sysfs, such as
  `amdgpu`.
* Memory: used and total, and swap when it is above 1%.
* Processes: processes with the same name are added together. The percentage is
  of one core on Linux and of the whole CPU on Windows.
* Disk: how full the first configured mount is and how much is free, in decimal
  gigabytes. The NVMe temperature replaces the free space at 60 °C and above.
* Network: wired or Wi-Fi, download and upload rate.
* Weather: temperature and conditions from Open-Meteo, refreshed every ten
  minutes.

A sensor that is missing is left out instead of being shown as zero. Colour on a
meter or a line says which measure it is; colour on a number says look at it.
Numbers turn yellow when a temperature reaches 80 °C or when load, memory or disk
use reaches 85%, and red at 90 °C. The memory and disk meters turn yellow at 85%
too. A thread's bar gets lighter at 85%.

The clock and date come from the PC, so a phone with a wrong clock still shows
the right time. The time zone is the phone's.

### Touch

| Action | Result |
|--------|--------|
| Tap the clock card | Calendar for this month. Any tap closes it, and so does a 20 second wait. |
| Tap a button | The command runs when the finger lifts. Slide off the button to cancel. |
| Hold Lock for 0.6 seconds | Locks the PC. A ring round the finger shows how far it is. A short tap only shows "Hold". |
| Previous, play/pause, next | Controls the media player on the PC. |

A button shows "Didn't run" when its command fails.

The background is the PC's desktop wallpaper, turned down a little when it is
bright. If the desktop shows a live scene from the Glass Wallpaper extension, the
phone shows a still of that scene, by day with a light Cinnamon theme and by night
otherwise. The cards and buttons are drawn as glass that bends the picture. The
glass never gets brighter than its text can stand, whatever the wallpaper is.

A finger on the screen becomes a drop that merges with nearby glass, and the
button under it gives way. The canvas is redrawn only while something moves or the
layout or wallpaper changes; new values and the clock do not redraw it. Without
WebGL2 the same layout is drawn with plain CSS. The "reduce motion" setting turns
off the drop and the transitions.

To limit image retention the whole screen moves a few pixels every three
minutes. It is dimmed between 23:00 and 06:00.

If the PC stops answering, the values are dimmed, the buttons are disabled and
the screen says when the values were taken. After ten minutes only the clock is
left.

Text ignores Android's font size setting. This is deliberate: the layout is
fitted to the screen, and larger text would break it.

## Download

The [releases page](https://github.com/Nandaffa631/deckmon/releases) has ready
builds for 64-bit PCs, so Go and Node are not needed:

* Linux: extract the `.tar.gz` where it should stay and run
  `./scripts/install-autostart.sh`.
* Windows: extract the `.zip` to `C:\deckmon` and follow `README-WINDOWS.txt`.

To update on Linux, extract the new tarball next to the old folder, copy your
`config.json` over if you changed it, and run `./scripts/install-autostart.sh` in
the new folder. In a git clone, build again first: `git pull`,
`./scripts/build-web.sh`, `./scripts/build-linux.sh`, then the same script.

## Install on Linux

You need these (Go and Node only if you build it yourself):

| Package | Used for |
|---------|----------|
| Go 1.27.5 or newer | building the server |
| Node 18 or newer, with npm | building the web page |
| `adb` (Android platform-tools) | the USB tunnel |
| `curl` | health checks in the autostart scripts |
| `playerctl` (optional) | the media panel |
| `ffmpeg` (optional) | a wallpaper in WebP format |
| `cinnamon-screensaver-command`, `gnome-screenshot`, `gnome-terminal`, `xdg-open`, `pactl`, `wmctrl` | the six default buttons |

Nothing here needs root once the packages are installed.

Build and run from the repository root:

```bash
./scripts/build-web.sh       # web page into server/web/dist
./scripts/build-linux.sh     # bin/deckmon, with the page embedded
DECKMON_CONFIG="$PWD/config.json" ./bin/deckmon
```

Then open http://127.0.0.1:8080 in a browser on the PC. The build scripts use
`~/.local/share/go/bin/go` if it exists and `go` from `PATH` otherwise. Set
`GO_BIN` to use another one.

### Start at login

Run `./scripts/build-web.sh` first, then:

```bash
./scripts/install-autostart.sh
```

The script stops whatever is using port 8080 and installs two `systemd --user`
services:

| Service | What it does |
|---------|--------------|
| `deckmon.service` | runs the server and restarts it if it exits |
| `deckmon-adb.service` | restores `adb reverse` after a reboot or replug and reloads the phone page |

```bash
journalctl --user -u deckmon -u deckmon-adb -f      # logs
systemctl --user restart deckmon                    # after editing config.json
./scripts/uninstall-autostart.sh                    # remove both services
```

The services start when you log in. To start them at boot, before login, run
`sudo loginctl enable-linger $USER` once.

## Phone setup

1. Turn on USB debugging, connect the cable and accept the prompt on the phone.
   `adb devices` must list it as `device`.

2. Install the kiosk browser, [WallPanel](https://github.com/TheTimeWalker/wallpanel-android):

   ```bash
   curl -L -o /tmp/wallpanel.apk \
     https://github.com/TheTimeWalker/wallpanel-android/releases/download/v0.12.0/WallPanelApp-prod-universal-v0.12.0.apk
   adb install -r /tmp/wallpanel.apk
   ```

3. In the WallPanel settings, set:

   | Setting | Value |
   |---------|-------|
   | Dashboard URL | `http://localhost:8080` |
   | Open On Device Boot | on |
   | Fullscreen | on |
   | Prevent Screen Sleep | on |
   | Settings Disabled | on, which hides the floating settings button |

4. With the server running on the PC:

   ```bash
   ./scripts/kiosk-refresh.sh
   ```

   It creates the tunnel, keeps the screen on while the phone is powered, makes
   WallPanel the home app, restarts it, and disables `com.jamworks.dynamicspot`
   if that app is installed, because it draws a black pill over the clock. Run
   it again whenever the phone needs to be put back into dashboard mode.

With the settings button hidden, open the settings with:

```bash
adb shell am start -n xyz.wallpanel.app/.ui.activities.SettingsActivity
```

If more than one Android device is connected, the scripts pick the only one
with WallPanel installed. Set `DECKMON_ADB_SERIAL` to choose one yourself (the
serial is shown by `adb devices`). For the service, add it with
`systemctl --user edit deckmon-adb` as an `Environment=` line under
`[Service]`. Set `ADB` if `adb` is somewhere unusual.

### Note on the phone used here

Its swollen battery was removed and replaced with a charger module and a
step-down converter. If you do the same, measure the output rail with a
multimeter while USB is connected. It should not exceed about 4.2 V. Data goes
through the phone's own USB-C port.

## Install on Windows

Use the ZIP from the releases page, or build the server on Linux:

```bash
./scripts/build-web.sh
./scripts/build-windows.sh     # bin/deckmon.exe
```

Put these files in one folder on Windows, for example `C:\deckmon`:

| File | Taken from |
|------|------------|
| `deckmon.exe` | `bin/` |
| `config.windows.json` | repository root |
| `start-deckmon.bat`, `deckmon-launcher.vbs`, `deckmon-watchdog.ps1` | `scripts/` |
| `SETUP-AUTOSTART.bat`, `setup-autostart.ps1` | `windows-kit/` |
| `adb.exe`, `AdbWinApi.dll`, `AdbWinUsbApi.dll` | Android platform-tools for Windows |

Double-click `SETUP-AUTOSTART.bat`. It adds a shortcut to the Startup folder
and starts the dashboard. The phone is set up the same way as for Linux, and it
keeps the same URL when you switch operating systems.

The Windows scripts look for a phone of model CPH1933. For another phone, set
`DECKMON_ADB_SERIAL` to its serial before logging in, for example with
`setx DECKMON_ADB_SERIAL <serial>`.

The Windows server reports less than the Linux one:

* No GPU temperature, fan speed or power. GPU use comes from the 3D engine
  counters only and is approximate.
* CPU temperature only when the firmware provides an ACPI thermal zone.
* No load average and no media panel. It always says "Nothing playing".
* The wallpaper is not read. You get the built-in background, or the image
  named in `backdrop`.
* `mounts` is ignored. The panel shows the first fixed drive.

More detail is in [scripts/README-windows.md](https://github.com/Nandaffa631/deckmon/blob/main/scripts/README-windows.md).

## Configuration

The server reads the first of these that exists: the file named by
`DECKMON_CONFIG`, `$XDG_CONFIG_HOME/deckmon/config.json` (or
`~/.config/deckmon/config.json`), and `config.json` in the current folder. It
reads the file once, so restart it after a change.

| Key | Default | Meaning |
|-----|---------|---------|
| `listen` | `127.0.0.1:8080` | Address the server listens on. The scripts expect port 8080. |
| `hostname` | the PC's name | Returned by `/api/config`. Not shown on screen. |
| `backdrop` | `desktop` | `desktop` for the current Cinnamon wallpaper or live scene, `none` for the built-in background, or the absolute path of a JPG, PNG or WebP image. |
| `dock` | right | `left` moves the media and button column to the left. |
| `weather.enabled` | `false` | Turns weather on. It is on in the supplied files. |
| `weather.lat`, `weather.lon` | `0` | Coordinates for the forecast. The supplied files use Jakarta. |
| `weather.label` | `Local` | Name of the place, sent with the data. Not shown on screen. |
| `mounts[].label`, `mounts[].path` | `Main disk`, `/` | Only the first one is shown. Linux only. |
| `buttons[].id` | none | Name used in the action URL. |
| `buttons[].label` | none | Text on the button. |
| `buttons[].icon` | none | `Lock`, `Camera`, `Terminal`, `Folder`, `VolumeX` or `Monitor`. Anything else draws a circle. |
| `buttons[].cmd`, `buttons[].args` | none | Program and arguments, run without a shell. |
| `buttons[].confirm` | `false` | `true` means the button must be held for 0.6 seconds. |

A button with the icon `Lock` or the id `lock` must always be held. To add an
icon, draw it in `web/src/components/icons.tsx` and name it in `Keys.tsx` next to
it.

The keys `theme`, `color` and `calendar` in older files do nothing. The calendar
on screen is a plain month view with no events. Labels from older files such as
`LOCK` or `ROOT` are shown as "Lock" and "Main disk".

## How it is built

```
phone: WallPanel opens http://localhost:8080
   |   adb reverse tcp:8080 tcp:8080, over USB
PC:  deckmon (Go), listening on 127.0.0.1:8080
   |   Linux:   /proc, /sys/class/hwmon, /sys/class/drm, playerctl
   |   Windows: PowerShell and CIM
   |   weather: Open-Meteo over HTTPS
   |   page:    Preact app embedded in the binary, updated by server-sent events
```

Statistics are collected only while a client is connected, or has asked for
`/api/stats` in the last ten seconds. With no client the server reads nothing
and fetches no weather, and on Windows the PowerShell process is stopped.

| Path | Contents |
|------|----------|
| `server/cmd/deckmon` | program entry |
| `server/internal/api` | HTTP, event stream, actions |
| `server/internal/config` | configuration file |
| `server/internal/stats` | Linux and Windows collectors |
| `server/internal/wallpaper` | desktop wallpaper to a small JPEG |
| `server/web` | embeds the built page |
| `web/src/components` | the panels and buttons |
| `web/src/glass` | animation engine and shaders |
| `scripts` | build, autostart, phone and Windows scripts |
| `windows-kit` | files for a ready-made Windows folder |

### API

| Method | Path | Result |
|--------|------|--------|
| GET | `/api/health` | health check |
| GET | `/api/stats` | one JSON snapshot |
| GET | `/api/stream` | a snapshot about every second, as server-sent events |
| GET | `/api/config` | hostname, theme, dock and buttons, without commands |
| GET | `/api/wallpaper` | the scaled wallpaper, or 404 if there is none |
| POST | `/api/action/{id}` | runs a button's command |
| POST | `/api/media/{action}` | `play-pause`, `play`, `pause`, `next`, `previous` or `stop` |

A `POST` needs the header `X-DeckMon: 1`, and its `Origin`, if present, must
match `Host`. While the server listens on a loopback address, `Host` must also
be a loopback name.

```bash
curl -X POST -H 'X-DeckMon: 1' http://127.0.0.1:8080/api/action/mute
```

The server watches a command for 700 ms. A non-zero exit in that time is a
failure (HTTP 500). A command still running is taken as a success.

There is no login. Keep `listen` on a loopback address: on a network address,
anyone who can reach the port can read the statistics and run the buttons.

### Development

```bash
cd web && npm run dev          # Vite on port 5173, /api proxied to 8080
cd server && go vet ./... && go test ./...
```

Build the web page once before the Go commands, because the server embeds it.

| Query | Effect |
|-------|--------|
| `?debug=1` | shows screen size, user agent, GL renderer and frame count |
| `?demo=<state>` | example data at rest for any name such as `still`, or in one of these states: `press`, `drag`, `clock`, `hold`, `failed`, `hot`, `sheet`, `offline`, `lost`, `nomedia`, `nogpu`, `bare`, `waiting` or `slow` |
| `?gl=0` | forces the CSS version |
| `?gl=soft` | allows software WebGL, for headless screenshots |

Buttons tapped in a demo state still run the real commands.

## Troubleshooting

| Problem | What to do |
|---------|------------|
| WallPanel shows "Connection Error" | Run `./scripts/kiosk-refresh.sh` and check `adb reverse --list`. |
| "Waiting for the PC" or "Check the USB cable" | Check the cable and `systemctl --user status deckmon`. |
| No updates after a PC restart | Wait a few seconds for the watchdog, or `systemctl --user restart deckmon deckmon-adb`. |
| "no kiosk device found" | Accept the debugging prompt, or set `DECKMON_ADB_SERIAL`. |
| A button says "Didn't run" | Check that its command is installed, and read the server log. If it started after an update, reload the page in WallPanel. |
| Media says "Nothing playing" | Install `playerctl` and use a player that supports MPRIS. |
| The background is not the wallpaper | Check `gsettings get org.cinnamon.desktop.background picture-uri`, and for a live scene `~/.config/glass-wallpaper/state.json`. WebP needs `ffmpeg`. |
| A black pill covers the clock | `adb shell pm disable-user --user 0 com.jamworks.dynamicspot` |
| The phone screen turns off | Turn on Prevent Screen Sleep in WallPanel and run `./scripts/kiosk-refresh.sh`. |
| Port 8080 is in use | `fuser -k 8080/tcp`, then `systemctl --user restart deckmon`. |

## Licences and credits

The page uses the [Inter](https://rsms.me/inter/) typeface, under the SIL Open
Font License 1.1. The font is bundled, and the page loads
nothing from a CDN. The licence texts of what the program contains are in
[THIRD-PARTY-LICENSES.txt](https://github.com/Nandaffa631/deckmon/blob/main/THIRD-PARTY-LICENSES.txt).

| Work | Licence |
|------|---------|
| [Preact](https://preactjs.com) | MIT |
| [Go](https://go.dev) standard library | BSD 3-Clause |
| [Fontsource](https://fontsource.org) packaging of Inter (`@fontsource-variable/inter`) | OFL 1.1 |
| [WallPanel](https://github.com/TheTimeWalker/wallpanel-android), installed separately | Apache 2.0 |
| [Open-Meteo](https://open-meteo.com) weather data | CC BY 4.0 |

The idea of a macro deck came from
[Tahsin005/cyberdeck](https://github.com/Tahsin005/cyberdeck), which has no
licence and was used only as a reference for the architecture.
