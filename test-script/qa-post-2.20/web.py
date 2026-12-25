"""Run QA steps against a built frontend in headless Chromium.

  venv/bin/python test-script/qa-post-2.20/web.py --dist <dist> [--phone] [--base URL] step.js [step.js ...]

Each step is an async body that runs after qa-post-2.18/qa-lib.js; what it
returns is printed as JSON. With --base the page is loaded from a real server.
"""
import argparse
import base64
import json
import mimetypes
import secrets
import sys
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "output" / "qa-post-2.20"
LIB = (HERE.parent / "qa-post-2.18" / "qa-lib.js").read_text() + "\n" + (HERE / "lib.js").read_text()


def serve(dist):
    root = Path(dist).resolve()

    def handler(route):
        path = urlparse(route.request.url).path
        if path == "/api/demo-info":
            return route.fulfill(json={"demo": False, "message": None})
        if path == "/api/formatting-templates/":
            return route.fulfill(json=[])
        if path == "/api/auth/config":
            return route.fulfill(json={"googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False})
        if path.startswith("/api/"):
            return route.fulfill(status=404, json={"detail": "no backend"})
        file = (root / path.lstrip("/")).resolve()
        if not file.is_relative_to(root) or not file.is_file():
            file = root / "index.html"
        route.fulfill(body=file.read_bytes(), content_type=mimetypes.guess_type(file.name)[0] or "application/octet-stream")
    return handler


# The page is a stand-in for one served locally, which Chromium would otherwise
# keep from calling the isolated servers on this computer.
ARGS = ["--disable-features=LocalNetworkAccessChecks"]
STACK, COLLAB = "http://127.0.0.1:8137", "http://127.0.0.1:4137"


def stack_serve(dist):
    """The bundle from <dist>, with /api answered by the isolated backend."""
    static = serve(dist)
    return lambda route: route.continue_() if urlparse(route.request.url).path.startswith("/api/") else static(route)


def sign_up():
    """A throwaway account on the isolated collab server, as the app stores it."""
    ident = secrets.token_hex(5)
    body = json.dumps({"email": f"qa{ident}@example.test", "password": secrets.token_urlsafe(18) + "aA1", "displayName": "QA Host"}).encode()
    with urlopen(Request(COLLAB + "/auth/register", body, {"content-type": "application/json"}), timeout=20) as r:
        return json.load(r)


def stack_storage(auth):
    lines = {"opendraft:collabServerUrl": COLLAB.replace("http", "ws", 1), "opendraft:hiddenModeIntroShown": "1"}
    if auth:
        lines["opendraft:collabAuth"] = json.dumps(auth)
    return "".join(f"if (localStorage.getItem({json.dumps(k)}) === null) localStorage.setItem({json.dumps(k)}, {json.dumps(v)});" for k, v in lines.items())


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--dist")
    a.add_argument("--base")
    a.add_argument("--stack", action="store_true", help="sign in to the isolated servers of built-app-sync/local_stack.sh")
    a.add_argument("--phone", action="store_true")
    a.add_argument("--chromium")
    a.add_argument("--shot", default="web")
    a.add_argument("steps", nargs="+")
    a = a.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    failed = False
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=a.chromium, args=ARGS)
        ctx = browser.new_context(**({"viewport": {"width": 390, "height": 780}, "has_touch": True, "is_mobile": True}
                                     if a.phone else {"viewport": {"width": 1440, "height": 900}}), accept_downloads=True)
        ctx.add_init_script("localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
        if a.stack:
            ctx.add_init_script(stack_storage(sign_up()))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        base = a.base or (STACK if a.stack else "http://opendraft.test")
        if a.stack:
            page.route(STACK + "/**", stack_serve(a.dist))
        elif a.dist:
            page.route("http://opendraft.test/**", serve(a.dist))
        page.goto(base + "/")
        page.locator(".editor-main").wait_for(timeout=30000)
        blank = page.get_by_role("button", name="Blank Document", exact=False)
        if blank.count():
            blank.first.click()
        page.locator(".ProseMirror").wait_for()
        page.add_script_tag(content=LIB)
        for step in a.steps:
            body = Path(step).read_text()
            out = page.evaluate("async (body) => { try { return await (new (Object.getPrototypeOf(async function(){}).constructor)(body))(); }"
                                " catch (e) { return {error: String(e && e.stack || e), dialog: QA.dialogText().slice(0, 400), toasts: QA.toasts()}; } }", body)
            if isinstance(out, list):
                for r in out:
                    print("PASS" if r["ok"] else "FAIL", "|", r["name"], "|", json.dumps({k: v for k, v in r.items() if k not in ("ok", "name", "ms")} if not r["ok"] else r["detail"], ensure_ascii=False)[:700])
                failed |= not all(r["ok"] for r in out)
                keep = OUT / "files" / a.shot
                keep.mkdir(parents=True, exist_ok=True)
                for i, f in enumerate(page.evaluate("QA.files.map((f) => { let s = ''; for (let i = 0; i < f.bytes.length; i += 8192) s += String.fromCharCode(...f.bytes.subarray(i, i + 8192)); return { name: f.name, b64: btoa(s) }; })")):
                    (keep / f"{Path(step).stem}-{i:02d}-{Path(f['name']).name}").write_bytes(base64.b64decode(f["b64"]))
            else:
                print(json.dumps(out, indent=1, ensure_ascii=False))
            failed |= isinstance(out, dict) and "error" in out
            page.screenshot(path=str(OUT / f"{a.shot}-{Path(step).stem}.png"))
        if errors:
            print("PAGE ERRORS", errors)
            failed = True
        browser.close()
    sys.exit(1 if failed else 0)


main()
