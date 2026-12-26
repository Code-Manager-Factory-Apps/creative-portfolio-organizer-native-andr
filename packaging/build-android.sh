#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "[android] Building frontend assets..."
npm ci --ignore-scripts
npm run build

echo "[android] Building release APK and AAB..."
npx tauri android build --apk --aab -c packaging/tauri.bundle.json
