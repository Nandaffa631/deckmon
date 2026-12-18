#!/usr/bin/env bash
# Removes the systemd --user services installed by install-autostart.sh.
set -euo pipefail

UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

systemctl --user disable --now deckmon.service deckmon-adb.service >/dev/null 2>&1 || true
rm -f "$UNIT_DIR/deckmon.service" "$UNIT_DIR/deckmon-adb.service"
systemctl --user daemon-reload
systemctl --user reset-failed deckmon.service deckmon-adb.service >/dev/null 2>&1 || true
echo "deckmon user services removed (phone kiosk is unchanged)."
