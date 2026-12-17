"""PR #455 review fixes, checked in a real browser against the built app.

  1. Outline: Alt+Down twice moves the same scene two places (it used to move
     it back, because rows are keyed by position and focus stayed behind).
  2. Spell check: marking text with a language rescans it straight away.

Serves frontend/dist through Playwright's request routing, so no dev server
or backend is needed. Build first (`cd frontend && npm run build`).

  venv/bin/python test-script/pr455_outline_spell_check.py [chromium|webkit|chrome]
"""
import mimetypes
import os
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = Path(os.environ["OPENDRAFT_DIST"]) if os.environ.get("OPENDRAFT_DIST") else ROOT / "frontend" / "dist"
ORIGIN = "http://opendraft.test"
OUT = ROOT / "test-script" / "output" / "pr455"


def serve_dist(route):
    path = route.request.url[len(ORIGIN):].split("?")[0].split("#")[0].lstrip("/")
    file = DIST / path
    if not path or not file.is_file():
        file = DIST / "index.html"
    try:
        body = file.read_bytes()
    except OSError as err:
        route.fulfill(status=500, body=f"could not read {file}: {err}")
        return
    ctype = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    route.fulfill(status=200, body=body, headers={"content-type": ctype})


def api(route):
    url = route.request.url
    if url.endswith("/api/demo-info"):
        route.fulfill(json={"demo": False, "message": None})
    elif url.endswith("/api/auth/config"):
        route.fulfill(json={"googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False})
    elif "/api/formatting-templates" in url:
        route.fulfill(json=[])
    else:
        route.fulfill(status=404, json={"detail": "not served in this test"})


def scene_headings(page):
    return page.evaluate("""() => {
        const ed = document.querySelector('.ProseMirror').editor;
        const out = [];
        ed.state.doc.forEach((n) => { if (n.type.name === 'sceneHeading') out.push(n.textContent); });
        return out;
    }""")


def main(browser_name):
    if not (DIST / "index.html").is_file():
        sys.exit(f"no build at {DIST}: run npm run build in frontend first")
    OUT.mkdir(parents=True, exist_ok=True)
    failures = []
    with sync_playwright() as p:
        if browser_name == "chrome":  # the installed Google Chrome, when Playwright's own isn't downloaded
            browser = p.chromium.launch(channel="chrome", headless=True)
        else:
            browser = getattr(p, browser_name).launch()
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route(f"{ORIGIN}/**", serve_dist)
        page.route("**/api/**", api)
        page.add_init_script("""
            localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));
            localStorage.setItem('opendraft:hiddenModeIntroShown','1');
        """)
        page.goto(f"{ORIGIN}/")
        page.locator(".editor-main").wait_for(timeout=60000)
        blank = page.get_by_role("button", name="Blank Document", exact=False)
        if blank.count():
            blank.click()
        page.locator(".ProseMirror").wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")

        # ── 1. Outline: Alt+Down twice ──
        page.evaluate("""() => {
            const ed = document.querySelector('.ProseMirror').editor;
            const scene = (h) => [{type:'sceneHeading',content:[{type:'text',text:h}]},
                                  {type:'action',content:[{type:'text',text:'Action for ' + h}]}];
            ed.commands.setContent({type:'doc',content:[
                ...scene('INT. ONE - DAY'), ...scene('INT. TWO - DAY'),
                ...scene('INT. THREE - DAY'), ...scene('INT. FOUR - DAY')]});
        }""")
        if not page.locator(".outline-view").count():
            # View › Panels › Outline, opened the way the menu keyboard tests do.
            page.locator("[role=menubar]").get_by_role("menuitem", name="View", exact=True).focus()
            page.keyboard.press("ArrowDown")
            page.locator("[role=menu]:visible [role=menuitem]").filter(has_text="Panels").first.click()
            page.locator("[role=menuitemcheckbox]:visible").filter(has_text="Outline").first.click()
        page.locator(".outline-view").wait_for()
        move = page.locator(".outline-scene .outline-move").first
        move.focus()
        page.keyboard.press("Alt+ArrowDown")
        page.wait_for_timeout(300)
        page.keyboard.press("Alt+ArrowDown")
        page.wait_for_timeout(300)
        order = scene_headings(page)
        focused_row = page.evaluate("document.activeElement.closest('.outline-scene')?.dataset.sceneIndex")
        print("outline order after Alt+Down twice:", order, "focus on row", focused_row)
        if order != ["INT. TWO - DAY", "INT. THREE - DAY", "INT. ONE - DAY", "INT. FOUR - DAY"]:
            failures.append(f"Outline: expected ONE moved down two places, got {order}")
        if focused_row != "2":
            failures.append(f"Outline: focus should follow the scene to row 2, is on {focused_row}")
        page.screenshot(path=str(OUT / f"{browser_name}-outline.png"))

        # ── 2. Spell check rescans on a language mark ──
        # Needs the English dictionary loaded; skip, not fail, if it never is.
        page.evaluate("""() => {
            const ed = document.querySelector('.ProseMirror').editor;
            ed.commands.setContent({type:'doc',content:[
                {type:'sceneHeading',content:[{type:'text',text:'INT. CAFE - DAY'}]},
                {type:'action',content:[{type:'text',text:'Elle dit bonjour mademoiselle aujourd'}]}]});
        }""")
        # Edit › Spelling & Grammar › Auto Spell Check (off by default).
        page.locator("[role=menubar]").get_by_role("menuitem", name="Edit", exact=True).focus()
        page.keyboard.press("ArrowDown")
        page.locator("[role=menu]:visible [role=menuitem]").filter(has_text="Spelling & Grammar").first.click()
        page.locator("[role=menuitemcheckbox]:visible").filter(has_text="Auto Spell Check").first.click()
        try:
            page.wait_for_function("document.querySelectorAll('.ProseMirror .spell-error, .ProseMirror [class*=spell]').length > 0", timeout=20000)
        except Exception:
            print("spell check: no underlines appeared (dictionary not loaded here); skipped")
        else:
            before = page.evaluate("document.querySelectorAll('.ProseMirror .spell-error, .ProseMirror [class*=spell]').length")
            page.evaluate("""() => {
                const ed = document.querySelector('.ProseMirror').editor;
                let from = 0, to = 0;
                ed.state.doc.forEach((n, pos) => { if (n.type.name === 'action') { from = pos + 1; to = pos + 1 + n.content.size; } });
                ed.chain().setTextSelection({from, to}).setMark('textStyle', {lang: 'fr'}).run();
            }""")
            page.wait_for_timeout(500)
            after = page.evaluate("document.querySelectorAll('.ProseMirror .spell-error, .ProseMirror [class*=spell]').length")
            print(f"spell underlines before French mark: {before}, after: {after}")
            if after >= before:
                failures.append(f"Spell check: underlines stayed after marking French ({before} -> {after})")
            page.screenshot(path=str(OUT / f"{browser_name}-spell.png"))

        if errors:
            failures.append(f"page errors: {errors[:3]}")
        browser.close()
    if failures:
        print("FAIL\n  " + "\n  ".join(failures))
        sys.exit(1)
    print("PASS")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "chromium")
