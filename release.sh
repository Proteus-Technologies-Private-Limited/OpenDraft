#!/bin/bash
set -e

# ── OpenDraft Release Script ─────────────────────────────────────────────────
# Release process (no downtime for download links):
#   1. Creates release branch with version bump (code + download links)
#   2. Tags the branch and pushes tag → triggers CI builds
#   3. CI builds all platforms, submits to stores, publishes release
#   4. Creates PR to merge version bump + updated links into main
#   5. Waits for PR merge → links go live only after release is published
#
# A release is cut from the branch of its major version when there is one
# (2.23.0 from `2.x`), and from main otherwise. The website, the update notice
# and the manuals are always read from main, so a release cut from another
# branch opens a second PR that moves those on main. See docs/RELEASE.md,
# "The 2.x and 3.0 lines".

PROJECT_ROOT="$(cd "$(dirname "$0")" && pwd)"
REPO="Proteus-Technologies-Private-Limited/OpenDraft"

# ── Parse arguments ──────────────────────────────────────────────────────────
if [ -z "$1" ]; then
  echo "Usage: ./release.sh <version>"
  echo "Example: ./release.sh 0.4.0"
  echo "         SKIP_PLATFORMS=\"android ios mas\" ./release.sh 0.4.1"
  echo "         ./release.sh 0.5.0-beta.1     # experimental release (pre-release)"
  exit 1
fi

# X.Y.Z is a stable release; X.Y.Z-beta.N an experimental one. Anything else
# would reach CI and be refused there (the plan job in release.yml), after
# the tag is already public, so refuse it here.
if [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  PRERELEASE=false
elif [[ "$1" =~ ^([0-9]+\.[0-9]+\.[0-9]+)-beta\.([0-9]+)$ ]]; then
  PRERELEASE=true
  BASE_VERSION="${BASH_REMATCH[1]}"
  BETA_NUMBER=$((10#${BASH_REMATCH[2]}))
  if [ "$BETA_NUMBER" -lt 1 ] || [ "$BETA_NUMBER" -gt 98 ]; then
    echo "Error: the beta number must be 1 to 98."
    exit 1
  fi
else
  echo "Error: '$1' is neither X.Y.Z nor X.Y.Z-beta.N."
  exit 1
fi

# ── Platforms to leave out ──────────────────────────────────────────────────
# SKIP_PLATFORMS="android ios mas" releases the rest only. macos is the three
# dmgs on the GitHub release; mas is the Mac App Store, which has no link here. It travels to CI
# as a `skip-platforms:` line in the annotated tag (see the plan job in
# release.yml). A platform left out keeps its download links and update
# notice on the version it already has; that version's files are copied into
# this release, and left there, so the /releases/latest/ links keep working.
SKIP_PLATFORMS=$(echo "${SKIP_PLATFORMS:-}" | tr ',[:upper:]' ' [:lower:]' | xargs)
for p in $SKIP_PLATFORMS; do
  case "$p" in
    macos|mas|ios|android|windows|linux) ;;
    *) echo "Error: unknown platform '$p' in SKIP_PLATFORMS (use macos mas ios android windows linux)"; exit 1 ;;
  esac
done
builds() { [[ " $SKIP_PLATFORMS " != *" $1 "* ]]; }
if ! builds windows && ! builds linux && ! builds macos; then
  echo "Error: SKIP_PLATFORMS leaves no desktop platform to release."
  exit 1
fi

NEW_VERSION="$1"
MAJOR="${NEW_VERSION%%.*}"
TAG="v${NEW_VERSION}"
BRANCH="release/v${NEW_VERSION}"

echo ""
echo "=== OpenDraft Release ${TAG} ==="
[ -n "$SKIP_PLATFORMS" ] && echo "    Leaving out: ${SKIP_PLATFORMS}"
echo ""

# ── Preflight checks ────────────────────────────────────────────────────────
if ! command -v gh &> /dev/null; then
  echo "Error: GitHub CLI (gh) is required. Install with: brew install gh"
  exit 1
fi

if ! gh auth status &> /dev/null 2>&1; then
  echo "Error: Not authenticated with GitHub CLI. Run: gh auth login"
  exit 1
fi

if git rev-parse "$TAG" &> /dev/null 2>&1; then
  echo "Error: Tag ${TAG} already exists."
  exit 1
fi

# Check for uncommitted changes
if ! git diff --quiet HEAD 2>/dev/null; then
  echo "Error: You have uncommitted changes. Commit or stash them first."
  exit 1
fi

# The branch this release is cut from: its major version's own, or main.
git fetch -q origin
BASE=main
if git show-ref --verify --quiet "refs/remotes/origin/${MAJOR}.x"; then
  BASE="${MAJOR}.x"
fi
echo "Releasing from:  ${BASE}"

# Ensure we're on it and up to date
SCRIPT_BEFORE=$(git hash-object "$PROJECT_ROOT/release.sh")
git checkout "$BASE"
git pull origin "$BASE"
# The branch may have another copy of this script, which knows its own files.
if [ "$(git hash-object "$PROJECT_ROOT/release.sh")" != "$SCRIPT_BEFORE" ]; then
  if [ -n "${OPENDRAFT_RELEASE_RESTARTED:-}" ]; then
    echo "Error: release.sh changed again after switching to ${BASE}."
    exit 1
  fi
  echo "Continuing with ${BASE}'s own release.sh"
  OPENDRAFT_RELEASE_RESTARTED=1 exec "$PROJECT_ROOT/release.sh" "$@"
fi

# Once a newer major version is the latest release, an older one may no longer
# take over "Latest", the download links or the stores, and nothing here or in
# release.yml knows how to publish without doing that.
LATEST_MAJOR=$(gh release view --repo "$REPO" --json tagName -q .tagName | sed -n 's/^v\([0-9]*\)\..*/\1/p')
if [ -z "$LATEST_MAJOR" ]; then
  echo "Error: could not read the latest release from GitHub."
  exit 1
fi
if [ "$MAJOR" -lt "$LATEST_MAJOR" ]; then
  echo "Error: ${LATEST_MAJOR}.x is already the latest release. Publishing ${NEW_VERSION} would move"
  echo "       every download link and the stores back to ${MAJOR}.x."
  echo "       See docs/RELEASE.md, \"The 2.x and 3.0 lines\"."
  exit 1
fi

# The manual that belongs to this version: user-manual-3/ for 3.x, and
# user-manual/ for a version with no folder of its own.
MANUAL_DIR="user-manual-${MAJOR}"
[ -d "$PROJECT_ROOT/$MANUAL_DIR" ] || MANUAL_DIR="user-manual"

OLD_VERSION=$(grep '"version"' "$PROJECT_ROOT/src-tauri/tauri.conf.json" | head -1 | sed 's/.*"\([0-9]*\.[0-9]*\.[0-9]*\)".*/\1/')
echo "Current version: ${OLD_VERSION}"
echo "New version:     ${NEW_VERSION}"
echo ""
if [ "$(printf '%s\n%s\n' "$OLD_VERSION" "${NEW_VERSION%%-*}" | sort -V | tail -1)" = "$OLD_VERSION" ]; then
  echo "Error: ${NEW_VERSION%%-*} is not newer than ${OLD_VERSION}, which ${BASE} is already on."
  [ "$PRERELEASE" = "true" ] && echo "       A beta has to lead up to a newer version, e.g. the next minor."
  exit 1
fi

# ── Experimental release ────────────────────────────────────────────────────
# A beta tags a copy of the branch with the version set to X.Y.Z-beta.N and pushes
# the tag alone. Nothing reaches the branch: no version bump, no download links, no
# update manifest, no user manual. CI publishes it as a GitHub pre-release
# (never "Latest"), sends the store builds to TestFlight and the Play beta
# track, and the store watch adds it to the opt-in update notice. See
# docs/RELEASE.md, "Experimental releases".
if [ "$PRERELEASE" = "true" ]; then
  # Betas of one version go up one at a time; a store refuses a build number
  # lower than one it already has.
  NEWER_BETA=$(git ls-remote --tags origin "refs/tags/v${BASE_VERSION}-beta.*" \
    | sed -n 's#.*refs/tags/v[0-9.]*-beta\.\([0-9]*\)$#\1#p' \
    | awk -v n="$BETA_NUMBER" '$1 >= n' | sort -n | tail -1)
  if [ -n "$NEWER_BETA" ]; then
    echo "Error: v${BASE_VERSION}-beta.${NEWER_BETA} already exists. Use beta.$((NEWER_BETA + 1))."
    exit 1
  fi
  # Every beta says what is new in it: the ${BASE_VERSION} What's New entry in
  # MenuBar.tsx must hold an item the previous beta's tag did not. The release
  # page and TestFlight's What to Test list those items first. CI's plan job
  # refuses a beta tag that skips this too, so a tag pushed by hand gets no
  # further. The tags are fetched because the comparison reads the previous
  # beta's tag.
  git fetch -q --tags origin
  if ! python3 "$PROJECT_ROOT/.github/scripts/release-notes.py" "$NEW_VERSION" --check; then
    echo "Error: write what is new in ${NEW_VERSION} into the ${BASE_VERSION} What's New in"
    echo "       frontend/src/components/MenuBar.tsx and merge it to ${BASE} first"
    echo "       (docs/RELEASE.md, \"Every beta says what is new in it\")."
    exit 1
  fi

  BETA_BRANCH="beta/v${NEW_VERSION}"
  git checkout -b "$BETA_BRANCH"
  # However this ends, the branch is left as it was: the version edits live only in
  # the tagged commit. (The tree was checked clean above, so the reset drops
  # nothing but those edits.)
  trap 'git reset -q --hard; git checkout -q "$BASE" 2>/dev/null; git branch -D "$BETA_BRANCH" > /dev/null 2>&1 || true' EXIT

  sed -i '' "s/\"version\": \"${OLD_VERSION}\"/\"version\": \"${NEW_VERSION}\"/" \
    "$PROJECT_ROOT/src-tauri/tauri.conf.json"
  sed -i '' "s/^version = \"${OLD_VERSION}\"/version = \"${NEW_VERSION}\"/" \
    "$PROJECT_ROOT/src-tauri/Cargo.toml"
  perl -0pi -e "s/(name = \"opendraft\"\nversion = \")${OLD_VERSION}(\")/\${1}${NEW_VERSION}\${2}/" \
    "$PROJECT_ROOT/src-tauri/Cargo.lock"
  sed -i '' "s/version=\"${OLD_VERSION}\"/version=\"${NEW_VERSION}\"/g" \
    "$PROJECT_ROOT/backend/app/main.py"
  # The About dialog's version line only. Its What's New heading stays on the
  # last release, whose notes are the ones it lists.
  sed -i '' "s/Version ${OLD_VERSION}/Version ${NEW_VERSION}/g" \
    "$PROJECT_ROOT/frontend/src/components/MenuBar.tsx"
  if ! grep -q "\"version\": \"${NEW_VERSION}\"" "$PROJECT_ROOT/src-tauri/tauri.conf.json"; then
    echo "Error: could not set the version in src-tauri/tauri.conf.json."
    exit 1
  fi
  echo "  ✓ Version set to ${NEW_VERSION} (on the tag only — ${BASE} is untouched)"

  git -C "$PROJECT_ROOT" add src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock \
    backend/app/main.py frontend/src/components/MenuBar.tsx
  git commit -q -m "Experimental release ${NEW_VERSION}"
  if [ -n "$SKIP_PLATFORMS" ]; then
    git tag -a "$TAG" -m "Experimental release ${TAG}" -m "skip-platforms: ${SKIP_PLATFORMS}"
  else
    git tag -a "$TAG" -m "Experimental release ${TAG}"
  fi
  git push origin "refs/tags/${TAG}"
  echo "  ✓ Tag ${TAG} pushed — CI is building the experimental release${SKIP_PLATFORMS:+ (leaving out: ${SKIP_PLATFORMS})}"
  echo "    https://github.com/${REPO}/actions"
  echo ""
  echo "  When CI finishes, ${TAG} is a GitHub pre-release; the stable downloads"
  echo "  stay on the latest stable release. The iOS and Mac builds go to TestFlight"
  echo "  and the Android build to the Play beta track — with managed publishing"
  echo "  on, press Publish in Play Console for it to reach testers."
  echo ""
  echo "  Waiting for CI to publish it (Ctrl-C is safe; CI carries on)..."
  while true; do
    DRAFT=$(gh release view "$TAG" --repo "$REPO" --json isDraft -q '.isDraft' 2>/dev/null || echo "none")
    if [ "$DRAFT" = "false" ]; then
      echo "  ✓ https://github.com/${REPO}/releases/tag/${TAG}"
      break
    fi
    sleep 30
  done
  exit 0
fi

# The GitHub release page is written from this version's What's New in the
# About dialog (publish-release in release.yml). Without one the page would
# carry the downloads alone, so stop before anything is tagged.
if ! python3 "$PROJECT_ROOT/.github/scripts/release-notes.py" "$NEW_VERSION" --check; then
  echo "Error: write the What's New for v${NEW_VERSION} in frontend/src/components/MenuBar.tsx"
  echo "       first (docs/RELEASE.md step 3). The GitHub release notes are made from it."
  exit 1
fi

# ── Step 1: Create release branch and update versions ───────────────────────
echo "=== Step 1/4: Updating version numbers ==="

# The filenames README and the landing page currently link to, captured before
# the seds below rewrite them to the new version.
#
# Step 3.5 backfills these into the new release, because `releases/latest`
# moves to the new tag the moment it is published while main still advertises
# the old filenames until the PR merges. That list used to be hand-written and
# had drifted: it was missing x64.dmg and x86_64-legacy.dmg, so every Intel Mac
# download 404'd for the whole window between publishing v0.26.2 and merging
# its PR. Reading it off the files that do the advertising cannot drift.
#
# Any version, not just OLD_VERSION: a platform left out of an earlier release
# is still advertised at the version it last shipped.
#
# Main's copies, whichever branch this is cut from: the website is built there.
DOWNLOAD_NAME="OpenDraft[_-][0-9]+\.[0-9]+\.[0-9]+[_-][A-Za-z0-9_.-]*\.(dmg|exe|msi|deb|rpm|AppImage|apk)"
ADVERTISED=$( { git show origin/main:README.md; git show origin/main:landing/about/index.html; } \
  | grep -ohE "$DOWNLOAD_NAME" | sort -u || true)
if [ -z "$ADVERTISED" ]; then
  echo "Error: no download links found in main's README.md or landing/about/index.html."
  echo "       Refusing to release: the backfill in step 3.5 would upload nothing"
  echo "       and every download link would 404 until the PR merged."
  exit 1
fi
# Where those files are now: the release /releases/latest/ points at. It holds
# every advertised file, its own and any carried in from before.
LATEST_TAG=$(gh release view --repo "$REPO" --json tagName -q .tagName)
echo "  Download links to keep alive during the release:"
echo "$ADVERTISED" | sed 's/^/    /'

git checkout -b "$BRANCH"

# src-tauri/tauri.conf.json
sed -i '' "s/\"version\": \"${OLD_VERSION}\"/\"version\": \"${NEW_VERSION}\"/" \
  "$PROJECT_ROOT/src-tauri/tauri.conf.json"
echo "  ✓ src-tauri/tauri.conf.json"

# src-tauri/Cargo.toml
sed -i '' "s/^version = \"${OLD_VERSION}\"/version = \"${NEW_VERSION}\"/" \
  "$PROJECT_ROOT/src-tauri/Cargo.toml"
echo "  ✓ src-tauri/Cargo.toml"

# backend/app/main.py
sed -i '' "s/version=\"${OLD_VERSION}\"/version=\"${NEW_VERSION}\"/g" \
  "$PROJECT_ROOT/backend/app/main.py"
echo "  ✓ backend/app/main.py"

# frontend/src/components/MenuBar.tsx
sed -i '' "s/Version ${OLD_VERSION}/Version ${NEW_VERSION}/g" \
  "$PROJECT_ROOT/frontend/src/components/MenuBar.tsx"
sed -i '' "s/What's New in ${OLD_VERSION}/What's New in ${NEW_VERSION}/g" \
  "$PROJECT_ROOT/frontend/src/components/MenuBar.tsx"
echo "  ✓ frontend/src/components/MenuBar.tsx"

# Diagnostics and the update check read the version from tauri.conf.json
# (frontend/src/services/appVersion.ts), so there is no copy to bump there.

PYTHON=python3
[ -x "$PROJECT_ROOT/venv/bin/python" ] && PYTHON="$PROJECT_ROOT/venv/bin/python"

# Points a working copy's website and update notice at this release.
update_site() {  # <root of the working copy>
  local root="$1" f
  # README.md and landing/about/index.html download links — only for the platforms
  # this release builds; the rest keep pointing at the files they already have.
  bump_link() {  # <platform> <sed pattern for the old name> <new name>
    builds "$1" || return 0
    for f in "$root/README.md" "$root/landing/about/index.html"; do
      sed -i '' "s/$2/$3/g" "$f"
    done
  }
  V='[0-9]*\.[0-9]*\.[0-9]*'
  bump_link macos   "OpenDraft_${V}_aarch64\.dmg"        "OpenDraft_${NEW_VERSION}_aarch64.dmg"
  bump_link macos   "OpenDraft_${V}_x64\.dmg"            "OpenDraft_${NEW_VERSION}_x64.dmg"
  bump_link macos   "OpenDraft_${V}_x86_64-legacy\.dmg"  "OpenDraft_${NEW_VERSION}_x86_64-legacy.dmg"
  bump_link windows "OpenDraft_${V}_x64-setup\.exe"      "OpenDraft_${NEW_VERSION}_x64-setup.exe"
  bump_link windows "OpenDraft_${V}_x64_en-US\.msi"      "OpenDraft_${NEW_VERSION}_x64_en-US.msi"
  bump_link linux   "OpenDraft_${V}_amd64\.deb"          "OpenDraft_${NEW_VERSION}_amd64.deb"
  bump_link linux   "OpenDraft_${V}_amd64\.AppImage"     "OpenDraft_${NEW_VERSION}_amd64.AppImage"
  bump_link linux   "OpenDraft-${V}-1\.x86_64\.rpm"     "OpenDraft-${NEW_VERSION}-1.x86_64.rpm"
  bump_link android "OpenDraft_${V}_android\.apk"        "OpenDraft_${NEW_VERSION}_android.apk"
  echo "  ✓ README.md, landing/about/index.html (download links)"

  # landing/updates.json — the manifest the in-app update notice reads. Only the
  # channels served off the GitHub release move here; Apple and Google are still
  # reviewing at this point, so their entries are left for the store watch to
  # move once each store reports the build actually live. Deliberately a script
  # rather than a sed: a blanket version substitution would rewrite the play
  # channel too, and send Play users to a listing with nothing new on it.
  MANIFEST_CHANNELS=""
  builds macos   && MANIFEST_CHANNELS="${MANIFEST_CHANNELS:+$MANIFEST_CHANNELS,}dmg"
  builds windows && MANIFEST_CHANNELS="${MANIFEST_CHANNELS:+$MANIFEST_CHANNELS,}win"
  builds linux   && MANIFEST_CHANNELS="${MANIFEST_CHANNELS:+$MANIFEST_CHANNELS,}linux"
  builds android && MANIFEST_CHANNELS="${MANIFEST_CHANNELS:+$MANIFEST_CHANNELS,}apk"
  "$PYTHON" "$root/test-script/update_download_manifest.py" "${NEW_VERSION}" --only "$MANIFEST_CHANNELS"
  echo "  ✓ landing/updates.json (download channels)"
}

update_site "$PROJECT_ROOT"

# Advertised files this release does not replace. They are copied into it in
# step 3.5 like the rest, and are the ones left there after the PR merges.
STILL_ADVERTISED=$(grep -ohE "OpenDraft[_-][0-9]+\.[0-9]+\.[0-9]+[_-][A-Za-z0-9_.-]*\.(dmg|exe|msi|deb|rpm|AppImage|apk)" \
  "$PROJECT_ROOT/README.md" "$PROJECT_ROOT/landing/about/index.html" 2>/dev/null \
  | grep -v "[_-]${NEW_VERSION}[_-]" | sort -u || true)
if [ -n "$STILL_ADVERTISED" ]; then
  echo "  Kept at their current version (platform not in this release):"
  echo "$STILL_ADVERTISED" | sed 's/^/    /'
fi

# The manual's footer version in all HTML files. Match only the footer
# pattern, NOT every "vX.Y.Z" — index.html also lists past-version <h3>
# headings in the cumulative changelog and those must stay intact. Any version
# in the footer, as a manual may have missed a release of the other line.
for f in "$PROJECT_ROOT/$MANUAL_DIR"/*.html; do
  sed -i '' "s/&middot; v${V} &middot;/\&middot; v${NEW_VERSION} \&middot;/g" "$f"
done
echo "  ✓ ${MANUAL_DIR}/*.html (footers)"

# search.js — only the "What's New in vX.Y.Z" entry, not every "v"
sed -i '' "s/What's New in v${V}/What's New in v${NEW_VERSION}/g" \
  "$PROJECT_ROOT/$MANUAL_DIR/search.js"
echo "  ✓ ${MANUAL_DIR}/search.js"

# The in-app manual downloads the manual's manifest.json to decide whether the
# copy on someone's device is current. The footer rewrite above changes every
# page, so the manifest has to be rebuilt or installed copies keep reporting
# themselves up to date against a version that no longer matches.
if [ -x "$PROJECT_ROOT/venv/bin/python" ]; then
  "$PROJECT_ROOT/venv/bin/python" "$PROJECT_ROOT/test-script/generate_manual_manifest.py" "$MANUAL_DIR" > /dev/null
  echo "  ✓ ${MANUAL_DIR}/manifest.json"
else
  echo "  ! venv missing — ${MANUAL_DIR}/manifest.json NOT regenerated"
fi

# Update Cargo.lock — bump ONLY the opendraft package version. Do NOT run
# `cargo generate-lockfile`/`cargo update`: that re-resolves every dependency to
# the latest version and pulls in incompatible Tauri releases (wry/tauri-runtime)
# that break the build. The pinned dependency versions must stay as-is.
echo ""
echo "  Updating Cargo.lock (opendraft version only)..."
perl -0pi -e "s/(name = \"opendraft\"\nversion = \")${OLD_VERSION}(\")/\${1}${NEW_VERSION}\${2}/" \
  "$PROJECT_ROOT/src-tauri/Cargo.lock"
echo "  ✓ src-tauri/Cargo.lock"

echo ""

# ── Step 2: Commit, push branch, create tag ──────────────────────────────────
echo "=== Step 2/4: Pushing release branch and tag ==="
git add -A
git commit -m "Bump version to ${NEW_VERSION}"

# Cut from another branch than main: the website, the update notice and the
# manual that installed apps download are all read from main, so they get a
# branch of their own. Made before anything is pushed, so a failure here stops
# the release while nothing of it is public. In a working copy of its own, so
# this one stays on the release branch.
SITE_BRANCH=""
if [ "$BASE" != "main" ]; then
  SITE_BRANCH="${BRANCH}-website"
  SITE_ROOT="$(mktemp -d)/site"
  git worktree add -q -b "$SITE_BRANCH" "$SITE_ROOT" origin/main
  echo "  Website changes for main:"
  update_site "$SITE_ROOT"
  # This line's manual, whole, and the pictures this line added for it.
  git -C "$SITE_ROOT" rm -rq "$MANUAL_DIR"
  git -C "$SITE_ROOT" checkout "$BRANCH" -- "$MANUAL_DIR"
  git diff --name-only --diff-filter=AM "origin/main...$BRANCH" -- images | while IFS= read -r f; do
    git -C "$SITE_ROOT" checkout "$BRANCH" -- "$f"
  done
  echo "  ✓ ${MANUAL_DIR}/ (from ${BASE})"
  git -C "$SITE_ROOT" add -A
  git -C "$SITE_ROOT" commit -q -m "Website and manual for ${NEW_VERSION}"
  git worktree remove --force "$SITE_ROOT"
fi

git push origin "$BRANCH"
echo "  ✓ Branch ${BRANCH} pushed"
if [ -n "$SITE_BRANCH" ]; then
  git push origin "$SITE_BRANCH"
  echo "  ✓ Branch ${SITE_BRANCH} pushed"
fi

# Tag the release branch — this triggers CI. A release that leaves platforms
# out says so in an annotated tag, which the plan job in release.yml reads.
if [ -n "$SKIP_PLATFORMS" ]; then
  git tag -a "$TAG" -m "Release ${TAG}" -m "skip-platforms: ${SKIP_PLATFORMS}"
else
  git tag "$TAG"
fi
git push origin "$TAG"
echo "  ✓ Tag ${TAG} pushed — CI is now building${SKIP_PLATFORMS:+ (leaving out: ${SKIP_PLATFORMS})}"
echo "  https://github.com/${REPO}/actions"
echo ""

# ── Step 3: Wait for CI to publish the release ──────────────────────────────
echo "=== Step 3/4: Waiting for CI to publish release ==="
echo "  Monitoring build progress..."
echo ""

while true; do
  # Check if the release exists and is not a draft
  DRAFT=$(gh release view "$TAG" --repo "$REPO" --json isDraft -q '.isDraft' 2>/dev/null || echo "none")
  if [ "$DRAFT" = "false" ]; then
    echo "  ✓ Release ${TAG} is published!"
    break
  elif [ "$DRAFT" = "true" ]; then
    echo "  Release exists (draft) — builds still in progress..."
  else
    echo "  Release not created yet — waiting for first build to complete..."
  fi
  sleep 30
done

# ── Step 3.5: Upload old-version binaries for backward compatibility ───────
# Download links on main still reference the OLD version filenames.
# Until the PR merges, we need the old binaries available in the new release
# so that /releases/latest/download/OpenDraft_OLD_... doesn't 404.
echo "  Uploading old-version binaries for backward-compatible downloads..."
TMPDIR=$(mktemp -d)

# Every advertised filename, whatever its shape — the rpm's
# OpenDraft-VERSION-1.x86_64.rpm needed a special case when this was built from
# a list of extensions, and no longer does.
while IFS= read -r OLD_NAME; do
  [ -z "$OLD_NAME" ] && continue
  if ! gh release download "$LATEST_TAG" --repo "$REPO" -p "$OLD_NAME" -D "$TMPDIR" 2>/dev/null; then
    echo "    ! ${OLD_NAME} — not on ${LATEST_TAG}, cannot backfill"
    continue
  fi
  # Errors are no longer swallowed: a silent upload failure here is a download
  # link that 404s for every user until the PR merges.
  if gh release upload "$TAG" "$TMPDIR/$OLD_NAME" --repo "$REPO" --clobber; then
    echo "    ✓ ${OLD_NAME}"
  else
    echo "    ! ${OLD_NAME} — upload failed"
  fi
done <<< "$ADVERTISED"
rm -rf "$TMPDIR"

# Prove it, rather than assume it. These are the URLs the website hands out.
echo "  Checking every advertised download resolves..."
DOWNLOAD_BASE="https://github.com/${REPO}/releases/latest/download"
BROKEN=""
while IFS= read -r NAME; do
  [ -z "$NAME" ] && continue
  CODE=$(curl -sS -o /dev/null -w "%{http_code}" -L -r 0-0 --max-time 30 \
    "${DOWNLOAD_BASE}/${NAME}" 2>/dev/null || echo "000")
  case "$CODE" in
    200|206) echo "    ✓ ${NAME}" ;;
    *)       echo "    ✗ ${NAME} → HTTP ${CODE}"; BROKEN="${BROKEN} ${NAME}" ;;
  esac
done <<< "$ADVERTISED"

if [ -n "$BROKEN" ]; then
  echo ""
  echo "WARNING: these download links are broken right now:${BROKEN}"
  echo "  Users following them get a 404 until the PR in step 4 is merged."
  echo "  Merge it promptly, or upload the missing files to ${TAG} by hand."
  echo ""
fi

echo ""

# ── Step 4: Create the PR, or two ───────────────────────────────────────────
echo "=== Step 4/4: Creating PR to update ${BASE} ==="

MERGE_EFFECT="download links will start pointing to the new version after merge."
[ -n "$SITE_BRANCH" ] && MERGE_EFFECT="this keeps the version on ${BASE}. The download links move with the other PR, into main."
PR_URL=$(gh pr create \
  --title "Release v${NEW_VERSION}" \
  --body "$(cat <<PREOF
## Release v${NEW_VERSION}

Version bump and download link updates. The release is already published and all builds are live.

**Safe to merge** — ${MERGE_EFFECT}
PREOF
)" \
  --base "$BASE" \
  --head "$BRANCH" \
  --repo "$REPO")

echo "  ✓ PR created: $PR_URL"
# The PR whose merge moves the download links.
LINKS_PR="$PR_URL"
if [ -n "$SITE_BRANCH" ]; then
  LINKS_PR=$(gh pr create \
    --title "Website and manual for v${NEW_VERSION}" \
    --body "The website, the update notice and the ${MAJOR}.x manual are read from main. This points them at v${NEW_VERSION}, which was cut from ${BASE} and is already published.

**Safe to merge** — download links will start pointing to the new version after merge." \
    --base main \
    --head "$SITE_BRANCH" \
    --repo "$REPO")
  echo "  ✓ PR created: $LINKS_PR"
fi
echo ""
echo "============================================="
echo "  Release ${TAG} is LIVE!"
echo ""
echo "  Merge the PR to update download links:"
echo "  $LINKS_PR"
if [ -n "$SITE_BRANCH" ]; then
  echo ""
  echo "  And this one to keep the version bump on ${BASE}:"
  echo "  $PR_URL"
  echo ""
  echo "  Then merge ${BASE} into main by PR, so main has its fixes."
fi
echo ""
echo "  Old download links still work until you merge."
echo "============================================="
echo ""

# Wait for merge and clean up
echo "Waiting for PR merge to clean up..."
while true; do
  PR_STATE=$(gh pr view "$LINKS_PR" --repo "$REPO" --json state -q '.state')
  if [ "$PR_STATE" = "MERGED" ]; then
    echo "  ✓ PR merged! Download links are now live."
    break
  elif [ "$PR_STATE" = "CLOSED" ]; then
    echo "  PR closed — you can merge it later manually."
    break
  fi
  sleep 10
done

# Remove old-version binaries now that links on main point to new version —
# except those still advertised, for a platform this release left out.
echo "  Cleaning up old-version binaries from release..."
while IFS= read -r OLD_NAME; do
  [ -z "$OLD_NAME" ] && continue
  if grep -qxF "$OLD_NAME" <<< "$STILL_ADVERTISED"; then
    echo "    · keeping ${OLD_NAME} (still advertised)"
    continue
  fi
  gh release delete-asset "$TAG" "$OLD_NAME" --repo "$REPO" -y 2>/dev/null
done <<< "$ADVERTISED"
echo "  ✓ Old-version binaries removed"

if [ -n "$SITE_BRANCH" ]; then
  echo "Waiting for the version bump to be merged into ${BASE}..."
  while true; do
    PR_STATE=$(gh pr view "$PR_URL" --repo "$REPO" --json state -q '.state')
    [ "$PR_STATE" = "OPEN" ] || break
    sleep 10
  done
  git branch -D "$SITE_BRANCH" 2>/dev/null || true
  git push origin --delete "$SITE_BRANCH" 2>/dev/null || true
fi

# Switch back to the branch it was cut from
git checkout "$BASE"
git pull origin "$BASE"

# Clean up release branch
git branch -d "$BRANCH" 2>/dev/null || true
git push origin --delete "$BRANCH" 2>/dev/null || true
echo "  ✓ Cleaned up release branch"
