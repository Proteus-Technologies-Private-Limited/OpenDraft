"""Open the story panels on the sample script and print their text and controls."""
import sys
from harness import launch, sample_script

PANELS = sys.argv[1:] or ["Outline", "Notes Panel", "Character Profiles", "Index Cards", "Beat Board"]
p, browser, app = launch(label="explore")
try:
    app.open()
    app.set_doc(sample_script())
    for name in PANELS:
        before = set(app.page.evaluate("() => [...document.querySelectorAll('body *')].map(e => e.className).filter(c => typeof c === 'string' && c)"))
        app.menu("View", "Panels", name)
        app.page.wait_for_timeout(900)
        app.shot("panel-" + name.replace(" ", "-"))
        info = app.page.evaluate("""(before) => {
            const seen = new Set(before); const fresh = [];
            document.querySelectorAll('body *').forEach(e => { const c = e.className; if (typeof c === 'string' && c && !seen.has(c)) { seen.add(c); fresh.push(c); } });
            const labels = [...document.querySelectorAll('button[aria-label], input[aria-label], [role=combobox][aria-label]')].filter(e => e.offsetParent).map(e => e.getAttribute('aria-label'));
            return {fresh: fresh.slice(0, 45), labels: [...new Set(labels)].slice(0, 60)};
        }""", list(before))
        print(f"== {name}\n  new classes: {info['fresh']}\n  labelled controls: {info['labels']}")
        app.menu("View", "Panels", name)
        app.page.wait_for_timeout(300)
    print("errors:", app.errors[:3])
finally:
    browser.close(); p.stop()
