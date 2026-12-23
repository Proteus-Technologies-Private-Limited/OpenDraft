"""Colour themes (#484 / issue #478) and shortcut import/export + swap
(#485 / issue #479), driven through the real web UI with Playwright.

Start Vite in `frontend`, then from the repository root:
  venv/bin/python test-script/themes-shortcuts-e2e.py
OPENDRAFT_TEST_URL (default http://127.0.0.1:5173) points it elsewhere;
OPENDRAFT_CHROMIUM picks the Chromium executable, OPENDRAFT_BROWSER=webkit
uses Playwright's WebKit. The backend's startup reads are stubbed, so no
backend is needed. Screenshots land in test-script/output/themes-shortcuts/.
"""

import json
import os
import sys
import tempfile
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("OPENDRAFT_TEST_URL", "http://127.0.0.1:5173").rstrip("/")
OUT = Path(__file__).parent / "output" / "themes-shortcuts"
OUT.mkdir(parents=True, exist_ok=True)
ENGINE = os.environ.get("OPENDRAFT_BROWSER", "chromium")

results = []


def check(name, fn):
    try:
        fn()
        results.append((name, True, ""))
        print(f"PASS  {name}")
    except Exception as e:  # report every check, keep going
        results.append((name, False, str(e)))
        print(f"FAIL  {name}\n      {e}")
        traceback.print_exc(limit=2)


def stub_backend(page):
    page.route("**/api/demo-info", lambda r: r.fulfill(json={"demo": False, "message": None}))
    page.route("**/api/formatting-templates/", lambda r: r.fulfill(json=[]))
    page.route("**/api/auth/config", lambda r: r.fulfill(json={
        "googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False}))


def css_var(page, name):
    return page.evaluate(f"getComputedStyle(document.documentElement).getPropertyValue('{name}').trim()")


def page_paper(page):
    return page.evaluate("getComputedStyle(document.querySelector('.page')).backgroundColor")


def to_editor(page):
    page.locator(".editor-main").wait_for(timeout=30000)
    blank = page.get_by_role("button", name="Blank Document", exact=False)
    if blank.count():
        blank.first.click()
    page.locator(".ProseMirror").wait_for()
    # A reload offers the unsaved test text back; it is not what these checks are about.
    discard = page.get_by_role("button", name="Discard", exact=True)
    try:
        discard.wait_for(timeout=2500)
        discard.click()
    except Exception:
        pass


def open_editor(page):
    page.goto(BASE + "/")
    to_editor(page)
    page.locator(".ProseMirror").click()
    page.keyboard.type("INT. LIGHTHOUSE - NIGHT")
    page.keyboard.press("Enter")
    page.keyboard.type("Waves hit the rocks below. A lamp turns overhead.")


def menu(page, *labels):
    """Open a menu path by visible labels: menu(page, 'View', 'Theme', 'Nord')."""
    page.locator(".menu-bar").get_by_text(labels[0], exact=True).first.click()
    for label in labels[1:]:
        item = page.get_by_role("menuitem", name=label, exact=False).or_(
            page.get_by_role("menuitemradio", name=label, exact=False)).or_(
            page.get_by_role("menuitemcheckbox", name=label, exact=False)).first
        item.wait_for()
        item.click()


def main():
    with sync_playwright() as p:
        browser = p.webkit.launch() if ENGINE == "webkit" else p.chromium.launch(executable_path=os.environ.get("OPENDRAFT_CHROMIUM"))
        ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
        ctx.add_init_script("""
            localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));
            localStorage.setItem('opendraft:hiddenModeIntroShown','1');
        """)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        stub_backend(page)
        mac = None

        # ── Themes ──
        def editor_loads():
            nonlocal mac
            open_editor(page)
            mac = page.evaluate("/mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)")
            page.screenshot(path=str(OUT / "01-editor-default.png"))
        check("editor loads", editor_loads)

        def theme_menu_lists_presets():
            page.locator(".menu-bar").get_by_text("View", exact=True).first.click()
            page.get_by_role("menuitem", name="Theme").first.click()
            for name in ["Light", "Dark", "Dark Pages", "Catppuccin Mocha", "Catppuccin Latte", "Dracula",
                         "Gruvbox Dark", "Gruvbox Light", "Nord", "Solarized Dark", "Solarized Light",
                         "Customize Themes"]:
                expect(page.get_by_text(name, exact=False).last).to_be_visible()
            page.screenshot(path=str(OUT / "02-theme-menu.png"))
            page.keyboard.press("Escape"); page.keyboard.press("Escape"); page.keyboard.press("Escape")
        check("View > Theme lists the presets", theme_menu_lists_presets)

        def pick_nord():
            menu(page, "View", "Theme", "Nord")
            root = page.locator("html")
            expect(root).to_have_attribute("data-color-theme", "nord")
            expect(root).to_have_attribute("data-theme", "dark")
            expect(root).to_have_attribute("data-dark-pages", "on")
            assert css_var(page, "--fd-bg") == "#2e3440", css_var(page, "--fd-bg")
            assert page_paper(page) == "rgb(59, 66, 82)", page_paper(page)
            page.screenshot(path=str(OUT / "03-nord.png"))
        check("Nord colours chrome and pages", pick_nord)

        def menu_checks_active():
            page.locator(".menu-bar").get_by_text("View", exact=True).first.click()
            page.get_by_role("menuitem", name="Theme").first.click()
            expect(page.get_by_role("menuitemradio", name="Nord")).to_have_attribute("aria-checked", "true")
            expect(page.get_by_role("menuitemradio", name="Dark", exact=True)).to_have_attribute("aria-checked", "false")
            page.keyboard.press("Escape"); page.keyboard.press("Escape"); page.keyboard.press("Escape")
        check("menu checks only the colour theme", menu_checks_active)

        def latte_light():
            menu(page, "View", "Theme", "Catppuccin Latte")
            expect(page.locator("html")).to_have_attribute("data-theme", "light")
            assert page_paper(page) == "rgb(239, 241, 245)", page_paper(page)
            page.screenshot(path=str(OUT / "04-catppuccin-latte.png"))
        check("Catppuccin Latte sits on Light", latte_light)

        def print_is_white():
            page.emulate_media(media="print")
            paper = page_paper(page)
            page.emulate_media(media="screen")
            assert paper in ("rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"), paper
        check("print keeps white paper", print_is_white)

        def contrast_wins():
            page.evaluate("document.documentElement.setAttribute('data-contrast','more')")
            bg = css_var(page, "--fd-bg")
            page.evaluate("document.documentElement.removeAttribute('data-contrast')")
            assert bg == "#ffffff", bg  # Increase Contrast's light background
        check("Increase Contrast overrides the theme", contrast_wins)

        def persists():
            menu(page, "View", "Theme", "Dracula")
            page.reload()
            to_editor(page)
            expect(page.locator("html")).to_have_attribute("data-color-theme", "dracula")
            assert css_var(page, "--fd-bg") == "#191a21", css_var(page, "--fd-bg")
        check("theme survives a reload (applied before first render)", persists)

        def back_to_dark():
            menu(page, "View", "Theme", "Dark")
            root = page.locator("html")
            expect(root).not_to_have_attribute("data-color-theme", "dracula")
            assert page.evaluate("!document.documentElement.hasAttribute('data-color-theme')")
            assert page.evaluate("!document.getElementById('od-color-theme')")
            assert css_var(page, "--fd-bg") == "#2b2b2b", css_var(page, "--fd-bg")
        check("picking Dark removes the colour theme", back_to_dark)

        # ── Settings › Themes ──
        exported = {}

        def settings_tiles():
            page.goto(BASE + "/settings#themes")
            page.locator("#themes").wait_for()
            tiles = page.locator(".theme-tile")
            assert tiles.count() == 11, tiles.count()
            expect(page.get_by_role("radio", name="Dark", exact=True)).to_have_attribute("aria-checked", "true")
            page.locator("#themes").screenshot(path=str(OUT / "05-settings-themes.png"))
        check("Settings shows 11 theme tiles, Dark chosen", settings_tiles)

        def tile_and_white_pages():
            page.get_by_role("radio", name="Gruvbox Dark").click()
            expect(page.locator("html")).to_have_attribute("data-color-theme", "gruvbox-dark")
            box = page.get_by_label("Use the theme's colors for script pages")
            box.uncheck()
            expect(page.locator("html")).to_have_attribute("data-dark-pages", "off")
            css = page.evaluate("document.getElementById('od-color-theme').textContent")
            assert "--page-paper" not in css
            box.check()
            expect(page.locator("html")).to_have_attribute("data-dark-pages", "on")
        check("tile picks a theme; white-pages toggle", tile_and_white_pages)

        def new_theme_preview_cancel():
            page.get_by_role("button", name="New Theme").click()
            editor = page.locator(".theme-editor")
            editor.wait_for()
            name = editor.locator("input.dialog-input").first
            assert name.input_value() == "Gruvbox Dark Copy", name.input_value()
            text_hex = page.get_by_label("Text color code", exact=True)
            text_hex.fill("#333333"); text_hex.press("Enter")
            assert css_var(page, "--fd-text") == "#333333", "preview not live"
            expect(editor.locator(".settings-hint-warning").first).to_contain_text("hard to read")
            page.locator("#themes").screenshot(path=str(OUT / "06-theme-editor-warning.png"))
            editor.get_by_role("button", name="Cancel").click()
            assert css_var(page, "--fd-text") == "#ebdbb2", css_var(page, "--fd-text")
            expect(page.locator("html")).to_have_attribute("data-color-theme", "gruvbox-dark")
        check("New Theme previews live, warns, Cancel restores", new_theme_preview_cancel)

        def save_theme():
            page.get_by_role("button", name="New Theme").click()
            editor = page.locator(".theme-editor")
            editor.locator("input.dialog-input").first.fill("Harbour Night")
            acc = page.get_by_label("Accent color code", exact=True)
            acc.fill("#ff8800"); acc.press("Enter")
            editor.get_by_role("button", name="Save").click()
            expect(page.locator(".theme-list-name")).to_have_text(["Harbour Night"])
            expect(page.get_by_role("radio", name="Harbour Night")).to_have_attribute("aria-checked", "true")
            assert css_var(page, "--fd-accent") == "#ff8800"
            page.locator("#themes").screenshot(path=str(OUT / "07-custom-saved.png"))
        check("saving a custom theme makes it active", save_theme)

        def export_theme():
            with page.expect_download() as dl:
                page.get_by_role("button", name="Export All…").click()
            path = dl.value.path()
            data = json.loads(Path(path).read_text())
            assert data["format"] == "opendraft-themes" and data["themes"][0]["name"] == "Harbour Night", data
            exported["themes"] = Path(path).read_text()
        check("Export All downloads a themes file", export_theme)

        def delete_theme():
            page.locator(".theme-list-row").get_by_role("button", name="Delete").click()
            expect(page.locator(".theme-list-row")).to_have_count(0)
            assert page.evaluate("!document.documentElement.hasAttribute('data-color-theme')")
        check("deleting the active theme falls back to plain appearance", delete_theme)

        def import_theme():
            f = Path(tempfile.gettempdir()) / "od-themes.json"
            f.write_text(exported["themes"])
            with page.expect_file_chooser() as fc:
                page.get_by_role("button", name="Import…").first.click()
            fc.value.set_files(str(f))
            expect(page.locator(".theme-list-name")).to_have_text(["Harbour Night"])
            expect(page.get_by_text("Imported 1 theme").first).to_be_visible()
        check("Import adds the theme back", import_theme)

        def bad_import():
            f = Path(tempfile.gettempdir()) / "od-not-themes.json"
            f.write_text('{"format":"opendraft-macros","macros":[]}')
            with page.expect_file_chooser() as fc:
                page.get_by_role("button", name="Import…").first.click()
            fc.value.set_files(str(f))
            expect(page.get_by_text("Could not import the themes", exact=False).first).to_be_visible()
        check("importing a non-theme file shows an error", bad_import)

        # ── Keyboard shortcuts ──
        mod_s = "⌘S" if mac else "Ctrl+S"

        def shortcuts_swap():
            page.goto(BASE + "/settings#writing")
            section = page.locator("#shortcuts")
            section.wait_for()
            save = page.locator("#shortcut-save")
            save.scroll_into_view_if_needed()
            save.click()
            page.keyboard.press("Meta+p" if mac else "Control+p")
            row = section.locator(".shortcut-row").filter(has=page.locator("#shortcut-save"))
            expect(row.locator(".shortcut-row-clash")).to_contain_text("Print")
            swap = row.get_by_role("button", name=f"Give Print {mod_s} instead")
            expect(swap).to_be_visible()
            section.screenshot(path=str(OUT / "08-shortcut-clash-swap.png"))
            swap.click()
            expect(page.locator("#shortcut-print")).to_contain_text(mod_s)
            expect(section.locator(".shortcut-row-clash")).to_have_count(0)
        check("clash offers a swap, and the swap resolves it", shortcuts_swap)

        shortcuts_file = {}

        def shortcuts_export():
            with page.expect_download() as dl:
                page.locator("#shortcuts").get_by_role("button", name="Export…").click()
            text = Path(dl.value.path()).read_text()
            data = json.loads(text)
            assert data["format"] == "opendraft-shortcuts", data
            assert data["shortcuts"] == {"save": "Mod-p", "print": "Mod-s"}, data["shortcuts"]
            shortcuts_file["text"] = text
        check("Export writes only the changed shortcuts", shortcuts_export)

        def menu_shows_new_keys():
            page.goto(BASE + "/")
            to_editor(page)
            page.locator(".menu-bar").get_by_text("File", exact=True).first.click()
            row = page.get_by_role("menuitem", name="Save Script", exact=True)
            expect(row).to_have_attribute("aria-keyshortcuts", "Meta+P" if mac else "Control+P")
            page.keyboard.press("Escape")
        check("File menu shows the remapped Save keys", menu_shows_new_keys)

        def reset_then_import():
            page.goto(BASE + "/settings#writing")
            section = page.locator("#shortcuts")
            section.wait_for()
            section.get_by_role("button", name="Reset All Shortcuts").click()
            expect(page.locator("#shortcut-save")).to_contain_text(mod_s)
            f = Path(tempfile.gettempdir()) / "od-shortcuts.json"
            f.write_text(shortcuts_file["text"])
            with page.expect_file_chooser() as fc:
                section.get_by_role("button", name="Import…").click()
            fc.value.set_files(str(f))
            expect(page.get_by_text("Imported 2 changed shortcuts").first).to_be_visible()
            expect(page.locator("#shortcut-print")).to_contain_text(mod_s)
            section.screenshot(path=str(OUT / "09-shortcuts-imported.png"))
        check("Reset All, then Import restores the file's shortcuts", reset_then_import)

        def no_page_errors():
            assert not errors, errors
        check("no uncaught page errors", no_page_errors)

        browser.close()

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed ({ENGINE}). Screenshots: {OUT}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
