"""iOS simulator: drive the app's own web view and look at what 2.20 added.

Playwright cannot attach to WKWebView, so each check here is JavaScript sent
through the simulator's web inspector (test-script/sim_webinspector.py) and
the simulator's own screenshots. Clicks are element clicks, not touches, so
this checks what the page does and what it shows; the native share sheet and
real typing are checked by hand.

Needs the debug build running in one booted simulator, in a profile that is
not signed in:

    ./build-ios-device.sh --sim "<simulator>"
    venv/bin/python test-script/whats_new_2_20/ios.py --udid <udid> [--only text] [--stage save|verify]

Output: test-script/output/whats-new-2.20/ios/
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from harness import OUT, sample_script

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sim_webinspector as swi  # noqa: E402

HERE = Path(__file__).resolve().parent
INSPECTOR = HERE.parent / "sim_webinspector.py"
SHOTS = OUT / "ios"
BUNDLE = "com.proteus.opendraft"
STATE = SHOTS / "persist.json"

PRELUDE = r"""
const sleep = ms => new Promise(r => setTimeout(r, ms));
const all = (sel, root = document) => [...root.querySelectorAll(sel)];
const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
const txt = e => (e.innerText || e.textContent || '').trim();
const label = e => (e.getAttribute('aria-label') || txt(e).split('\n')[0] || e.getAttribute('title') || '').trim();
const editor = () => document.querySelector('.ProseMirror').editor;
const need = (ok, message) => { if (!ok) throw new Error(message); };
const ITEMS = '[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]';
const openMenus = () => all('[role=menu]').filter(vis);
const tap = e => { e.scrollIntoView({block: 'center'}); e.click(); };
const DIALOGS = '[role=dialog], .dialog-overlay, .dialog-box, dialog[open]';
const openDialogs = () => all(DIALOGS).filter(vis);
const button = (name, root = document) => all('button, [role=button]', root).filter(vis).find(b => label(b) === name || txt(b) === name);
const fill = (input, value) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', {bubbles: true}));
  input.dispatchEvent(new Event('change', {bubbles: true}));
};
const escape = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', bubbles: true}));
async function closeMenus() {
  for (let i = 0; i < 4 && openMenus().length; i++) { escape(); await sleep(150); }
  if (openMenus().length) { const top = all('[role=menubar] [role=menuitem][aria-expanded=true]')[0]; if (top) { top.click(); await sleep(150); } }
}
async function menu(...path) {
  await closeMenus();
  const top = all('[role=menubar] [role=menuitem]').find(e => label(e) === path[0] || txt(e) === path[0]);
  need(top, `no top-level menu ${path[0]}`);
  tap(top); await sleep(300);
  for (let i = 1; i < path.length; i++) {
    const items = openMenus().flatMap(m => all(ITEMS, m)).filter(vis).filter(e => txt(e).includes(path[i]));
    if (!items.length) {
      const seen = openMenus().flatMap(m => all(ITEMS, m)).filter(vis).map(e => txt(e).split('\n')[0]);
      await closeMenus();
      throw new Error(`menu item ${path[i]} not found under ${path.slice(0, i).join(' > ')}; visible: ${seen.join(' | ')}`);
    }
    items.sort((a, b) => txt(a).length - txt(b).length);
    tap(items[0]); await sleep(350);
  }
}
async function menuLabels(...path) {
  await menu(...path);
  const labels = openMenus().flatMap(m => all(ITEMS, m)).filter(vis).map(e => txt(e).split('\n')[0]);
  await closeMenus();
  return labels;
}
const setDoc = async doc => { editor().commands.setContent(doc, true); await sleep(700); };
"""

SWEEP = r"""
const sweep = root => {
  const vw = innerWidth, vh = innerHeight;
  const out = {controls: 0, covered: [], offscreen: [], wide: null};
  const r = root.getBoundingClientRect();
  if (r.left < -1 || r.right > vw + 1) out.wide = [Math.round(r.left), Math.round(r.right), vw];
  const controls = all('button, [role=button], input:not([type=hidden]):not([type=file]), select, textarea, [role=combobox], a[href], [role=tab]', root)
    .filter(e => vis(e) && !e.disabled);
  out.controls = controls.length;
  const name = e => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.placeholder || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 36);
  for (const el of controls) {
    el.scrollIntoView({block: 'center', inline: 'center'});
    const b = el.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    if (cx < 0 || cx > vw || cy < 0 || cy > vh) { out.offscreen.push(name(el)); continue; }
    const spots = [[cx, cy], [b.left + b.width * .2, cy], [b.left + b.width * .8, cy], [cx, b.top + b.height * .25], [cx, b.top + b.height * .75]];
    let on = null, reachable = false;
    for (const [x, y] of spots) {
      const top = document.elementFromPoint(x, y);
      if (top && (el === top || el.contains(top) || top.closest('label')?.contains(el))) { reachable = true; break; }
      on = on || top;
    }
    if (!reachable) out.covered.push(name(el) + ' ← ' + (on ? ((on.className && on.className.toString().split(' ')[0]) || on.tagName.toLowerCase()) : 'nothing'));
  }
  root.scrollTop = 0;
  return out;
};
"""

# name, menu path, the surface's root, its own close control
SURFACES = [
    ("Character Arcs", ("Tools", "Character Arcs…"), ".character-arcs-dialog", None),
    ("Story Bible", ("Tools", "Story Bible…"), ".story-bible-dialog", None),
    ("Visual Boards", ("View", "Panels", "Visual Boards…"), ".visual-boards", None),
    ("Draft Style", ("Format", "Draft Style…"), None, None),
    ("Language of Text", ("Format", "Language of Text…"), None, None),
    ("Writing Goals & Sprints", ("Tools", "Writing Goals & Sprints…"), ".writing-goals-dialog", None),
    ("Reports", ("Tools", "Analytics", "Reports…"), ".reports-dialog", None),
    ("Script Health", ("Tools", "Analytics", "Script Health"), "dialog[open]", None),
    ("Story Timeline", ("View", "Panels", "Story Timeline…"), None, None),
    ("Pitch Document", ("File", "Export", "Pitch Document…"), None, None),
    ("About", ("Help", "About Open Draft"), ".about-dialog", None),
    ("Teleprompter", ("Tools", "Teleprompter"), ".teleprompter", None),
    ("Scene Details", ("View", "Panels", "Scene Details"), ".scene-details-panel", ".sp-panel button[title=Close], .sp-panel button[aria-label=Close], .scene-details-panel .panel-close-btn"),
    ("Outline", ("View", "Panels", "Outline"), ".outline-panel, [class*=outline-view], .outline", ".outline-close"),
    ("Index Cards", ("View", "Panels", "Index Cards"), ".index-cards", ".index-cards .ic-close-btn"),
    ("Beat Board", ("View", "Panels", "Beat Board"), ".beat-board", ".beat-board-header .panel-close-btn"),
    ("Notes Panel", ("View", "Panels", "Notes Panel"), ".script-notes-panel", ".script-notes-panel button.script-notes-close[title=Close], .sp-panel button[title=Close]"),
    ("Character Profiles", ("View", "Panels", "Character Profiles"), ".char-profiles-panel", ".char-profiles-panel .panel-close-btn, .sp-panel button[title=Close]"),
]

PREPARE = {
    "Visual Boards": "const add = button('New mood board', root); if (add) { add.click(); await sleep(500); }",
    "Beat Board": "let beat = button('+ Add Beat'); if (!beat) { const col = button('+ Add Column'); if (col) { col.click(); await sleep(500); } beat = button('+ Add Beat'); } if (beat) { beat.click(); await sleep(500); }",
}


def js(value) -> str:
    return json.dumps(value, ensure_ascii=False)


def surface_open(name, path, root):
    find = f"all({js(root)}).filter(vis).pop()" if root else "openDialogs().pop()"
    return f"""
      editor().commands.blur();
      await menu(...{js(list(path))});
      await sleep(800);
      const root = {find};
      need(root, {js(name + ' did not open')});
      {PREPARE.get(name, '')}
      return 'open';
    """


def surface_sweep(name, root, own_close):
    find = f"all({js(root)}).filter(vis).pop()" if root else "openDialogs().pop()"
    return SWEEP + f"""
      const root = {find};
      need(root, {js(name + ' is not on screen')});
      const found = sweep(root);
      // Close it the way a finger does: its own close control.
      let closedBy = null;
      const own = {js(own_close)};
      let btn = own ? all(own).filter(vis)[0] : null;
      if (btn) closedBy = 'its ×';
      for (const name of ['Close', 'Done', 'Cancel']) {{
        if (btn) break;
        btn = button(name, root) || all(`button[title='${{name}}'], button[aria-label='${{name}}']`, root).filter(vis)[0];
        if (btn) closedBy = name;
      }}
      if (!btn) {{ btn = all('button[class*=close]', root).filter(vis).pop(); if (btn) closedBy = '×'; }}
      let reachable = null;
      if (btn) {{
        btn.scrollIntoView({{block: 'center'}});
        const b = btn.getBoundingClientRect();
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        reachable = !!top && (btn === top || btn.contains(top));
        btn.click();
        await sleep(500);
      }}
      const stillOpen = vis(root) && document.contains(root);
      if (stillOpen) {{ escape(); await sleep(300); }}
      const problems = [];
      if (found.wide) problems.push('wider than the screen ' + JSON.stringify(found.wide));
      if (found.covered.length) problems.push('covered controls: ' + found.covered.slice(0, 6).join('; '));
      if (found.offscreen.length) problems.push('controls that cannot be scrolled on screen: ' + found.offscreen.slice(0, 6).join('; '));
      if (!closedBy) problems.push('no Close, Done or Cancel control');
      else if (reachable === false) problems.push(`its ${{closedBy}} control lies under something else`);
      else if (stillOpen) problems.push(`${{closedBy}} left it open`);
      need(!problems.length, problems.join('; '));
      return `${{found.controls}} controls reachable; closes with ${{closedBy}}`;
    """


THEMES = ["Catppuccin Mocha", "Catppuccin Latte", "Dracula", "Gruvbox Dark", "Gruvbox Light", "Nord", "Solarized Dark", "Solarized Light"]

CHECKS: list[tuple[str, str, bool]] = [  # name, script, screenshot afterwards
    ("the editor opens", """
      for (const name of ['Blank Document', 'Start Writing', 'Get Started', 'Skip']) { const b = button(name); if (b) { b.click(); await sleep(600); break; } }
      for (let i = 0; i < 40 && !document.querySelector('.ProseMirror')?.editor; i++) await sleep(250);
      need(document.querySelector('.ProseMirror')?.editor, 'no editor on screen: ' + all('button').filter(vis).map(txt).slice(0, 8).join(' | '));
      need(!localStorage.getItem('opendraft:collabAuth'), 'this profile is signed in to an account; use an empty simulator');
      await setDoc(SAMPLE);
      const kinds = [...new Set(editor().getJSON().content.map(n => n.type))];
      need(editor().getText().includes('INT. KITCHEN - DAY'), 'the sample script did not load');
      const tops = all('[role=menubar] [role=menuitem]').filter(vis).map(label);
      for (const m of ['File', 'Edit', 'Format', 'View', 'Tools']) need(tops.includes(m), `no ${m} menu: ${tops.join(' | ')}`);
      return `${innerWidth}×${innerHeight}, phone layout ${!!document.querySelector('.page.phone-view')}, menus ${tops.join(' ')}, elements ${kinds.join(' ')}`;
    """, True),
    ("Help → About shows the 2.20 notes, with no other platform named", """
      await menu('Help', 'About Open Draft');
      await sleep(600);
      const about = all('.about-dialog').filter(vis).pop();
      need(about, 'About did not open');
      const title = all('.about-subsection-title', about).find(e => txt(e) === 'v2.20.0');
      need(title, 'no v2.20.0 section; first sections: ' + all('.about-subsection-title', about).slice(0, 3).map(txt).join(', '));
      const items = all('li', title.nextElementSibling);
      const named = items.map(txt).filter(t => /Android|Google Play/i.test(t));
      const whole = /Android/i.test(txt(about));
      title.scrollIntoView({block: 'start'});
      await sleep(300);
      need(items.length === 21, `expected 21 items under v2.20.0, found ${items.length}`);
      need(!named.length && !whole, 'another mobile platform is named in About: ' + (named[0] || 'in an older section').slice(0, 120));
      return `${items.length} items; first: ${txt(items[0]).slice(0, 60)}…`;
    """, True),
    ("close About", """
      const about = all('.about-dialog').filter(vis).pop();
      if (about) { (button('Close', about) || all('button[class*=close]', about).pop()).click(); await sleep(400); }
      need(!all('.about-dialog').filter(vis).length, 'About stayed open');
      return 'closed';
    """, False),
    ("colour themes (#478)", f"""
      const root = n => document.documentElement.getAttribute(n);
      const bar = () => getComputedStyle(document.querySelector('.menu-bar, [role=menubar]')).backgroundColor;
      const offered = await menuLabels('View', 'Theme');
      const missing = {js(THEMES)}.filter(t => !offered.some(o => o.includes(t)));
      need(!missing.length && offered.some(o => o.includes('Customize Themes')), 'View → Theme is missing ' + missing.join(', ') + ': ' + offered.join(' | '));
      const before = {{theme: root('data-theme'), colour: root('data-color-theme'), bar: bar()}};
      await menu('View', 'Theme', 'Nord');
      await sleep(500);
      const themed = {{colour: root('data-color-theme'), bar: bar()}};
      window.__qaThemeBefore = before;
      need(themed.colour === 'nord', 'Nord was not applied: ' + themed.colour);
      need(themed.bar !== before.bar, 'the toolbar kept its colour under Nord');
      return `8 themes offered; Nord recolours the toolbar (${{before.bar}} → ${{themed.bar}})`;
    """, True),
    ("back to the plain appearance", """
      const before = window.__qaThemeBefore || {theme: 'dark'};
      const want = before.theme === 'light' ? 'Light' : 'Dark';
      await closeMenus();
      const top = all('[role=menubar] [role=menuitem]').find(e => label(e) === 'View');
      tap(top); await sleep(300);
      const theme = openMenus().flatMap(m => all(ITEMS, m)).filter(vis).find(e => txt(e).split('\\n')[0] === 'Theme');
      tap(theme); await sleep(350);
      const item = openMenus().flatMap(m => all(ITEMS, m)).filter(vis).find(e => { const t = txt(e).split('\\n')[0].replace(/^[^A-Za-z]+/, '').trim(); return t === want || (t.startsWith(want + ' ') && !t.startsWith(want + ' Pages')); });
      need(item, 'no ' + want + ' in View → Theme');
      tap(item); await sleep(500);
      await closeMenus();
      need(!document.documentElement.getAttribute('data-color-theme'), 'the colour theme stayed on after picking ' + want);
      return 'picked ' + want;
    """, False),
    ("Settings: Themes and Keyboard Shortcuts (#479)", """
      await menu('Tools', 'System Settings…');
      for (let i = 0; i < 30 && !all('.settings-nav-item').length; i++) await sleep(200);
      const nav = name => all('.settings-nav-item').find(e => txt(e).includes(name));
      need(nav('General') && nav('Writing Tools'), 'Settings sections: ' + all('.settings-nav-item').map(txt).join(' | '));
      nav('General').click(); await sleep(500);
      const themes = document.querySelector('#themes');
      need(themes, 'no Themes section under General');
      themes.scrollIntoView();
      const tiles = all('.theme-tile', themes).length;
      const themeButtons = ['New Theme', 'Import…'].filter(n => !button(n, themes));
      nav('Writing Tools').click(); await sleep(500);
      const shortcuts = document.querySelector('#shortcuts');
      need(shortcuts, 'no Keyboard Shortcuts section under Writing Tools');
      shortcuts.scrollIntoView();
      await sleep(300);
      const rows = all('.shortcut-row', shortcuts).length;
      const shortcutButtons = ['Import…', 'Export…', 'Reset All Shortcuts'].filter(n => !button(n, shortcuts));
      need(tiles === 11, `expected 11 theme tiles, found ${tiles}`);
      need(!themeButtons.length && !shortcutButtons.length, 'missing buttons: ' + [...themeButtons, ...shortcutButtons].join(', '));
      need(rows >= 20, `only ${rows} commands can be remapped`);
      return `${tiles} theme tiles; ${rows} commands with Import, Export and Reset`;
    """, True),
    ("leave Settings", """
      const back = document.querySelector('.settings-back-btn');
      need(back, 'no way back from Settings');
      back.click();
      for (let i = 0; i < 40 && !document.querySelector('.ProseMirror')?.editor; i++) await sleep(250);
      need(document.querySelector('.ProseMirror')?.editor, 'the editor did not come back');
      await setDoc(SAMPLE);
      return 'back in the editor';
    """, False),
    ("collapse scenes (#419)", """
      await setDoc(SAMPLE);
      const before = JSON.stringify(editor().getJSON());
      await menu('View', 'Collapse Scenes', 'Collapse All Scenes');
      await sleep(400);
      const folded = all('.ProseMirror .sp-scene-folded').length, hidden = all('.ProseMirror .sp-folded-away').length;
      const showing = all('.ProseMirror .sp-folded-away').filter(e => e.getBoundingClientRect().height > 1).length;
      need(folded === 4, `4 scenes should fold, ${folded} did`);
      need(hidden > 10 && !showing, `scene content still showing (hidden ${hidden}, showing ${showing})`);
      need(JSON.stringify(editor().getJSON()) === before, 'folding changed the document');
      return `${folded} folded, ${hidden} blocks hidden`;
    """, True),
    ("expand scenes again", """
      await menu('View', 'Collapse Scenes', 'Expand All Scenes');
      await sleep(400);
      need(!all('.ProseMirror .sp-scene-folded').length, 'Expand All left scenes folded');
      return 'all open';
    """, False),
    ("dialogue beside the name keeps to the phone layout (#481)", """
      // The format editor is driven in the browser and on the other phone; here: this engine applies the rule.
      const page = document.createElement('div');
      page.className = 'page phone-view';
      page.style.cssText = 'position:absolute;left:-9999px;top:0';
      page.innerHTML = '<p class="sp-beside" style="margin-top:-24px;min-height:24px">x</p>';
      document.body.appendChild(page);
      const s = getComputedStyle(page.firstChild), got = [s.marginTop, s.minHeight];
      page.remove();
      const phone = !!document.querySelector('.page.phone-view');
      need(got[0] === '0px' && (got[1] === '0px' || got[1] === 'auto'), 'a speech would still be pulled up over its name: ' + got.join(', '));
      return `speech stays under the name (margin ${got[0]}); phone layout on screen: ${phone}`;
    """, False),
]

for _name, _path, _root, _close in SURFACES:
    CHECKS.append((f"touch: {_name} opens", surface_open(_name, _path, _root), True))
    CHECKS.append((f"touch: {_name} controls and close", surface_sweep(_name, _root, _close), False))

SAVE = [
    ("save a script on the device", """
      await setDoc(SAMPLE);
      const marker = 'Persistence marker ' + Date.now() + '.';
      const name = 'QA Persist ' + (Date.now() % 100000);
      editor().chain().focus('end').insertContent({type: 'action', content: [{type: 'text', text: marker}]}).run();
      await sleep(300);
      editor().commands.blur();
      await menu('File', 'Save Script As…');
      await sleep(900);
      const box = all('.dialog-box').filter(vis).pop();
      need(box, 'the save dialog did not open');
      const input = all('input[type=text], input:not([type])', box).filter(vis).pop();
      need(input, 'no file name field: ' + txt(box).slice(0, 160));
      fill(input, name);
      await sleep(300);
      const save = all('button', box).filter(vis).filter(b => /^Save/.test(txt(b))).pop();
      need(save && !save.disabled, 'Save is not available: ' + txt(box).replace(/\\n/g, ' | ').slice(0, 200));
      save.click();
      await sleep(3000);
      need(/\\/project\\/.+\\/edit\\//.test(location.href), 'the script was not saved into a project: ' + location.href);
      return JSON.stringify({name, marker, url: location.href});
    """, True),
    ("PDF export reaches the share sheet", """
      editor().commands.blur();
      await menu('File', 'Export', 'PDF…');
      await sleep(900);
      const box = openDialogs().pop();
      need(box, 'the PDF dialog did not open');
      const go = button('Export PDF');
      need(go, 'no Export PDF button: ' + txt(box).slice(0, 160));
      go.click();
      await sleep(6000);
      const toasts = all('.toast, [role=alert]').filter(vis).map(txt).filter(t => /fail|error|could not/i.test(t));
      need(!toasts.length, 'export reported: ' + toasts.join(' | '));
      return 'Export PDF pressed; see the screenshot for the share sheet';
    """, True),
]

VERIFY = [
    ("the saved script comes back after the app is closed", """
      for (let i = 0; i < 60 && !document.querySelector('.ProseMirror')?.editor; i++) await sleep(250);
      need(document.querySelector('.ProseMirror')?.editor, 'no editor after relaunch');
      await sleep(1500);
      const text = editor().getText();
      const status = (document.querySelector('.status-bar, [class*=status-bar]')?.innerText || '').replace(/\\n/g, ' | ').slice(0, 100);
      need(text.includes(WANT.marker), 'the text typed before the app was closed is missing; status: ' + status + '; url ' + location.href);
      need(text.includes('INT. KITCHEN - DAY'), 'the script body is missing');
      return 'reopened by itself with its text; status: ' + status;
    """, True),
]


class Sim:
    def __init__(self, udid: str):
        self.udid = udid

    def _connect(self):
        """One inspector session for the whole run. Connecting and detaching again for
        every call interrupts the app's link to webinspectord each time, and the page
        is missing from the listing for a moment afterwards."""
        self.close()
        last = ""
        for attempt in range(8):
            try:
                ins = swi.Inspector(swi.find_socket(), timeout=15)
                ins.send("_rpc_reportIdentifier:", {"WIRConnectionIdentifierKey": ins.conn})
                apps = ins.wait_for("_rpc_reportConnectedApplicationList:")["WIRApplicationDictionaryKey"]
                app_id = next((k for k, v in apps.items() if v.get("WIRApplicationBundleIdentifierKey") == BUNDLE), None)
                if not app_id:
                    raise LookupError(f"OpenDraft is not inspectable; apps: {[v.get('WIRApplicationBundleIdentifierKey') for v in apps.values()]}")
                listing = {}
                for _ in range(10):
                    ins.send("_rpc_forwardGetListing:", {"WIRConnectionIdentifierKey": ins.conn, "WIRApplicationIdentifierKey": app_id})
                    listing = ins.wait_for("_rpc_applicationSentListing:")["WIRListingKey"]
                    if listing:
                        break
                    time.sleep(1)
                if not listing:
                    raise LookupError("OpenDraft lists no inspectable page")
                page_id = next(iter(listing.values()))["WIRPageIdentifierKey"]
                base = {"WIRConnectionIdentifierKey": ins.conn, "WIRApplicationIdentifierKey": app_id,
                        "WIRPageIdentifierKey": page_id, "WIRSenderKey": ins.sender}
                ins.send("_rpc_forwardSocketSetup:", {**base, "WIRAutomaticallyPause": False})
                target = None
                while target is None:
                    msg = ins.recv()
                    if msg.get("__selector") != "_rpc_applicationSentData:":
                        continue
                    data = json.loads(msg["__argument"]["WIRMessageDataKey"])
                    if data.get("method") == "Target.targetCreated":
                        target = data["params"]["targetInfo"]["targetId"]
                self.ins, self.base, self.target = ins, base, target
                return
            except (OSError, ConnectionError, LookupError, KeyError, StopIteration, ValueError) as error:
                last = repr(error)
                print(f"  (inspector connect attempt {attempt + 1}: {last})", file=sys.stderr, flush=True)
                time.sleep(3)
        raise ConnectionError(f"could not attach to the web view: {last}")

    def close(self):
        if getattr(self, "ins", None):
            self.ins.close(self.base)
        self.ins = None

    def _eval(self, expression: str, timeout: int) -> str:
        if not getattr(self, "ins", None):
            self._connect()
        self.seq = getattr(self, "seq", 0) + 1
        call = {"id": self.seq, "method": "Runtime.evaluate",
                "params": {"expression": expression, "returnByValue": True}}
        outer = {"id": 10000 + self.seq, "method": "Target.sendMessageToTarget",
                 "params": {"targetId": self.target, "message": json.dumps(call)}}
        self.ins.send("_rpc_forwardSocketData:", {**self.base, "WIRSocketDataKey": json.dumps(outer).encode()})
        self.ins.sock.settimeout(timeout)
        try:
            while True:
                msg = self.ins.recv()
                if msg.get("__selector") != "_rpc_applicationSentData:":
                    continue
                data = json.loads(msg["__argument"]["WIRMessageDataKey"])
                if data.get("method") == "Target.targetDestroyed" and data["params"].get("targetId") == self.target:
                    raise ConnectionError("the page went away (reload or crash) during the check")
                if data.get("method") != "Target.dispatchMessageFromTarget":
                    continue
                inner = json.loads(data["params"]["message"])
                if inner.get("id") != self.seq:
                    continue
                result = inner.get("result", {})
                if inner.get("error") or result.get("wasThrown"):
                    raise RuntimeError("evaluation failed: " + json.dumps(inner)[:300])
                value = result.get("result", {}).get("value")
                return value if isinstance(value, str) else json.dumps(value)
        finally:
            if getattr(self, "ins", None):
                self.ins.sock.settimeout(15)

    def _eval_retry(self, expression: str) -> str:
        try:
            return self._eval(expression, 20)
        except (OSError, ConnectionError, LookupError, TimeoutError):
            self.close()
            time.sleep(3)
            return self._eval(expression, 20)

    def evaluate(self, body: str, extra: str = "", timeout: int = 150) -> dict:
        # WebKit's Runtime.evaluate does not await promises: start the check, keep its
        # result on window, and poll for it over the same session.
        key = f"__qa{int(time.time() * 1000)}"
        start = ("(() => {" + PRELUDE + f"const SAMPLE = {js(sample_script())};" + extra
                 + f"window.{key} = null;"
                 + "(async () => {" + body + "})()"
                 + f".then(note => {{ window.{key} = JSON.stringify({{ok: true, note}}); }},"
                 + f" e => {{ window.{key} = JSON.stringify({{ok: false, note: String((e && e.message) || e)}}); }});"
                 + "return 'started'; })()")
        try:
            out = self._eval_retry(start)
            if out != "started":
                return {"ok": False, "note": f"the check did not start: {out[:300]}"}
            deadline = time.time() + timeout
            while time.time() < deadline:
                time.sleep(1)
                out = self._eval_retry(f"window.{key} === undefined ? 'GONE' : (window.{key} || 'PENDING')")
                if out == "PENDING":
                    continue
                if out == "GONE":
                    return {"ok": False, "note": "the page reloaded while the check ran"}
                return json.loads(out)
            return {"ok": False, "note": f"no answer from the web view in {timeout}s"}
        except (OSError, ConnectionError, LookupError, TimeoutError) as error:
            self.close()
            return {"ok": False, "note": f"web inspector: {error!r}"}
        except (RuntimeError, json.JSONDecodeError) as error:
            return {"ok": False, "note": str(error)[:400]}

    def shot(self, name: str):
        SHOTS.mkdir(parents=True, exist_ok=True)
        safe = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-")
        subprocess.run(["xcrun", "simctl", "io", self.udid, "screenshot", str(SHOTS / f"{safe}.png")],
                       capture_output=True, text=True, timeout=60)

    def relaunch(self):
        self.close()
        subprocess.run(["xcrun", "simctl", "terminate", self.udid, BUNDLE], capture_output=True, text=True, timeout=60)
        time.sleep(2)
        subprocess.run(["xcrun", "simctl", "launch", self.udid, BUNDLE], capture_output=True, text=True, timeout=60, check=True)
        time.sleep(12)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--udid", required=True)
    parser.add_argument("--only", default="")
    parser.add_argument("--stage", default="checks", choices=["checks", "save", "verify"])
    args = parser.parse_args()
    sim = Sim(args.udid)
    extra = ""
    checks = {"checks": CHECKS, "save": SAVE, "verify": VERIFY}[args.stage]
    if args.stage == "verify":
        if not STATE.exists():
            sys.exit("Run --stage save first.")
        extra = f"const WANT = {STATE.read_text()};"
        sim.relaunch()
    if args.only:
        wanted = [t.strip().lower() for t in args.only.split("|") if t.strip()]
        checks = [c for c in checks if any(t in c[0].lower() for t in wanted)]
    passed = failed = 0
    for name, body, shot in checks:
        result = sim.evaluate(body, extra)
        if shot or not result["ok"]:
            sim.shot(("" if result["ok"] else "FAIL-") + name)
        if result["ok"]:
            passed += 1
            if name == "save a script on the device":
                SHOTS.mkdir(parents=True, exist_ok=True)
                STATE.write_text(result["note"])
        else:
            failed += 1
        print(("PASS  " if result["ok"] else "FAIL  ") + name + "  " + str(result["note"])[:420], flush=True)
    sim.close()
    print(f"{passed} passed, {failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
