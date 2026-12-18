# DECKMON

Dashboard system-info permanen untuk **Oppo A5 2020** yang dipakai sebagai layar
monitor PC lewat kabel USB. Tanpa root, tanpa Wi-Fi/IP exposure.

![DECKMON dashboard](docs/dashboard.png)

## Fitur

- **CPU** — total + 12 thread, frekuensi, load average, suhu `k10temp`
- **GPU** — AMD RX 580 via sysfs: load, VRAM, suhu, fan RPM, power, clock
- **Memory** — RAM, swap, top process
- **Storage / Net** — disk root, suhu NVMe, RX/TX realtime, IP + signal Wi-Fi
- **Jam & tanggal dari PC** — walau jam HP tidak pernah sync/NTP
- **Cuaca** — Open-Meteo (default Jakarta), update tiap 10 menit
- **Kalender** — month grid, hari ini di-highlight
- **Media** — now playing + play/pause/next/prev via `playerctl` (MPRIS)
- **Macro deck** — 6 tombol (lock, screenshot, terminal, files, mute, show desktop)
- **Linux + Windows dual boot** — UI yang sama, collector auto menyesuaikan OS
- Data realtime lewat **SSE 1 detik**, UI di-embed di binary Go (single file)

## Arsitektur

```
HP (WallPanel kiosk)
  └─ http://localhost:8080
        │  adb reverse tcp:8080 tcp:8080 (USB)
        ▼
PC: deckmon (Go, listen 127.0.0.1:8080)
  ├─ /proc, /sys/class/hwmon, /sys/class/drm  (Linux)
  ├─ PowerShell + CIM (Windows)
  ├─ playerctl (MPRIS)
  └─ Open-Meteo HTTPS
        └─ React UI (embedded, SSE /api/stream)
```

Tidak ada port yang dibuka ke jaringan. HP hanya bisa mengakses server lewat
tunnel USB `adb reverse`.

## Kebutuhan

- Linux Mint (X11/Cinnamon) — sudah teruji
- Go (di mesin ini: `~/.local/share/go/bin/go`, versi 1.27.x)
- Node 18+ / npm
- Android platform-tools (`adb`)
- `playerctl` untuk kartu media (opsional tetapi disarankan)
- `wmctrl`, `gnome-screenshot`, `gnome-terminal`, `pactl` untuk macro default

Semua bisa userspace; **tidak perlu root**.

## Build & jalankan (Linux)

```bash
cd ~/projects/deckmon
./scripts/build-web.sh       # Vite -> server/web/dist
./scripts/build-linux.sh     # Go  -> bin/deckmon (UI ter-embed)

DECKMON_CONFIG="$PWD/config.json" ./bin/deckmon
# buka http://127.0.0.1:8080
```

Atau langsung install sebagai service:

```bash
./scripts/install-autostart.sh
```

Script itu membuat dua unit `systemd --user`:

| Unit | Fungsi |
|------|--------|
| `deckmon.service` | server dashboard, `Restart=always` |
| `deckmon-adb.service` | watchdog `adb reverse` + refresh kiosk setelah boot/replug |

```bash
journalctl --user -u deckmon -u deckmon-adb -f     # log
systemctl --user restart deckmon                    # restart server
systemctl --user disable --now deckmon deckmon-adb  # matikan autostart
```

Service jalan saat user login. Kalau ingin jalan sebelum login:

```bash
sudo loginctl enable-linger $USER   # opsional, butuh sudo sekali
```

## Setup HP (sekali saja)

1. **Aktifkan USB debugging**, colok USB, lalu authorize:
   ```bash
   adb devices        # harus muncul "device"
   ```
2. **Install WallPanel** (kiosk browser open-source):
   ```bash
   curl -L -o /tmp/wallpanel.apk \
     https://github.com/TheTimeWalker/wallpanel-android/releases/download/v0.12.0/WallPanelApp-prod-universal-v0.12.0.apk
   adb install -r /tmp/wallpanel.apk
   ```
3. **Buka WallPanel → Settings** (tombol kanan bawah), isi:
   - **Dashboard URL**: `http://localhost:8080`
   - **Open On Device Boot**: ON
   - **Fullscreen**: ON
   - **Prevent Screen Sleep**: ON
   - **Settings Disabled**: ON (tombol setting melayang hilang)
4. **Matikan dynamicSpot** — aplikasi dynamic island ini menggambar pill hitam
   di atas jam:
   ```bash
   adb shell pm disable-user --user 0 com.jamworks.dynamicspot
   ```
5. **Jadikan WallPanel sebagai Home/launcher** supaya otomatis muncul saat boot:
   ```bash
   adb shell cmd package set-home-activity \
     xyz.wallpanel.app/.ui.activities.BrowserActivityNative
   ```
6. **Terapkan semuanya / pulihkan kapan saja:**
   ```bash
   ./scripts/kiosk-refresh.sh
   ```
   Script ini: `adb reverse`, `svc power stayon true`, disable dynamicSpot,
   set Home, lalu relaunch WallPanel.

### Kalau tombol Settings sudah dihilangkan

Buka lewat adb:

```bash
adb shell am start -n xyz.wallpanel.app/.ui.activities.SettingsActivity
```

### Jam HP salah?

Tidak masalah. UI memakai timestamp dari PC (`ts` di setiap snapshot), bukan
jam Android. Tanggal/kalender juga ikut waktu PC.

## Windows dual boot

Collector Windows memakai PowerShell/CIM (tanpa admin). UI, config, dan HP
tetap sama — begitu PC boot ke Windows, header otomatis menampilkan
`Microsoft Windows ...` dan metrik Windows.

```bash
./scripts/build-windows.sh        # -> bin/deckmon.exe
```

Di Windows:

1. Copy `bin/deckmon.exe`, `config.windows.json`, dan
   `scripts/start-deckmon.bat` (atau clone repo).
2. Pastikan `adb.exe` ada di PATH atau di
   `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`.
3. Double-click `start-deckmon.bat`. Script menjalankan
   `adb reverse tcp:8080 tcp:8080` lalu server.
4. Autostart: buat shortcut `.bat` di
   `shell:startup`, atau Task Scheduler → *At log on*.

Detail & batasan Windows: [`scripts/README-windows.md`](scripts/README-windows.md).

Batasan Windows: suhu/fan/power GPU tidak tersedia tanpa vendor SDK;
suhu CPU hanya kalau firmware menyediakan ACPI thermal zone; kartu media
menampilkan `NO PLAYER` (tidak ada padanan playerctl).

## Konfigurasi (`config.json`)

```jsonc
{
  "listen": "127.0.0.1:8080",
  "hostname": "",                 // kosong = hostname PC
  "theme": "cyberpunk",
  "weather": {
    "enabled": true,
    "lat": -6.2088,               // Jakarta
    "lon": 106.8456,
    "label": "JAKARTA"
  },
  "mounts": [
    { "label": "ROOT", "path": "/" }
  ],
  "buttons": [
    {
      "id": "lock",
      "label": "LOCK",
      "icon": "Lock",             // nama ikon lucide-react
      "color": "#ffb347",
      "cmd": "cinnamon-screensaver-command",
      "args": ["-l"]
    }
  ]
}
```

- Ganti koordinat cuaca sesuai lokasi.
- Tambah/kurangi mount disk di `mounts`.
- Tombol macro bebas: `cmd` + `args` dijalankan langsung oleh server.
- Ikon yang dikenali UI: `Lock`, `Camera`, `Terminal`, `Folder`, `VolumeX`,
  `Monitor` (fallback: `Circle`). Tambah di
  `web/src/components/MacroGrid.tsx` bila perlu.

`config.json` **tidak** pernah dikirim mentah ke klien — endpoint
`/api/config` membuang `cmd`/`args`.

## API

| Method | Path | Keterangan |
|--------|------|------------|
| GET | `/api/health` | health check |
| GET | `/api/stats` | snapshot JSON |
| GET | `/api/stream` | SSE snapshot tiap detik |
| GET | `/api/config` | hostname, theme, tombol (tanpa command) |
| POST | `/api/action/{id}` | jalankan macro |
| POST | `/api/media/{action}` | `play-pause`, `play`, `pause`, `next`, `previous`, `stop` |

## Troubleshooting

| Gejala | Perbaikan |
|--------|-----------|
| WallPanel "Connection Error" | `./scripts/kiosk-refresh.sh`; cek `adb reverse --list` |
| Dashboard tidak update setelah PC restart | tunggu watchdog (±10 dtk) atau `systemctl --user restart deckmon` |
| Pill hitam menutupi jam | `adb shell pm disable-user --user 0 com.jamworks.dynamicspot` |
| Tombol setting tidak ada | `adb shell am start -n xyz.wallpanel.app/.ui.activities.SettingsActivity` |
| Media "NO PLAYER" | pastikan player mendukung MPRIS (Spotify/Firefox/Chromium) dan `playerctl` ada |
| Layar mati sendiri | WallPanel → *Prevent Screen Sleep* ON; `svc power stayon true` |
| Port 8080 dipakai proses lain | `fuser -k 8080/tcp` lalu `systemctl --user restart deckmon` |

## Struktur

```
deckmon/
├─ server/
│  ├─ cmd/deckmon/main.go
│  ├─ internal/api/          # HTTP + SSE + actions
│  ├─ internal/config/       # config.json loader
│  ├─ internal/stats/        # collector Linux + Windows
│  └─ web/                   # go:embed dist
├─ web/                      # Vite + React + TS
│  └─ src/components/        # CpuCard, GpuCard, CalendarCard, MacroGrid, ...
├─ scripts/
│  ├─ build-web.sh
│  ├─ build-linux.sh
│  ├─ build-windows.sh
│  ├─ install-autostart.sh
│  ├─ adb-watchdog.sh
│  ├─ kiosk-refresh.sh
│  └─ start-deckmon.bat
├─ docs/dashboard.png
├─ config.json
└─ config.windows.json
```

## Catatan hardware (penting)

- Baterai sudah dilepas (menggembung) dan diganti charger module + stepdown.
  **Ukur rail output dengan multimeter saat USB tersambung; jangan lebih dari
  ~4.2 V.** HP melaporkan 4.22 V / 100% dengan charger 4.94 V — verifikasi
  ulang di titik baterai.
- Gunakan port USB-C bawah untuk data; jangan menarik arus berlebih dari port.
- WallPanel + `svc power stayon true` menjaga layar tetap nyala selama kiosk
  foreground.

## Kredit

Ide awal dari [`Tahsin005/cyberdeck`](https://github.com/Tahsin005/cyberdeck)
(macro deck; tanpa lisensi — hanya referensi arsitektur). Kiosk browser:
[WallPanel](https://github.com/TheTimeWalker/wallpanel-android).
