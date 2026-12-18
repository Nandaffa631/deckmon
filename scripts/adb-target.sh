#!/usr/bin/env bash
# Shared helper: pick the Android device that runs the deckmon kiosk.
#
# Selection order:
#   1. DECKMON_ADB_SERIAL, when set.
#   2. The only online device with xyz.wallpanel.app installed.
#   3. The only online device, when it is the only one connected.
#
# Prints the serial and returns 0, or prints nothing and returns 1.

select_adb_serial() {
  local adb="$1"

  if [ -n "${DECKMON_ADB_SERIAL:-}" ]; then
    printf '%s\n' "$DECKMON_ADB_SERIAL"
    return 0
  fi

  local devices serial total=0 only="" wp_count=0 wp_serial=""
  devices="$("$adb" devices 2>/dev/null | awk 'NR > 1 && NF >= 2 && $2 == "device" {print $1}')"

  while IFS= read -r serial; do
    [ -n "$serial" ] || continue
    total=$((total + 1))
    only="$serial"
    if "$adb" -s "$serial" shell pm list packages 2>/dev/null \
        | tr -d '\r' | grep -qx 'package:xyz.wallpanel.app'; then
      wp_count=$((wp_count + 1))
      wp_serial="$serial"
    fi
  done <<< "$devices"

  if [ "$wp_count" -eq 1 ]; then
    printf '%s\n' "$wp_serial"
    return 0
  fi
  if [ "$total" -eq 1 ]; then
    printf '%s\n' "$only"
    return 0
  fi
  return 1
}
