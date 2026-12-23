"""Open one menu path in the built app and print what appears.

    venv/bin/python test-script/whats_new_2_20/explore.py "Tools>Teleprompter" ["Format>Draft Style"] ...

Prints the dialog text and the class names of what opened, and saves a
screenshot for each path. `list:View` prints a menu's items instead.
"""
import sys

from harness import launch, sample_script


def main(paths):
    p, browser, app = launch(label="explore")
    try:
        app.open()
        app.set_doc(sample_script())
        for raw in paths:
            if raw.startswith("list:"):
                print(raw, "→", app.menu_items(*raw[5:].split(">")))
                continue
            path = raw.split(">")
            try:
                app.menu(*path)
            except AssertionError as err:
                print("!!", err)
                continue
            app.page.wait_for_timeout(700)
            name = "-".join(path).replace(" ", "_").replace("…", "")
            app.shot(name)
            text = app.dialog_text()
            classes = app.page.evaluate("""() => [...document.querySelectorAll('[role=dialog], .dialog-box, .dialog-overlay')]
                .filter(e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map(e => e.className).slice(0, 6)""")
            print(f"== {raw}\n   classes: {classes}\n   text: {text[:900]!r}\n   toasts: {app.toasts()}")
            app.close_menus()
            app.close_dialogs()
        if app.errors:
            print("page errors:", app.errors[:5])
    finally:
        browser.close()
        p.stop()


if __name__ == "__main__":
    main(sys.argv[1:])
