"""Drive the web app in Google Chrome for the post-2.18.0 QA pass.

Runs a list of steps against the app served by the local backend, in tabs of
one browser profile (so a sign-in carries over between runs, and tabs share
storage like a writer's own browser). Each `js` step is evaluated after
qa-lib.js, as on the phones.

Usage:
    venv/bin/python test-script/qa-post-2.18/chrome.py steps.json [--headed]

steps.json is a list of objects, each with "tab" (any name; new names open a
new tab) and one of:
    "goto": "/path"           navigate the tab
    "js": "<async body>"      run with QA available; its return value is printed
    "close": true             close the tab
    "screenshot": "name"      save test-script/output/qa-post-2.18/chrome/<name>.png
    "wait": seconds
"""
import json
from urllib.parse import urlparse
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright, Error as PlaywrightError

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = ROOT / "test-script" / "output" / "qa-post-2.18" / "chrome"
PROFILE = ROOT / "test-script" / "output" / "qa-post-2.18" / "chrome-profile"
BASE = "http://localhost:8008"
QA_LIB = (HERE / "qa-lib.js").read_text()


def wrap(body: str) -> str:
    # Test-account values come from the environment (test-script/output/
    # qa-dev-account.env), so they never sit in a steps file or the output.
    for var in ("QA_EMAIL", "QA_PASSWORD"):
        body = body.replace("${" + var + "}", json.dumps(os.environ.get(var, ""))[1:-1])
    return (
        "async () => {" + QA_LIB + "\ntry {\n" + body + "\n} catch (e) {"
        " return { error: String(e && e.stack || e), dialog: QA.dialogText().slice(0, 300), toasts: QA.toasts() }; } }"
    )


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    steps = json.loads(Path(sys.argv[1]).read_text())
    headed = "--headed" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    failures = 0
    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            str(PROFILE), channel="chrome", headless=not headed,
            viewport={"width": int(os.environ.get("QA_W", 1400)), "height": int(os.environ.get("QA_H", 900))}, accept_downloads=True,
        )
        dist = os.environ.get("QA_DIST")
        if dist:
            # Serve a local build in place of the backend's pages, without a
            # server: the app's files come from QA_DIST, API calls still go
            # to the backend.
            root = Path(dist).resolve()

            def serve(route):
                path = urlparse(route.request.url).path
                if path.startswith(("/api", "/plugins", "/ws")):
                    return route.continue_()
                file = (root / path.lstrip("/")).resolve()
                if not str(file).startswith(str(root)) or not file.is_file():
                    file = root / "index.html"
                route.fulfill(path=str(file))

            context.route(BASE + "/**", serve)
        tabs = {}
        console = []
        try:
            for i, step in enumerate(steps):
                name = step.get("tab", "a")
                if name not in tabs:
                    page = context.pages[0] if not tabs and context.pages else context.new_page()
                    page.on("console", lambda m, n=name: console.append(f"[{n}] {m.type}: {m.text}") if m.type in ("error", "warning") else None)
                    page.on("pageerror", lambda e, n=name: console.append(f"[{n}] pageerror: {e}"))
                    tabs[name] = page
                page = tabs[name]
                label = f"{i + 1}/{len(steps)} [{name}]"
                try:
                    if "goto" in step:
                        page.goto(BASE + step["goto"], wait_until="networkidle")
                        print(label, "goto", step["goto"], "->", page.url)
                    elif "js" in step and "files" in step:
                        # The step opens a file picker: answer it as the writer
                        # would, with these files (or one folder, for a folder
                        # picker).
                        with page.expect_file_chooser(timeout=15000) as chooser:
                            page.evaluate(wrap(step["js"]))
                        chooser.value.set_files([str(ROOT / f) for f in step["files"]])
                        print(label, "picked", step["files"])
                    elif "js" in step and "download" in step:
                        with page.expect_download(timeout=60000) as download:
                            result = page.evaluate(wrap(step["js"]))
                        path = OUT / (step["download"] or download.value.suggested_filename)
                        download.value.save_as(str(path))
                        print(label, "downloaded", download.value.suggested_filename, "->", path, json.dumps(result, ensure_ascii=False)[:300])
                    elif "js" in step:
                        result = page.evaluate(wrap(step["js"]))
                        if isinstance(result, dict) and result.get("error"):
                            failures += 1
                        print(label, json.dumps(result, indent=1, ensure_ascii=False))
                    elif "type" in step:
                        page.keyboard.type(step["type"], delay=30)
                        print(label, "typed", len(step["type"]), "chars")
                    elif "press" in step:
                        page.keyboard.press(step["press"])
                        print(label, "pressed", step["press"])
                    elif "moves" in step:
                        # Real pointer moves to points inside elements:
                        # [selector, fx, fy] = fraction of its box; "gap" ms between.
                        for sel, fx, fy in step["moves"]:
                            box = page.locator(sel).first.bounding_box()
                            page.mouse.move(box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)
                            time.sleep(step.get("gap", 0) / 1000)
                        print(label, "moved through", len(step["moves"]), "points")
                    elif "hover" in step:
                        page.locator(step["hover"]).first.hover()
                        print(label, "hovered", step["hover"])
                    elif "click" in step:
                        # A real pointer click (hover first), unlike QA.click.
                        target = page.locator(step["click"]).first
                        target.hover()
                        target.click()
                        print(label, "clicked", step["click"])
                    elif "screenshot" in step:
                        path = OUT / f"{step['screenshot']}.png"
                        page.screenshot(path=str(path))
                        print(label, "screenshot", path)
                    elif step.get("close"):
                        page.close()
                        del tabs[name]
                        print(label, "closed")
                    elif "wait" in step:
                        time.sleep(float(step["wait"]))
                        print(label, "waited", step["wait"])
                except PlaywrightError as err:
                    failures += 1
                    print(label, "ERROR", str(err)[:500])
        finally:
            errors = [c for c in console if "error" in c]
            if errors:
                print("--- console errors ---")
                print("\n".join(errors[-20:]))
            context.close()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
