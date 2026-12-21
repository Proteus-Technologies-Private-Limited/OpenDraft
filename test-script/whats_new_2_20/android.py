"""Run the 2.20 What's New checks inside the Android app on an emulator.

Needs a debug APK running (its WebView is debuggable). The checks are the ones
the browser runs; they drive the app's own WebView over the DevTools protocol.
What differs is where an export goes: the app writes it to its cache through
native code and opens the share sheet, so `download` reads the file back off
the device and dismisses the sheet.

    venv/bin/python test-script/whats_new_2_20/android.py [--only text] [--serial emulator-5556] [--user 10]

--user is the Android user the app runs as. Use an empty profile
(`adb shell pm create-user qa`), never one holding real scripts: the checks
replace the open script's text.
"""
import argparse
import importlib
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from harness import OUT, App, Results, sample_script

ADB = str(Path.home() / "Library/Android/sdk/platform-tools/adb")
PACKAGE = "com.proteus.opendraft"
PORT = 9334
# Checks that need what the app does not have here: a server to keep a project
# on, or the browser's own file chooser.
SKIP = (
    "import:",                 # the native file picker, tested by hand below
    "Research beside",         # needs a cloud project to hold the files
    "Beat Board photos",       # the same
    "sign-in names",           # opens a second, signed-out browser window
    "Help menu website links", # opens the system browser
    "Who Wrote What",          # needs a shared session
)


class AndroidApp(App):
    def __init__(self, page, serial: str, user: str):
        super().__init__(page, "android")
        self.serial = serial
        self.user = user

    def adb(self, *args: str, binary: bool = False, timeout: int = 60):
        out = subprocess.run([ADB, "-s", self.serial, *args], capture_output=True, timeout=timeout)
        if out.returncode != 0 and not binary:
            raise RuntimeError(f"adb {' '.join(args)[:80]}: {out.stderr.decode(errors='replace')[:200]}")
        return out.stdout if binary else out.stdout.decode(errors="replace")

    def run_as(self, command: str, binary: bool = False):
        return self.adb("exec-out" if binary else "shell", "run-as", PACKAGE, "--user", self.user, "sh", "-c", command, binary=binary)

    def exports(self) -> dict[str, str]:
        """name → modified time of each file in the app's export cache."""
        listing = self.run_as("ls -l --time-style=+%s cache/exports 2>/dev/null || true")
        files = {}
        for line in listing.splitlines():
            m = re.match(r"^-\S+\s+\d+\s+\S+\s+\S+\s+\d+\s+(\d+)\s+(.+)$", line.strip())
            if m:
                files[m.group(2)] = m.group(1)
        return files

    def focus(self) -> str:
        return self.adb("shell", "dumpsys", "window").split("mCurrentFocus=")[-1].split("\n")[0]

    def downloads(self) -> dict[str, str]:
        """id → name of each file in this profile's Downloads."""
        out = self.adb("shell", f"content query --user {self.user} --uri content://media/external/downloads --projection _id:_display_name:date_modified")
        rows = {}
        for line in out.splitlines():
            m = re.search(r"_id=(\d+), _display_name=(.*), date_modified=(\d+)", line)
            if m:
                rows[m.group(1) + ":" + m.group(3)] = m.group(2)
        return rows

    def tap_text(self, *labels: str) -> bool:
        """Tap the system control with one of these labels, if it is on screen."""
        self.adb("shell", "uiautomator", "dump", "/data/local/tmp/ui.xml")
        xml = self.adb("shell", "cat", "/data/local/tmp/ui.xml")
        for label in labels:
            m = re.search(rf'text="{re.escape(label)}"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml, re.I)
            if m:
                x1, y1, x2, y2 = map(int, m.groups())
                self.adb("shell", "input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
                return True
        return False

    def back_in_app(self, seconds: float = 8) -> bool:
        deadline = time.time() + seconds
        while time.time() < deadline:
            if PACKAGE in self.focus():
                return True
            time.sleep(0.3)
        return False

    def download(self, action, name: str, timeout: int = 60000) -> Path:
        """Run `action` and fetch the file the app exports.

        The app hands a file to Android in one of two ways: the system's
        "save to" picker (the file lands in Downloads), or its own cache plus
        the share sheet. Both are followed to the end and the file read back.
        """
        OUT.mkdir(parents=True, exist_ok=True)
        cache_before, saved_before = self.exports(), self.downloads()
        action()
        deadline = time.time() + timeout / 1000
        data, filename, sheet = None, "", ""
        while time.time() < deadline and data is None:
            time.sleep(0.5)
            sheet = self.focus()
            if "documentsui" in sheet:
                if not self.tap_text("SAVE", "Save"):
                    continue
                time.sleep(1)
                if "documentsui" in self.focus():
                    self.tap_text("OK", "REPLACE", "Overwrite")  # a file of that name is there already
                if not self.back_in_app():
                    raise AssertionError(f"the app did not come back after the save picker (focus: {self.focus()})")
                for _ in range(20):
                    new = {k: v for k, v in self.downloads().items() if k not in saved_before}
                    if new:
                        key, filename = sorted(new.items())[-1]
                        data = self.adb("exec-out", f"content read --user {self.user} --uri content://media/external/downloads/{key.split(':')[0]}", binary=True)
                        self.saved_by_picker = getattr(self, "saved_by_picker", 0) + 1
                        break
                    time.sleep(0.5)
                else:
                    raise AssertionError("Save was tapped but no new file is in Downloads")
            elif PACKAGE not in sheet:
                changed = [n for n, t in self.exports().items() if cache_before.get(n) != t]
                if changed:
                    filename = changed[-1]
                    data = self.run_as(f"cat 'cache/exports/{filename}'", binary=True)
                    self.share_sheets = getattr(self, "share_sheets", 0) + 1
                    self.adb("shell", "input", "keyevent", "KEYCODE_BACK")
                    if not self.back_in_app():
                        raise AssertionError(f"the app did not come back after the share sheet (focus: {self.focus()})")
        if data is None:
            raise AssertionError(f"the export reached neither the save picker nor the share sheet (focus: {sheet}; toasts {self.toasts()})")
        if not data:
            raise AssertionError(f"the exported file {filename!r} is empty")
        dest = OUT / f"{self.label}-{name}-{filename}"
        dest.write_bytes(data)
        return dest

    def hide_keyboard(self):
        # The keyboard takes a moment to rise after the script takes the caret.
        up = "() => window.visualViewport.height < window.innerHeight - 120"
        open_ = self.page.evaluate(up)
        if not open_ and self.page.evaluate("() => !!document.activeElement?.closest?.('.ProseMirror, input, textarea')"):
            self.page.wait_for_timeout(700)
            open_ = self.page.evaluate(up)
        if open_:
            self.adb("shell", "input", "keyevent", "KEYCODE_BACK")
            self.page.wait_for_timeout(500)
        return open_

    def menu(self, *path: str, exact_last: bool = False):
        self.hide_keyboard()
        return super().menu(*path, exact_last=exact_last)

    def menu_items(self, *path: str):
        self.hide_keyboard()
        return super().menu_items(*path)

    def shot(self, name: str):
        """The device's own screen, so the system bars and keyboard show too."""
        folder = OUT / "android"
        folder.mkdir(parents=True, exist_ok=True)
        safe = re.sub(r"[^A-Za-z0-9._-]+", "-", name)
        (folder / f"{safe}.png").write_bytes(self.adb("exec-out", "screencap", "-p", binary=True))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="")
    parser.add_argument("--serial", default="emulator-5556")
    parser.add_argument("--user", default="10")
    parser.add_argument("--modules", default="checks_exports,checks_editor,checks_phone")
    args = parser.parse_args()

    sockets = re.findall(r"webview_devtools_remote_\d+", subprocess.run(
        [ADB, "-s", args.serial, "shell", "cat", "/proc/net/unix"], capture_output=True, text=True, timeout=30).stdout)
    if not sockets:
        sys.exit("No debuggable WebView found. Is the debug APK running?")
    if len(set(sockets)) > 1:
        sys.exit(f"More than one WebView is running ({sorted(set(sockets))}). Close the app in the other profile first.")
    subprocess.run([ADB, "-s", args.serial, "forward", f"tcp:{PORT}", f"localabstract:{sockets[-1]}"], check=True, timeout=30)

    checks = []
    for name in args.modules.split(","):
        checks += importlib.import_module(name).CHECKS
    checks = [c for c in checks if not any(c[0].startswith(s) or s in c[0] for s in SKIP)]
    if args.only:
        wanted = [t.strip().lower() for t in args.only.split("|") if t.strip()]  # "a|b" runs both
        checks = [c for c in checks if any(t in c[0].lower() for t in wanted)]

    with sync_playwright() as p:
        browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
        # The splash screen is a page of its own; the app is the one with the editor.
        page = next((pg for ctx in browser.contexts for pg in ctx.pages
                     if "splash" not in pg.url and pg.evaluate("() => !!document.querySelector('.editor-main')")), None)
        if page is None:
            sys.exit(f"No app page among {[pg.url for ctx in browser.contexts for pg in ctx.pages]}")
        app = AndroidApp(page, args.serial, args.user)
        signed_in = page.evaluate("() => !!localStorage.getItem('opendraft:collabAuth')")
        if signed_in and not os.environ.get("ALLOW_SIGNED_IN"):
            sys.exit("This profile is signed in to an account. Run the checks in an empty profile.")
        results = Results()
        try:
            app.dismiss_welcome()
            page.wait_for_function("!!document.querySelector('.ProseMirror')?.editor")
            app.set_doc(sample_script())
            for name, fn in checks:
                results.run(app, name, fn)
        finally:
            browser.close()  # detaches; the app keeps running
        print(f"files saved through the system picker: {getattr(app, 'saved_by_picker', 0)}; through the share sheet: {getattr(app, 'share_sheets', 0)}")
        sys.exit(results.summary())


if __name__ == "__main__":
    main()
