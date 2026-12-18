#!/usr/bin/env bash
# One-shot helper to put the phone back into dashboard mode:
#   ./scripts/kiosk-refresh.sh
# Works without root; safe to run repeatedly.
set -u

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
. "$ROOT/scripts/adb-target.sh"

find_adb() {
  if [ -n "${ADB:-}" ] && [ -x "$ADB" ]; then echo "$ADB"; return; fi
  if command -v adb >/dev/null 2>&1; then command -v adb; return; fi
  for p in "$HOME/.local/bin/adb" "$HOME/Android/Sdk/platform-tools/adb"; do
    [ -x "$p" ] && { echo "$p"; return; }
  done
}

ADB="$(find_adb)"
if [ -z "$ADB" ]; then
  echo "adb not found (set ADB=/path/to/adb)" >&2
  exit 1
fi

"$ADB" start-server >/dev/null 2>&1 || true

serial="$(select_adb_serial "$ADB")" || serial=""
if [ -z "$serial" ]; then
  echo "no kiosk device found. Connect the phone, accept the debugging prompt," >&2
  echo "or set DECKMON_ADB_SERIAL=<serial> when more than one device is plugged in." >&2
  "$ADB" devices -l
  exit 1
fi

adbs() {
  "$ADB" -s "$serial" "$@"
}

if [ "$(adbs get-state 2>/dev/null | tr -d '\r')" != "device" ]; then
  echo "device $serial is not ready (unauthorized/offline)." >&2
  "$ADB" devices -l
  exit 1
fi

echo "kiosk device: $serial"
adbs reverse tcp:8080 tcp:8080 >/dev/null 2>&1 || true
adbs shell svc power stayon true >/dev/null 2>&1 || true
adbs shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true

# dynamicSpot draws a black "dynamic island" pill over the dashboard header.
adbs shell pm disable-user --user 0 com.jamworks.dynamicspot >/dev/null 2>&1 || true

# Keep WallPanel as the launcher/home app (survives reboots).
adbs shell cmd package set-home-activity xyz.wallpanel.app/.ui.activities.BrowserActivityNative >/dev/null 2>&1 || true

adbs shell am force-stop xyz.wallpanel.app >/dev/null 2>&1 || true
sleep 1
adbs shell monkey -p xyz.wallpanel.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true

echo "kiosk refreshed (reverse tcp:8080 + WallPanel relaunched)"
