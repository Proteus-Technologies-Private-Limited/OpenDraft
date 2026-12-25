#!/bin/bash
# ============================================================================
# OpenDraft — iOS Build Script
# Builds the iOS app, patches Info.plist with file associations,
# re-signs, re-exports the IPA, and installs on a connected device or simulator.
#
# Usage:
#   ./build-ios-device.sh                          # build + install on device
#   ./build-ios-device.sh --no-install             # build only (IPA at build/patched-export/)
#   ./build-ios-device.sh --sim                    # build + install on booted simulator
#   ./build-ios-device.sh --sim "iPhone 15"        # build + install on named simulator
# ============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# Proteus Technologies, which owns the App Store app since December 2026.
TEAM_ID="2T9Z3ANMK9"
export APPLE_DEVELOPMENT_TEAM="$TEAM_ID"
BUILD_DIR="src-tauri/gen/apple/build"

# Parse arguments
SIM_MODE=false
SIM_DEVICE=""
NO_INSTALL=false
for arg in "$@"; do
  case "$arg" in
    --sim) SIM_MODE=true ;;
    --no-install) NO_INSTALL=true ;;
    *) SIM_DEVICE="$arg" ;;
  esac
done

# ── Signing identity (device builds only) ───────────────────────────────────
# Checked before the build, so a missing certificate fails in a second rather
# than after a full release compile.
if [ "$SIM_MODE" = false ]; then
  SIGN_IDENTITY=$(security find-identity -v -p codesigning \
    | sed -n "s/.*\"\(Apple Distribution: .*(${TEAM_ID})\)\".*/\1/p" | head -1)
  if [ -z "$SIGN_IDENTITY" ]; then
    echo "Error: No Apple Distribution certificate for team $TEAM_ID in the keychain."
    echo "  Install the certificate with its private key (.p12), then try again."
    echo "  Simulator builds need no certificate: ./build-ios-device.sh --sim"
    exit 1
  fi

  # With an App Store Connect API key, Xcode fetches the development certificate
  # and profile for the team itself. Without one it uses the accounts signed in
  # under Xcode → Settings → Accounts.
  APPLE_API_ENV="${OPENDRAFT_APPLE_API_ENV:-$HOME/.private_keys/proteus-apple/asc-api.env}"
  if [ -f "$APPLE_API_ENV" ]; then
    set -a
    . "$APPLE_API_ENV"
    set +a
  fi
  XCODE_AUTH=(-allowProvisioningUpdates)
  if [ -n "$APPLE_API_KEY" ] && [ -n "$APPLE_API_ISSUER" ] && [ -n "$APPLE_API_KEY_PATH" ]; then
    if [ ! -f "$APPLE_API_KEY_PATH" ]; then
      echo "Error: App Store Connect API key not found at $APPLE_API_KEY_PATH"
      exit 1
    fi
    XCODE_AUTH+=(-authenticationKeyID "$APPLE_API_KEY"
      -authenticationKeyIssuerID "$APPLE_API_ISSUER"
      -authenticationKeyPath "$APPLE_API_KEY_PATH")
    echo "==> Signing with the App Store Connect API key for team $TEAM_ID"
  else
    echo "==> No App Store Connect API key found; using the accounts signed in to Xcode"
  fi
fi

# ── Step 1: Build the iOS app ───────────────────────────────────────────────
echo "==> Building frontend..."
cd frontend && npm run build && cd ..

# Patch tauri.conf.json for iOS (single window, no splashscreen)
echo "==> Patching tauri.conf.json for iOS..."
cp src-tauri/tauri.conf.json src-tauri/tauri.conf.json.bak
python3 -c "
import json
with open('src-tauri/tauri.conf.json') as f:
    cfg = json.load(f)
cfg['build']['beforeBuildCommand'] = ''
cfg['build']['beforeDevCommand'] = ''
cfg['bundle'].pop('externalBin', None)
cfg['app']['windows'] = [{
    'label': 'main',
    'url': 'index.html',
    'title': 'OpenDraft',
    'width': 1280,
    'height': 800,
    'resizable': True,
    'fullscreen': False,
    'visible': True
}]
with open('src-tauri/tauri.conf.json', 'w') as f:
    json.dump(cfg, f, indent=2)
"

# Restore tauri.conf.json on exit (even if build fails)
trap 'mv src-tauri/tauri.conf.json.bak src-tauri/tauri.conf.json 2>/dev/null; echo "  Restored tauri.conf.json"' EXIT

if [ "$SIM_MODE" = true ]; then
  echo "==> Building iOS app for simulator (debug, aarch64-sim)..."
  APPLE_SIGNING_IDENTITY="-" frontend/node_modules/.bin/tauri ios build --target aarch64-sim --debug
else
  echo "==> Building iOS app (release, aarch64)..."
  frontend/node_modules/.bin/tauri ios build --target aarch64
fi

# ── Step 2: Patch Info.plist with file associations ─────────────────────────
echo "==> Patching Info.plist with file association declarations..."

if [ "$SIM_MODE" = true ]; then
  APP_PATH="$BUILD_DIR/arm64-sim/OpenDraft.app"
  if [ ! -d "$APP_PATH" ]; then
    APP_PATH=$(find "$BUILD_DIR" -name "OpenDraft.app" -path "*sim*" | head -1)
  fi
  if [ ! -d "$APP_PATH" ]; then
    echo "Error: No simulator .app found in $BUILD_DIR"
    exit 1
  fi
else
  ARCHIVE=$(find "$BUILD_DIR" -maxdepth 1 -name "*.xcarchive" | head -1)
  if [ -z "$ARCHIVE" ]; then
    echo "Error: No .xcarchive found in $BUILD_DIR"
    exit 1
  fi
  APP_PATH="$ARCHIVE/Products/Applications/OpenDraft.app"
  if [ ! -d "$APP_PATH" ]; then
    echo "Error: No .app found in xcarchive"
    exit 1
  fi
fi

python3 - "$APP_PATH/Info.plist" << 'PYEOF'
import plistlib, sys

plist_path = sys.argv[1]
with open(plist_path, "rb") as f:
    plist = plistlib.load(f)

plist["LSSupportsOpeningDocumentsInPlace"] = True

# Tauri's template carries no privacy usage strings. The image inputs (Insert
# Image, title page, character profiles, beat board) are accept="image/*", so
# WKWebView offers "Take Photo" — and iOS kills the app outright the moment the
# camera is touched without this key.
plist["NSCameraUsageDescription"] = (
    "OpenDraft uses the camera when you choose Take Photo to add an image to "
    "a script, title page, character profile or beat board."
)
plist["NSPhotoLibraryUsageDescription"] = (
    "OpenDraft needs access to your photos so you can add an image to a "
    "script, title page, character profile or beat board."
)

plist["CFBundleDocumentTypes"] = [
    {"CFBundleTypeName": "Final Draft Screenplay", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Default", "LSItemContentTypes": ["com.finaldraft.fdx"]},
    {"CFBundleTypeName": "Fountain Screenplay", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Default", "LSItemContentTypes": ["com.proteus.opendraft.fountain"]},
    {"CFBundleTypeName": "OpenDraft Screenplay", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Owner", "LSItemContentTypes": ["com.proteus.opendraft.document"]},
    # Fade In and OSF. iOS matches document types by UTI alone — a
    # CFBundleTypeExtensions entry with no LSItemContentTypes, which is all
    # Tauri generates for these two, does nothing here. Without them "Open in
    # OpenDraft" never appears for a .fadein in Files (issue #64).
    {"CFBundleTypeName": "Fade In Screenplay", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Alternate", "LSItemContentTypes": ["com.kentt.fadein"]},
    {"CFBundleTypeName": "Open Screenplay Format", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Alternate", "LSItemContentTypes": ["com.proteus.opendraft.osf"]},
    {"CFBundleTypeName": "Text File", "CFBundleTypeRole": "Editor",
     "LSHandlerRank": "Alternate", "LSItemContentTypes": ["public.plain-text"]},
]

plist["UTImportedTypeDeclarations"] = [
    {"UTTypeIdentifier": "com.finaldraft.fdx", "UTTypeDescription": "Final Draft Screenplay",
     "UTTypeConformsTo": ["public.xml"],
     "UTTypeTagSpecification": {"public.filename-extension": ["fdx"], "public.mime-type": "application/xml"}},
    {"UTTypeIdentifier": "com.proteus.opendraft.fountain", "UTTypeDescription": "Fountain Screenplay",
     "UTTypeConformsTo": ["public.plain-text"],
     "UTTypeTagSpecification": {"public.filename-extension": ["fountain"], "public.mime-type": "text/plain"}},
    {"UTTypeIdentifier": "com.proteus.opendraft.document", "UTTypeDescription": "OpenDraft Screenplay",
     "UTTypeConformsTo": ["public.json"],
     "UTTypeTagSpecification": {"public.filename-extension": ["odraft"], "public.mime-type": "application/json"}},
    # Imported, not exported: the format belongs to Fade In. It is a zip
    # container, so it conforms to the archive type rather than to text — which
    # is also why it has to be read as bytes on the way in.
    {"UTTypeIdentifier": "com.kentt.fadein", "UTTypeDescription": "Fade In Screenplay",
     "UTTypeConformsTo": ["public.zip-archive"],
     "UTTypeTagSpecification": {"public.filename-extension": ["fadein"], "public.mime-type": "application/zip"}},
    {"UTTypeIdentifier": "com.proteus.opendraft.osf", "UTTypeDescription": "Open Screenplay Format",
     "UTTypeConformsTo": ["public.xml"],
     "UTTypeTagSpecification": {"public.filename-extension": ["osf"], "public.mime-type": "application/xml"}},
]

with open(plist_path, "wb") as f:
    plistlib.dump(plist, f)
print(f"  Patched: {plist_path}")
PYEOF

# ── Step 3+4+5: Re-sign, re-export, install ───────────────────────────────
if [ "$SIM_MODE" = true ]; then
  # Simulator: no signing needed, just install directly
  if [ "$NO_INSTALL" = true ]; then
    echo "==> Done (--no-install). App at: $APP_PATH"
    exit 0
  fi

  # Boot simulator if device name provided
  if [ -n "$SIM_DEVICE" ]; then
    echo "==> Booting simulator: $SIM_DEVICE"
    xcrun simctl boot "$SIM_DEVICE" 2>/dev/null || true
  else
    SIM_DEVICE=$(xcrun simctl list devices booted | grep -oE '"[^"]+"' | head -1 | tr -d '"')
    if [ -z "$SIM_DEVICE" ]; then
      echo ""
      echo "No simulator is booted. Either:"
      echo "  1. Boot one first:  xcrun simctl boot \"iPhone 15\""
      echo "  2. Pass a name:     ./build-ios-device.sh --sim \"iPhone 15\""
      echo ""
      echo "App is ready at: $APP_PATH"
      exit 0
    fi
  fi

  echo "==> Installing on simulator: $SIM_DEVICE"
  xcrun simctl install "$SIM_DEVICE" "$APP_PATH"
  xcrun simctl launch "$SIM_DEVICE" com.proteus.opendraft
  open -a Simulator

  echo ""
  echo "==> Done! OpenDraft launched on $SIM_DEVICE"
else
  # Device: re-sign, re-export IPA, install
  echo "==> Re-signing .app..."
  codesign -d --entitlements :- "$APP_PATH" > /tmp/opendraft_ent.plist 2>/dev/null
  codesign --force --sign "$SIGN_IDENTITY" --entitlements /tmp/opendraft_ent.plist "$APP_PATH"
  echo "  Signed with: $SIGN_IDENTITY"

  echo "==> Re-exporting IPA..."
  EXPORT_DIR="$BUILD_DIR/patched-export"
  rm -rf "$EXPORT_DIR"

  EXPORT_OPTIONS=$(find src-tauri/gen/apple/build -maxdepth 1 -name "ExportOptions.plist" | head -1)
  if [ -z "$EXPORT_OPTIONS" ]; then
    echo "Error: No ExportOptions.plist found"
    exit 1
  fi

  xcodebuild -exportArchive \
    -archivePath "$ARCHIVE" \
    -exportPath "$EXPORT_DIR" \
    -exportOptionsPlist "$EXPORT_OPTIONS" \
    "${XCODE_AUTH[@]}" \
    -quiet

  PATCHED_IPA=$(find "$EXPORT_DIR" -name "*.ipa" | head -1)
  echo "  IPA: $PATCHED_IPA"

  if [ "$NO_INSTALL" = true ]; then
    echo "==> Done (--no-install). IPA at: $PATCHED_IPA"
    exit 0
  fi

  echo "==> Installing on connected device..."
  # Two UDID shapes, and a real device may be either.
  #
  #   00008030-000105282ED8802E   8 hex, dash, 16 hex — A12 and later, which
  #                               is every iPhone since the XS and every iPad
  #                               since the 2018 Pro
  #   XXXXXXXX-XXXX-...-XXXXXXXXXXXX   a plain UUID — older hardware, and
  #                               what every simulator reports
  #
  # Matching only the second is why this step said "No available iOS device
  # found" with a modern iPhone sitting right there, paired and unlocked: the
  # build and the IPA were fine and only the lookup missed.
  #
  # The state column was the other half of it. devicectl says `connected` for
  # a device on the cable and `available (paired)` for one it can reach
  # otherwise, and both are installable — matching only "available" dropped
  # the same iPhone on a different day purely because it was plugged in.
  # `unavailable` has to be filtered BEFORE that, since it contains the word.
  #
  # `simulated` rows are dropped explicitly, because broadening the pattern
  # also made simulator UUIDs matchable and a device build must not install
  # into one — `--sim` is the route for that.
  DEVICE_ID=$(xcrun devicectl list devices 2>/dev/null \
    | grep -Ev "unavailable|simulated" \
    | grep -E "available|connected" \
    | grep -oE '[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}' \
    | head -1)
  if [ -z "$DEVICE_ID" ]; then
    echo "Error: No available iOS device found. Connect a device and try again."
    echo "  A device must be paired and trusted to show as 'available' —"
    echo "  check with: xcrun devicectl list devices"
    echo "  IPA is at: $PATCHED_IPA"
    exit 1
  fi

  echo "  Device: $DEVICE_ID"
  xcrun devicectl device install app --device "$DEVICE_ID" "$PATCHED_IPA"

  echo ""
  echo "==> Done! Unlock your device and launch OpenDraft."
fi
