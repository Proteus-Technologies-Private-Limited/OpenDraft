#!/usr/bin/env python3
"""Update test: what a writer had in 2.x is there when 3.0 is installed over it.

    v3_upgrade.py before <ios|android> <udid|serial>   # on the 2.x debug app
    v3_upgrade.py after  <ios|android> <udid|serial>   # on 3.0, installed over it

`before` drives 2.x: the sample script saved into a project, a line typed, a
portrait, the light theme. `after` checks each, every saved setting, and the
new bars. Portraits come from $OD_TEST_IMAGES (loc_night.jpg). Use a throwaway
simulator or emulator. Exits 1 on a failure.
"""
import json
import sys
import time

from ios_upgrade import IMAGES, OUT, App, PersistentIOS, Verify
from android_cdp import AndroidWebView

LINE = "A line written in 2.x."
WHO = "HOODED FIGURE"
SETTINGS = "const o={}; for (const k of Object.keys(localStorage)) if (k.startsWith('opendraft:')) o[k]=localStorage[k]; return o;"


def before(app: App, state) -> int:
    v = Verify(app)
    if not v.check("2.x starts", app.wait_for("window.__odBooted === true", 45)):
        return 1
    v.check("these are the 2.x menus", app.js("return !document.querySelector('[data-menu-top=Story]');"))
    app.js("const b=[...document.querySelectorAll('button')].find(b=>/Sample Script/.test(b.textContent)); b&&b.click(); return !!b;")
    v.check("sample opens", app.wait_for("document.querySelectorAll('.ProseMirror [data-type=character]').length > 3", 20))
    app.menu("File", "Save Script As…")
    box = "[...document.querySelectorAll('.dialog-box')].find(b => b.querySelector('input[placeholder=\"Project name\"]'))"
    if v.check("Save As opens", app.wait_for(box, 15)):
        app.js("""const d = %s;
          const set = (p, t) => { const el = d.querySelector(`input[placeholder="${p}"]`);
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, t); el.dispatchEvent(new Event('input', { bubbles: true })); };
          set('Project name', 'Update Check'); set('First Draft', 'Nightfall'); return true;""" % box)
        time.sleep(1)
        app.js(f"[...{box}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').click(); return true;")
    v.check("saved into a project", app.wait_for("/^\\/project\\/[^/]+\\/edit\\//.test(location.pathname)", 20))
    time.sleep(3)  # the editor reopens on the saved script
    app.js("""const a = [...document.querySelectorAll('.ProseMirror [data-type=action]')][0]; const e = document.querySelector('.ProseMirror'); e.focus();
      const s = getSelection(); s.selectAllChildren(a); s.collapseToEnd(); document.execCommand('insertText', false, %s); return true;""" % json.dumps(" " + LINE))
    app.js("localStorage['opendraft:autoSaveIntervalSeconds'] = '7'; return true;")
    if not v.open_panel("Character Profiles", ".sp-row[data-char-name]"):
        # On a touch screen Panels folds out inside the View menu instead.
        app.click_text("Character Profiles", "[role=menuitem], [role=menuitemcheckbox]")
        app.wait_for("document.querySelector('.sp-row[data-char-name]')", 10)
    app.stub_file_picker(True)
    app.js(f"const r=document.querySelector('.sp-row[data-char-name=\"{WHO}\"]'); r && r.click(); return !!r;")
    time.sleep(1.2)
    app.click_text("Upload Image")
    time.sleep(.5)
    app.attach_file(".char-profiles-panel input[type=file]", IMAGES / "loc_night.jpg")
    v.check("portrait added", app.wait_for("[...document.querySelectorAll('.char-profiles-panel .sp-body img')].some(i => i.complete && i.naturalWidth > 0)", 15))
    app.stub_file_picker(False)
    app.menu("File", "Save Script")
    time.sleep(6)
    v.check("the line is in the script", app.js("return document.querySelector('.ProseMirror').textContent.includes(%s);" % json.dumps(LINE)))
    OUT.mkdir(parents=True, exist_ok=True)
    state.write_text(json.dumps({"path": app.js("return location.pathname;"), "settings": app.js(SETTINGS),
                                 "text": app.js("return document.querySelector('.ProseMirror').textContent.length;")}))
    return sum(not ok for _, ok, _ in v.results)


def after(app: App, state) -> int:
    m, v = json.loads(state.read_text()), Verify(app)
    v.check("3.0 starts", app.wait_for("window.__odBooted === true && !document.getElementById('_fatal')", 60))
    time.sleep(3)
    now = app.js(SETTINGS)
    lost = {k: (str(old)[:60], str(now.get(k))[:60]) for k, old in m["settings"].items() if now.get(k) != old}
    print("  settings that differ:", json.dumps(lost))
    v.check("no saved setting is gone", all(k in now for k in m["settings"]), f"{len(m['settings'])} settings")
    v.check("the 3.0 menus", app.js("return !!document.querySelector('[data-menu-top=Story], .phone-tabs');"))
    v.check("the card about what moved", app.js("return !!document.querySelector('.what-moved');"))
    app.shot(f"{state.stem}-first-start")
    print("  dialogs:", v.dismiss_dialogs())
    v.check("the script opens", v.open_script(m["path"]))
    time.sleep(2)
    v.check("the line written in 2.x is there", app.js("return document.querySelector('.ProseMirror').textContent.includes(%s);" % json.dumps(LINE)))
    length = app.js("return document.querySelector('.ProseMirror').textContent.length;")
    v.check("the whole script", length == m["text"], f"{length} of {m['text']} characters")
    if app.js("return !!document.querySelector('.phone-tabs');"):
        app.js("[...document.querySelectorAll('.phone-tabs button')].at(-1).click(); return true;")
        time.sleep(1)
    app.js("const b=[...document.querySelectorAll('.side-bar button, .phone-sheet button')].find(b => /^Characters?/.test((b.getAttribute('aria-label') || b.textContent).trim())); b && b.click(); return !!b;")
    v.check("Characters opens", app.wait_for("document.querySelector('.sp-row[data-char-name]')", 10))
    row = v.character_rows().get(WHO, {})
    v.check("the portrait", row.get("image") and row.get("ok"), json.dumps(row))
    app.shot(f"{state.stem}-after")
    return sum(not ok for _, ok, _ in v.results)


def main() -> int:
    if len(sys.argv) != 4 or sys.argv[1] not in ("before", "after") or sys.argv[2] not in ("ios", "android"):
        print(__doc__)
        return 2
    _, step, system, device = sys.argv
    app = App(PersistentIOS(device) if system == "ios" else AndroidWebView(device))
    failed = {"before": before, "after": after}[step](app, OUT / f"v3-{device}.json")
    print(f"{step}, {system}: {'all passed' if not failed else f'{failed} failed'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
