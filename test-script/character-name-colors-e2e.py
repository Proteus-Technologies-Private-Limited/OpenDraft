"""View → Highlights → Character Name Colors (issue #655), driven through the real web UI.

Against a build, with no server at all:
  OPENDRAFT_DIST=frontend/dist venv/bin/python test-script/character-name-colors-e2e.py
Or against a running Vite (OPENDRAFT_TEST_URL, default http://127.0.0.1:5173).
OPENDRAFT_BROWSER is chromium (default), webkit or firefox.
Screenshots land in test-script/output/character-name-colors/.
"""

import mimetypes
import os
import re
import sys
import traceback
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

DIST = os.environ.get("OPENDRAFT_DIST")
BASE = "http://opendraft.test" if DIST else os.environ.get("OPENDRAFT_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
BROWSER = os.environ.get("OPENDRAFT_BROWSER", "chromium")
OUT = Path(__file__).parent / "output" / "character-name-colors"
OUT.mkdir(parents=True, exist_ok=True)

ED = "document.querySelector('.ProseMirror').editor"
CUES = """() => [...document.querySelectorAll('.ProseMirror [data-type="character"]')].map((e) => ({
  name: e.textContent, color: getComputedStyle(e).color, on: e.classList.contains('character-name-color') }))"""
SPEECH = [("MAYA", "Did you hear that?"), ("JOE", "Hear what?"), ("MAYA (V.O.)", "He never hears anything."),
          ("JESS", "I heard it."), ("DREW", "Me too."), ("JOE (CONT'D)", "Then it is real.")]


def block(kind, text):
    return {"type": kind, "content": [{"type": "text", "text": text}]}


SCRIPT = [block("sceneHeading", "INT. BOATHOUSE - NIGHT"), block("action", "Rain on a tin roof.")]
for cue, line in SPEECH:
    SCRIPT += [block("character", cue), block("dialogue", line)]


def serve_build(route):
    path = urlparse(route.request.url).path
    if path.startswith("/api/"):
        return route.fulfill(status=404, json={"detail": "no backend"})
    root = Path(DIST).resolve()
    file = (root / path.lstrip("/")).resolve()
    if not file.is_relative_to(root) or not file.is_file():
        file = root / "index.html"
    route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")


def load(page):
    page.goto(BASE + "/")
    page.locator(".editor-main").wait_for(timeout=30000)
    blank = page.get_by_role("button", name="Blank Document", exact=False)
    if blank.count():
        blank.first.click()
    page.locator(".ProseMirror").wait_for()
    try:
        discard = page.get_by_role("button", name="Discard", exact=True)
        discard.wait_for(timeout=1500)
        discard.click()
    except Exception:
        pass


def fill(page, content):
    page.evaluate(f"(content) => {ED}.commands.setContent({{ type: 'doc', content }}, true)", content)


def rgb(color):
    return [int(float(n)) for n in re.findall(r"[\d.]+", color)[:3]]


def contrast(a, b):
    def lum(color):
        c = [v / 255 for v in rgb(color)]
        c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def menu(page, *path):
    page.locator("[role=menubar]").get_by_role("menuitem", name=path[0], exact=True).click()
    for i, label in enumerate(path[1:], 1):
        rows = page.locator("[role=menu]:visible")
        row = rows.get_by_role("menuitem", name=label, exact=True).or_(
            rows.get_by_role("menuitemcheckbox", name=label, exact=True)).or_(
            rows.get_by_role("menuitemradio", name=label, exact=True)).first
        if i == len(path) - 1:
            return row
        row.click()


def toggle(page):
    menu(page, "View", "Highlights", "Character Name Colors").click()
    page.keyboard.press("Escape")


def main():
    results, errors = [], []
    with sync_playwright() as p:
        browser = getattr(p, BROWSER).launch(
            executable_path=os.environ.get("OPENDRAFT_CHROMIUM") if BROWSER == "chromium" else None)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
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
        cues = lambda: page.evaluate(CUES)
        json_of = lambda: page.evaluate(f"() => JSON.stringify({ED}.getJSON())")
        paper = lambda: page.evaluate("() => getComputedStyle(document.querySelector('.page')).backgroundColor")
        shot = lambda name: page.screenshot(path=str(OUT / f"{BROWSER}-{name}.png"))

        def check(name, fn):
            try:
                fn()
                results.append(True)
                print(f"PASS  [{BROWSER}] {name}")
            except Exception as e:
                results.append(False)
                print(f"FAIL  [{BROWSER}] {name}\n      {e}")
                traceback.print_exc(limit=2)
                shot(f"fail-{len(results)}")
                page.keyboard.press("Escape")

        def readable(where):
            for c in cues():
                ratio = contrast(c["color"], paper())
                assert c["on"] and ratio >= 4.4, (where, c, ratio)  # 4.5 less rounding
            assert len({c["color"] for c in cues()}) == 4, cues()

        def off_by_default_then_on_and_off():
            fill(page, SCRIPT)
            before = json_of()
            ink = {c["color"] for c in cues()}
            assert len(ink) == 1 and not any(c["on"] for c in cues()), cues()
            toggle(page)
            readable("light")
            got = {c["name"]: c["color"] for c in cues()}
            assert got["MAYA"] == got["MAYA (V.O.)"] and got["JOE"] == got["JOE (CONT'D)"], got
            shot("on")
            assert json_of() == before, "the script changed"
            toggle(page)
            assert {c["color"] for c in cues()} == ink, cues()
            toggle(page)

        def not_undoable():
            before = json_of()
            page.locator(".ProseMirror").click()
            depth = page.evaluate(f"() => {ED}.can().undo()")
            toggle(page)
            toggle(page)
            assert page.evaluate(f"() => {ED}.can().undo()") == depth
            assert json_of() == before

        def dark_pages_and_themes():
            for theme in ("Dark Pages", "Midnight", "Nord", "Light"):
                menu(page, "View", "Theme", theme).click()
                page.keyboard.press("Escape")
                readable(theme)
                shot(theme.lower().replace(" ", "-"))

        def print_is_plain():
            page.emulate_media(media="print")
            try:
                colors = {c["color"] for c in cues()}
                assert len(colors) == 1 and rgb(colors.pop()) == [0, 0, 0], cues()
            finally:
                page.emulate_media(media="screen")

        def typing_a_new_name():
            fill(page, SCRIPT)
            page.evaluate(f"() => {ED}.chain().insertContentAt(0, {{type:'character'}}).focus(1).run()")
            before = {c["name"]: c["color"] for c in cues() if c["name"]}
            for ch in "PRIYA":
                page.keyboard.type(ch)
                now = {c["name"]: c["color"] for c in cues()}
                assert all(now[n] == color for n, color in before.items()), (ch, now)
                assert not cues()[0]["on"], cues()[0]
            page.evaluate(f"() => {ED}.commands.focus('end')")
            first = cues()[0]
            assert first["on"] and first["color"] not in before.values(), first

        def chosen_on_the_profile():
            fill(page, SCRIPT)
            menu(page, "View", "Panels", "Character Profiles").click()
            page.keyboard.press("Escape")
            auto = {c["name"]: c["color"] for c in cues()}
            page.locator('[data-char-name="JOE"]').click()
            swatch = page.locator(".sp-swatches .synopsis-color-swatch").first
            swatch.click()
            assert {c["name"]: c["color"] for c in cues()} == auto, "a colour alone is not a choice"
            page.locator(".char-profile-highlight-btn").click()
            want = swatch.evaluate("e => getComputedStyle(e).backgroundColor")
            now = {c["name"]: c["color"] for c in cues()}
            shot("profile")
            assert now["JOE"] == now["JOE (CONT'D)"] != auto["JOE"], (now, auto, want)
            assert now["MAYA"] == auto["MAYA"], (now, auto)
            page.locator(".char-profile-highlight-btn").click()
            assert {c["name"]: c["color"] for c in cues()} == auto

        def remembered():
            load(page)
            fill(page, SCRIPT)
            readable("after a reload")
            row = menu(page, "View", "Highlights", "Character Name Colors")
            expect(row).to_have_attribute("aria-checked", "true")
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")

        def long_script_typing():
            fill(page, SCRIPT * 220)  # 3,080 blocks, 1,320 cues
            page.wait_for_timeout(1500)
            # Applying a key to the editor's state, 20 at a time: browsers round a single timing.
            measure = f"""() => {{ const v = {ED}.view; const one = () => {{ const a = performance.now();
                for (let i = 0; i < 20; i++) v.state.apply(v.state.tr.insertText('x', 60)); return (performance.now() - a) / 20; }};
              return [one(), one(), one(), one(), one()].sort((a, b) => a - b)[2]; }}"""
            on = page.evaluate(measure)
            toggle(page)
            off = page.evaluate(measure)
            toggle(page)
            print(f"      one key, 1,320 cues: {off:.2f} ms off, {on:.2f} ms on")
            assert on - off < 2.5, (off, on)

        check("off by default; on and off from the menu, script untouched", off_by_default_then_on_and_off)
        check("not an undo step", not_undoable)
        check("readable on dark pages and themes", dark_pages_and_themes)
        check("print stays black", print_is_plain)
        check("a new name waits for the caret to leave", typing_a_new_name)
        check("the profile's colour, once Highlight is on", chosen_on_the_profile)
        check("remembered after a reload", remembered)
        check("typing in a long script", long_script_typing)
        browser.close()
    if errors:
        print(f"[{BROWSER}] page errors:", *errors[:5], sep="\n  ")
    print(f"[{BROWSER}] {sum(results)}/{len(results)} passed")
    return 0 if all(results) and not errors else 1


if __name__ == "__main__":
    sys.exit(main())
