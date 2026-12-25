#!/usr/bin/env bash
# Run the two Mac checks from .github/workflows/test.yml on this Mac, for when
# GitHub has no macOS runner free and cancels them:
#
#   macos  "macOS (native file saves)"
#   ios    "iOS (tracked Xcode project compile)", including the launch test
#
#   ./test-script/run_mac_checks_locally.sh                 # both, on HEAD
#   ./test-script/run_mac_checks_locally.sh --pr 538        # what GitHub tests for a PR
#   ./test-script/run_mac_checks_locally.sh --ref origin/main ios
#
# It tests commits, never uncommitted changes: the work happens in a throwaway
# git worktree, which is removed afterwards along with its build files. The
# launch test makes its own simulator, so any you have open are left alone.
#
# Options:
#   --pr N       test pull request N merged into its base, as GitHub does
#   --ref REF    test a branch, tag or commit (default HEAD)
#   --keep       keep the worktree and build files, and print where they are
#
# Logs: test-script/output/mac-checks/. Exit 0 = all passed, 1 = a check
# failed, 2 = it could not run (missing tool, too little disk, bad ref).
#
# A pass here does not change the check on GitHub. The tool versions can differ
# from the runner's, so the summary prints the ones used. Keep the steps in
# step with test.yml.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/test-script/output/mac-checks"
MIN_FREE_GB="${MIN_FREE_GB:-8}"
REF=HEAD
PR=""
KEEP=false
CHECKS=""

die() { echo "Error: $*" >&2; exit 2; }
usage() { sed -n '2,26p' "$0" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --pr) PR="${2:-}"; [[ "$PR" =~ ^[0-9]+$ ]] || die "--pr needs a pull request number"; shift 2 ;;
    --ref) REF="${2:-}"; [ -n "$REF" ] || die "--ref needs a branch, tag or commit"; shift 2 ;;
    --keep) KEEP=true; shift ;;
    macos|ios) CHECKS="$CHECKS $1"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument '$1' (see --help)" ;;
  esac
done
CHECKS="${CHECKS:-macos ios}"
wants() { [[ " $CHECKS " == *" $1 "* ]]; }

# ── Can it run here? ────────────────────────────────────────────────────────
[ "$(uname -s)" = Darwin ] || die "these checks need a Mac"
for tool in git node npm cargo rustc xcrun python3; do
  command -v "$tool" >/dev/null || die "$tool is not installed"
done
XCODE="$(xcodebuild -version 2>/dev/null | head -1)" || true
[ -n "$XCODE" ] || die "Xcode is not selected (xcode-select -p: $(xcode-select -p 2>&1))"
if wants ios; then
  rustup target list --installed 2>/dev/null | grep -qx aarch64-apple-ios-sim \
    || die "missing Rust target: rustup target add aarch64-apple-ios-sim"
fi
TMP_BASE="${TMPDIR:-/tmp}"
FREE_GB=$(df -g "$TMP_BASE" | awk 'NR==2 {print $4}')
[ "$FREE_GB" -ge "$MIN_FREE_GB" ] \
  || die "only ${FREE_GB} GB free and the builds need about ${MIN_FREE_GB} GB. Free some space, or set MIN_FREE_GB to override."

if [ -n "$PR" ]; then
  git -C "$ROOT" fetch -q origin "pull/$PR/merge" \
    || die "could not fetch PR #$PR merged into its base (closed, or it has conflicts?)"
  REF=FETCH_HEAD
fi
SHA="$(git -C "$ROOT" rev-parse --verify -q "$REF^{commit}")" || die "no commit called '$REF'"

# ── A clean copy, removed on the way out ────────────────────────────────────
WORK="$(cd "$(mktemp -d "${TMP_BASE%/}/opendraft-mac-checks.XXXXXX")" && pwd -P)"
SRC="$WORK/src"
PIDS=""

# Xcode keeps build files for this copy outside it. Remove only the folders
# that name this run's own path.
remove_derived_data() {
  local dir path
  for dir in "$HOME"/Library/Developer/Xcode/DerivedData/*/; do
    [ -f "$dir/info.plist" ] || continue
    path="$(/usr/libexec/PlistBuddy -c 'Print :WorkspacePath' "$dir/info.plist" 2>/dev/null || true)"
    # Xcode records /var/..., not the real path /private/var/..., so match both.
    case "$path" in "$WORK"/*|"${WORK#/private}"/*) rm -rf "$dir" ;; esac
  done
}

# The build tools start children of their own, so stop the whole tree.
stop_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null || true); do stop_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

cleanup() {
  local status=$? pid
  trap - EXIT INT TERM
  for pid in $PIDS; do stop_tree "$pid"; done
  if [ "$KEEP" = true ]; then
    echo "Kept: $SRC (remove with: git worktree remove --force '$SRC')"
  else
    remove_derived_data
    git -C "$ROOT" worktree remove --force "$SRC" >/dev/null 2>&1 || true
    rm -rf "$WORK"
    git -C "$ROOT" worktree prune
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

mkdir -p "$OUT"
rm -f "$OUT"/*.log
echo "==> Testing $(git -C "$ROOT" log -1 --format='%h %s' "$SHA")"
if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ]; then
  echo "    Uncommitted changes in your folder are not part of this test."
fi
git -C "$ROOT" worktree add -q --detach "$SRC" "$SHA" || die "could not create the clean copy"

export RUNNER_TEMP="$WORK/tmp"
mkdir -p "$RUNNER_TEMP"
# Smaller build files; crash reports still get file names and line numbers.
export CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=line-tables-only
unset CARGO_TARGET_DIR OPENDRAFT_PLUGINS || true

# ── The checks, step for step as in test.yml ────────────────────────────────
frontend() {
  cd "$SRC/frontend"
  npm ci --prefer-offline --no-audit --no-fund
  npm run build
}

macos_native() {
  cd "$SRC"
  xcrun clang -DOPENDRAFT_FILE_TESTING -fobjc-arc -fblocks -c src-tauri/src/macos_file.m -o "$RUNNER_TEMP/macos_file.o"
  ar crs "$RUNNER_TEMP/libopendraft_macos_file.a" "$RUNNER_TEMP/macos_file.o"
  rustc --edition=2021 --test test-script/macos_file_native.rs \
    -L "native=$RUNNER_TEMP" -l static=opendraft_macos_file \
    -l framework=Foundation -l objc -o "$RUNNER_TEMP/macos-file-tests"
  "$RUNNER_TEMP/macos-file-tests"
}

macos_rust() {
  cd "$SRC/src-tauri"
  # Its own target folder, so it does not wait on the iOS build's lock.
  CARGO_TARGET_DIR="$WORK/target-macos" cargo check --locked --lib
}

ios_native() {
  cd "$SRC"
  xcrun clang -fobjc-arc -fblocks -framework Foundation \
    -I src-tauri/gen/apple/Sources/opendraft \
    test-script/dictation_native_test.m -o "$RUNNER_TEMP/dictation-native-tests"
  "$RUNNER_TEMP/dictation-native-tests"
}

ios_app() {
  cd "$SRC"
  echo '{"private":true,"scripts":{"tauri":"tauri"}}' > package.json
  ln -s frontend/node_modules node_modules
  # Xcode 27's SwiftPM builds Tauri's Swift package against the Mac SDK unless
  # told to use its native build system (the same shim as release.yml).
  if swift build --help 2>/dev/null | grep -q -- '--build-system'; then
    mkdir -p "$RUNNER_TEMP/swift-native"
    cat > "$RUNNER_TEMP/swift-native/swift" <<'SH'
#!/bin/bash
if [ "${1:-}" = "build" ]; then
  shift
  exec /usr/bin/swift build --build-system native "$@"
fi
exec /usr/bin/swift "$@"
SH
    chmod +x "$RUNNER_TEMP/swift-native/swift"
    export PATH="$RUNNER_TEMP/swift-native:$PATH"
  fi
  APPLE_SIGNING_IDENTITY="-" frontend/node_modules/.bin/tauri ios build --target aarch64-sim --debug
  OUT_DIR="$OUT/ios-launch" ./test-script/ios_sim_launch_smoke.sh
}

# ── Run them: what does not depend on something else runs side by side ──────
FAILED=false
RESULTS=""
NAMES=()
JOB_PIDS=()

start() { # name, function
  ( set -euo pipefail; "$2" ) > "$OUT/$1.log" 2>&1 &
  NAMES+=("$1"); JOB_PIDS+=("$!"); PIDS="$PIDS $!"
  echo "    started $1"
}

finish_all() {
  local i rc
  for i in "${!NAMES[@]}"; do
    rc=0
    wait "${JOB_PIDS[$i]}" || rc=$?
    if [ "$rc" -eq 0 ]; then
      RESULTS="$RESULTS
PASS  ${NAMES[$i]}"
      echo "    PASS ${NAMES[$i]}"
    else
      FAILED=true
      RESULTS="$RESULTS
FAIL  ${NAMES[$i]} (exit $rc)"
      echo "    FAIL ${NAMES[$i]} (exit $rc). Last lines of $OUT/${NAMES[$i]}.log:"
      tail -25 "$OUT/${NAMES[$i]}.log" | sed 's/^/      /'
    fi
  done
  NAMES=(); JOB_PIDS=(); PIDS=""
}

BEGAN=$(date +%s)
echo "==> Native tests and the frontend"
if wants macos; then start macos-file-saves macos_native; fi
if wants ios; then start ios-dictation ios_native; fi
start frontend-build frontend
finish_all

if [ -f "$SRC/frontend/dist/index.html" ]; then
  echo "==> App builds (several minutes)"
  if wants macos; then start macos-rust-check macos_rust; fi
  if wants ios; then start ios-build-and-launch ios_app; fi
  finish_all
else
  FAILED=true
  RESULTS="$RESULTS
SKIP  app builds: there is no frontend to build them with"
fi

MINUTES=$(( ($(date +%s) - BEGAN + 59) / 60 ))
echo
echo "==> Local Mac checks for $(git -C "$ROOT" rev-parse --short "$SHA")${PR:+ (PR #$PR)}, about $MINUTES min"
echo "$RESULTS" | sed '/^$/d'
echo "$XCODE, $(rustc --version | cut -d' ' -f1-2), node $(node -v), macOS $(sw_vers -productVersion)"
if [ "$FAILED" = true ]; then
  echo "Logs: $OUT"
  exit 1
fi
