# OpenDraft — Claude Instructions

## Open-Core Architecture

OpenDraft is open source (MIT license). Features built outside this repository reach it as plugins, add-ons or host apps through the plugin system, without modifying core code.

### Plugin System

The core exposes a plugin architecture so features can be added from other repositories without modifying core code:

- **Frontend:** `frontend/src/plugins/registry.ts` — `pluginRegistry.register()` to add menu items, sidebar panels, routes, editor extensions, and `importers` / `exporters` / `reports`
- **Backend:** `backend/app/plugins.py` — `register_router()` and `register_hook()` for API routes and lifecycle hooks
- **Integration points:** MenuBar appends plugin menu items, App.tsx renders plugin routes, ScreenplayEditor renders plugin panels and editor extensions
- **Building a plugin in another repo:** `docs/PLUGIN_DEVELOPMENT.md` is the guide to hand a coding agent (contract, slots, host wiring, platform limits, rules)
- **Runtime plugins (web):** a plugin is a folder in `backend/plugins/<id>/` (`plugin.json`, `index.js`, `index.css`; or `OPENDRAFT_PLUGINS_DIR`), listed at `/api/plugins` and served from `/plugins/` (`backend/app/frontend_plugins.py`). The web app loads them before first render (`frontend/src/plugins/runtimeLoader.ts`), sharing React/TipTap/i18next and four core modules (registry, host services — `pickFile`, `insertFountain` in `plugins/host.ts` — i18n, Toast) as `__ODP_*` globals (`runtimeHost.ts`, API version 1); a broken plugin is logged and skipped, never stops startup. Add/remove = copy/delete the folder; `backend/static` is never touched
- **Build-time plugins:** `OPENDRAFT_PLUGINS=<entry.ts>` on any core build (`npm run dev/build`, `tauri build`, Android, `build-ios-device.sh`) compiles a plugin from another folder into the app (`frontend/vite.plugins.ts`, imported first by `main.tsx` via `virtual:opendraft-plugins`). Unset = no change. This is how a plugin reaches the desktop and mobile apps; OD-Sidekick (sibling repo) is the worked example. **Release CI builds OD-Sidekick, OD-Scribe and OD-TalkingBook into every platform**, including the Docker web app. The `plan` job pins one commit of each, each build job checks them out into `build-plugins/` (git-ignored apart from its README) and runs `npm ci` for Scribe's own packages, and the workflow-level `OPENDRAFT_PLUGINS` names all three entries — `OPENDRAFT_PLUGINS_WINDOWS` is the same list with `;` for the Windows build (`docs/RELEASE.md`). Don't also copy an add-on's source into core, or it is built in twice
- **Plugin document data:** `pluginRegistry.getDocumentData/setDocumentData/subscribeDocumentData` keep a plugin's JSON inside the script (`_pluginData`; `stores/pluginDataStore.ts`, `utils/pluginData.ts`), carried through save, .odraft, FDX, Fountain and collab. Plugins store data this way, never as custom nodes/marks
- **Importers** join every import path through `utils/importScreenplay.ts` (`importExtensions()`, `isBinaryImportExtension()` …) — a plugin can add a format but never take over a built-in one. **Exporters** are listed under File → Export. **Reports** return a `ReportTable` and appear in Tools → Analytics → Reports beside the built-in ones (`utils/scriptReports.ts`), with the same CSV and PDF export

### Key Rules

- **Keep product-specific or paid features out of this repo** — they belong in the plugin or host that offers them
- Plugin architecture changes (registry, hooks, extension points) belong HERE, described generically and justified on their own merits
- Bug fixes to existing features go HERE, so every app and host built on OpenDraft gets them
- The `pluginRegistry` import in MenuBar, App.tsx, and ScreenplayEditor is how plugins add features at runtime
- **Never name a downstream product, host or private plugin** in new code, comments, docs, tests, commit messages, PR titles or descriptions. Public add-ons built for OpenDraft (OD-Sidekick, OD-Scribe, OD-TalkingBook) are fine to name

---

## macOS Desktop Build — Code Signing & Notarization

The macOS `.dmg` is built via **GitHub Actions** (in `.github/workflows/release.yml`), same as Windows, Linux, and Android. It is signed and notarized automatically when the correct GitHub secrets are configured.

### GitHub Secrets for macOS

| Secret | Description |
|--------|-------------|
| `APPLE_CERTIFICATE` | Base64-encoded `.p12` file containing the Developer ID Application certificate + private key |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the `.p12` file |
| `APPLE_SIGNING_IDENTITY` | `Developer ID Application: PROTEUS TECHNOLOGIES PRIVATE LIMITED (2T9Z3ANMK9)` |
| `APPLE_ID` | Apple ID email for notarization |
| `APPLE_TEAM_ID` | `2T9Z3ANMK9` |
| `APPLE_PASSWORD` | App-specific password from appleid.apple.com |

### How to export the certificate as `.p12`

1. Open Keychain Access, find `Developer ID Application: PROTEUS TECHNOLOGIES PRIVATE LIMITED`
2. Right-click → Export Items → save as `.p12` with a password
3. Base64-encode: `base64 -i certificate.p12 | pbcopy`
4. Paste into the `APPLE_CERTIFICATE` GitHub secret

### Local build (optional)

`./build-desktop.sh` can still build a signed `.dmg` locally if the Developer ID certificate is in your keychain. It notarizes with an App Store Connect API key: `APPLE_API_KEY` (key ID), `APPLE_API_ISSUER` and `APPLE_API_KEY_PATH`, read from `~/.private_keys/proteus-apple/asc-api.env` or the file named by `OPENDRAFT_APPLE_API_ENV`. `build-ios-device.sh` signs with the same key, and falls back to the accounts signed in to Xcode without it. The device must be registered with the team.

### Common mistakes to avoid

- **Never skip signing/notarization** — unsigned `.dmg` files trigger "damaged and can't be opened" on user machines
- Use **Developer ID Application** certificate for direct distribution (not "3rd Party Mac Developer" — that's for App Store only)
- The App Store build (`build-appstore.sh` locally, or `build-mac-appstore` CI job) uses different certificates. Don't mix them up.

## macOS App Store Build (CI)

The macOS `.pkg` for the Mac App Store is built via **GitHub Actions** (in `.github/workflows/release.yml`, the `build-mac-appstore` job). This runs **in addition to** the direct distribution `.dmg` build — both are produced on every release.

### How it works

1. Builds the Tauri app unsigned (`APPLE_SIGNING_IDENTITY="-"`)
2. Re-signs with Apple Distribution certificate and App Store entitlements
3. Embeds the macOS provisioning profile
4. Packages as `.pkg` with the Mac Installer certificate
5. Uploads to App Store Connect via API key

### GitHub Secrets for macOS App Store

Reuses `IOS_CERTIFICATE` (Apple Distribution) and `APPSTORE_API_KEY*` secrets. Additional secrets:

| Secret | Description |
|--------|-------------|
| `MAC_INSTALLER_CERTIFICATE` | Base64-encoded `.p12` of "3rd Party Mac Developer Installer" or "Mac Installer Distribution" certificate |
| `MAC_INSTALLER_CERTIFICATE_PASSWORD` | Password for the `.p12` file |
| `MAC_APPSTORE_PROVISION_PROFILE` | Base64-encoded `.provisionprofile` for macOS App Store |

### Local build (optional)

`./build-appstore.sh` can still build locally if you have Apple credentials in Keychain.

## Promotion & Articles

Promotion materials (blog posts, articles, social media content) go in `Promotion/posts/` in the project root — **not** in `docs/`.

---

## Changes Go Through Pull Requests

Every change reaches `main` through a pull request: branch off an up-to-date
`main`, push the branch, open a PR, merge it. The "Protect main" ruleset rejects
direct pushes to `main` for everyone — the admin bypass only applies inside a
PR, and no approval is required, so you can merge your own. Never push to
`main` directly or look for a way round the rule. Tags are not covered, so
release tags still push as before.

`main` is 3.0 and `2.x` is the released version. A fix for both goes into `2.x`
first, by PR, and then `2.x` is merged into `main` by PR. `user-manual/` on
`main` is the 2.x manual, which released apps download from there: never put
3.0 text in it, or 2.x text in `user-manual-3/`. See `docs/RELEASE.md`, "The 2.x
and 3.0 lines".

---

## Release Process

See `docs/RELEASE.md` for the full checklist. Key points:
- Use `./release.sh X.Y.Z` to automate the full release
- `./release.sh X.Y.Z-beta.N` cuts an experimental release: a GitHub pre-release (never Latest, main untouched), TestFlight's public beta group and Play's `beta` track. Store build numbers come from the `plan` job's scheme for every release — never fall back to Tauri's default (`docs/RELEASE.md`, "Experimental releases")
- GitHub Actions builds **all platforms**: macOS (.dmg), Windows (.exe/.msi), Linux (.deb/.AppImage), Android (.apk/.aab), iOS (.ipa)
- macOS builds are signed and notarized via Apple secrets in GitHub
- Update "What's New" content in MenuBar.tsx and user-manual before releasing
- **Every beta must add to What's New**: `X.Y.Z-beta.N` needs an item in the `vX.Y.Z` entry in MenuBar.tsx that the previous beta's tag did not have (the first beta: a non-empty entry). `release.sh` and the `plan` job refuse it otherwise (`release-notes.py --check`, `docs/RELEASE.md` "Every beta says what is new in it")
- **Never name another mobile platform in an app's UI text** — no "Android" anywhere the iOS or Mac app shows it, and no "iOS", "iPhone" or "iPad" anywhere the Android app shows it. This covers release notes, What's New, the user manual, store notes, translations, toasts and dialogs. App Review rejects it under guideline 2.3.10, and store reviewers treat the reverse the same way. Write platform-neutral words ("phones and tablets", "the mobile app"), or gate the text by platform: `<NotOnApple>` in MenuBar.tsx and `data-platform="android"` in the manual for Android-only wording. See `docs/RELEASE.md` step 3

---

## Android Build

The Android `.apk` and `.aab` are built via **GitHub Actions** (in `.github/workflows/release.yml`, the `build-android` job). There is no local Android build — the CI runner provides the SDK, NDK, and Rust cross-compilation targets.

### How it works

1. CI runs `tauri android init` to generate the Gradle project (since `src-tauri/gen/` is gitignored)
2. Patches `tauri.conf.json` to remove `externalBin` (no Python sidecar on Android — the app uses local SQLite)
3. If signing secrets are configured, patches `build.gradle.kts` with release signing config
4. Builds both `.apk` (sideloadable) and `.aab` (Play Store)
5. Uploads renamed artifacts (`OpenDraft_X.Y.Z_android.apk/aab`, plus `OpenDraft_X.Y.Z_android_arm64-v8a.apk`) to the GitHub Release

### The APKs carry no proprietary code

The `.aab` (Play) and the `.apk`s (GitHub, sideloading, IzzyOnDroid) differ:
only the bundle, built with `OPENDRAFT_PLAY_BUILD=1`, links Google's Play review
library (`android-src/play/PlayReview.kt`) and keeps native debug symbols. The
APKs are stripped and have no dependency-info block.
`.github/scripts/verify-android-distribution.py` fails the release if either
side regresses. Never add a Google or other proprietary library to the APK; put
Play-only code under `android-src/play/`. See `docs/RELEASE.md`, "Android: the
Play bundle and the GitHub APKs".

### 16 KB memory page support (required by Google Play)

Apps targeting Android 15+ must ship native libraries laid out for 16 KB memory
pages; Play has refused updates without it since November 2025. NDK 27's linker
still defaults to 4 KB, so `src-tauri/build.rs` passes
`-Wl,-z,max-page-size=16384` for Android targets.

That flag lives in `build.rs`, **not** in `.cargo/config.toml`: the Tauri CLI
sets `CARGO_TARGET_<TRIPLE>_RUSTFLAGS` for every Android build, and that
environment variable replaces a target's rustflags from config rather than
merging with them, so anything written there is dropped silently.

The `Verify native libraries are 16 KB page aligned` CI step reads the alignment
back off the built APK and fails the release if it regresses. To check by hand:

```bash
$NDK_HOME/toolchains/llvm/prebuilt/*/bin/llvm-readelf -l libopendraft_lib.so | grep LOAD
# the last column must be 0x4000, not 0x1000
```

### Compiling the Android Rust before a release

`.github/workflows/test.yml` type-checks `src-tauri` against
`aarch64-linux-android` on every push and pull request. The desktop jobs build
for the host, so without it every `#[cfg(target_os = "android")]` block — the
JNI behind export, print, the file picker and backups — first compiles inside
`build-android`, during a release, on the one workflow that cannot be re-run
without a tag.

It is `cargo check`, not a build: no Gradle, no APK, nothing about Kotlin or
R8. Two things it needs that a desktop check does not, and that the Tauri CLI
would otherwise set:

- `CC_aarch64_linux_android` and friends pointing into the NDK. cc-rs looks for
  `aarch64-linux-android-clang`, which no NDK ships, so C build scripts (ring's
  among them) fail before any OpenDraft code is reached.
- A real `frontend/dist`, because `tauri::generate_context!()` embeds it at
  compile time.

The NDK version is pinned to the one `build-android` uses. Keep the two in step.

### GitHub Secrets for Android signing

For unsigned builds (testing), no secrets are needed. For signed/production builds, add these repository secrets:

| Secret | Description |
|--------|-------------|
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded release keystore (`base64 -i release.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias (e.g., `opendraft`) |
| `ANDROID_KEY_PASSWORD` | Key password |

### Generate a keystore (one-time)

```bash
keytool -genkey -v -keystore opendraft-release.keystore \
  -alias opendraft -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=OpenDraft, O=Proteus Technologies"
base64 -i opendraft-release.keystore | pbcopy  # copy to clipboard for GitHub secret
```

### Local Android development (optional)

Requires Android Studio (or SDK command-line tools), NDK 27, and Rust Android targets:
```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
cd frontend && npx tauri android init && npx tauri android build --apk
```

---

## Linux Build — AppImage

The `.deb`, `.rpm` and `.AppImage` come out of the `ubuntu-22.04` leg of
`build-desktop`. The AppImage then gets repacked before it ships.

### Why the AppImage is repacked

linuxdeploy (which the Tauri AppImage bundler drives) walks `ldd` and copies
every dependency into `AppDir/usr/lib` — including `libwayland-client.so.0`. It
does **not** bundle Mesa: `libEGL` always comes from the user's machine. Since
`AppRun` puts `AppDir/usr/lib` ahead of the system path, the host's own
`libEGL_mesa` gets resolved against our Ubuntu 22.04 `libwayland-client`, fails
to find symbols it needs (`wl_fixes_interface`,
`wl_display_create_queue_with_name`, `wl_display_dispatch_queue_timeout`), and
`libEGL` reports `EGL_BAD_PARAMETER`. WebKit is left with no renderer and the
window comes up blank white — reported from Arch + GNOME/Wayland as issue #113.
`GDK_BACKEND=x11` is already set by linuxdeploy's GTK hook, so this bites under
XWayland too; it is a bundled-library problem, not a Wayland-backend one.

`libwayland` is host-ABI-coupled for exactly this reason and sits on the
upstream AppImage excludelist — the linuxdeploy build Tauri fetches just misses
it. Every desktop that can run a GTK3 app already ships it, so removing ours is
strictly a fix.

- `.github/scripts/fix-appimage-wayland.sh` strips `libwayland-*` and repacks
- `.github/scripts/verify-appimage-wayland.sh` fails the release if any come back
- `.github/scripts/appimage-squashfs.py` reads the offset, compressor and block
  size out of the file, shared by both

The repack reuses the AppImage's **own** runtime (the ELF prefix the file
already starts with) and the compressor recorded in its superblock, so it needs
neither appimagetool nor FUSE, and the runtime that will mount the result is
reading exactly the format it wrote. Hardcoding gzip instead of the zstd Tauri
uses cost 10 MB.

`tauri-action` uploads the AppImage itself, so the repacked file is re-uploaded
over the draft asset afterwards.

### Testing the Linux AppImage without a Linux machine

Both scripts take a release version or a path, exit non-zero on the bug, and
need only Docker — no VM, no GPU, no Wayland compositor. They run under x86
emulation on an Apple Silicon Mac and natively (much faster) on any x86_64
Linux box or free cloud shell.

```bash
./test-script/repro_issue_113_egl.sh [version | path.AppImage]      # ~1 min
./test-script/launch_appimage_headless.sh [version | path.AppImage] # ~5 min
```

The first loads a current Arch Mesa's EGL driver against the AppImage's bundled
`libwayland-client` and diffs the symbols — quick enough for the inner loop.
The second boots the real app under Xvfb in the same container, screenshots it
to `test-script/output/issue-113/`, and fails on either an `EGL_BAD_PARAMETER`
in the log or a near-flat screenshot. Mesa falls back to software rendering
there, which is fine: the bug is library resolution during EGL driver load, not
anything the GPU does. On a native runner set `SETTLE_SECONDS=45`.

Run at least the second one against a fresh build after touching anything in
the Linux bundle path.

### The same test in CI

`.github/workflows/test-appimage.yml` is a `workflow_dispatch` job that runs
both scripts on a GitHub runner and uploads the screenshot and console log as
artifacts. Give it a released version to test that release, or leave `version`
empty to build the AppImage from the branch first. Untick `repack` to skip the
Wayland strip and confirm the test still catches the bug.

The job runs the app inside the same Arch container the local scripts use — the
runner's own Mesa is no good for this. Ubuntu builds Mesa against its own older
wayland, so even 24.04 with Mesa 25.2 loads our bundled `libwayland-client`
happily. Of the common cloud images only Debian 13, Ubuntu 25.04, Fedora 41+
and Arch reproduce it; Debian 12 and Ubuntu 22.04/24.04 do not.

---

## iOS Build

The iOS `.ipa` is built via **GitHub Actions** (in `.github/workflows/release.yml`, the `build-ios` job). It runs on a macOS runner, builds the Tauri iOS app, and uploads to both the GitHub Release and App Store Connect.

The job runs on GitHub's `xcode-27` image and selects **Xcode 27.2** (`/Applications/Xcode_27.2.app`). It must stay on an iOS 27.1+ SDK: `FoldPosture.m`, the iPhone Duo hinge bridge (#231), only compiles its hinge code against one, and `macos-26` stops at Xcode 26.6. The step fails the build if 27.2 or its iOS 27.2 SDK is missing, rather than shipping without it.

Xcode 27's SwiftPM builds with its new `swiftbuild` engine by default, which forces macOS SDK flags onto Tauri's Swift package and fails with "could not build module 'AppKit'/'UIKit'". The next step puts a `swift` shim first on `PATH` that runs `swift build --build-system native`; local Xcode 27 builds need the same shim. v2.13.0's first run failed here before it was added.

### How it works

1. CI runs `tauri ios init` to generate the Xcode project (since `src-tauri/gen/` is gitignored)
2. Imports the Apple Distribution certificate and provisioning profile from GitHub secrets
3. Patches `tauri.conf.json` to remove `externalBin` (no Python sidecar on iOS — the app uses local SQLite)
4. Builds with `tauri ios build --export-method app-store-connect`
5. If App Store Connect API key is configured, uploads the IPA directly to App Store Connect
6. Uploads renamed artifact (`OpenDraft_X.Y.Z_ios.ipa`) to the GitHub Release

### GitHub Secrets for iOS

All secrets are required for the build to succeed:

| Secret | Description |
|--------|-------------|
| `IOS_CERTIFICATE` | Base64-encoded `.p12` containing the Apple Distribution certificate + private key |
| `IOS_CERTIFICATE_PASSWORD` | Password for the `.p12` file |
| `IOS_PROVISION_PROFILE` | Base64-encoded `.mobileprovision` file for the app |

For automatic App Store Connect upload (optional):

| Secret | Description |
|--------|-------------|
| `APPSTORE_API_KEY` | Base64-encoded App Store Connect API key (`.p8` file) |
| `APPSTORE_API_KEY_ID` | Key ID from App Store Connect (e.g., `XXXXXXXXXX`) |
| `APPSTORE_API_ISSUER_ID` | Issuer ID from App Store Connect |

### How to export the iOS certificate as `.p12`

1. Open Keychain Access, find `Apple Distribution: PROTEUS TECHNOLOGIES PRIVATE LIMITED (2T9Z3ANMK9)`
2. Right-click → Export Items → save as `.p12` with a password
3. Base64-encode: `base64 -i distribution.p12 | pbcopy`
4. Paste into the `IOS_CERTIFICATE` GitHub secret

### How to get the provisioning profile

1. Go to developer.apple.com → Certificates, Identifiers & Profiles → Profiles
2. Create or download an App Store provisioning profile for `com.proteus.opendraft`
3. Base64-encode: `base64 -i OpenDraft_AppStore.mobileprovision | pbcopy`
4. Paste into the `IOS_PROVISION_PROFILE` GitHub secret

### How to create an App Store Connect API key

1. Go to appstoreconnect.apple.com → Users and Access → Integrations → App Store Connect API
2. Click "+" to generate a new key with "App Manager" role
3. Download the `.p8` file (only available once!)
4. Base64-encode: `base64 -i AuthKey_XXXXXXXXXX.p8 | pbcopy`
5. Note the Key ID and Issuer ID shown on the page
6. Add all three values to GitHub secrets

---

## Local iOS Device Build

**Always use `./build-ios-device.sh` to build and deploy to a physical iOS device.** Do NOT run `tauri ios build` directly — Tauri overwrites Info.plist on every build, stripping file association declarations (CFBundleDocumentTypes, UTImportedTypeDeclarations). The script handles building, patching Info.plist, re-signing, re-exporting the IPA, and installing on the connected device.

```bash
./build-ios-device.sh              # build + patch + install on device
./build-ios-device.sh --no-install # build + patch only (IPA in build/patched-export/)
```

**Always build for physical device in release mode** (the script does this by default).

---

## Local iOS Simulator Build

Building and running on the iOS simulator requires specific steps. **Do NOT use `tauri ios dev`** — it tries to start a new Vite dev server which fails if one is already running (the user runs the dev server in a separate terminal).

### Steps to build and run on iPad simulator

```bash
# 1. Build the frontend first
cd frontend && npm run build && cd ..

# 2. Build the iOS app for the simulator (debug, unsigned)
APPLE_SIGNING_IDENTITY="-" frontend/node_modules/.bin/tauri ios build --target aarch64-sim --debug

# 3. Boot the simulator (pick an iPad device)
xcrun simctl boot "iPad Air 11-inch (M3)"

# 4. Install and launch
xcrun simctl install "iPad Air 11-inch (M3)" src-tauri/gen/apple/build/arm64-sim/OpenDraft.app
xcrun simctl launch "iPad Air 11-inch (M3)" com.proteus.opendraft

# 5. Bring Simulator app to front
open -a Simulator
```

### Common issues

- **"Port 5173 is already in use"** — The user's dev server is running. Never use `tauri ios dev`; always use `tauri ios build` + `simctl install`.
- **"Couldn't recognize the current folder as a Tauri project"** — Run from the project root (`/Users/kandarpbaghar/ai-projects/OpenDraft/`), not from `src-tauri/` or `frontend/`.
- **PhaseScriptExecution failed** — Same root cause as above. Use the CLI build, not Xcode's Run button directly.
- **If `src-tauri/gen/apple` doesn't exist** — Run `frontend/node_modules/.bin/tauri ios init` first.

### macOS desktop (local testing)

```bash
# Unsigned build for local testing (no Apple credentials needed):
APPLE_SIGNING_IDENTITY="-" frontend/node_modules/.bin/tauri build
# Output: src-tauri/target/release/bundle/macos/OpenDraft.app
```
