# Release qualification record

This file separates checks completed in the isolated qualification lane from evidence that the publishing harness must collect. A pending item is not a pass. The lane is the app root; the harness should integrate these `tests/` files and this record under the repository's `app/` directory.

## Harness artifact expectations

For one immutable tested revision, publish a public repository release with downloadable, installable artifacts and record the exact asset URL, byte size, SHA-256, signing/distribution details, and install evidence for each row.

| Target | Required downloadable artifact | Release evidence |
| --- | --- | --- |
| Android | `.apk` | Install on a physical Android device; launch, import mixed image/audio/text works, switch all four layouts, export and reopen offline. Record device model, Android version, build/revision, artifact URL and SHA-256. |
| Android | `.aab` | Record bundle SHA-256 and successful Play-compatible bundle validation / install evidence. An AAB is not a directly installable APK. |
| iOS | Signed `.ipa` | State the signing identity and distribution scope (Ad Hoc, TestFlight/App Store, or other explicitly named scope); record provisioning profile/team, device install method and evidence. Do not describe an unsigned or simulator build as a downloadable signed IPA. |
| macOS | `.dmg` | Record signing and notarization status, supported architecture, install/launch evidence, public URL and SHA-256. |
| Windows | Installer (`.msi` or `.exe`) | Record signing status, architecture, clean install/launch/uninstall evidence, public URL and SHA-256. |

For each packaged platform, smoke test first launch with networking unavailable, local data persistence after restart, import of a mixed set, each layout, portfolio export opened as a local file with image lightbox and audio playback, and group sync between two real devices on a local network. Record any platform-specific limitation as a failure or explicit pending item.

## Local lane checks

| Check | Result | Evidence |
| --- | --- | --- |
| Frontend unit and integration suite | **PASS** | `npm test` — 11 files, 45 tests passed, including import/restart, malicious content, replication rules, and two-peer in-memory group flows. |
| Release acceptance smoke | **PASS (automated only)** | `tests/acceptance/release.test.ts` exercises a mixed portfolio and each of the four rendered layouts using local data. |
| Release boundary checks | **PASS (targeted assertions only)** | `tests/security/release-boundary.test.ts` checks production UI source for eval/raw HTML sinks, default Tauri capabilities, local-only CSP connections, and bound SQL parameters. This is not a SAST result. |
| Frontend production build | **PASS** | `npm run build` — TypeScript check and Vite production bundle completed. |
| Production dependency audit | **PASS** | `npm audit --omit=dev` — 0 vulnerabilities. |
| Full dependency audit | **FAIL / release blocker** | `npm audit` reports 3 development dependency vulnerabilities (1 moderate, 2 critical) in the Vitest / `tinypool` tree; the suggested fix is a breaking Vitest major upgrade. Resolve or document harness risk acceptance before release. |
| Rust / Tauri tests and packaging | **BLOCKED** | `cargo test --manifest-path src-tauri/Cargo.toml --offline` cannot parse the manifest: duplicate `sha2` key at `src-tauri/Cargo.toml:25`. Fix is outside this slice's file ownership. No Rust test or native package pass is claimed. |
| Native target availability on this lane | **NOT AVAILABLE** | Host is Linux x86_64; installed Rust target list contains only `x86_64-unknown-linux-gnu`. No Android, iOS, macOS, or Windows native packaging or install was run here. |

The TypeScript group tests use an in-memory bridge and establish simulated state/flow behavior only. They are not proof of cross-device transport, QR scanning, network permissions on target OSes, or two-device sync. Physical device evidence remains required.

## Actual publication and release verification

**Status: PENDING.** This lane cannot verify assets that have not yet been published. The harness must fill these fields from the published release and verify the downloads against the same immutable revision used for qualification. Do not infer success from a configured build matrix or a workflow upload step.

| Evidence | Status | Record after publication |
| --- | --- | --- |
| Public repository and release page | Pending | Repository URL, release/tag, immutable revision, publication timestamp |
| Tested source revision | Pending | Commit SHA that includes the full integrated source and these qualification tests |
| SAST | Pending | Harness job URL, scanner/version, exact revision, result and findings disposition |
| Android APK | Pending | Download URL, SHA-256, size, install device/OS and smoke result |
| Android AAB | Pending | Download URL, SHA-256, size and bundle validation/install evidence |
| Signed iOS IPA | Pending | Download URL, SHA-256, size, signing identity, distribution scope/profile, install device and smoke result |
| macOS DMG | Pending | Download URL, SHA-256, size, architecture, signing/notarization and install result |
| Windows installer | Pending | Download URL, SHA-256, size, architecture, signing and install result |
| Real-device offline and cross-device evidence | Pending | Device models/OS versions, network conditions, scenario results and linked logs/screenshots |

After publication, independently download every asset, recompute SHA-256, compare it to the release metadata, and confirm the installed app reports or otherwise maps to the recorded tested revision. Any missing asset, hash mismatch, failed target install, unresolved SAST blocker, or missing real-device evidence keeps the corresponding release claim pending or failed.
