#!/usr/bin/env bash
# Build with the public key only. The signing step runs after packaging.
set -euo pipefail
: "${OPENDRAFT_UPDATER_PUBLIC_KEY:?Missing public key}"

if [[ "$1" == configure ]]; then
  node <<'NODE'
const fs = require('node:fs');
const path = 'src-tauri/tauri.conf.json';
const config = JSON.parse(fs.readFileSync(path));
config.build.features = [...(config.build.features || []), 'desktop-updater'];
config.plugins.updater = {
  pubkey: process.env.OPENDRAFT_UPDATER_PUBLIC_KEY.trim(),
  requireSignedVersion: true,
};
fs.writeFileSync(path, JSON.stringify(config, null, 2));
NODE
  exit 0
fi

version=${RELEASE_TAG#v}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-beta\.[0-9]+)?$ ]] || exit 1
file=$2
asset=$(basename "$file")
[[ "$asset" == "OpenDraft_${version}_"* ]] || exit 1
case "$asset" in
  *.app.tar.gz) name=${asset%.app.tar.gz} ;;
  *.exe|*.msi|*.AppImage) name=${asset%.*} ;;
  *) exit 1 ;;
esac

manifest() {
  node - "$1" "$version" <<'NODE'
const fs = require('node:fs');
const [file, version] = process.argv.slice(2);
const url = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/v${version}/${require('node:path').basename(file)}`;
const signature = fs.readFileSync(file + '.sig', 'utf8').trim();
console.log(JSON.stringify({ version, url, signature }, null, 2));
NODE
}

if [[ "$1" == sign ]]; then
  : "${TAURI_SIGNING_PRIVATE_KEY:?Missing updater signing key}"
  out=$3
  mkdir -p "$out"
  frontend/node_modules/.bin/tauri signer sign --app-version "$version" "$file"
  manifest "$file" > "$out/$name.json"
  if [[ ! "$file.sig" -ef "$out/$asset.sig" ]]; then
    mv "$file.sig" "$out/$asset.sig"
  fi
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
case "$1" in
  verify-draft)
    # Check the bytes attached to the release, including any repackaging.
    gh release download "$RELEASE_TAG" --repo "$GITHUB_REPOSITORY" --dir "$tmp" \
      --pattern "$asset" --pattern "$asset.sig" --pattern "$name.json"
    file="$tmp/$asset" ;;
  verify) ;;
  *) exit 1 ;;
esac
manifest "$file" > "$tmp/expected.json"
cmp "$tmp/expected.json" "$(dirname "$file")/$name.json"
printf '%s' "$OPENDRAFT_UPDATER_PUBLIC_KEY" | base64 -d > "$tmp/key.pub"
base64 -d < "$file.sig" > "$tmp/signature"
minisign -Vm "$file" -p "$tmp/key.pub" -x "$tmp/signature"
awk -F '\t' -v v="version:$version" 'NR == 3 { sub(/\r$/, ""); ok = ($NF == v) } END { exit !ok }' "$tmp/signature"
