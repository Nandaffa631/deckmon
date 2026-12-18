#!/usr/bin/env bash
# Build the Windows (amd64) deckmon server from a Linux/Unix host.
# Output: <repo>/bin/deckmon.exe
#
# Usage: ./scripts/build-windows.sh
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"

# Prefer the userspace Go install used on this machine, fall back to PATH.
GO_BIN="${GO_BIN:-}"
if [ -z "$GO_BIN" ]; then
  if [ -x "$HOME/.local/share/go/bin/go" ]; then
    GO_BIN="$HOME/.local/share/go/bin/go"
  else
    GO_BIN="$(command -v go)"
  fi
fi

mkdir -p "$repo_root/bin"
cd "$repo_root/server"

echo "building bin/deckmon.exe with $("$GO_BIN" version)"
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 \
  "$GO_BIN" build -trimpath -o "$repo_root/bin/deckmon.exe" ./cmd/deckmon
echo "ok: $repo_root/bin/deckmon.exe"
