#!/usr/bin/env bash
# Only AppImages are self-contained. Leave DEB and RPM to the package manager.
set -euo pipefail
image="OpenDraft_${RELEASE_TAG#v}_amd64.AppImage"
case "$1" in
  sign) bash .github/scripts/desktop-updater.sh sign "src-tauri/target/release/bundle/appimage/$image" linux-updates ;;
  verify-draft) bash .github/scripts/desktop-updater.sh verify-draft "$image" ;;
  *) exit 1 ;;
esac
