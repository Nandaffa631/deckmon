#!/usr/bin/env bash
# Builds the web UI into server/web/dist (embedded by the Go build).
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"

cd "$repo_root/web"
if [ ! -d node_modules ]; then
  npm install --no-audit --no-fund
fi
npm run build
echo "ok: $repo_root/server/web/dist"
