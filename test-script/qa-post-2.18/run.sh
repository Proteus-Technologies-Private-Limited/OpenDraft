#!/bin/bash
# Run a QA step inside the app's web view.
#   run.sh android|ios '<async body>'      e.g. run.sh android 'return await QA.go("/projects")'
#   run.sh android|ios -f step.js          (a file holding the async body)
# The body runs as `(async () => { <body> })()` after qa-lib.js is loaded.
cd "$(dirname "$0")/../.." || exit 1
platform=$1; shift
if [ "$1" = "-f" ]; then body=$(cat "$2"); else body=$1; fi
expr="$(cat test-script/qa-post-2.18/qa-lib.js)
(async () => { try { $body
} catch (e) { return {error: String(e && e.message || e), dialog: QA.dialogText().slice(0, 400), toasts: QA.toasts()}; } })()"
case $platform in
  android) node test-script/android-webview-eval.mjs "$expr" "${ANDROID_SERIAL:-emulator-5556}" ;;
  ios)
    # The simulator's inspector does not await promises: start the step, keep its
    # result on window, and poll for it.
    f=$(mktemp /private/tmp/claude-501/s/610308433112/scratchpad/qa-XXXX)
    printf 'window.__qaDone = false; window.__qaOut = null;\n%s\n.then((r) => { window.__qaOut = r; window.__qaDone = true; }, (e) => { window.__qaOut = {error: String(e)}; window.__qaDone = true; }); "started"' "$expr" > "$f"
    # The inspector sometimes has no page for a few seconds; try the start again.
    started=
    for try in 1 2 3 4 5; do
      python3 test-script/sim_webinspector.py --file "$f" >/dev/null 2>&1 && { started=1; break; }
      sleep 4
    done
    [ -z "$started" ] && { rm -f "$f"; echo "could not start the step" >&2; exit 1; }
    rm -f "$f"
    for i in $(seq 1 ${QA_TIMEOUT:-240}); do
      out=$(python3 test-script/sim_webinspector.py 'window.__qaDone ? JSON.stringify(window.__qaOut, null, 2) : "__pending__"' 2>/dev/null)
      [ "$out" != "__pending__" ] && [ -n "$out" ] && { echo "$out"; exit 0; }
      sleep 1
    done
    echo "timed out" >&2; exit 1 ;;
  *) echo "platform: android|ios" >&2; exit 2 ;;
esac
