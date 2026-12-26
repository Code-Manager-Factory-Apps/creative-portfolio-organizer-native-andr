#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "[ios] Building frontend assets..."
npm ci --ignore-scripts
npm run build

echo "[ios] Building iOS archive and IPA..."
npx tauri ios build --export-method app-store-connect -c packaging/tauri.bundle.json
