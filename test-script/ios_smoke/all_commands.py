#!/usr/bin/env python3
"""Run every command of the iOS app and report what each one did.

    all_commands.py --udid <simulator> --out <file.json> [--part 1/4]

Commands are read from Find a command, so add-ons and new menu items are
covered without being listed here. Each is run the way a writer runs it: the
palette is opened, the command is tapped, and whatever opens is closed again
with its own button. For each it records

  - what opened (dialog, screen, panel), or what else on screen changed;
  - whether a dialog fits the screen and its closing button can be tapped;
  - buttons left without a style;
  - errors thrown, and error messages shown to the writer;
  - files handed to iOS, with their size and first bytes.

Share sheets, file pickers and links are answered by the script, not iOS: they
are native, would pile up, and would leave the app. Run against a debug build
on a simulator with the sample script, which it changes: every change to the
script is undone with Undo, and one that Undo does not take back is reported.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent / "upgrade_compat")]
from ios_upgrade import App, PersistentIOS  # noqa: E402

DRIVER = r"""
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shown = (el) => { if (!el || !el.isConnected) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
  return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity !== 0; };
const text = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ');
const T = window.__sweep = window.__sweep || { files: [], ipc: [], links: [], errors: [] };
if (!T.armed) {
  T.armed = true;
  addEventListener('error', (e) => T.errors.push('error: ' + (e.message || e)));
  addEventListener('unhandledrejection', (e) => T.errors.push('rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  const original = console.error;
  console.error = function (...a) { T.errors.push('console: ' + a.map((x) => x && x.stack || String(x)).join(' ').slice(0, 400)); return original.apply(this, a); };
  // What a command that would leave the app is told instead of reaching iOS, or undefined to let it through.
  const answer = (command, payload) => {
    if (/save_and_share/.test(command)) {
      const c = payload?.contents ?? '';
      const head = typeof c === 'string' ? c.slice(0, 60) : String.fromCharCode(...c.slice(0, 8)).replace(/[^\x20-\x7e]/g, '.');
      T.files.push({ name: payload?.filename, size: c.length, head }); return { ok: null };
    }
    if (/ios_start_\w*pick/.test(command)) { T.ipc.push(command); return { error: 'cancelled by the test' }; }
    if (/plugin:dialog|plugin:opener|plugin:shell|open_url|request_review/.test(command)) { T.links.push(command + ' ' + JSON.stringify(payload ?? '').slice(0, 200)); return { ok: null }; }
    return undefined;
  };
  // Tauri reaches iOS through fetch('ipc://localhost/<command>'), or by message when that is blocked.
  const real = window.fetch;
  window.fetch = function (input, init) {
    const url = String(input && input.url || input);
    if (!url.startsWith('ipc://')) return real.apply(this, arguments);
    let payload; try { payload = JSON.parse(init.body); } catch { /* not JSON: none of ours */ }
    const a = answer(decodeURIComponent(url.replace(/^ipc:\/\/localhost\//, '')), payload);
    return a ? Promise.resolve(new Response(JSON.stringify('ok' in a ? a.ok : a.error), { status: 200,
      headers: { 'Content-Type': 'application/json', 'Tauri-Response': 'ok' in a ? 'ok' : 'error' } })) : real.apply(this, arguments);
  };
  const port = Object.getPrototypeOf(webkit.messageHandlers.ipc), send = port.postMessage;
  port.postMessage = function (message) {
    let m; try { m = JSON.parse(message); } catch { /* not one of Tauri's */ }
    const a = m?.cmd && answer(m.cmd, m.payload);
    if (!a) return send.apply(this, arguments);
    setTimeout(() => window.__TAURI_INTERNALS__.runCallback('ok' in a ? m.callback : m.error, 'ok' in a ? a.ok : a.error), 0);
  };
  window.open = (u) => { T.links.push('window.open ' + u); return null; };
  window.print = () => { T.links.push('window.print'); };
  // A click on a file input opens the system picker, which nothing here could close.
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type === 'file') { T.ipc.push('file picker (' + (this.accept || 'any') + ')'); return; } return click.apply(this, arguments); };
}
const DIALOGS = 'dialog[open], [role=dialog], [role=alertdialog], .dialog-overlay, .modal-overlay';
const dialogs = () => [...document.querySelectorAll(DIALOGS)].filter((d) => shown(d) && !d.closest('.command-palette-overlay') && !d.querySelector('.command-palette'))
  .filter((d, _, all) => !all.some((o) => o !== d && o.contains(d)));
const editor = () => document.querySelector('.ProseMirror')?.editor;
const doc = () => { try { return JSON.stringify(editor().getJSON()); } catch { return null; } };
const toasts = () => [...document.querySelectorAll('.toast-message')].filter(shown).map((t) => ({ text: text(t), error: /--error/.test(t.className) }));
const view = () => {
  const copy = document.getElementById('root').cloneNode(true);
  copy.querySelectorAll('.command-palette-overlay, .ProseMirror, .toast-stack').forEach((n) => n.remove());
  const styles = ['--fd-bg', '--fd-text'].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v)).join();
  return [document.documentElement.className.replace(/keyboard-open|ios-windowed/g, ''), document.documentElement.getAttribute('data-theme'), document.body.className, styles, copy.innerHTML.replace(/_r_\w+_/g, '')
    .replace(/<(path|svg)[^>]*>/g, '')].join('|') + (document.querySelector('.ProseMirror')?.className ?? '') ;
};
const pick = (path) => ({ path: location.pathname + location.hash });
const press = (key, target = document.activeElement || document.body) => target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
const openPalette = async () => {
  dispatchEvent(new CustomEvent('opendraft:app-command', { detail: 'command-palette' }));
  for (let i = 0; i < 20; i++) { await wait(50); if (document.querySelector('.command-palette-item')) return true; }
  return false;
};
const closePalette = async () => { const i = document.querySelector('.command-palette-input'); if (i) { press('Escape', i); await wait(80); } };
const rows = () => [...document.querySelectorAll('.command-palette-item')].map((el) => ({ el,
  label: el.querySelector('.command-palette-label').textContent.replace(/^✓ /, ''), path: el.querySelector('.command-palette-path').textContent,
  checked: el.getAttribute('aria-checked') === 'true', off: el.getAttribute('aria-disabled') === 'true' }));
/** Zoom and Revision Color are named with what they are at. */
const plain = (path) => path.replace(/ \([^()]*\)/g, '');
const run = async (label, path) => {
  if (!await openPalette()) return 'the command finder did not open';
  const row = rows().find((r) => r.label === label && plain(r.path) === plain(path));
  if (!row) { await closePalette(); return 'not listed'; }
  if (row.off) { await closePalette(); return 'greyed out'; }
  row.el.click();
  return null;
};
const isChecked = async (label, path) => { if (!await openPalette()) return null; const r = rows().find((x) => x.label === label && plain(x.path) === plain(path)); const c = r ? r.checked : null; await closePalette(); return c; };
const CLOSERS = [/^(close|cancel|done|ok|not now|later|dismiss|×|✕|no thanks|keep editing|got it|skip|back)\b/i, /close|cancel|dismiss/i];
/** The button a writer would close it with, and whether a finger can reach it. */
const closer = (d) => {
  const buttons = [...d.querySelectorAll('button, [role=button]')].filter((b) => shown(b) && !b.disabled);
  for (const re of CLOSERS) { const b = buttons.find((x) => re.test(text(x)) || re.test(x.title || '')); if (b) return b; }
  return buttons.find((b) => /close|×/.test(b.className)) || null;
};
const reachable = (b) => {
  b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return `off screen at ${Math.round(x)},${Math.round(y)}`;
  const hit = document.elementFromPoint(x, y);
  return hit && (b.contains(hit) || hit.contains(b)) ? null : `covered by ${hit && (hit.className || hit.tagName)}`;
};
const describe = (d) => {
  const box = d.matches('.dialog-overlay, .modal-overlay, [class*=overlay]') ? d.querySelector('.dialog-box') || d.firstElementChild || d : d;
  const r = box.getBoundingClientRect(); const h = box.querySelector('h1, h2, h3, [class*=title], [class*=header]');
  const over = [];
  if (r.left < -1 || r.right > innerWidth + 1) over.push(`wider than the screen (${Math.round(r.left)}–${Math.round(r.right)} of ${innerWidth})`);
  if (r.top < -1 || r.bottom > innerHeight + 1) over.push(`taller than the screen (${Math.round(r.top)}–${Math.round(r.bottom)} of ${innerHeight})`);
  // Anything to tap that no scrolling brings into view.
  for (const b of box.querySelectorAll('button, input, select, textarea, a[href]')) {
    if (!shown(b)) continue;
    const q = b.getBoundingClientRect();
    if (q.left >= innerWidth - 2 || q.right <= 2) {
      let p = b.parentElement, scrolls = false;
      while (p && p !== document.body) { if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) { scrolls = true; break; } p = p.parentElement; }
      if (!scrolls) { over.push(`"${text(b).slice(0, 40)}" is past the edge`); break; }
    }
  }
  return { title: (d.getAttribute('aria-label') || (h && text(h)) || text(box)).slice(0, 80), chars: text(box).length, fits: over.length ? over : null };
};
/** Buttons nobody gave a look, which iOS draws as small white pills. */
const bare = () => ['button', 'select', 'textarea'].flatMap((tag) => {
  const probe = document.createElement(tag); document.body.append(probe);
  const look = (e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.backgroundImage, c.borderTopColor, c.borderTopWidth].join(); };
  const plain = look(probe); probe.remove();
  return [...new Set([...document.querySelectorAll(tag)].filter((e) => shown(e) && look(e) === plain)
    .map((e) => `${tag} ${text(e).slice(0, 30)} (${e.className || 'no class'} in ${(e.closest(`[class]:not(${tag})`) || e).className.slice(0, 50)})`))];
});
const closeAll = async (note) => {
  for (let i = 0; i < 6; i++) {
    const open = dialogs(); if (!open.length) return true;
    const top = open[open.length - 1]; const b = closer(top);
    const problem = b ? reachable(b) : 'no closing button';
    if (problem && note) note.push(problem);
    if (b && !/off screen/.test(problem || '')) b.click(); else press('Escape', top);
    await wait(350);
    if (top.isConnected && shown(top)) { press('Escape', top.querySelector('button, input') || top); await wait(300); if (top.isConnected && shown(top) && note) note.push('did not close'); }
  }
  return !dialogs().length;
};
const home = location.pathname;
const backToScript = async () => {
  await closePalette(); await closeAll();
  // A panel left open can fill a phone's screen, with the next window behind it.
  for (const b of document.querySelectorAll('#root button')) if (shown(b) && (/(^|[-_ ])close\b/.test(b.className) || /^(close|x|×|✕)\b/i.test(text(b)))) { b.click(); await wait(80); }
  if (location.pathname !== T.home || !document.querySelector('.ProseMirror')) {
    history.pushState({}, '', T.home); dispatchEvent(new PopStateEvent('popstate'));
    for (let i = 0; i < 60; i++) { await wait(100); if (editor() && editor().state.doc.childCount > 5) break; }
    await wait(400); await closeAll();
  }
};
const select = () => {
  const ed = editor(); if (!ed) return; let at = null;
  ed.state.doc.descendants((n, p) => { if (at === null && n.type.name === 'action' && n.textContent.length > 20) at = p + 1; });
  if (at !== null) { ed.view.focus(); ed.commands.setTextSelection({ from: at, to: at + 6 }); }
};
/** Groups where one of several is on: the one that was on is put back at the end. */
const one = async (label, path) => {
  const out = { label, path }; await backToScript();
  // An error stays until it is put away; the next command must not be blamed for it.
  for (const x of document.querySelectorAll('.toast-message')) x.click();
  await wait(60);
  const before = { view: view(), doc: doc(), path: pick().path, toasts: toasts().length }; T.files.length = T.ipc.length = T.links.length = T.errors.length = 0;
  const wasOn = await isChecked(label, path);
  select(); await wait(80);
  const no = await run(label, path); if (no) { out.skipped = no; return out; }
  const seen = new Map(); let changed = false;
  // Most answer at once; an export of the script takes longer, so stay while nothing has happened.
  for (let i = 0; i < 40; i++) {
    await wait(100); toasts().forEach((t) => seen.set(t.text, t.error));
    const now = dialogs().length || T.files.length || T.ipc.length || T.links.length || pick().path !== before.path;
    if (now && i > 5) break;
    if (i === 12 && !changed) changed = view() !== before.view || doc() !== before.doc;
    if (changed && i > 12) break;
  }
  await wait(150);
  toasts().forEach((t) => seen.set(t.text, t.error));
  out.toasts = [...seen].filter(([t]) => t).map(([t, e]) => (e ? 'ERROR ' : '') + t);
  out.files = [...T.files]; out.native = [...T.ipc, ...T.links];
  const at = pick().path; if (at !== before.path) { out.screen = at; out.screenText = (document.querySelector('h1, h2')?.textContent || '').trim(); }
  const unstyled = bare(); if (unstyled.length) out.bareButtons = unstyled.slice(0, 8);
  if (SHOTS) { T.shot = label; for (let i = 0; i < 60 && T.shot; i++) await wait(100); }
  const open = dialogs(); if (open.length) out.dialog = open.map(describe);
  out.changedView = view() !== before.view; out.changedScript = doc() !== before.doc && at === before.path;
  if (open.length) { const notes = []; out.closed = await closeAll(notes); if (notes.length) out.closing = notes; }
  else if (at === before.path && !out.changedScript) {
    const nowOn = await isChecked(label, path);
    if (wasOn !== nowOn) {
      out.toggled = `${wasOn} → ${nowOn}`;
      if (nowOn && !/Theme|Zoom|Revision Color|Layout|Second Pane|Menu & Toolbar|Split Screen|Frame Aspect/.test(path) && !/Dimming|Dim All|Writing/.test(label) && path !== 'View') {
        await run(label, path); await wait(300); out.back = (await isChecked(label, path)) === wasOn;
      }
    }
  }
  if (out.changedScript) {
    for (let i = 0; i < 4 && doc() !== before.doc; i++) { editor()?.commands.undo(); await wait(60); }
    out.undone = doc() === before.doc; if (!out.undone) { editor()?.commands.setContent(JSON.parse(before.doc)); }
  }
  out.errors = [...new Set(T.errors)].slice(0, 4);
  return out;
};
T.home = T.home || home; T.out = []; T.done = false;
(async () => { for (const [l, p] of LIST) { T.now = l; try { T.out.push(await one(l, p)); } catch (e) { T.out.push({ label: l, path: p, crashed: String(e && e.stack || e) }); } } await backToScript(); T.done = true; })();
return LIST.length;
"""

# These take the script or the window away; test them on their own.
LAST = {"Delete Script…", "Close Script", "New Script", "New Window"}


def main() -> int:
    args = argparse.ArgumentParser()
    args.add_argument("--udid", required=True)
    args.add_argument("--out", required=True)
    args.add_argument("--part", default="1/1")
    args.add_argument("--only", help="run only the commands whose menu and name match this pattern")
    args.add_argument("--shots", help="folder for a picture of the screen after each command")
    args = args.parse_args()
    app = App(PersistentIOS(args.udid))
    if not app.js("return (document.querySelector('.ProseMirror')?.editor?.state.doc.childCount ?? 0) > 5;"):
        print("open the sample script first")
        return 1
    app.js("dispatchEvent(new CustomEvent('opendraft:app-command',{detail:'command-palette'})); return 1;")
    if not app.wait_for("document.querySelector('.command-palette-item')", 10):
        print("the command finder did not open")
        return 1
    every = app.js("""return [...document.querySelectorAll('.command-palette-item')].map(e => [
      e.querySelector('.command-palette-label').textContent.replace(/^✓ /, ''), e.querySelector('.command-palette-path').textContent,
      e.getAttribute('aria-checked') === 'true', e.getAttribute('aria-disabled') === 'true']);""")
    app.js("const i = document.querySelector('.command-palette-input'); i.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); return 1;")
    part, parts = map(int, args.part.split("/"))
    todo = [c for c in every if not c[3] and c[0] not in LAST and not c[0].endswith("— Install")]
    if args.only:
        todo = [c for c in todo if re.search(args.only, f"{c[1]} › {c[0]}")]
    size = -(-len(todo) // parts)
    todo = todo[(part - 1) * size:part * size]
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)
    app.js(f"const SHOTS = {json.dumps(bool(args.shots))}; const LIST = {json.dumps([[c[0], c[1]] for c in todo])};" + DRIVER)
    results, quiet = [], time.time()
    while True:
        state = app.js("const T = window.__sweep; if (!T) return null; const o = T.out.splice(0); return { o, done: T.done, now: T.now, shot: T.shot };")
        if state is None:
            print("the page reloaded: the sweep stopped after", results[-1]["label"] if results else "nothing")
            break
        if state.get("shot"):
            app.backend.screenshot(str(Path(args.shots) / f"{part}-{len(results):02d} {re.sub(r'[^A-Za-z0-9 -]', '', state['shot'])[:40]}.png"))
            app.js("window.__sweep.shot = null; return 1;")
            quiet = time.time()
            continue
        if state["o"]:
            results += state["o"]
            quiet = time.time()
        if state["done"] and not state["o"]:
            break
        if time.time() - quiet > 45:
            print("stuck on", state["now"])
            break
        time.sleep(0.2 if args.shots else 1)
    Path(args.out).write_text(json.dumps(results, ensure_ascii=False, indent=1))
    print(f"part {args.part}: {len(results)} of {len(todo)} commands run")
    app.backend.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
