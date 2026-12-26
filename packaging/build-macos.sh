#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "[macos] Building frontend assets..."
npm ci --ignore-scripts
npm run build

echo "[macos] Building universal macOS .app and .dmg..."
npx tauri build --target universal-apple-darwin -c packaging/tauri.bundle.json
