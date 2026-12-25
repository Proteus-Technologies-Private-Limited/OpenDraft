"""Story Timeline in a window of its own, in the browser, with real clicks.

  venv/bin/python test-script/qa-post-2.20/popout.py --dist <dist> --chromium <path>
"""
import argparse
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ARGV, sys.argv = sys.argv[1:], sys.argv[:1]
HERE = Path(__file__).resolve().parent
WEB = {"__file__": str(HERE / "web.py"), "__name__": "web"}
exec(compile((HERE / "web.py").read_text().rsplit("\nmain()", 1)[0], "web.py", "exec"), WEB)

a = argparse.ArgumentParser()
a.add_argument("--dist", required=True)
a.add_argument("--chromium")
a = a.parse_args(ARGV)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=a.chromium)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    ctx.add_init_script("localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
    ctx.set_default_timeout(12000)
    ctx.route("http://opendraft.test/**", WEB["serve"](a.dist))
    page = ctx.new_page()
    page.goto("http://opendraft.test/")
    page.locator(".editor-main").wait_for()
    if page.get_by_role("button", name="Blank Document").count():
        page.get_by_role("button", name="Blank Document").first.click()
    page.locator(".ProseMirror").wait_for()
    page.add_script_tag(content=WEB["LIB"])
    page.evaluate("QA.fill().then(() => QA.choose('View', 'Panels', 'Story Timeline'))")
    with ctx.expect_page() as opened:
        page.locator(".story-timeline-popout").click()
    win = opened.value
    win.locator(".story-timeline-window").wait_for()
    assert page.locator(".story-timeline").count() == 0, "still drawn in the main window"
    print("PASS | opens in its own window |", win.title())
    heads = lambda: win.locator(".story-timeline-window").inner_text()
    page.evaluate("QA.editor().chain().focus('end').insertContent([{type:'sceneHeading',content:[{type:'text',text:'INT. LIGHTHOUSE - DAWN'}]}]).run()")
    win.wait_for_function("() => /5 scenes/.test(document.body.innerText)")
    print("PASS | follows edits made in the main window |", heads().split("\n")[1:2])
    win.get_by_role("button", name="Cause and effect").first.click()
    win.locator(".story-timeline-cause-cell").first.wait_for()
    print("PASS | works by clicking inside it |", win.locator(".story-timeline-cause-cell").count(), "cause cells")
    win.screenshot(path=str(WEB["OUT"] / "popout.png"))
    win.close(run_before_unload=True)
    page.wait_for_timeout(1200)
    print("PASS" if page.locator(".story-timeline").count() == 0 else "FAIL", "| closing the window closes the timeline |")
    browser.close()
