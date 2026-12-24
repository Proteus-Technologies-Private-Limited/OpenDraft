"""The Highlight button as an on/off toggle, driven through the real web UI.

Against a running Vite (OPENDRAFT_TEST_URL, default http://127.0.0.1:5173):
  venv/bin/python test-script/highlight-toggle-e2e.py
Or against a build, with no server at all:
  OPENDRAFT_DIST=<dist folder> venv/bin/python test-script/highlight-toggle-e2e.py
OPENDRAFT_CHROMIUM picks the Chromium executable.
Screenshots land in test-script/output/highlight-toggle/.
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
ROOT = Path(__file__).resolve().parents[1]
OUT = Path(__file__).parent / "output" / "highlight-toggle"
OUT.mkdir(parents=True, exist_ok=True)
results = []

ED = "document.querySelector('.ProseMirror').editor"
RESET = f"""() => {ED}.commands.setContent({{ type: 'doc', content: [
  {{ type: 'action', content: [{{ type: 'text', text: 'Rain falls.' }}] }} ] }}, true)"""
SELECT = f"([from, to]) => {{ {ED}.chain().focus().setTextSelection({{ from, to }}).run(); }}"
PIECES = f"""() => {{ const out = []; {ED}.state.doc.descendants((n) => {{ if (n.isText) out.push(
  n.text + ':' + (n.marks.find((m) => m.type.name === 'highlight')?.attrs.color ?? '-')); }}); return out; }}"""
OFF = ["Rain falls.:-"]
YELLOW = ["Rain:#ffff00", " falls.:-"]


def serve_build(route):
    path = urlparse(route.request.url).path
    if path.startswith("/api/"):
        return route.fulfill(status=404, json={"detail": "no backend"})
    root = Path(DIST).resolve()
    file = (root / path.lstrip("/")).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        file = root / "index.html"
    route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")


def open_app(browser, errors, **context):
    ctx = browser.new_context(**context)
    ctx.set_default_timeout(8000)
    ctx.add_init_script("if (!localStorage.getItem('opendraft:viewState')) localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));"
                        "localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    if DIST:
        page.route("**/*", serve_build)
    page.route("**/api/demo-info", lambda r: r.fulfill(json={"demo": False, "message": None}))
    page.route("**/api/formatting-templates/", lambda r: r.fulfill(json=[]))
    page.route("**/api/auth/config", lambda r: r.fulfill(json={
        "googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False}))
    load(page)
    return page


def load(page):
    page.goto(BASE + "/")
    page.locator(".editor-main").wait_for(timeout=30000)
    blank = page.get_by_role("button", name="Blank Document", exact=False)
    if blank.count():
        blank.first.click()
    page.locator(".ProseMirror").wait_for()
    discard = page.get_by_role("button", name="Discard", exact=True)
    try:
        discard.wait_for(timeout=1500)
        discard.click()
    except Exception:
        pass


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("OPENDRAFT_CHROMIUM"))
        errors = []
        page = open_app(browser, errors, viewport={"width": 1440, "height": 900})
        button = page.locator(".toolbar-highlight").get_by_role("button", name="Highlight", exact=True)
        arrow = page.locator(".toolbar-highlight").get_by_role("button", name="Highlight Color", exact=True)
        picker = page.get_by_role("dialog", name="Highlight Color")
        pieces = lambda: page.evaluate(PIECES)

        def start(a=1, b=5):
            page.evaluate(RESET)
            page.evaluate(SELECT, [a, b])

        def same(want):
            got = pieces()
            assert got == want, got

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

        def on_and_off():
            start()
            expect(button).to_have_attribute("aria-pressed", "false")
            assert arrow.bounding_box()["width"] >= 24, "the arrow is too small to click"
            button.click()
            same(YELLOW)
            expect(button).to_have_attribute("aria-pressed", "true")
            # Lit for the eye too, not only for screen readers. The pointer is moved
            # off first, or its hover colour would count.
            page.mouse.move(700, 600)
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / "on.png"), clip={"x": 460, "y": 0, "width": 520, "height": 240})
            lit = button.evaluate("b => getComputedStyle(b).backgroundColor")
            assert lit not in ("rgba(0, 0, 0, 0)", "transparent"), lit
            button.click()
            same(OFF)
            expect(button).to_have_attribute("aria-pressed", "false")

        def cursor_inside():
            start()
            button.click()
            page.evaluate(SELECT, [3, 3])
            expect(button).to_have_attribute("aria-pressed", "true")
            button.click()
            same(OFF)

        def typing():
            start(12, 12)
            button.click()
            page.wait_for_timeout(100)
            page.keyboard.type(" Hard")
            button.click()
            page.wait_for_timeout(100)
            page.keyboard.type(" now")
            same(["Rain falls.:-", " Hard:#ffff00", " now:-"])

        def shortcut():
            start()
            page.keyboard.press("ControlOrMeta+Shift+h")
            same(YELLOW)
            page.keyboard.press("ControlOrMeta+Shift+h")
            same(OFF)

        def format_menu():
            for want in (YELLOW, OFF):
                if want is YELLOW:
                    start()
                page.locator(".menu-bar").get_by_text("Format", exact=True).first.click()
                page.get_by_role("menuitem", name="Style", exact=False).first.click()
                item = page.get_by_role("menuitem", name="Highlight", exact=False).first
                item.wait_for()
                if want is YELLOW:
                    page.screenshot(path=str(OUT / "menu.png"))
                item.click()
                same(want)

        def colours():
            start()
            arrow.click()
            page.screenshot(path=str(OUT / "colours.png"))
            picker.get_by_title("#33cc33").click()
            same(["Rain:#33cc33", " falls.:-"])
            expect(picker).to_have_count(0)
            button.click()
            same(OFF)
            button.click()
            same(["Rain:#33cc33", " falls.:-"])
            arrow.click()
            picker.get_by_role("button", name="No highlight").click()
            same(OFF)

        def accessible():
            """The rules the accessibility job applies, on the editor and with the colours open."""
            # Page zoom is locked on purpose, so that rule is off, as in accessibility/regressions.py.
            start()
            page.add_script_tag(path=str(ROOT / "frontend/node_modules/axe-core/axe.min.js"))
            for opened in (False, True):
                if opened:
                    arrow.click()
                    expect(picker).to_be_visible()
                found = page.evaluate("""async () => (await axe.run(document, {runOnly: {type: 'tag',
                    values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']},
                    rules: {'meta-viewport': {enabled: false}}}))
                    .violations.map((v) => [v.id, v.nodes.map((n) => n.target.join(' ')).slice(0, 5)])""")
                assert not found, f"colours open: {opened}: {found}"
            page.keyboard.press("Escape")
            expect(picker).to_have_count(0)

        def remembered():
            page.reload()
            load(page)
            start()
            button.click()
            same(["Rain:#33cc33", " falls.:-"])

        check("click highlights, click again removes, button lights up", on_and_off)
        check("cursor inside a highlight: removes it", cursor_inside)
        check("typing: on, off, and the words stay highlighted", typing)
        check("keyboard shortcut toggles", shortcut)
        check("Format > Style > Highlight toggles", format_menu)
        check("arrow: pick a colour, reuse it, No highlight", colours)
        check("meets the accessibility rules, colours open or closed", accessible)
        check("the colour is remembered after a reload", remembered)

        phone = open_app(browser, errors, viewport={"width": 390, "height": 780}, has_touch=True, is_mobile=True,
                         user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36")

        def on_a_phone():
            phone.evaluate(RESET)
            phone.evaluate(SELECT, [1, 5])
            # Whatever does not fit is behind the "…" button.
            shown = phone.locator(".toolbar-highlight:visible")
            if not shown.count():
                phone.locator(".toolbar-overflow-btn").first.tap()
            shown.first.wait_for()
            phone.screenshot(path=str(OUT / "phone.png"))
            more = shown.first.locator(".toolbar-btn-more").bounding_box()
            assert more["width"] >= 28 and more["height"] >= 28, more
            shown.first.get_by_role("button", name="Highlight", exact=True).tap()
            assert phone.evaluate(PIECES) == YELLOW, phone.evaluate(PIECES)
            shown.first.get_by_role("button", name="Highlight", exact=True).tap()
            assert phone.evaluate(PIECES) == OFF, phone.evaluate(PIECES)

        check("works by touch on a phone-sized screen", on_a_phone)
        phone.screenshot(path=str(OUT / "phone-end.png"))
        check("no page errors", lambda: (_ for _ in ()).throw(AssertionError(errors)) if errors else None)
        browser.close()
    print(f"{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


main()
