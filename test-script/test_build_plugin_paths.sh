#!/usr/bin/env bash
# Exercise build.sh from outside the checkout with caller-relative overrides.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
mkdir -p core/frontend core/backend "side kick/node_modules" bin
cp "$root/build.sh" core/
cat > bin/npm <<'NPM'
#!/usr/bin/env bash
set -eu
case "$*" in
  "run build") mkdir -p dist ;;
  "run package")
    mkdir -p build/runtime/od-sidekick
    echo '{"version":"1.2.3"}' > build/runtime/od-sidekick/plugin.json
    touch build/runtime/od-sidekick/index.js ;;
  *) exit 1 ;;
esac
NPM
chmod +x bin/npm
export PATH="$fixture/bin:$PATH"
export OD_SIDEKICK_DIR="side kick" OPENDRAFT_PLUGINS_DIR="writer's plugins"
bash core/build.sh > build.log
test -f "$OPENDRAFT_PLUGINS_DIR/od-sidekick/index.js"
grep -F 'Deployed od-sidekick 1.2.3' build.log
