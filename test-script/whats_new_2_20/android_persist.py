"""Android: a script saved on the device survives the app being killed.

    venv/bin/python test-script/whats_new_2_20/android_persist.py save
    (the app is force-stopped and started again by the caller)
    venv/bin/python test-script/whats_new_2_20/android_persist.py verify

Run in an empty Android profile only (see android.py).
"""
import json
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from android import ADB, PORT, AndroidApp
from harness import OUT, sample_script

STATE = OUT / "android" / "persist.json"
SERIAL, USER = "emulator-5556", "10"


def connect(p):
    import re
    sockets = re.findall(r"webview_devtools_remote_\d+", subprocess.run(
        [ADB, "-s", SERIAL, "shell", "cat", "/proc/net/unix"], capture_output=True, text=True, timeout=30).stdout)
    if not sockets:
        sys.exit("No debuggable WebView found. Is the debug APK running?")
    subprocess.run([ADB, "-s", SERIAL, "forward", f"tcp:{PORT}", f"localabstract:{sockets[-1]}"], check=True, timeout=30)
    browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
    page = next((pg for ctx in browser.contexts for pg in ctx.pages
                 if "splash" not in pg.url and pg.evaluate("() => !!document.querySelector('.editor-main')")), None)
    if page is None:
        sys.exit("The app's editor page was not found")
    return browser, AndroidApp(page, SERIAL, USER)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    with sync_playwright() as p:
        browser, app = connect(p)
        page = app.page
        try:
            if page.evaluate("() => !!localStorage.getItem('opendraft:collabAuth')"):
                sys.exit("This profile is signed in to an account. Use an empty profile.")
            if mode == "save":
                import time
                app.dismiss_welcome()
                app.set_doc(sample_script())
                marker = f"Persistence marker {int(time.time())}."
                app.cursor_in("action", 0)
                page.keyboard.press("End")
                page.keyboard.type(" " + marker)
                app.menu("File", "Save Script As…")
                page.wait_for_timeout(800)
                box = page.locator(".dialog-box:visible").last
                print("save dialog:", " | ".join(box.inner_text().split("\n"))[:300])
                name = f"QA Persist {int(time.time()) % 100000}"
                box.locator("input").last.fill(name)
                app.shot("persist-save-dialog")
                box.get_by_role("button", name=__import__("re").compile(r"^Save")).last.click()
                page.wait_for_timeout(2500)
                app.shot("persist-saved")
                STATE.parent.mkdir(parents=True, exist_ok=True)
                STATE.write_text(json.dumps({"name": name, "marker": marker, "url": page.url}))
                print("saved:", name, "| url:", page.url, "| toasts:", app.toasts(), "| focus:", app.focus()[:80])
            elif mode == "verify":
                want = json.loads(STATE.read_text())
                page.wait_for_function("!!document.querySelector('.ProseMirror')?.editor")
                page.wait_for_timeout(1500)
                text = app.doc_text()
                app.shot("persist-after-restart")
                status = page.locator(".status-bar, [class*=status-bar]").first.inner_text().replace("\n", " | ")[:120]
                print("after restart: url", page.url, "| status:", status)
                if want["marker"] in text:
                    print("PASS  the script reopened by itself with the text typed before the app was killed")
                    return
                # Not reopened by itself: open it from the file list.
                app.menu("File", "Open Script…")
                page.wait_for_timeout(1200)
                app.shot("persist-open-dialog")
                listing = page.locator(".dialog-box:visible, [role=dialog]:visible").last
                print("open dialog:", " | ".join(listing.inner_text().split("\n"))[:400])
                listing.get_by_text(want["name"], exact=False).first.click()
                page.wait_for_timeout(500)
                opener = listing.get_by_role("button", name="Open", exact=True)
                if opener.count():
                    opener.last.click()
                page.wait_for_timeout(2000)
                text = app.doc_text()
                app.shot("persist-reopened")
                ok = want["marker"] in text and "INT. KITCHEN - DAY" in text
                print(("PASS" if ok else "FAIL") + f"  reopened {want['name']!r} from the file list; marker present: {want['marker'] in text}")
                sys.exit(0 if ok else 1)
            else:
                sys.exit("usage: android_persist.py save|verify")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
