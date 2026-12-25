#!/bin/bash
# ============================================================================
# OpenDraft — Mac App Store Build Script
# Builds, signs, and packages the app for App Store submission.
# ============================================================================

set -e

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
FRONTEND_DIR="$PROJECT_ROOT/frontend"
TAURI_DIR="$PROJECT_ROOT/src-tauri"
ENTITLEMENTS_DIR="$TAURI_DIR/entitlements"
PROVISION_PROFILE="$PROJECT_ROOT/certificates/OpenDraft_macOS_App_Store.provisionprofile"

APP_SIGN_ID="Apple Distribution: PROTEUS TECHNOLOGIES PRIVATE LIMITED (2T9Z3ANMK9)"
INSTALLER_SIGN_ID="3rd Party Mac Developer Installer: PROTEUS TECHNOLOGIES PRIVATE LIMITED (2T9Z3ANMK9)"

echo "=== OpenDraft App Store Build ==="
echo ""

# Step 1: Build frontend
echo "=== Step 1/5: Building frontend ==="
cd "$FRONTEND_DIR"
npm run build

# Step 2: Build Tauri app (unsigned — we re-sign below)
echo ""
echo "=== Step 2/5: Building Tauri app ==="
cd "$PROJECT_ROOT"
APPLE_SIGNING_IDENTITY="-" "$FRONTEND_DIR/node_modules/.bin/tauri" build --bundles app

APP_PATH="$TAURI_DIR/target/release/bundle/macos/OpenDraft.app"

# Ensure bundle ID matches App Store registration and provisioning profile
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.proteus.opendraft" \
    "$APP_PATH/Contents/Info.plist"
echo "  Bundle ID set to com.proteus.opendraft"

# The Quick Look extension needs an App ID and provisioning profile of its own
# before the store accepts it (docs/RELEASE.md).
rm -rf "$APP_PATH/Contents/PlugIns"

# Step 3: Sign with App Store identity and entitlements
echo ""
echo "=== Step 3/5: Signing for App Store ==="

# Sign main binary
echo "  Signing main binary..."
codesign --force --options runtime \
    --entitlements "$ENTITLEMENTS_DIR/app.entitlements" \
    --sign "$APP_SIGN_ID" \
    "$APP_PATH/Contents/MacOS/opendraft"

# Sign the entire .app bundle
echo "  Signing app bundle..."
codesign --force --deep --options runtime \
    --entitlements "$ENTITLEMENTS_DIR/app.entitlements" \
    --sign "$APP_SIGN_ID" \
    "$APP_PATH"

# Verify
echo "  Verifying signature..."
codesign --verify --deep --strict --verbose=2 "$APP_PATH"

# Step 4: Embed provisioning profile
echo ""
echo "=== Step 4/5: Embedding provisioning profile ==="
if [ ! -f "$PROVISION_PROFILE" ]; then
    echo "ERROR: Provisioning profile not found at: $PROVISION_PROFILE"
    exit 1
fi
cp "$PROVISION_PROFILE" "$APP_PATH/Contents/embedded.provisionprofile"

# Re-sign after embedding profile
codesign --force --deep --options runtime \
    --entitlements "$ENTITLEMENTS_DIR/app.entitlements" \
    --sign "$APP_SIGN_ID" \
    "$APP_PATH"

# Step 5: Build .pkg installer
echo ""
echo "=== Step 5/5: Building .pkg installer ==="
PKG_OUTPUT="$PROJECT_ROOT/OpenDraft.pkg"
productbuild --component "$APP_PATH" /Applications \
    --sign "$INSTALLER_SIGN_ID" \
    "$PKG_OUTPUT"

echo ""
echo "=== App Store build complete! ==="
echo "Package: $PKG_OUTPUT"
echo ""
echo "Next steps:"
echo "  1. Upload with: xcrun altool --upload-app --file OpenDraft.pkg --type macos --apple-id kandarp.baghar@proteustech.co --team-id 2T9Z3ANMK9"
echo "  2. Or use the Transporter app from the Mac App Store"
echo "  3. Select the build in App Store Connect and submit for review"
