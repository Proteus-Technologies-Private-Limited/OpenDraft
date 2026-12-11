"""Run the Android menu checks (menu_android.py) in an iOS simulator.

  python3 test-script/qa-post-2.18/menu_ios.py <inspector-socket> <sim-udid> <out-name>

Taps are touch sequences dispatched in the web view at the element on top at
that point (touchstart, touchend, then the click a real tap produces unless
touchend was cancelled), because the desktop pointer cannot reach the device
view. Screenshots come from the simulator itself, so they show what WebKit
actually painted, which is what the submenu bug was about.
"""

import json
import subprocess
import sys
import time
from pathlib import Path

SOCK, UDID, NAME = sys.argv[1], sys.argv[2], sys.argv[3]
sys.argv = [sys.argv[0], "ios", NAME]
sys.path.insert(0, str(Path(__file__).parent))
import menu_android as m  # noqa: E402

m.OUT = m.ROOT / "test-script/output/qa-post-2.18/ios-menus" / NAME
m.OUT.mkdir(parents=True, exist_ok=True)


def js(expr):
    for attempt in range(3):
        out = subprocess.run(
            ["python3", str(m.ROOT / "test-script/sim_webinspector.py"), "--socket", SOCK,
             "JSON.stringify(" + expr + ")"],
            capture_output=True, text=True, timeout=40,
        )
        text = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
        if text.startswith("Web inspector error") or not text:
            time.sleep(2)
            continue
        try:
            return json.loads(text) if text != "undefined" else None
        except json.JSONDecodeError:
            raise RuntimeError(f"inspector: {text[:300]}")
    raise RuntimeError(f"inspector unavailable: {text or out.stderr[-300:]}")


TAP = m.HELPERS + r"""
const want = WANT_LABEL, els = [...document.querySelectorAll(WANT_SEL)].filter(vis).filter((e) => want == null || name(e) === want);
const e = els[els.length - 1];
if (!e) return null;
e.scrollIntoView({block: 'nearest'});
const fab = document.querySelector('.menu-fab'), fr = fab && fab !== e && fab.getBoundingClientRect();
const under = (x, y) => !!fr && x >= fr.left - 4 && x <= fr.right + 4 && y >= fr.top - 4 && y <= fr.bottom + 4;
const head = e.matches('.menu-dropdown [aria-haspopup=menu]') && e.querySelector(':scope > span:not(.menu-dropdown-icon):not(.menu-submenu-arrow)');
const r = (head || e).getBoundingClientRect();
let x = r.left + r.width / 2, y = r.top + r.height / 2;
search: for (const fy of [0.5, 0.3, 0.7]) for (const fx of [0.5, 0.75, 0.3, 0.9, 0.1]) {
  const px = r.left + r.width * fx, py = r.top + r.height * fy, h = document.elementFromPoint(px, py);
  if (h && (h === e || e.contains(h)) && !under(px, py)) { x = px; y = py; break search; }
}
const target = document.elementFromPoint(x, y);
const touch = new Touch({identifier: Date.now() % 100000, target, clientX: x, clientY: y, pageX: x, pageY: y});
const opts = (extra) => Object.assign({bubbles: true, cancelable: true, composed: true}, extra);
target.dispatchEvent(new PointerEvent('pointerdown', opts({pointerType: 'touch', isPrimary: true, clientX: x, clientY: y})));
const startOk = target.dispatchEvent(new TouchEvent('touchstart', opts({touches: [touch], targetTouches: [touch], changedTouches: [touch]})));
target.dispatchEvent(new PointerEvent('pointerup', opts({pointerType: 'touch', isPrimary: true, clientX: x, clientY: y})));
const endOk = target.dispatchEvent(new TouchEvent('touchend', opts({touches: [], targetTouches: [], changedTouches: [touch]})));
if (startOk && endOk) {
  for (const type of ['mousedown', 'mouseup']) target.dispatchEvent(new MouseEvent(type, opts({clientX: x, clientY: y, button: 0})));
  target.dispatchEvent(new MouseEvent('click', opts({clientX: x, clientY: y, button: 0})));
}
return {hit: name(target).slice(0, 40), cancelled: !endOk};
"""


def tap(selector, label=None, wait=0.7):
    res = js("(() => {" + TAP.replace("WANT_LABEL", json.dumps(label)).replace("WANT_SEL", json.dumps(selector)) + "})()")
    if not res:
        raise RuntimeError(f"not found: {selector} {label or ''}")
    time.sleep(wait)


def shot(tag):
    path = m.OUT / f"{len(m.results):02d}-{tag}.png"
    subprocess.run(["xcrun", "simctl", "io", UDID, "screenshot", str(path)], capture_output=True, timeout=30)
    return str(path.relative_to(m.ROOT))


m.js = js
m.tap = tap
m.shot = shot
m.calibrate = lambda: {"mode": "in-page touch"}

if __name__ == "__main__":
    sys.exit(m.main())
