#!/usr/bin/env bash
# Upload an experimental build to TestFlight and hand it to the public beta
# group (release.yml, submit-stores, when the tag is vX.Y.Z-beta.N).
#
#   testflight-beta.sh ios path/to/OpenDraft.ipa
#   testflight-beta.sh osx path/to/OpenDraft.pkg
#
# fastlane's pilot uploads, waits for Apple to finish processing, sets What to
# Test, adds the build to the external group and submits it for Beta App
# Review. Anyone who joined through the group's public link is then offered it
# by the TestFlight app. The group has to exist already, with its public link
# switched on (docs/RELEASE.md, "Experimental releases").
#
# Environment:
#   APPSTORE_API_KEY_ID, APPSTORE_API_ISSUER_ID  App Store Connect API key; the
#                                  .p8 is already at ~/.private_keys/AuthKey_<id>.p8
#   TESTFLIGHT_GROUP               external group name ("Public Beta")
#   RUNNER_TEMP                    holds what-to-test.txt from release-notes.py

set -euo pipefail

PLATFORM="${1:?usage: testflight-beta.sh ios|osx <file>}"
FILE="${2:?usage: testflight-beta.sh ios|osx <file>}"
GROUP="${TESTFLIGHT_GROUP:-Public Beta}"
P8="$HOME/.private_keys/AuthKey_${APPSTORE_API_KEY_ID:?}.p8"
NOTES_FILE="${RUNNER_TEMP:?}/what-to-test.txt"

case "$PLATFORM" in
  ios) FILE_ARG=(--ipa "$FILE") ;;
  osx) FILE_ARG=(--pkg "$FILE" --app_identifier com.proteus.opendraft) ;;
  *) echo "::error::Unknown platform '$PLATFORM' (use ios or osx)"; exit 1 ;;
esac

if [ ! -f "$FILE" ]; then
  echo "::error::No build at $FILE"
  exit 1
fi
if [ ! -f "$P8" ]; then
  echo "::error::App Store Connect API key not found at $P8"
  exit 1
fi

if ! command -v fastlane > /dev/null; then
  echo "Installing fastlane..."
  gem install fastlane --no-document > /dev/null
fi

# fastlane reads the key as JSON; the key text has to be embedded, not a path.
KEY_JSON="$RUNNER_TEMP/asc-api-key.json"
trap 'rm -f "$KEY_JSON"' EXIT
jq -n \
  --arg key_id "$APPSTORE_API_KEY_ID" \
  --arg issuer_id "${APPSTORE_API_ISSUER_ID:?}" \
  --rawfile key "$P8" \
  '{key_id: $key_id, issuer_id: $issuer_id, key: $key, in_house: false}' > "$KEY_JSON"

CHANGELOG="This is an experimental build. Please report problems on GitHub."
if [ -s "$NOTES_FILE" ]; then
  CHANGELOG=$(cat "$NOTES_FILE")
fi

echo "Uploading $FILE to TestFlight and distributing to '$GROUP'..."
LOG=$(mktemp)
set +e
fastlane pilot upload \
  "${FILE_ARG[@]}" \
  --app_platform "$PLATFORM" \
  --api_key_path "$KEY_JSON" \
  --changelog "$CHANGELOG" \
  --groups "$GROUP" \
  --distribute_external true \
  --notify_external_testers true \
  --submit_beta_review true \
  --uses_non_exempt_encryption false \
  --skip_waiting_for_build_processing false 2>&1 | tee "$LOG"
STATUS=${PIPESTATUS[0]}
set -e

if [ "$STATUS" -eq 0 ]; then
  echo "TestFlight: $PLATFORM build handed to '$GROUP'"
  exit 0
fi

# TestFlight reviews one build of a version at a time. A beta cut while an
# earlier beta of the same version is still in Beta App Review uploads fine,
# but cannot be submitted (v2.18.0-beta.3 met this while beta.1 was waiting).
# The build is in TestFlight; it only needs adding to the group afterwards.
if grep -q "Another build is in review" "$LOG"; then
  echo "::warning::The $PLATFORM build is in TestFlight, but an earlier beta of this version is still in Beta App Review, and Apple reviews one at a time. When that review ends, add this build to '$GROUP' in App Store Connect → TestFlight (or remove the earlier build from review and submit this one)."
  exit 0
fi

# A re-run of the same tag uploads the same build number again.
if grep -qE "ENTITY_ERROR.ATTRIBUTE.INVALID.DUPLICATE|already been used|bundle version must be higher" "$LOG"; then
  echo "::warning::This $PLATFORM build was already uploaded. If it is not yet in '$GROUP', add it in App Store Connect → TestFlight."
  exit 0
fi

echo "::error::TestFlight upload or distribution failed for $PLATFORM. If the build did upload, add it to '$GROUP' in App Store Connect → TestFlight by hand."
exit 1
