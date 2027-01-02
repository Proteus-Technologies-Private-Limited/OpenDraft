#!/usr/bin/env bash
# Only called for direct Apple Silicon and modern Intel downloads.
set -euo pipefail
: "${OPENDRAFT_UPDATER_PUBLIC_KEY:?Missing public key}"

if [[ "$1" == configure ]]; then
  command -v minisign >/dev/null || brew install minisign
  exec bash .github/scripts/desktop-updater.sh configure
fi

# Sign only after Tauri has finished with the Developer ID key and notarization.
: "${TAURI_SIGNING_PRIVATE_KEY:?Missing updater signing key}"
target=$1
out=$2
case "$target" in
  aarch64) bundle=src-tauri/target/release/bundle/macos; arch=arm64 ;;
  x64) bundle=src-tauri/target/x86_64-apple-darwin/release/bundle/macos; arch=x86_64 ;;
  *) echo "Unexpected updater target" >&2; exit 1 ;;
esac
version=${RELEASE_TAG#v}
app="$bundle/OpenDraft.app"
name="OpenDraft_${version}_${target}"
archive="$out/$name.app.tar.gz"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
lipo -verify_arch "$arch" "$app/Contents/MacOS/opendraft"
codesign --verify --deep --strict "$app"
xcrun stapler validate "$app"
COPYFILE_DISABLE=1 tar -czf "$archive" -C "$bundle" OpenDraft.app
bash .github/scripts/desktop-updater.sh sign "$archive" "$out"
bash .github/scripts/desktop-updater.sh verify "$archive"
