"""Format > Remove Formatting...: choosing which styles come off, driven through
the real web UI with Playwright.

Against a running Vite (OPENDRAFT_TEST_URL, default http://127.0.0.1:5173):
  venv/bin/python test-script/remove-formatting-e2e.py
Or against a build, with no server at all:
  OPENDRAFT_DIST=<dist folder> venv/bin/python test-script/remove-formatting-e2e.py
OPENDRAFT_CHROMIUM picks the Chromium executable.
Screenshots land in test-script/output/remove-formatting/.
"""

import mimetypes
import os
import sys
import traceback
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

DIST = os.environ.get("OPENDRAFT_DIST")
BASE = "http://opendraft.test" if DIST else os.environ.get("OPENDRAFT_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
OUT = Path(__file__).parent / "output" / "remove-formatting"
OUT.mkdir(parents=True, exist_ok=True)
results = []

# Line 1 is styled in every way; line 2 has only a highlight; line 3 is plain.
SETUP = """() => {
  const ed = document.querySelector('.ProseMirror').editor;
  const yellow = { type: 'highlight', attrs: { color: '#ffff00' } };
  ed.commands.setContent({ type: 'doc', content: [
    { type: 'action', content: [{ type: 'text', text: 'Styled words here.', marks: [
      { type: 'bold' }, { type: 'italic' }, { type: 'underline' }, yellow,
      { type: 'textStyle', attrs: { color: '#ff0000', fontFamily: 'Arial', fontSize: '18pt' } }] }] },
    { type: 'action', content: [{ type: 'text', text: 'Only highlighted.', marks: [yellow] }] },
    { type: 'action', content: [{ type: 'text', text: 'Plain line.' }] },
  ] }, true);
}"""
# The styles on one line, as sorted names.
STYLES = """(line) => {
  const ed = document.querySelector('.ProseMirror').editor;
  const out = new Set();
  ed.state.doc.child(line).descendants((n) => n.marks.forEach((m) => {
    if (m.type.name !== 'textStyle') out.add(m.type.name);
    else for (const a of ['color', 'fontFamily', 'fontSize']) if (m.attrs[a]) out.add(a);
  }));
  return [...out].sort();
}"""
SELECT = """([line, whole]) => {
  const ed = document.querySelector('.ProseMirror').editor;
  let pos = 1;
  for (let i = 0; i < line; i++) pos += ed.state.doc.child(i).nodeSize;
  ed.chain().focus().setTextSelection(whole ? { from: pos, to: pos + ed.state.doc.child(line).content.size } : pos + 2).run();
}"""
ALL = ["bold", "color", "fontFamily", "fontSize", "highlight", "italic", "underline"]


def serve_build(route):
    path = urlparse(route.request.url).path
    if path.startswith("/api/"):
        return route.fulfill(status=404, json={"detail": "no backend"})
    root = Path(DIST).resolve()
    file = (root / path.lstrip("/")).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        file = root / "index.html"
    route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("OPENDRAFT_CHROMIUM"))
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000})
        ctx.set_default_timeout(8000)
        ctx.add_init_script("localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));"
                            "localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        if DIST:
            page.route("**/*", serve_build)
        page.route("**/api/demo-info", lambda r: r.fulfill(json={"demo": False, "message": None}))
        page.route("**/api/formatting-templates/", lambda r: r.fulfill(json=[]))
        page.route("**/api/auth/config", lambda r: r.fulfill(json={
            "googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False}))
        page.goto(BASE + "/")
        page.locator(".editor-main").wait_for(timeout=30000)
        blank = page.get_by_role("button", name="Blank Document", exact=False)
        if blank.count():
            blank.first.click()
        page.locator(".ProseMirror").wait_for()

        dialog = page.get_by_role("dialog", name="Remove Formatting")
        box = lambda name: dialog.get_by_role("checkbox", name=name, exact=True)
        remove = dialog.get_by_role("button", name="Remove", exact=True)
        styles = lambda line: page.evaluate(STYLES, line)

        def start(line, whole=True):
            page.evaluate(SETUP)
            page.evaluate(SELECT, [line, whole])

        def open_from_menu():
            page.locator(".menu-bar").get_by_text("Format", exact=True).first.click()
            page.get_by_role("menuitem", name="Remove Formatting…").click()

        def check(name, fn):
            try:
                fn()
                results.append(True)
                print(f"PASS  {name}")
            except Exception as e:
                results.append(False)
                print(f"FAIL  {name}\n      {e}")
                traceback.print_exc(limit=2)
                page.screenshot(path=str(OUT / f"fail-{len(results)}.png"))
                page.keyboard.press("Escape")

        def one_style():
            start(0)
            open_from_menu()
            expect(remove).to_be_disabled()
            expect(box("Subscript")).to_be_disabled()
            box("Highlight").check()
            page.screenshot(path=str(OUT / "dialog.png"))
            remove.click()
            expect(dialog).to_have_count(0)
            assert styles(0) == [s for s in ALL if s != "highlight"], styles(0)
            assert styles(1) == ["highlight"], "another line changed"

        def several_then_undo():
            start(0)
            open_from_menu()
            for name in ("Font", "Font Size", "Bold"):
                box(name).check()
            assert box("All formatting").evaluate("b => b.indeterminate")
            remove.click()
            assert styles(0) == ["color", "highlight", "italic", "underline"], styles(0)
            page.evaluate("document.querySelector('.ProseMirror').editor.commands.undo()")
            assert styles(0) == ALL, f"one undo gave {styles(0)}"

        def everything():
            start(0)
            open_from_menu()
            box("All formatting").check()
            expect(box("Italic")).to_be_checked()
            remove.click()
            assert styles(0) == [], styles(0)

        def only_style_is_ticked():
            start(1, whole=False)
            open_from_menu()
            expect(box("Highlight")).to_be_checked()
            page.screenshot(path=str(OUT / "one-style.png"))
            page.keyboard.press("Enter")
            expect(dialog).to_have_count(0)
            assert styles(1) == [], styles(1)

        def cancel_changes_nothing():
            start(0)
            open_from_menu()
            box("All formatting").check()
            dialog.get_by_role("button", name="Cancel").click()
            assert styles(0) == ALL, styles(0)

        def plain_text_says_so():
            start(2)
            open_from_menu()
            # The other copies are for screen readers.
            expect(page.locator("*:not(.a11y-only) > span", has_text="No formatting to remove here").first).to_be_visible()
            expect(dialog).to_have_count(0)

        def right_click():
            start(0)
            page.get_by_text("Styled words here.").click(button="right")
            page.locator(".ctx-item", has_text="Style").first.hover()
            item = page.locator(".ctx-submenu .ctx-item", has_text="Remove Formatting…")
            item.wait_for()
            page.screenshot(path=str(OUT / "right-click.png"))
            item.click()
            box("Text Color").check()
            remove.click()
            assert styles(0) == [s for s in ALL if s != "color"], styles(0)

        def while_suggesting():
            start(0)
            page.locator(".menu-bar").get_by_text("Tools", exact=True).first.click()
            page.get_by_role("menuitemcheckbox", name="Suggest Changes").or_(
                page.get_by_role("menuitem", name="Suggest Changes")).first.click()
            page.evaluate(SELECT, [0, True])
            open_from_menu()
            expect(box("Highlight")).to_be_disabled()
            expect(box("Bold")).to_be_enabled()
            page.screenshot(path=str(OUT / "suggesting.png"))
            box("All formatting").check()
            remove.click()
            left = styles(0)
            assert "highlight" in left and "color" in left and "bold" not in left, left

        def phone_width():
            start(0)
            open_from_menu()
            page.set_viewport_size({"width": 390, "height": 780})
            page.screenshot(path=str(OUT / "phone.png"))
            r = dialog.bounding_box()
            assert r["x"] >= 0 and r["x"] + r["width"] <= 390, r
            page.keyboard.press("Escape")
            expect(dialog).to_have_count(0)
            page.set_viewport_size({"width": 1440, "height": 1000})

        check("takes off only the highlight", one_style)
        check("takes off font, size and bold together, as one undo", several_then_undo)
        check("takes off all formatting", everything)
        check("one style present: ticked already, Enter removes it", only_style_is_ticked)
        check("Cancel changes nothing", cancel_changes_nothing)
        check("plain text: says there is nothing to remove", plain_text_says_so)
        check("opens from the right-click Style menu", right_click)
        check("fits a phone width, Escape closes", phone_width)
        check("while suggesting, only what can be suggested", while_suggesting)
        check("no page errors", lambda: (_ for _ in ()).throw(AssertionError(errors)) if errors else None)
        browser.close()
    print(f"{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


main()
