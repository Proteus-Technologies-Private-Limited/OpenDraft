#!/bin/bash
#
# Check that the Linux program ships without debug info.
#
# Cargo.toml keeps it for Android, and on Linux it more than doubles the
# installed program (73.8 MB in 2.20.0, 35 MB without it). release.yml turns it
# off with CARGO_PROFILE_RELEASE_STRIP; nothing else would notice that setting
# getting lost, so read it back off the program.
#
# Optional argument: a path to the program. Defaults to the release build.

set -euo pipefail

PROGRAM="${1:-src-tauri/target/release/opendraft}"
if [ ! -f "$PROGRAM" ]; then
  echo "::error::No program to verify at $PROGRAM."
  exit 1
fi

SECTIONS=$(readelf --section-headers --wide "$PROGRAM")
if grep -qE '\.z?debug_(info|line|str)' <<< "$SECTIONS"; then
  echo "::error::$PROGRAM still carries debug info. Is CARGO_PROFILE_RELEASE_STRIP=debuginfo set for the Linux build?"
  exit 1
fi

echo "Verified: $PROGRAM carries no debug info ($(stat -c %s "$PROGRAM") bytes)."
