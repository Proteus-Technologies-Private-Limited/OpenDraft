#!/usr/bin/env bash
# Only called for direct Apple Silicon and modern Intel downloads.
set -euo pipefail
: "${OPENDRAFT_UPDATER_PUBLIC_KEY:?Missing public key}"

if [[ "$1" == configure ]]; then
  command -v minisign >/dev/null || brew install minisign
  node <<'NODE'
const fs = require('node:fs');
const path = 'src-tauri/tauri.conf.json';
const config = JSON.parse(fs.readFileSync(path));
config.build.features = [...(config.build.features || []), 'mac-updater'];
config.plugins.updater = {
  pubkey: process.env.OPENDRAFT_UPDATER_PUBLIC_KEY.trim(),
  requireSignedVersion: true,
};
fs.writeFileSync(path, JSON.stringify(config, null, 2));
NODE
  exit 0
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
frontend/node_modules/.bin/tauri signer sign --app-version "$version" "$archive"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf '%s' "$OPENDRAFT_UPDATER_PUBLIC_KEY" | base64 -D > "$tmp/key.pub"
base64 -D < "$archive.sig" > "$tmp/signature"
minisign -Vm "$archive" -p "$tmp/key.pub" -x "$tmp/signature"
grep -Fq $'\tversion:'"$version" "$tmp/signature"
node - "$archive" "$version" > "$out/$name.json" <<'NODE'
const fs = require('node:fs');
const [file, version] = process.argv.slice(2);
const url = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/v${version}/${require('node:path').basename(file)}`;
const signature = fs.readFileSync(file + '.sig', 'utf8').trim();
console.log(JSON.stringify({ version, url, signature }, null, 2));
NODE
