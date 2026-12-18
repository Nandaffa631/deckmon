#!/usr/bin/env bash
# Keeps `adb reverse tcp:8080 tcp:8080` alive and refreshes the kiosk after
# a reboot/replug. Runs as a systemd --user service (see install-autostart.sh).
set -u

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_TAG="deckmon-adb"
. "$ROOT/scripts/adb-target.sh"

find_adb() {
  if [ -n "${ADB:-}" ] && [ -x "$ADB" ]; then
    echo "$ADB"
    return
  fi
  if command -v adb >/dev/null 2>&1; then
    command -v adb
    return
  fi
  for p in "$HOME/.local/bin/adb" "$HOME/Android/Sdk/platform-tools/adb"; do
    if [ -x "$p" ]; then
      echo "$p"
      return
    fi
  done
}

ADB="$(find_adb)"
if [ -z "$ADB" ]; then
  echo "$LOG_TAG: adb not found; install platform-tools or set ADB=/path/to/adb" >&2
  exit 1
fi

log() {
  echo "$LOG_TAG: $*"
}

"$ADB" start-server >/dev/null 2>&1 || true

serial=""
serial_is_kiosk=0
while true; do
  state=""
  if [ -n "$serial" ]; then
    state="$("$ADB" -s "$serial" get-state 2>/dev/null | tr -d '\r')"
  fi

  # Re-select when the cached device is gone, or when it was only a fallback
  # device without WallPanel. Otherwise another phone plugged in later (or
  # already connected for adb) could keep the reverse tunnel forever.
  if [ -z "$serial" ] || [ "$state" != "device" ] || [ "$serial_is_kiosk" != "1" ]; then
    target="$(select_adb_serial "$ADB" 2>/dev/null)" || target=""
    if [ -n "$target" ]; then
      if [ "$target" != "$serial" ]; then
        if [ -n "$serial" ] && [ "$state" = "device" ]; then
          "$ADB" -s "$serial" reverse --remove tcp:8080 >/dev/null 2>&1 || true
        fi
        serial="$target"
        state="$("$ADB" -s "$serial" get-state 2>/dev/null | tr -d '\r')"
      fi
      if [ "$state" = "device" ] && \
          "$ADB" -s "$serial" shell pm list packages 2>/dev/null \
          | tr -d '\r' | grep -qx 'package:xyz.wallpanel.app'; then
        serial_is_kiosk=1
      else
        serial_is_kiosk=0
      fi
    else
      serial=""
      serial_is_kiosk=0
      state=""
    fi
  fi

  if [ -n "$serial" ]; then
    if [ "$state" = "device" ]; then
      if ! "$ADB" -s "$serial" reverse --list 2>/dev/null | grep -q 'tcp:8080'; then
        if "$ADB" -s "$serial" reverse tcp:8080 tcp:8080 >/dev/null 2>&1; then
          # Give the server a moment, then reload the kiosk so it does not stay
          # stuck on WallPanel's "connection error" page after boot.
          ready=0
          for _ in $(seq 1 30); do
            if curl -fsS --max-time 2 http://127.0.0.1:8080/api/health >/dev/null 2>&1; then
              ready=1
              break
            fi
            sleep 1
          done
          if [ "$ready" = "1" ]; then
            "$ADB" -s "$serial" shell am force-stop xyz.wallpanel.app >/dev/null 2>&1 || true
            sleep 1
            "$ADB" -s "$serial" shell monkey -p xyz.wallpanel.app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
            log "reverse re-established on $serial, kiosk refreshed"
          else
            log "reverse re-established on $serial (server not ready yet)"
          fi
        fi
      fi
    else
      serial=""
    fi
  fi

  sleep 5
done
