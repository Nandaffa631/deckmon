#!/usr/bin/env bash
# Builds the release archives into <repo>/bin/release.
#
# Usage: ./scripts/package-release.sh v1.0.0
#
# adb.exe and the adb key are left out on purpose: the key gives access to the
# phone, and platform-tools has to be downloaded from Google.
set -euo pipefail

version="${1:?usage: package-release.sh vX.Y.Z}"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd -- "$script_dir/.." && pwd)"

GO_BIN="${GO_BIN:-}"
if [ -z "$GO_BIN" ]; then
  if [ -x "$HOME/.local/share/go/bin/go" ]; then
    GO_BIN="$HOME/.local/share/go/bin/go"
  else
    GO_BIN="$(command -v go)"
  fi
fi

out="$root/bin/release"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$out"

"$script_dir/build-web.sh"

build() { # os output
  (cd "$root/server" && GOOS="$1" GOARCH=amd64 CGO_ENABLED=0 \
    "$GO_BIN" build -trimpath -ldflags='-s -w' -o "$2" ./cmd/deckmon)
}

win="$stage/windows"
mkdir -p "$win"
build windows "$win/deckmon.exe"
cp "$root/config.windows.json" "$win/"
cp "$root"/scripts/{start-deckmon.bat,deckmon-launcher.vbs,deckmon-watchdog.ps1} "$win/"
cp "$root"/windows-kit/{SETUP-AUTOSTART.bat,setup-autostart.ps1,README-WINDOWS.txt} "$win/"
cp "$root/THIRD-PARTY-LICENSES.txt" "$win/"

name="deckmon-$version-linux-amd64"
lin="$stage/$name"
mkdir -p "$lin/bin" "$lin/scripts"
build linux "$lin/bin/deckmon"
cp "$root/config.json" "$root/README.md" "$root/THIRD-PARTY-LICENSES.txt" "$lin/"
cp "$root"/scripts/{adb-target,adb-watchdog,install-autostart,uninstall-autostart,kiosk-refresh}.sh "$lin/scripts/"

winzip="deckmon-$version-windows-amd64.zip"
rm -f "$out/$winzip" "$out/$name.tar.gz"
(cd "$win" && zip -qX "$out/$winzip" ./*)
tar -C "$stage" --owner=0 --group=0 -czf "$out/$name.tar.gz" "$name"
(cd "$out" && sha256sum "$winzip" "$name.tar.gz" > SHA256SUMS && cat SHA256SUMS)
