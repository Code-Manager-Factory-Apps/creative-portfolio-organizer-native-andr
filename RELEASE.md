# Release & Packaging Guide — Portfolio Studio

- **Product Name:** `Portfolio Studio`
- **Identifier / Bundle ID / Package:** `studio.portfolio.creative`
- **Version:** `0.1.0`
- **Framework:** Tauri v2 (Rust + TypeScript/HTML/CSS)
- **Bundle Overlay Config:** [`packaging/tauri.bundle.json`](packaging/tauri.bundle.json)
- **Target Matrix:** [`packaging/targets.json`](packaging/targets.json)

---

## 1. Original Identity & Artwork Inventory

All artwork is original to Portfolio Studio (warm paper `#F4F0E8`, charcoal `#1E1D1B`, terracotta `#B85A3A`). No framework placeholder icons or embedded credentials exist in the repository.

| Surface | Source / Asset Paths |
| --- | --- |
| Brand specification & SVG masters | `branding/brand.json`, `branding/icon-source.svg`, `branding/icon-adaptive-foreground.svg`, `branding/icon-adaptive-background.svg`, `branding/icon-monochrome.svg`, `branding/launch-screen.svg`, `branding/installer-dmg-background.svg`, `branding/installer-banner.svg` |
| Desktop & Windows Store icons | `src-tauri/icons/icon.png` (512x512), `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico` (16–256 multi-size), `icon.icns` (`ic07`–`ic10`), `StoreLogo.png`, `Square*Logo.png` |
| Android adaptive & launcher icons | `src-tauri/gen/android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher*.png` and `mipmap-anydpi-v26/ic_launcher{,_round}.xml` |
| Android launch screen | `src-tauri/gen/android/app/src/main/res/drawable/launch_screen.xml`, `drawable-nodpi/splash_logo.png`, `values/{colors,styles,strings}.xml` |
| Apple iOS/macOS icon & launch assets | `src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/` (opaque RGB PNGs), `LaunchLogo.imageset/`, `WarmPaper.colorset/`, `LaunchScreen.storyboard` |
| macOS DMG & Windows NSIS/WiX art | `packaging/macos/dmg-background{,@2x}.png`, `packaging/windows/{nsis-header,nsis-sidebar,wix-banner,wix-dialog}.bmp` |

To regenerate all raster assets deterministically offline:

```bash
python3 packaging/generate_assets.py
```

---

## 2. Platform Identifiers & Permission Explanations

- **Android** (`src-tauri/gen/android/app/src/main/AndroidManifest.xml`):
  - `applicationId`: `studio.portfolio.creative`, `minSdk`: `24`, `targetSdk`: `35`
  - `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`
  - Permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`, `NEARBY_WIFI_DEVICES` (`neverForLocation`) for local LAN peer-to-peer sync; `READ_MEDIA_IMAGES`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE` (maxSdk 32) for importing local works; optional `CAMERA` (`required="false"`) for QR pairing; `FileProvider` (`${applicationId}.fileprovider`) for native share-sheet exports.
- **iOS** (`src-tauri/gen/apple/PortfolioStudio_iOS/Info.plist`):
  - `CFBundleIdentifier`: `studio.portfolio.creative`
  - `ITSAppUsesNonExemptEncryption`: `false`, `NSAppTransportSecurity.NSAllowsArbitraryLoads`: `false`
  - `NSPhotoLibraryUsageDescription`: explains importing selected photos/artwork offline.
  - `NSCameraUsageDescription`: explains scanning a peer's QR code for local group sync.
  - `NSLocalNetworkUsageDescription` + `NSBonjourServices` (`_portfolio-sync._tcp`): explains LAN discovery for peer-to-peer sync without a cloud server.
- **macOS** (`src-tauri/gen/apple/PortfolioStudio_macOS/Info.plist` & `PortfolioStudio.entitlements`):
  - `CFBundleIdentifier`: `studio.portfolio.creative`, `LSMinimumSystemVersion`: `11.0`
  - App Sandbox enabled (`com.apple.security.app-sandbox`), `files.user-selected.read-write`, `network.client`, `network.server` (for local LAN sync).

---

## 3. Target Build Recipes, Outputs & Signing Prerequisites

No secrets, keystores, certificates, or team IDs are committed. All signing inputs must be supplied by the CI/release environment.

### Android (`.apk` & `.aab`)
- **Prerequisites:** JDK 17, Android SDK (API 35) & NDK (`r26+`), Rust targets `aarch64-linux-android`, `armv7-linux-androideabi`, `x86_64-linux-android`, `i686-linux-android`.
- **Signing Environment Variables (Release):**
  - `ANDROID_KEYSTORE_PATH` — path to `.jks`/`.keystore` file
  - `ANDROID_KEYSTORE_PASSWORD` — keystore password
  - `ANDROID_KEY_ALIAS` — signing key alias
  - `ANDROID_KEY_PASSWORD` — key password
- **Build Command:** `./packaging/build-android.sh`
- **Outputs:**
  - `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`
  - `src-tauri/gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab`

### iOS (`.ipa`)
- **Prerequisites:** macOS host with Xcode 15+, iOS SDK, Rust targets `aarch64-apple-ios`, `aarch64-apple-ios-sim`.
- **Signing Environment Variables:**
  - `APPLE_TEAM_ID` — Apple Developer Team ID
  - `APPLE_SIGNING_IDENTITY` — Apple Distribution certificate common name
  - `APPLE_PROVISIONING_PROFILE` — App Store / Ad-Hoc provisioning profile UUID or name
- **Build Command:** `./packaging/build-ios.sh` (uses `src-tauri/gen/apple/ExportOptions.plist`)
- **Output:** `src-tauri/gen/apple/build/arm64/Portfolio Studio.ipa`

### macOS (`.app` & `.dmg`)
- **Prerequisites:** macOS host with Xcode Command Line Tools, Rust targets `aarch64-apple-darwin`, `x86_64-apple-darwin`.
- **Signing & Notarization Environment Variables:**
  - `APPLE_SIGNING_IDENTITY` — Developer ID Application certificate
  - `APPLE_ID`, `APPLE_PASSWORD` (app-specific password), `APPLE_TEAM_ID` — for `notarytool` stapling
- **Build Command:** `./packaging/build-macos.sh`
- **Outputs:**
  - `src-tauri/target/universal-apple-darwin/release/bundle/dmg/Portfolio Studio_0.1.0_universal.dmg`
  - `src-tauri/target/universal-apple-darwin/release/bundle/macos/Portfolio Studio.app`

### Windows (`.exe` NSIS & `.msi` WiX)
- **Prerequisites:** Windows host with MSVC Build Tools, WebView2, WiX Toolset v3/v4, NSIS, Rust target `x86_64-pc-windows-msvc`.
- **Signing Environment Variables:**
  - `WINDOWS_CERTIFICATE_THUMBPRINT` — Authenticode code-signing certificate thumbprint (or CI `signtool` step)
  - `TAURI_SIGNING_PRIVATE_KEY` (optional, if updater artifacts are signed)
- **Build Command:** `pwsh -File packaging/build-windows.ps1`
- **Outputs:**
  - `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Portfolio Studio_0.1.0_x64-setup.exe`
  - `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/msi/Portfolio Studio_0.1.0_x64_en-US.msi`
