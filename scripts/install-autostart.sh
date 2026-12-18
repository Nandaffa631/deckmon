#!/usr/bin/env bash
# Installs and starts deckmon as a systemd --user service, plus an adb reverse
# watchdog. No sudo required; services start when this user logs in.
set -euo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
GO_BIN=""
if [ -x "$HOME/.local/share/go/bin/go" ]; then
  GO_BIN="$HOME/.local/share/go/bin/go"
elif command -v go >/dev/null 2>&1; then
  GO_BIN="$(command -v go)"
fi

if [ ! -x "$ROOT/bin/deckmon" ]; then
  if [ -z "$GO_BIN" ]; then
    echo "bin/deckmon missing and Go not found; build it first (scripts/build-linux.sh)" >&2
    exit 1
  fi
  echo "building bin/deckmon..."
  (cd "$ROOT/server" && "$GO_BIN" build -trimpath -o "$ROOT/bin/deckmon" ./cmd/deckmon)
fi

chmod +x "$ROOT/scripts/adb-watchdog.sh" "$ROOT/scripts/kiosk-refresh.sh"

mkdir -p "$UNIT_DIR"

cat > "$UNIT_DIR/deckmon.service" <<EOF
[Unit]
Description=deckmon dashboard server
After=graphical-session.target

[Service]
Type=simple
WorkingDirectory=$ROOT
Environment=DECKMON_CONFIG=$ROOT/config.json
Environment=PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin
Environment=DISPLAY=:0
Environment=DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/%U/bus
ExecStart=$ROOT/bin/deckmon
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
EOF

cat > "$UNIT_DIR/deckmon-adb.service" <<EOF
[Unit]
Description=deckmon adb reverse watchdog
After=deckmon.service

[Service]
Type=simple
ExecStart=$ROOT/scripts/adb-watchdog.sh
Environment=HOME=$HOME
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
EOF

systemctl --user stop deckmon.service deckmon-adb.service >/dev/null 2>&1 || true
# Free port 8080 from a manually started dev instance, if any.
fuser -k 8080/tcp >/dev/null 2>&1 || true
sleep 1

systemctl --user daemon-reload
systemctl --user enable --now deckmon.service deckmon-adb.service

sleep 2
systemctl --user --no-pager --lines=0 status deckmon.service deckmon-adb.service || true
curl -fsS http://127.0.0.1:8080/api/health && echo
"$ROOT/scripts/kiosk-refresh.sh" || true

cat <<'MSG'

Autostart installed.
  logs:    journalctl --user -u deckmon -u deckmon-adb -f
  stop:    systemctl --user disable --now deckmon deckmon-adb
  refresh: ~/projects/deckmon/scripts/kiosk-refresh.sh

The services start at login. For start-at-boot without login, run once:
  sudo loginctl enable-linger $USER
MSG
