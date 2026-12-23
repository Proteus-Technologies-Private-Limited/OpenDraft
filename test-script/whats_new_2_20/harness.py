"""Shared driver for the 2.20 What's New checks.

Serves the built web app (frontend/dist) through Playwright's request routing,
so no dev server or backend is needed. Build first:

    cd frontend && npm run build

The same sample script and the same checks are used for the browser run
(browser.py). Screenshots and exported files go to
test-script/output/whats-new-2.20/.
"""
from __future__ import annotations

import urllib.request
import urllib.error
import threading
import http.server
import json
import mimetypes
import os
import traceback
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = Path(os.environ["OPENDRAFT_DIST"]) if os.environ.get("OPENDRAFT_DIST") else ROOT / "frontend" / "dist"
ORIGIN = "http://opendraft.test"
OUT = ROOT / "test-script" / "output" / "whats-new-2.20"

OPEN_DIALOGS = "[role=dialog]:visible, .dialog-overlay:visible, .dialog-box:visible, dialog[open], [class*=-overlay]:visible > [class*=dialog]"
LONG_LINE = "This is a long line of dialogue that keeps going so the speech fills the page and has to turn. "


def _t(text: str, marks=None):
    node = {"type": "text", "text": text}
    if marks:
        node["marks"] = marks
    return node


def _el(kind: str, text: str = "", attrs=None):
    node = {"type": kind}
    if text:
        node["content"] = [_t(text)]
    if attrs:
        node["attrs"] = attrs
    return node


def sample_script(long_speech: bool = False) -> dict:
    """Four scenes, three speakers, a parenthetical, a shot and a transition."""
    content = [
        _el("sceneHeading", "INT. KITCHEN - DAY"),
        _el("action", "MAYA, 30s, stirs a pot. RAVI watches the garden gate from the window."),
        _el("character", "MAYA"),
        _el("parenthetical", "(not looking up)"),
        _el("dialogue", "You said he would be here by noon."),
        _el("character", "RAVI"),
        _el("dialogue", "He said noon. He did not say which day."),
        _el("shot", "CLOSE ON THE GATE"),
        _el("action", "The gate swings open. Nobody is there."),
        _el("sceneHeading", "EXT. GARDEN - DAY"),
        _el("action", "PRIYA crouches by the lantern, relighting it."),
        _el("character", "PRIYA"),
        _el("dialogue", "Maya, the lantern went out again."),
        _el("character", "MAYA"),
        _el("dialogue", "Then light it. I will talk to Ravi."),
        _el("transition", "CUT TO:"),
        _el("sceneHeading", "INT. HALLWAY - NIGHT"),
        _el("action", "Ravi carries the lantern past a row of closed doors."),
        _el("character", "RAVI (V.O.)"),
        _el("dialogue", "I never told her about the letter."),
        _el("sceneHeading", "EXT. ROAD - DAWN"),
        _el("action", "Maya and Priya walk away from the house. The lantern is still burning."),
        _el("character", "PRIYA"),
        _el("dialogue", "Do you think he will follow?"),
        _el("character", "MAYA"),
        _el("dialogue", "He always does."),
    ]
    if long_speech:
        # A speech of 14 paragraphs whose name falls near the foot of page 1 (#483).
        filler = [_el("action", f"Filler action line {i} to push the speech down the page.") for i in range(22)]
        speech = [_el("character", "MAYA")] + [_el("dialogue", f"Paragraph {i + 1}. " + LONG_LINE * 4) for i in range(14)]
        content = content[:2] + filler + speech + [_el("action", "AFTER THE SPEECH marker action.")] + content[2:]
    return {"type": "doc", "content": content}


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
    elif "/api/plugins" in url:
        route.fulfill(json=[])
    else:
        route.fulfill(status=404, json={"detail": "not served in this test"})


BACKEND = os.environ.get("OPENDRAFT_BACKEND", "").rstrip("/")
TEST_USER = {"email": "qa220@example.invalid", "password": "Qa-2.20-test!", "displayName": "QA Writer"}


class _AppServer(http.server.BaseHTTPRequestHandler):
    """The built app over real HTTP, with /api passed to the test backend.

    Playwright's request routing cannot do this part: Chrome does not hand a
    routed request the bytes of an uploaded file, so every upload reached the
    backend empty.
    """

    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def _send(self, status: int, body: bytes, headers: dict[str, str]):
        self.send_response(status)
        for key, value in headers.items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _static(self):
        path = self.path.split("?")[0].split("#")[0].lstrip("/")
        file = DIST / path
        if not path or not file.is_file():
            file = DIST / "index.html"
        try:
            body = file.read_bytes()
        except OSError as err:
            self._send(500, f"could not read {file}: {err}".encode(), {"Content-Type": "text/plain"})
            return
        self._send(200, body, {"Content-Type": mimetypes.guess_type(file.name)[0] or "application/octet-stream"})

    def _proxy(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else None
        skip = {"host", "connection", "content-length", "accept-encoding", "origin", "referer"}
        headers = {k: v for k, v in self.headers.items() if k.lower() not in skip}
        request = urllib.request.Request(BACKEND + self.path, data=body, method=self.command, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=120) as reply:
                status, out, got = reply.status, reply.read(), reply.headers
        except urllib.error.HTTPError as err:
            status, out, got = err.code, err.read(), err.headers
        except Exception as err:
            self._send(502, f"test backend unreachable: {err}".encode(), {"Content-Type": "text/plain"})
            return
        drop = {"connection", "content-length", "transfer-encoding", "keep-alive", "server", "date"}
        self._send(status, out, {k: v for k, v in got.items() if k.lower() not in drop})

    def _handle(self):
        try:
            if self.path.startswith("/api/") or self.path.startswith("/plugins/"):
                self._proxy()
            else:
                self._static()
        except (BrokenPipeError, ConnectionResetError):
            pass  # the page went away mid-request

    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = _handle


_server: http.server.ThreadingHTTPServer | None = None


def app_origin() -> str:
    """Where the app is opened from: a local server in front of the test
    backend when there is one, else the routed stand-in origin."""
    global _server
    if not BACKEND:
        return ORIGIN
    if _server is None:
        _server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _AppServer)
        _server.daemon_threads = True
        threading.Thread(target=_server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{_server.server_address[1]}"


class App:
    """One browser page with the editor open on the sample script."""

    @property
    def phone(self) -> bool:
        """The phone layout: side panels take the whole screen, the Navigator is closed."""
        return self.page.evaluate("() => window.innerWidth < 600")

    def __init__(self, page: Page, label: str):
        self.page = page
        self.label = label
        self.errors: list[str] = []
        self.console: list[str] = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("console", lambda m: self.console.append(m.text) if m.type == "error" else None)

    # ── loading ──
    def open(self):
        page = self.page
        origin = app_origin()
        if not BACKEND:
            page.route(f"{ORIGIN}/**", serve_dist)
        init = "localStorage.setItem('opendraft:hiddenModeIntroShown','1');"
        if BACKEND:
            # Sign in through the API (the form is checked on its own) and hand
            # the session to the app the way a signed-in browser holds it.
            # OPENDRAFT_SESSION names a saved login reply, so repeated runs
            # do not spend the auth server's ten sign-ins per quarter hour.
            saved = os.environ.get("OPENDRAFT_SESSION")
            if saved and Path(saved).is_file():
                login = json.loads(Path(saved).read_text())
            else:
                request = page.context.request
                request.post(BACKEND + "/api/auth/register", data=TEST_USER)  # refused after the first run
                reply = request.post(BACKEND + "/api/auth/login", data={k: TEST_USER[k] for k in ("email", "password")})
                if reply.status != 200:
                    raise RuntimeError(f"could not sign in to the test backend: {reply.status} {reply.text()[:200]}")
                login = reply.json()
                if saved:
                    Path(saved).write_text(json.dumps(login))
            auth = {"accessToken": login["accessToken"], "refreshToken": login.get("refreshToken"), "user": login["user"]}
            init += f"localStorage.setItem('opendraft:collabAuth', {json.dumps(json.dumps(auth))});"
        else:
            page.route("**/api/**", api)
        page.add_init_script(init)
        page.goto(f"{origin}/")
        page.locator(".editor-main").wait_for(timeout=60000)
        self.dismiss_welcome()
        page.locator(".ProseMirror").first.wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")

    def dismiss_welcome(self):
        page = self.page
        for name in ("Blank Document", "Start Writing", "Get Started", "Skip"):
            btn = page.get_by_role("button", name=name, exact=False)
            if btn.count() and btn.first.is_visible():
                btn.first.click()
                page.wait_for_timeout(300)
                return

    def set_doc(self, doc: dict):
        # emitUpdate = true, so the Navigator, statistics and page count follow.
        self.page.evaluate("(doc) => document.querySelector('.ProseMirror').editor.commands.setContent(doc, true)", doc)
        self.page.wait_for_timeout(600)

    def doc(self) -> dict:
        return self.page.evaluate("() => document.querySelector('.ProseMirror').editor.getJSON()")

    def doc_text(self) -> str:
        return self.page.evaluate("() => document.querySelector('.ProseMirror').editor.getText()")

    def cursor_in(self, kind: str, nth: int = 0, at_end: bool = True):
        """Put the caret in the nth node of a type."""
        ok = self.page.evaluate(
            """([kind, nth, atEnd]) => {
                const ed = document.querySelector('.ProseMirror').editor;
                let seen = 0, target = null;
                ed.state.doc.descendants((n, pos) => {
                    if (target === null && n.type.name === kind) {
                        if (seen === nth) target = atEnd ? pos + n.nodeSize - 1 : pos + 1;
                        seen++;
                    }
                });
                if (target === null) return false;
                ed.chain().focus().setTextSelection(target).run();
                return true;
            }""",
            [kind, nth, at_end],
        )
        if not ok:
            raise AssertionError(f"no {kind} #{nth} in the script")

    # ── menus ──
    def menu(self, *path: str, exact_last: bool = False):
        """Open a menu path such as ('View', 'Collapse Scenes', 'Collapse All Scenes')."""
        page = self.page
        top = page.locator("[role=menubar]").get_by_role("menuitem", name=path[0], exact=True)
        if not top.count():
            raise AssertionError(f"no top-level menu {path[0]!r}")
        top.first.click()
        page.wait_for_timeout(150)
        for i, label in enumerate(path[1:]):
            last = i == len(path) - 2
            # Visible items only: a phone shows the menus as one folding list,
            # and the items of a folded group are in the page but not on screen.
            items = page.locator("[role=menu]:visible").locator("[role=menuitem]:visible, [role=menuitemcheckbox]:visible, [role=menuitemradio]:visible")
            item = items.filter(has_text=label)
            if last and exact_last:
                item = items.get_by_text(label, exact=True)
            if not item.count():
                visible = [t.strip().split("\n")[0] for t in items.all_inner_texts()]
                page.keyboard.press("Escape")
                page.keyboard.press("Escape")
                raise AssertionError(f"menu item {label!r} not found under {' > '.join(path[:i + 1])}; visible: {visible}")
            # The most specific (shortest) match: 'PDF' not 'Import PDF notes'.
            texts = item.all_inner_texts()
            best = min(range(len(texts)), key=lambda k: len(texts[k]))
            target = item.nth(best)
            if last:
                target.click()
            else:
                target.hover()
                page.wait_for_timeout(120)
                # Submenus open on hover or click depending on the surface.
                if page.locator("[role=menu]:visible").count() < i + 2:
                    target.click()
            page.wait_for_timeout(200)

    def menu_items(self, *path: str) -> list[str]:
        """The labels under a menu path, then close the menu."""
        page = self.page
        top = page.locator("[role=menubar]").get_by_role("menuitem", name=path[0], exact=True)
        top.first.click()
        page.wait_for_timeout(150)
        for label in path[1:]:
            items = page.locator("[role=menu]:visible").locator("[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]")
            item = items.filter(has_text=label)
            texts = item.all_inner_texts()
            best = min(range(len(texts)), key=lambda k: len(texts[k]))
            before = page.locator("[role=menu]:visible").count()
            item.nth(best).hover()
            page.wait_for_timeout(150)
            if page.locator("[role=menu]:visible").count() <= before:
                item.nth(best).click()
            page.wait_for_timeout(150)
        last_menu = page.locator("[role=menu]:visible").last
        labels = [t.strip().split("\n")[0] for t in last_menu.locator("[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]").all_inner_texts()]
        self.close_menus()
        return labels

    def close_menus(self):
        for _ in range(4):
            if not self.page.locator("[role=menu]:visible").count():
                break
            self.page.keyboard.press("Escape")
            self.page.wait_for_timeout(80)

    # ── looking ──
    def shot(self, name: str):
        OUT.mkdir(parents=True, exist_ok=True)
        self.page.screenshot(path=str(OUT / f"{self.label}-{name}.png"))

    def dialog_text(self) -> str:
        boxes = self.page.locator("[role=dialog]:visible, .dialog-box:visible, dialog[open]")
        return "\n".join(boxes.all_inner_texts())

    def reload(self):
        """Reload the page and wait for the editor. A script left unsaved brings up
        "Recover unsaved changes?"; a check that reloads on purpose discards it."""
        page = self.page
        page.reload()
        page.locator(".ProseMirror").first.wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")
        offer = page.get_by_role("button", name="Discard", exact=True)
        try:
            offer.wait_for(timeout=4000)
            offer.click()
            page.wait_for_timeout(300)
        except Exception:
            pass  # nothing to recover

    def close_dialogs(self):
        page = self.page
        for _ in range(4):
            if not page.locator(OPEN_DIALOGS).count():
                return
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
        for name in ("Close", "Cancel", "Done"):
            btn = page.locator(OPEN_DIALOGS).get_by_role("button", name=name, exact=True)
            if btn.count():
                btn.first.click()
                page.wait_for_timeout(150)

    def choose(self, combobox, label: str | None = None, index: int | None = None) -> list[str]:
        """Pick from one of the app's own drop-downs (button role=combobox + listbox). Returns the options."""
        combobox.click()
        self.page.wait_for_timeout(150)
        options = self.page.locator(".od-select-popup:visible [role=option]")
        labels = [t.strip() for t in options.all_inner_texts()]
        if label is not None:
            options.get_by_text(label, exact=True).first.click()
        elif index is not None:
            options.nth(index).click()
        else:
            self.page.keyboard.press("Escape")
        self.page.wait_for_timeout(200)
        return labels

    def close_panels(self):
        """Put the script back on screen: close the views that take its place."""
        page = self.page
        for selector in (".ic-close-btn", ".outline-close", ".beat-board .panel-close-btn", ".teleprompter-close",
                         ".script-notes-panel button.script-notes-close[title=Close]", ".research-pane .panel-close-btn:last-child",
                         ".char-profiles-panel .panel-close-btn", ".scene-details-panel .panel-close-btn",
                         # On a phone a side panel takes the whole screen; its × is the way back.
                         ".sp-panel button[title=Close]", ".sp-panel button[aria-label=Close]",
                         ".scene-navigator button[title=Close]", ".visual-boards button.dialog-btn-primary"):
            btn = page.locator(selector)
            if btn.count() and btn.first.is_visible():
                btn.first.click()
                page.wait_for_timeout(200)

    def toasts(self) -> list[str]:
        return [t.strip() for t in self.page.locator(".toast:visible, [role=status]:visible, [role=alert]:visible").all_inner_texts() if t.strip()]

    def download(self, action, name: str, timeout: int = 60000) -> Path:
        """Run `action` and save the file the app downloads."""
        OUT.mkdir(parents=True, exist_ok=True)
        with self.page.expect_download(timeout=timeout) as info:
            action()
        dl = info.value
        dest = OUT / f"{self.label}-{name}-{dl.suggested_filename}"
        dl.save_as(str(dest))
        return dest


class Results:
    def __init__(self):
        self.rows: list[tuple[str, str, str]] = []

    def run(self, app: App, name: str, fn):
        errors_before = len(app.errors)
        try:
            note = fn(app) or ""
            status = "PASS"
        except Exception as err:  # every check reports, none stops the run
            status = "FAIL"
            note = f"{type(err).__name__}: {str(err).splitlines()[0][:300]}"
            if os.environ.get("TRACE"):
                traceback.print_exc()
            try:
                app.shot(f"FAIL-{name}")
            except Exception:
                pass
        new_errors = app.errors[errors_before:]
        if new_errors:
            status = "FAIL"
            note += f" | page errors: {new_errors[:2]}"
        try:
            app.close_menus()
            app.close_dialogs()
            app.close_panels()
        except Exception:
            pass
        self.rows.append((status, name, note))
        print(f"{status}  {name}  {note}", flush=True)

    def summary(self) -> int:
        failed = [r for r in self.rows if r[0] != "PASS"]
        print(f"\n{len(self.rows) - len(failed)} passed, {len(failed)} failed")
        return 1 if failed else 0


def launch(browser_name: str = "chrome", viewport=None, label: str | None = None, **context_args):
    """A context manager-ish helper: returns (playwright, browser, app)."""
    p = sync_playwright().start()
    if browser_name == "chrome":
        browser = p.chromium.launch(channel="chrome", headless=True)
    else:
        browser = getattr(p, browser_name).launch()
    context = browser.new_context(viewport=viewport or {"width": 1440, "height": 1000}, accept_downloads=True, **context_args)
    page = context.new_page()
    app = App(page, label or browser_name)
    return p, browser, app
