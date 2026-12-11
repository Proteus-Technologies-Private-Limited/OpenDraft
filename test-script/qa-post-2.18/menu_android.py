"""Drive OpenDraft's menus on an Android emulator with real touches.

Positions come from the web view (CSS px), taps go through `adb input tap`
(physical px), so the app sees genuine touch events, not synthetic ones.

  venv/bin/python test-script/qa-post-2.18/menu_android.py <serial> <out-name>

Runs every menu mode (compact, comfortable, hidden) and writes screenshots to
test-script/output/qa-post-2.18/android-menus/<out-name>/.
"""

import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ADB = str(Path.home() / "Library/Android/sdk/platform-tools/adb")
SERIAL = sys.argv[1] if len(sys.argv) > 1 else "emulator-5556"
OUT = ROOT / "test-script/output/qa-post-2.18/android-menus" / (sys.argv[2] if len(sys.argv) > 2 else SERIAL)
OUT.mkdir(parents=True, exist_ok=True)
results = []


def js(expr):
    """Evaluate an expression in the app's web view and return its value."""
    try:
        out = subprocess.run(
            ["node", str(ROOT / "test-script/android-webview-eval.mjs"), expr, SERIAL],
            capture_output=True, text=True, timeout=40,
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError("web view evaluation timed out")
    if out.returncode != 0:
        raise RuntimeError(out.stderr.strip()[-400:])
    return json.loads(out.stdout) if out.stdout.strip() else None


def adb(*args):
    return subprocess.run([ADB, "-s", SERIAL, *args], capture_output=True, text=True, timeout=30)


HELPERS = r"""
const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/^✓\s*/, '').replace(/\s+/g, ' ').trim();
"""

STATE = "(() => {" + HELPERS + "return " + r"""(() => {
  const bar = document.querySelector('.menu-bar');
  const dd = document.querySelector('.menu-dropdown');
  const list = document.querySelector('.menu-dropdown-list');
  const subs = [...document.querySelectorAll('.menu-submenu.submenu-visible')].map((s) => {
    const r = s.getBoundingClientRect();
    const cx = r.left + Math.min(r.width / 2, 60), cy = r.top + Math.min(r.height / 2, 20);
    const hit = document.elementFromPoint(cx, cy);
    return {
      owner: name(document.getElementById(s.dataset.menuOwner) || s.parentElement),
      inList: !!s.closest('.menu-dropdown-list'), inline: getComputedStyle(s).position === 'static',
      rect: [r.left, r.top, r.width, r.height].map(Math.round),
      items: [...s.querySelectorAll(':scope > [role^=menuitem], :scope > [role=group] > [role^=menuitem]')].filter(vis).length,
      hitInside: !!hit && s.contains(hit),
    };
  });
  return {
    mode: bar ? (bar.classList.contains('menu-bar--floating') ? 'floating' : bar.classList.contains('chrome-comfortable') ? 'comfortable' : 'compact') : 'none',
    fab: !!document.querySelector('.menu-fab'),
    menu: dd ? name(document.querySelector('[data-menu-top][aria-expanded=true]') || dd) : null,
    listScrolls: list ? list.scrollHeight > list.clientHeight + 1 : null,
    expanded: [...document.querySelectorAll('.menu-dropdown [aria-haspopup=menu][aria-expanded=true]')].map(name),
    submenus: subs,
    viewport: [innerWidth, innerHeight, devicePixelRatio],
  };
})()
""" + "; })()"


def state():
    return js(STATE)


def find_rect(selector, label=None):
    """Bring the element into view and return its centre in CSS px."""
    expr = "(() => {" + HELPERS + "return (() => { const want = %s; const els = [...document.querySelectorAll(%s)].filter(vis)" \
        ".filter((e) => want == null || name(e) === want); const e = els[els.length - 1]; if (!e) return null;" \
        " e.scrollIntoView({block: 'nearest'});" \
        " const fab = document.querySelector('.menu-fab'); const fr = fab && fab !== e && fab.getBoundingClientRect();" \
        " const underFab = (x, y) => !!fr && x >= fr.left - 4 && x <= fr.right + 4 && y >= fr.top - 4 && y <= fr.bottom + 4;" \
        " const head = e.matches('.menu-dropdown [aria-haspopup=menu]') && e.querySelector(':scope > span:not(.menu-dropdown-icon):not(.menu-submenu-arrow)');" \
        " const r = (head || e).getBoundingClientRect();" \
        " for (const fy of [0.5, 0.3, 0.7]) for (const fx of [0.5, 0.75, 0.3, 0.9, 0.1]) {" \
        "   const x = r.left + r.width * fx, y = r.top + r.height * fy; const hit = document.elementFromPoint(x, y);" \
        "   if (hit && (hit === e || e.contains(hit)) && !underFab(x, y)) return [x, y]; }" \
        " return [r.left + r.width / 2, r.top + r.height / 2]; })(); })()" % (json.dumps(label), json.dumps(selector))
    return js(expr)


CAL = {"dpr": 1.0, "dx": 0.0, "dy": 0.0}


def calibrate():
    """Learn CSS px -> screen px by tapping once and reading where it landed."""
    size = adb("shell", "wm", "size").stdout.split()[-1]
    w, h = (int(v) for v in size.split("x"))
    # `wm size` reports the natural (portrait) size; follow the web view's shape.
    if js("innerWidth > innerHeight") and h > w:
        w, h = h, w
    # The listener swallows this one tap, so it neither places a caret (and
    # brings up the keyboard, which eats later taps) nor clicks anything.
    js("(() => { window.__tapAt = null; addEventListener('touchstart', (e) => {"
       " window.__tapAt = [e.touches[0].clientX, e.touches[0].clientY];"
       " e.preventDefault(); e.stopImmediatePropagation(); }, {capture: true, once: true, passive: false}); return 1; })()")
    px, py = w // 2, int(h * 0.62)
    adb("shell", "input", "tap", str(px), str(py))
    time.sleep(0.6)
    at = js("window.__tapAt")
    dpr = js("devicePixelRatio")
    if not at:
        raise RuntimeError("calibration tap did not reach the web view")
    CAL.update(dpr=dpr, dx=px - at[0] * dpr, dy=py - at[1] * dpr)
    return CAL


def tap(selector, label=None, wait=0.7):
    pt = find_rect(selector, label)
    if not pt:
        raise RuntimeError(f"not found: {selector} {label or ''}")
    x = round(pt[0] * CAL["dpr"] + CAL["dx"])
    y = round(pt[1] * CAL["dpr"] + CAL["dy"])
    adb("shell", "input", "tap", str(x), str(y))
    time.sleep(wait)


RETRIES = []


def row(label, wait=0.7):
    try:
        tap(".menu-dropdown [role^=menuitem]", label, wait)
    except RuntimeError:
        # Reported, never silent: a row that only shows up on a second look.
        RETRIES.append(f"row {label}: not there at first, state {json.dumps(state())[:300]}")
        print("RETRY", RETRIES[-1], flush=True)
        time.sleep(1.2)
        tap(".menu-dropdown [role^=menuitem]", label, wait)


def top(label, wait=0.8):
    tap("[data-menu-top]", label, wait)


def shot(tag):
    path = OUT / f"{len(results):02d}-{tag}.png"
    with open(path, "wb") as fh:
        subprocess.run([ADB, "-s", SERIAL, "exec-out", "screencap", "-p"], stdout=fh, timeout=30)
    return str(path.relative_to(ROOT))


def check(tag, expect, take_shot=True):
    s = state()
    ok, why = True, []
    for key, want in expect.items():
        got = s.get(key) if not callable(want) else None
        if callable(want):
            if not want(s):
                ok = False
                why.append(key)
        elif got != want:
            ok = False
            why.append(f"{key}={got!r}")
    entry = {"step": tag, "ok": ok, "why": why, "state": s}
    if take_shot:
        entry["shot"] = shot(tag)
    results.append(entry)
    print(("PASS " if ok else "FAIL ") + tag + ("" if ok else "  " + ", ".join(why)), flush=True)
    return s


def close_menus():
    js("(() => { document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); return 1; })()")
    time.sleep(0.3)
    if state()["menu"]:
        # A tap outside closes it, as a writer would; the status bar is not
        # editable, so no keyboard comes up.
        tap(".status-bar", None, 0.6)


def open_top(label):
    """Open a top menu in whichever chrome the mode shows."""
    if state()["fab"] and not js("!!document.querySelector('.menu-bar--floating')"):
        tap(".menu-fab", None, 0.8)
    top(label)
    if state()["menu"] != label:
        RETRIES.append(f"top {label}: first tap did not open it, state {json.dumps(state())[:300]}")
        print("RETRY", RETRIES[-1], flush=True)
        time.sleep(1.0)
        top(label)


def set_mode(mode):
    open_top("View")
    row("Menu & Toolbar")
    row(mode.capitalize(), 1.2)
    js("(() => { const b = [...document.querySelectorAll('.dialog-overlay button, .hidden-mode-intro button')].find((x) => x.offsetParent); if (b) b.click(); return 1; })()")
    time.sleep(0.6)


def submenu_open(owner):
    return lambda s: any(x["owner"] == owner and x["hitInside"] and x["items"] > 0 for x in s["submenus"])


def run_mode(mode):
    set_mode(mode)
    want_mode = {"compact": "compact", "comfortable": "comfortable", "hidden": "none"}[mode]
    check(f"{mode}-set", {"mode": lambda s: s["mode"] == want_mode or (mode == "hidden" and s["fab"])}, take_shot=False)

    open_top("File")
    check(f"{mode}-file-open", {"menu": lambda s: s["menu"] is not None})
    row("Export")
    check(f"{mode}-export-tap-opens", {"submenus": submenu_open("Export")})
    row("Export")
    check(f"{mode}-export-tap-again-closes", {"expanded": lambda s: "Export" not in s["expanded"]}, take_shot=False)
    row("Versions")
    check(f"{mode}-versions-at-end-of-long-list", {"submenus": submenu_open("Versions")})
    close_menus()

    open_top("Format")
    row("AV Script")
    row("Columns")
    check(f"{mode}-format-two-levels", {"submenus": lambda s: submenu_open("AV Script")(s) and submenu_open("Columns")(s)})
    row("Column Width")
    check(f"{mode}-format-three-levels", {"expanded": lambda s: s["expanded"][-1:] == ["Column Width"] or "Column Width" in s["expanded"]})
    close_menus()

    open_top("View")
    row("Theme")
    theme_before = js("document.documentElement.getAttribute('data-theme')")
    row("Light" if theme_before != "light" else "Dark", 1.0)
    theme_after = js("document.documentElement.getAttribute('data-theme')")
    check(f"{mode}-submenu-command-runs", {"menu": lambda s: s["menu"] is None and theme_after != theme_before}, take_shot=False)
    open_top("View")
    row("Theme")
    row("Dark" if theme_before != "light" else "Light", 1.0)
    check(f"{mode}-theme-restored", {"menu": lambda s: js("document.documentElement.getAttribute('data-theme')") == theme_before}, take_shot=False)
    close_menus()


def main():
    try:
        js("(() => { localStorage.setItem('opendraft:hiddenModeIntroShown', '1'); return 1; })()")
        start = state()
        print("start", json.dumps(start), "calibration", calibrate(), flush=True)
        for mode in ("compact", "comfortable", "hidden"):
            try:
                run_mode(mode)
            except Exception as err:  # keep going with the next mode
                results.append({"step": f"{mode}-error", "ok": False, "why": [str(err)]})
                print(f"FAIL {mode}-error  {err}", flush=True)
                try:
                    close_menus()
                except Exception:
                    pass
        # Leave the app in the mode it started in.
        try:
            back = start["mode"] if start["mode"] in ("compact", "comfortable") else "compact"
            set_mode(back)
        except Exception as err:
            print("could not restore mode:", err, flush=True)
    finally:
        (OUT / "results.json").write_text(json.dumps(results, indent=1))
    failed = [r["step"] for r in results if not r["ok"]]
    print(f"{len(results) - len(failed)}/{len(results)} passed" + (f"; failed: {failed}" if failed else ""))
    print(f"retries: {len(RETRIES)}" + "".join("\n  " + r for r in RETRIES))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
