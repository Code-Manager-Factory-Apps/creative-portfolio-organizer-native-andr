$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host "[windows] Building frontend assets..."
npm ci --ignore-scripts
npm run build

Write-Host "[windows] Building NSIS and MSI installers..."
npx tauri build --target x86_64-pc-windows-msvc -c packaging/tauri.bundle.json
