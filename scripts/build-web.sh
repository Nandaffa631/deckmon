#!/usr/bin/env bash
# Builds the web UI into server/web/dist (embedded by the Go build).
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/.." && pwd)"

cd "$repo_root/web"
# also when the list of packages has changed since they were installed
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm install --no-audit --no-fund
fi
npm run build
echo "ok: $repo_root/server/web/dist"
