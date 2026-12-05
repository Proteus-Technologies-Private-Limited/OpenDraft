"""End-to-end: Import Project into the cloud respects the account's file limit.

Starts its OWN throwaway backend on a spare port, with scratch data and a file
limit of 3, serving the web app from backend/static (build it first with
./build.sh --core-only). The dev servers and their data are never touched.
The real web app is then driven in Chrome:

  1. a 4-script archive on an empty account  -> refused up front, nothing made
  2. a 2-script archive with an image          -> imported, image linked
  3. another 2-script archive (2 + 2 > 3)      -> refused up front, nothing made
  4. a 1-script archive (2 + 1 = 3)            -> imported, exactly at the limit

Run from the project root:
    venv/bin/python test-script/project_import_quota_e2e.py
OPENDRAFT_CHROMIUM overrides the browser. KEEP=1 leaves the scratch folder.
Screenshots and the backend log go to test-script/output/import-quota/.
"""

from __future__ import annotations

import io
import json
import os
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path
from urllib.error import HTTPError

import jwt
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "test-script" / "output" / "import-quota"
SECRET = f"e2e-{int(time.time())}"
USER = {"id": "writer", "email": "writer@example.test", "name": "Writer"}
FILE_LIMIT = 3
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000d4944415478da63f8cfc0f01f0005000201a3e1a2a10000000049454e44ae426082"
)

failures: list[str] = []


def check(ok: bool, what: str) -> None:
    print(f"  {'PASS' if ok else 'FAIL'}  {what}")
    if not ok:
        failures.append(what)


def spare_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def make_users_db(path: Path) -> None:
    now = time.strftime("%Y-%m-%dT%H:%M:%S")
    conn = sqlite3.connect(path)
    conn.executescript(
        """
        CREATE TABLE users (
            id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, email_verified INTEGER DEFAULT 0,
            password_hash TEXT, google_id TEXT UNIQUE, display_name TEXT NOT NULL,
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        """
    )
    conn.execute("INSERT INTO users VALUES (?,?,?,?,?,?,?,?)",
                 (USER["id"], USER["email"], 1, None, None, USER["name"], now, now))
    conn.commit()
    conn.close()


def token() -> str:
    return jwt.encode(
        {"sub": USER["id"], "email": USER["email"], "type": "access", "exp": int(time.time()) + 3600},
        SECRET, algorithm="HS256",
    )


def api(base: str, path: str):
    req = urllib.request.Request(f"{base}/api{path}", headers={"Authorization": f"Bearer {token()}"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read())


def archive(name: str, titles: list[str], with_image: bool = False) -> Path:
    """A project zip in the layout zipExport writes (zip_version 2)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("project.json", json.dumps({"name": name, "properties": {"logline": f"{name} logline"}, "zip_version": 2}))
        for i, title in enumerate(titles):
            body = [{"type": "action", "content": [{"type": "text", "text": f"{title} text"}]}]
            if with_image and i == 0:
                body.append({"type": "image", "attrs": {"assetId": "img-1", "projectId": "orig", "filename": "poster.png"}})
            z.writestr(f"scripts/{title}.meta.json", json.dumps({"title": title, "sort_order": i}))
            z.writestr(f"scripts/{title}.json", json.dumps({"type": "doc", "content": body}))
        if with_image:
            z.writestr("assets/index.json", json.dumps(
                [{"id": "img-1", "filename": "poster.png", "mime_type": "image/png", "path": "assets/img-1__poster.png"}]))
            z.writestr("assets/img-1__poster.png", PNG)
    path = OUT / f"{name}.zip"
    path.write_bytes(buf.getvalue())
    return path


def main() -> int:
    if not (ROOT / "backend" / "static" / "index.html").exists():
        print("backend/static is missing: run ./build.sh --core-only first")
        return 1
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    scratch = Path(tempfile.mkdtemp(prefix="opendraft-import-quota-"))
    (scratch / "data").mkdir()
    make_users_db(scratch / "users.sqlite3")
    port = spare_port()
    base = f"http://127.0.0.1:{port}"
    env = {
        **os.environ,
        "OPENDRAFT_DATA_DIR": str(scratch / "data"),
        "COLLAB_JWT_SECRET": SECRET,
        "COLLAB_DB_PATH": str(scratch / "users.sqlite3"),
        "FREE_PLAN_FILE_LIMIT": str(FILE_LIMIT),
    }
    log = open(OUT / "backend.log", "w")
    server = subprocess.Popen(
        [str(ROOT / "venv" / "bin" / "python"), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=ROOT / "backend", env=env, stdout=log, stderr=subprocess.STDOUT,
    )
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(f"{base}/health", timeout=1)
                break
            except Exception:
                time.sleep(0.5)
        else:
            print("backend did not start; see", OUT / "backend.log")
            return 1
        print(f"Throwaway backend on {base}, file limit {FILE_LIMIT}")
        usage = api(base, "/account/usage")
        check(usage["files"] == {"used": 0, "limit": FILE_LIMIT}, f"empty account, limit {FILE_LIMIT}: {usage['files']}")
        return drive(base)
    finally:
        server.send_signal(signal.SIGINT)
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()
        log.close()
        if os.environ.get("KEEP") == "1":
            print("Scratch data kept in", scratch)
        else:
            shutil.rmtree(scratch, ignore_errors=True)


def drive(base: str) -> int:
    auth = {"accessToken": token(), "refreshToken": None,
            "user": {"id": USER["id"], "email": USER["email"], "displayName": USER["name"], "emailVerified": True}}
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.environ.get("OPENDRAFT_CHROMIUM")
            or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.add_init_script(f"localStorage.setItem('opendraft:collabAuth', {json.dumps(json.dumps(auth))});")
        logs: list[str] = []
        page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
        page.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        calls: list[tuple[str, str, int]] = []
        page.on("response", lambda r: calls.append((r.request.method, r.url.replace(base, ""), r.status))
                if "/api/" in r.url else None)

        def projects() -> list[dict]:
            return api(base, "/projects/")["projects"]

        def import_zip(path: Path, step: str) -> None:
            page.goto(f"{base}/projects")
            page.locator(".project-list-controls").wait_for(timeout=15000)
            page.wait_for_load_state("networkidle")
            calls.clear()
            with page.expect_file_chooser() as chooser:
                page.locator(".project-list-controls button", has_text="Import Project").click()
            chooser.value.set_files(str(path))

        def expect_refused(step: str, path: Path, before: int) -> None:
            import_zip(path, step)
            dialog = page.locator(".dialog-box", has=page.locator(".dialog-header"))
            try:
                dialog.first.wait_for(timeout=15000)
                shown = True
            except Exception:
                shown = False
            page.screenshot(path=str(OUT / f"{step}.png"))
            check(shown, f"{step}: the limit-reached dialog is shown")
            if shown:
                print("        dialog:", " ".join(dialog.first.inner_text().split())[:160])
            check(("POST", "/api/account/check-additions", 402) in calls, f"{step}: up-front check answered 402")
            check(not any(m == "POST" and u.rstrip("/") == "/api/projects" for m, u, _ in calls),
                  f"{step}: no project was created")
            check(len(projects()) == before, f"{step}: account still has {before} project(s)")
            if shown:
                page.get_by_role("button", name="Close", exact=True).first.click()

        def expect_imported(step: str, path: Path, scripts: int) -> dict | None:
            import_zip(path, step)
            try:
                page.wait_for_url("**/project/**", timeout=20000)
                opened = True
            except Exception:
                opened = False
            page.wait_for_load_state("networkidle")
            page.screenshot(path=str(OUT / f"{step}.png"))
            check(opened, f"{step}: the imported project opened")
            check(("POST", "/api/account/check-additions", 200) in calls, f"{step}: up-front check said it fits")
            pid = page.url.rstrip("/").split("/project/")[-1].split("/")[0] if opened else None
            made = next((p for p in projects() if p["id"] == pid), None)
            check(made is not None, f"{step}: project {pid} is in the cloud account")
            if made is None:
                return None
            listed = api(base, f"/projects/{pid}/scripts/")
            check(len(listed) == scripts, f"{step}: {len(listed)} of {scripts} scripts imported")
            return {"id": pid, "scripts": listed}

        try:
            expect_refused("1-four-scripts-on-empty-account", archive("Four", ["A", "B", "C", "D"]), 0)

            made = expect_imported("2-two-scripts-and-image", archive("Two", ["Act One", "Act Two"], with_image=True), 2)
            if made:
                assets = api(base, f"/projects/{made['id']}/assets/")["assets"]
                check(len(assets) == 1, f"2: the image was uploaded ({len(assets)} asset)")
                act_one = next(s for s in made["scripts"] if s["title"] == "Act One")
                doc = api(base, f"/projects/{made['id']}/scripts/{act_one['id']}")["content"]
                image = next((n for n in doc.get("content", []) if n.get("type") == "image"), None)
                check(bool(assets) and image is not None and image["attrs"]["assetId"] == assets[0]["id"]
                      and image["attrs"]["projectId"] == made["id"], "2: the script's image points at the uploaded asset")

            expect_refused("3-two-more-past-limit", archive("TwoMore", ["E", "F"]), 1)
            expect_imported("4-one-more-to-limit", archive("OneMore", ["G"]), 1)
            usage = api(base, "/account/usage")
            check(usage["files"]["used"] == FILE_LIMIT, f"account ends exactly at the limit: {usage['files']}")
        finally:
            errors = [l for l in logs if "pageerror" in l or "[error]" in l]
            if errors:
                print("  browser errors (quota 402s are expected):")
                for line in errors[:12]:
                    print("   ", line[:200])
            browser.close()
    print("All passed." if not failures else f"{len(failures)} check(s) failed.")
    return 1 if failures else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except HTTPError as err:
        print("API error:", err.code, err.read()[:300])
        sys.exit(1)
