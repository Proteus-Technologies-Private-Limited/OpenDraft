"""Save the sample into a project on the test backend, then print what the
Asset Manager, the Research pane and the Beat Board offer."""
import time
from harness import launch, sample_script, OUT

p, browser, app = launch(label="explore")
page = app.page
try:
    app.open()
    app.set_doc(sample_script())
    app.menu("File", "Save Script As…")
    box = page.locator(".dialog-box:visible").last
    box.locator("input").last.fill(f"QA Lantern {int(time.time()) % 100000}")
    box.get_by_role("button", name="Save to Cloud", exact=True).click()
    page.wait_for_timeout(2500)
    print("after save: url", page.url, "| toasts", app.toasts(), "| status:", page.locator(".status-bar, [class*=status-bar]").first.inner_text()[:160].replace("\n", " | "))
    app.shot("project-saved")
    app.menu("Tools", "Asset Manager")
    page.wait_for_timeout(1200)
    app.shot("asset-manager")
    dlg = page.locator(".dialog-box:visible, [role=dialog]:visible, [class*=asset-manager]:visible").last
    print("asset manager:", dlg.inner_text()[:700].replace("\n", " | "))
    print("classes:", page.evaluate("() => [...new Set([...document.querySelectorAll('[class*=asset]')].map(e => e.className))].slice(0, 30)"))
    print("file inputs:", page.locator("input[type=file]").count())
    app.close_dialogs()
    app.menu("View", "Panels", "Split Screen", "Second Pane", "Research")
    page.wait_for_timeout(1000)
    app.shot("research-empty")
    print("research classes:", page.evaluate("() => [...new Set([...document.querySelectorAll('[class*=research]')].map(e => e.className))].slice(0, 20)"))
    pane = page.locator("[class*=research]").first
    print("research pane:", pane.inner_text()[:400].replace("\n", " | ") if pane.count() else "none")
    print("errors:", app.errors[:3])
finally:
    browser.close(); p.stop()
