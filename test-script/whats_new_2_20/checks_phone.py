"""Touch-screen checks: every 2.20 dialog and panel can be used and closed by tapping.

On a phone a dialog fills the screen and there is no Esc key, so a control that
is pushed off screen or lies under another element cannot be reached at all.
For each surface this opens it, walks its controls, and asks the page what is
actually under the middle of each one. Runs at any size; it is the phone layout
that it is for.
"""
from __future__ import annotations

import re

from harness import OPEN_DIALOGS, App, sample_script

# What is under each control, and whether the surface fits the screen.
SWEEP = """(root) => {
  const vw = innerWidth, vh = innerHeight;
  const out = {controls: 0, covered: [], offscreen: [], wide: null};
  const r = root.getBoundingClientRect();
  if (r.left < -1 || r.right > vw + 1) out.wide = [Math.round(r.left), Math.round(r.right), vw];
  const controls = [...root.querySelectorAll('button, [role=button], input:not([type=hidden]):not([type=file]), select, textarea, [role=combobox], a[href], [role=tab]')]
    .filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.disabled);
  out.controls = controls.length;
  const name = e => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || e.placeholder || e.tagName).trim().replace(/\\s+/g, ' ').slice(0, 36);
  for (const el of controls) {
    el.scrollIntoView({block: 'center', inline: 'center'});
    const b = el.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    if (cx < 0 || cx > vw || cy < 0 || cy > vh) { out.offscreen.push(name(el)); continue; }
    // A finger can land anywhere on the control: it is out of reach only when
    // the middle and all four quarters are under something else.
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
}"""

# name, menu path, the surface's root, how it closes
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
    ("Notes from a Marked-up PDF", ("File", "Import", "Notes from a Marked-up PDF"), ".pdf-notes-dialog", None),
    ("About", ("Help", "About Open Draft"), ".about-dialog", None),
    ("Teleprompter", ("Tools", "Teleprompter"), ".teleprompter", None),
    ("Scene Details", ("View", "Panels", "Scene Details"), ".scene-details-panel", "panel"),
    ("Outline", ("View", "Panels", "Outline"), ".outline-panel, [class*=outline-view], .outline", "panel"),
    ("Index Cards", ("View", "Panels", "Index Cards"), ".index-cards", ".index-cards .ic-close-btn"),
    ("Beat Board", ("View", "Panels", "Beat Board"), ".beat-board", ".beat-board-header .panel-close-btn"),
    ("Notes Panel", ("View", "Panels", "Notes Panel"), ".script-notes-panel", "panel"),
    ("Character Profiles", ("View", "Panels", "Character Profiles"), ".char-profiles-panel", "panel"),
]


def with_a_board(app: App, root):
    """Visual Boards with a mood board on it, as it is in use."""
    root.get_by_role("button", name="New mood board", exact=True).click()
    app.page.wait_for_timeout(400)


def with_a_beat(app: App, root):
    from checks_tools import add_beat
    add_beat(app)
    app.page.wait_for_timeout(400)


PREPARE = {"Visual Boards": with_a_board, "Beat Board": with_a_beat}


def surface_check(name, path, root_selector, kind):
    prepare = PREPARE.get(name)

    def check(app: App):
        page = app.page
        app.cursor_in("action", 0)
        if hasattr(app, "hide_keyboard"):
            app.hide_keyboard()
        app.menu(*path)
        page.wait_for_timeout(700)
        root = page.locator(root_selector or OPEN_DIALOGS).last if root_selector else page.locator(OPEN_DIALOGS).last
        if not root.count() or not root.is_visible():
            raise AssertionError(f"{name} did not open (no {root_selector or 'dialog'} on screen)")
        if prepare:
            prepare(app, root)
        found = root.evaluate(SWEEP)
        app.shot(f"touch-{name}")
        # Close it the way a finger does: tap its own close control.
        closed_by = None
        own_close = kind if kind and kind != "panel" else None
        for label in (("its ×",) if own_close else ()) + ("Close", "Done", "Cancel", "×"):
            btn = page.locator(own_close) if label == "its ×" else root.get_by_role("button", name=label, exact=True)
            if not btn.count():
                btn = root.locator(f"button[title='{label}'], button[aria-label='{label}']")
            if not btn.count() and label == "×":
                btn = root.locator("button[class*=close]:visible")
            if btn.count():
                try:
                    btn.last.click(timeout=4000)
                    closed_by = label
                except Exception as err:
                    blocker = re.search(r"""<([a-z]+)[^>]*class="([^" ]+)""", str(err))
                    closed_by = f"BLOCKED: tapping {label} does not reach it" + (f" ({blocker.group(2)} is on top)" if blocker else "")
                break
        page.wait_for_timeout(400)
        still_open = root.count() and root.is_visible()
        if still_open:
            page.keyboard.press("Escape")
            page.wait_for_timeout(300)
            if root.count() and root.is_visible() and kind:
                app.menu(*path)
        problems = []
        if found["wide"]:
            problems.append(f"wider than the screen {found['wide']}")
        if found["covered"]:
            problems.append(f"covered controls: {found['covered'][:6]}")
        if found["offscreen"]:
            problems.append(f"controls that cannot be scrolled on screen: {found['offscreen'][:6]}")
        if closed_by is None:
            problems.append("no Close, Done or Cancel control")
        elif closed_by.startswith("BLOCKED") or still_open:
            problems.append(closed_by if closed_by.startswith("BLOCKED") else f"tapping {closed_by} left it open")
        assert not problems, "; ".join(problems)
        return f"{found['controls']} controls reachable; closes with {closed_by}"
    return check


def speech_beside_on_this_screen(app: App):
    """#481 at this screen size: the name and the speech must not print over each other."""
    from checks_editor import edit_copy_of_format, field, pick_format
    app.set_doc(sample_script())
    page = app.page

    def edit(editor):
        # The columns the desktop check uses: name on the left, speech from 4.25 in.
        def choose(element):
            editor.locator("label, li, div").filter(has_text=re.compile(rf"^{element}$")).last.click()
            page.wait_for_timeout(150)

        choose("Character")
        field(editor, "Left indent").fill("1.5")
        field(editor, "Right indent").fill("4")
        editor.locator("label", has_text="Speech starts beside the name").locator("input[type=checkbox]").check()
        for element in ("Dialogue", "Parenthetical"):
            choose(element)
            field(editor, "Left indent").fill("4.25")
            field(editor, "Right indent").fill("7.5")

    edit_copy_of_format(app, "Film Screenplay", edit)
    page.wait_for_timeout(600)
    measured = page.evaluate("""() => {
        const box = node => { const r = document.createRange(); r.selectNodeContents(node); return r.getBoundingClientRect(); };
        const out = [];
        document.querySelectorAll('.ProseMirror [data-type=character], .ProseMirror .character').forEach(name => {
          let speech = name.nextElementSibling;
          while (speech && !/dialogue/.test(speech.getAttribute('data-type') || speech.className)) speech = speech.nextElementSibling;
          if (!speech) return;
          const a = box(name), b = box(speech);
          const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          out.push({name: name.textContent, overlaps: overlapX > 1 && overlapY > 6, overlapY: Math.round(overlapY), nameBox: [Math.round(a.left), Math.round(a.right)], speechLeft: Math.round(b.left)});
        });
        return out;
    }""")
    app.shot("touch-speech-beside")
    pick_format(app, "Film Screenplay")
    clashing = [m for m in measured if m["overlaps"]]
    assert measured, "no character names found to measure"
    assert not clashing, f"{len(clashing)} of {len(measured)} names print on top of their speech, e.g. {clashing[0]}"
    return f"{len(measured)} speeches, none overlapping its name"


CHECKS = [(f"touch: {name}", surface_check(name, path, root, kind)) for name, path, root, kind in SURFACES]
CHECKS.append(("touch: dialogue beside the name does not overlap (#481)", speech_beside_on_this_screen))
