"""Open the first project on a running OpenDraft web app and list its File menu.

Run: venv/bin/python test-script/project_file_menu_check.py [base_url]
Default base URL is http://127.0.0.1:8008/ (the backend serving backend/static).
With --mock, the project API is answered with one empty project, so no sign-in
is needed: the page opens /project/menu-check directly.
With --list, the Projects screen is checked instead: its Import Project button
and File > Import Project from ZIP… must both be there (exit 1 if not).
OPENDRAFT_CHROMIUM overrides the browser executable. A screenshot is written to
test-script/output/project-file-menu.png.
"""

import os
import sys
from urllib.parse import urlparse
from pathlib import Path

from playwright.sync_api import sync_playwright

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
MOCK = "--mock" in sys.argv
LIST = "--list" in sys.argv
BASE = (ARGS[0] if ARGS else "http://127.0.0.1:8008/").rstrip("/")
PROJECT = {
    "id": "menu-check", "name": "Menu Check", "created_at": "2026-01-01T00:00:00Z",
    "updated_at": "2026-01-01T00:00:00Z", "properties": {}, "color": "",
    "pinned": False, "sort_order": 0,
}


def projects_api(route):
    path = urlparse(route.request.url).path
    if path.rstrip("/") == "/api/projects/menu-check":
        route.fulfill(json=PROJECT)
    else:
        route.fulfill(json=[])
OUT = Path(__file__).parent / "output"
OUT.mkdir(exist_ok=True)


def open_file_menu(page) -> int:
    page.locator(".project-view-header").wait_for(timeout=15000)
    print("url:", page.url)
    page.locator("[role=menubar]").get_by_role("menuitem", name="File", exact=True).click()
    page.wait_for_timeout(500)
    items = page.locator("[role=menu] [role=menuitem]").all_inner_texts()
    print("File items:", [i.strip() for i in items])
    page.screenshot(path=str(OUT / "project-file-menu.png"))
    return 0


def check_project_list(page) -> int:
    page.goto(f"{BASE}/projects")
    page.locator(".project-list-controls").wait_for(timeout=15000)
    print("url:", page.url)
    button = page.locator(".project-list-controls button", has_text="Import Project")
    print("Import Project button:", button.count())
    page.locator("[role=menubar]").get_by_role("menuitem", name="File", exact=True).click()
    page.wait_for_timeout(500)
    items = [i.strip() for i in page.locator("[role=menu] [role=menuitem]").all_inner_texts()]
    print("File items:", items)
    page.screenshot(path=str(OUT / "project-list-file-menu.png"))
    has_item = any(i.startswith("Import Project from ZIP") for i in items)
    if button.count() != 1 or not has_item:
        print("FAIL: Import Project missing from the Projects screen")
        return 1
    print("OK")
    return 0


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.environ.get("OPENDRAFT_CHROMIUM")
            or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        logs = []
        page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
        page.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        try:
            if LIST:
                return check_project_list(page)
            if MOCK:
                page.route("**/api/projects/**", projects_api)
                page.goto(f"{BASE}/project/menu-check")
                return open_file_menu(page)
            page.goto(f"{BASE}/projects")
            page.wait_for_load_state("networkidle")
            cards = page.locator(".project-card, .project-list-item, [data-project-id]")
            print("project entries:", cards.count())
            if cards.count() == 0:
                page.screenshot(path=str(OUT / "project-file-menu.png"))
                print("No project found on /projects; see screenshot.")
                return 1
            cards.first.click()
            return open_file_menu(page)
        except Exception as err:  # report what was on screen rather than a bare trace
            print("ERROR:", err)
            page.screenshot(path=str(OUT / "project-file-menu.png"))
            return 1
        finally:
            for line in logs:
                if "error" in line.lower():
                    print(line)
            browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
