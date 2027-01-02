#!/usr/bin/env bash
# Sign the local installer after Authenticode. Verify the GitHub copy on Ubuntu.
set -euo pipefail
version=${RELEASE_TAG#v}
packages=("nsis/OpenDraft_${version}_x64-setup.exe")
# WiX does not build an MSI on the experimental track.
if [[ "$version" != *-beta.* ]]; then
  packages+=("msi/OpenDraft_${version}_x64_en-US.msi")
fi
for package in "${packages[@]}"; do
  case "$1" in
    sign) bash .github/scripts/desktop-updater.sh sign "src-tauri/target/release/bundle/$package" windows-updates ;;
    verify-draft) bash .github/scripts/desktop-updater.sh verify-draft "${package##*/}" ;;
    *) exit 1 ;;
  esac
done
