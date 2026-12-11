"""Read OpenDraft's menu state in a simulator, and where to tap on screen.

  python3 test-script/qa-post-2.18/ios_menu.py <socket> <x0> <y0> <scale> state
  python3 test-script/qa-post-2.18/ios_menu.py <socket> <x0> <y0> <scale> pt "top:File" "row:Export" "fab" ...

Screen point = (x0 + scale * css_x, y0 + scale * css_y), the mapping from the
web view to the Device Hub window, so computer-use taps land as real touches.
"""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sock, x0, y0, scale, cmd, *args = sys.argv[1:]
x0, y0, scale = float(x0), float(y0), float(scale)


def js(expr):
    out = subprocess.run(
        ["python3", str(ROOT / "test-script/sim_webinspector.py"), "--socket", sock, expr],
        capture_output=True, text=True, timeout=30,
    )
    text = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise SystemExit(f"inspector said: {text or out.stderr.strip()[-300:]}")


PRE = r"""
const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const name = (e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/^✓\s*/, '').replace(/\s+/g, ' ').trim();
"""

STATE = r"""
const bar = document.querySelector('.menu-bar'), dd = document.querySelector('.menu-dropdown'), list = document.querySelector('.menu-dropdown-list');
const subs = [...document.querySelectorAll('.menu-submenu.submenu-visible')].map((s) => {
  const r = s.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 60), r.top + Math.min(r.height / 2, 20));
  return {owner: name(document.getElementById(s.dataset.menuOwner) || s.parentElement),
    inList: !!s.closest('.menu-dropdown-list'), inline: getComputedStyle(s).position === 'static',
    rect: [r.left, r.top, r.width, r.height].map(Math.round), hitInside: !!hit && s.contains(hit),
    items: [...s.querySelectorAll(':scope > [role^=menuitem], :scope > [role=group] > [role^=menuitem]')].filter(vis).length};
});
return {mode: bar ? (bar.classList.contains('menu-bar--floating') ? 'floating' : bar.classList.contains('chrome-comfortable') ? 'comfortable' : 'compact') : 'none',
  fab: !!document.querySelector('.menu-fab'), menu: dd ? name(document.querySelector('[data-menu-top][aria-expanded=true]') || dd) : null,
  listScrolls: list ? list.scrollHeight > list.clientHeight + 1 : null,
  expanded: [...document.querySelectorAll('.menu-dropdown [aria-haspopup=menu][aria-expanded=true]')].map(name),
  submenus: subs, theme: document.documentElement.getAttribute('data-theme'), viewport: [innerWidth, innerHeight]};
"""

POINT = r"""
const sel = {top: '[data-menu-top]', row: '.menu-dropdown [role^=menuitem]', fab: '.menu-fab', status: '.status-bar'};
const fab = document.querySelector('.menu-fab');
const fr = fab && fab.getBoundingClientRect();
return WANT.map((w) => {
  const [kind, label] = w.includes(':') ? [w.slice(0, w.indexOf(':')), w.slice(w.indexOf(':') + 1)] : [w, null];
  const e = [...document.querySelectorAll(sel[kind])].filter(vis).filter((x) => label == null || name(x) === label).pop();
  if (!e) return [w, null];
  e.scrollIntoView({block: 'nearest'});
  const head = e.matches('.menu-dropdown [aria-haspopup=menu]') && e.querySelector(':scope > span:not(.menu-dropdown-icon):not(.menu-submenu-arrow)');
  const r = (head || e).getBoundingClientRect();
  const under = (x, y) => kind !== 'fab' && fr && x >= fr.left - 4 && x <= fr.right + 4 && y >= fr.top - 4 && y <= fr.bottom + 4;
  for (const fy of [0.5, 0.3, 0.7]) for (const fx of [0.5, 0.75, 0.3, 0.9]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy, hit = document.elementFromPoint(x, y);
    if (hit && (hit === e || e.contains(hit)) && !under(x, y)) return [w, [x, y]];
  }
  return [w, [r.left + r.width / 2, r.top + r.height / 2]];
});
"""

if cmd == "state":
    print(json.dumps(js("JSON.stringify((() => {" + PRE + STATE + "})())")))
elif cmd == "pt":
    res = js("JSON.stringify((() => {" + PRE + POINT.replace("WANT", json.dumps(args)) + "})())")
    for w, p in res:
        print(w, "->", None if p is None else [round(x0 + scale * p[0]), round(y0 + scale * p[1])])
elif cmd == "js":
    print(json.dumps(js("JSON.stringify((() => {" + PRE + args[0] + "})())")))
