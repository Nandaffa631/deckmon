#!/usr/bin/env bash
# Builds the Linux server binary into <repo>/bin/deckmon (web UI must be built
# first with scripts/build-web.sh).
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"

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
echo "building bin/deckmon with $("$GO_BIN" version)"
"$GO_BIN" build -trimpath -o "$repo_root/bin/deckmon" ./cmd/deckmon
echo "ok: $repo_root/bin/deckmon"
