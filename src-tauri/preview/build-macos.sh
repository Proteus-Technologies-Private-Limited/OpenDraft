#!/bin/bash
# Builds and signs the Quick Look extension into dist/OpenDraftPreview.appex.
# Tauri runs this before bundling (tauri.macos.conf.json) and copies the result
# into the app. It signs the app but nothing inside PlugIns, so the extension
# is signed here, with its own entitlements.
set -euo pipefail
cd "$(dirname "$0")"

TARGET="${TAURI_ENV_TARGET_TRIPLE:-$(rustc -vV | sed -n 's/^host: //p')}"
case "$TARGET" in
    aarch64-*) ARCH=arm64 ;;
    *) ARCH=x86_64 ;;
esac
# Older than macOS 12, HTML previews from an extension do not exist; macOS then
# ignores the extension and the app is unaffected.
export MACOSX_DEPLOYMENT_TARGET=12.0

cargo rustc --release --locked --lib --crate-type staticlib --target "$TARGET" --target-dir target

APPEX=dist/OpenDraftPreview.appex
rm -rf "$APPEX"
mkdir -p "$APPEX/Contents/MacOS"
xcrun clang -arch "$ARCH" -Os -Wall -Werror -fobjc-arc -fapplication-extension \
    macos/PreviewProvider.m "target/$TARGET/release/libopendraft_preview.a" \
    -framework Foundation -framework Quartz -framework UniformTypeIdentifiers \
    -Wl,-e,_NSExtensionMain -Wl,-dead_strip \
    -o "$APPEX/Contents/MacOS/OpenDraftPreview"

VERSION="$(plutil -extract version raw ../tauri.conf.json)"
cp macos/Info.plist "$APPEX/Contents/Info.plist"
plutil -insert CFBundleShortVersionString -string "${VERSION%%-*}" "$APPEX/Contents/Info.plist"
plutil -insert CFBundleVersion -string "${VERSION%%-*}" "$APPEX/Contents/Info.plist"

# "-" is an ad-hoc signature, for a build without a certificate.
IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
TIMESTAMP=--timestamp
[ "$IDENTITY" = "-" ] && TIMESTAMP=--timestamp=none
codesign --force --options runtime "$TIMESTAMP" \
    --entitlements macos/preview.entitlements --sign "$IDENTITY" "$APPEX"
codesign --verify --strict "$APPEX"
