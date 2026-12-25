#!/bin/bash
# ============================================================================
# OpenDraft — Desktop Build Script (.dmg distribution)
# Builds, signs, and notarizes the app for direct download distribution.
#
# Tauri handles signing and notarization automatically when the correct
# environment variables are set. Notarization uses an App Store Connect API key,
# described by APPLE_API_KEY (key ID), APPLE_API_ISSUER and APPLE_API_KEY_PATH in
# ~/.private_keys/proteus-apple/asc-api.env (or the file named by
# OPENDRAFT_APPLE_API_ENV).
# ============================================================================

set -e

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
FRONTEND_DIR="$PROJECT_ROOT/frontend"
TAURI_DIR="$PROJECT_ROOT/src-tauri"

# Load credentials from .env
if [ -f "$PROJECT_ROOT/.env" ]; then
    set -a
    . "$PROJECT_ROOT/.env"
    set +a
fi

# Load the App Store Connect API key details
APPLE_API_ENV="${OPENDRAFT_APPLE_API_ENV:-$HOME/.private_keys/proteus-apple/asc-api.env}"
if [ -f "$APPLE_API_ENV" ]; then
    set -a
    . "$APPLE_API_ENV"
    set +a
fi
if [ -z "$APPLE_API_KEY" ] || [ -z "$APPLE_API_ISSUER" ] || [ ! -f "$APPLE_API_KEY_PATH" ]; then
    echo "Error: No App Store Connect API key for notarization."
    echo "Set APPLE_API_KEY, APPLE_API_ISSUER and APPLE_API_KEY_PATH in $APPLE_API_ENV,"
    echo "and check that the .p8 file is at that path."
    exit 1
fi
# An Apple ID left in .env may belong to another team. Drop it, so the API key is
# the only login Tauri can notarize with.
unset APPLE_ID APPLE_PASSWORD

# Signing identity — used by Tauri for app bundle. The team is set after .env is
# loaded: the certificate and the notarization must belong to the same team, so
# an older APPLE_TEAM_ID in .env must not win.
export APPLE_TEAM_ID="2T9Z3ANMK9"
APPLE_SIGNING_IDENTITY=$(security find-identity -v -p codesigning \
    | sed -n "s/.*\"\(Developer ID Application: .*(${APPLE_TEAM_ID})\)\".*/\1/p" | head -1)
if [ -z "$APPLE_SIGNING_IDENTITY" ]; then
    echo "Error: No Developer ID Application certificate for team $APPLE_TEAM_ID in the keychain."
    echo "Install the certificate with its private key (.p12), then try again."
    exit 1
fi
export APPLE_SIGNING_IDENTITY

# Detect the Rust target triple
TARGET_TRIPLE=$(rustc -vV | grep '^host:' | awk '{print $2}')
echo "=== OpenDraft Desktop Build ==="
echo "Target: $TARGET_TRIPLE"
echo "Signing: $APPLE_SIGNING_IDENTITY"
echo ""

# ── Step 1: Build the frontend ────────────────────────────────────────────────
echo ""
echo "=== Step 1/2: Building frontend ==="
cd "$FRONTEND_DIR"
npm run build

# ── Step 2: Build, sign, and notarize with Tauri ─────────────────────────────
# Tauri automatically signs all binaries and notarizes when
# APPLE_SIGNING_IDENTITY, APPLE_API_KEY, APPLE_API_ISSUER and
# APPLE_API_KEY_PATH are set in the environment.
echo ""
echo "=== Step 2/2: Building Tauri app (with signing + notarization) ==="
cd "$PROJECT_ROOT"
"$FRONTEND_DIR/node_modules/.bin/tauri" build

DMG_FILE=$(find "$TAURI_DIR/target/release/bundle/dmg" -name "*.dmg" 2>/dev/null | head -1)

echo ""
echo "=== Desktop build complete! ==="
echo "Signed + notarized .dmg: $DMG_FILE"
