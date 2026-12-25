"""Run QA steps inside the installed apps.

  python3 test-script/qa-post-2.20/apps.py ios|android|desktop [--serial emulator-5560] [--udid UDID] step.js [...]

iOS and Android need debug builds. "desktop" talks to a loopback server that
hands scripts to a QA-only Mac build.
"""
import argparse
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = HERE.parent / "output" / "qa-post-2.20"
LIB = (HERE.parent / "qa-post-2.18" / "qa-lib.js").read_text() + "\n" + (HERE / "lib.js").read_text()


def evaluate(a, code):
    """The value of a synchronous expression, as text."""
    if a.platform == "desktop":
        reply = json.load(urllib.request.urlopen("http://127.0.0.1:47811/run", code.encode(), timeout=60))
        if not reply["ok"]:
            raise RuntimeError(reply["value"])
        return reply["value"]
    if a.platform == "ios":
        cmd = [sys.executable, str(ROOT / "test-script/sim_webinspector.py"), "--file", "/dev/stdin"] + (["--socket", a.socket] if a.socket else [])
        r = subprocess.run(cmd, input=code, capture_output=True, text=True, timeout=60)
    else:
        r = subprocess.run(["node", str(ROOT / "test-script/android-webview-eval.mjs"), code, a.serial], capture_output=True, text=True, timeout=60)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[-400:])
    text = r.stdout.strip()
    return json.loads(text) if a.platform == "android" and text else text


def retry(a, code, tries=14):
    for i in range(tries):
        try:
            return evaluate(a, code)
        except Exception as error:  # noqa: BLE001 — the inspector can have no page for a moment
            last = error
            time.sleep(1.5)
    raise last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("platform", choices=["ios", "android", "desktop"])
    ap.add_argument("--serial", default="emulator-5560")
    ap.add_argument("--socket")
    ap.add_argument("--timeout", type=int, default=240)
    ap.add_argument("steps", nargs="+")
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    failed = False
    for step in a.steps:
        body = Path(step).read_text()
        retry(a, LIB + "\n;'ok'")
        retry(a, """window.__qaDone = false; window.__qaOut = null;
(async () => { const blank = [...document.querySelectorAll('button')].find((b) => /^\\W*Blank Document/.test(b.textContent.trim()) || b.className.includes('welcome-choice') && /Blank/.test(b.textContent)); if (blank) { blank.click(); await QA.sleep(600); }

for (const b of document.querySelectorAll('.dialog-box button')) if (b.textContent.trim() === 'Discard') { b.click(); await QA.sleep(400); }
%s
})().then((r) => { window.__qaOut = r; window.__qaDone = true; }, (e) => { window.__qaOut = { error: String(e && e.message || e) + ' ' + (e && e.stack || ''), dialog: QA.dialogText().slice(0, 300) }; window.__qaDone = true; }); 'started'""" % body)
        end = time.time() + a.timeout
        out = None
        while time.time() < end:
            time.sleep(2)
            raw = retry(a, "window.__qaDone ? JSON.stringify(window.__qaOut) : 'pending'")
            if raw != "pending":
                out = json.loads(raw)
                break
        if isinstance(out, list):
            for r in out:
                detail = r["detail"] if r["ok"] else {k: v for k, v in r.items() if k not in ("ok", "name", "ms")}
                print("PASS" if r["ok"] else "FAIL", "|", r["name"], "|", json.dumps(detail, ensure_ascii=False)[:600])
            failed |= not all(r["ok"] for r in out)
        else:
            print(json.dumps(out if out is not None else {"error": "timed out", "during": retry(a, "String(window.__qaNow) + ' visible=' + document.visibilityState")}, ensure_ascii=False, indent=1))
            failed |= out is None or "error" in out
    sys.exit(1 if failed else 0)


main()
