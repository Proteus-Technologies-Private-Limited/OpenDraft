"""Smoke test for cloud limits: the file limit, storage, uploads, account
usage, and limits supplied by a plugin.

Run from project root:
    venv/bin/python test-script/test_quota.py
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

_tmp = Path(tempfile.mkdtemp(prefix="opendraft-quota-"))
_data_dir = _tmp / "backend_data"
_data_dir.mkdir()
_collab_dir = _tmp / "collab"
_collab_dir.mkdir()
_collab_db = _collab_dir / "collab.sqlite3"

_now = time.strftime("%Y-%m-%dT%H:%M:%S")
conn = sqlite3.connect(_collab_db)
conn.executescript(
    """
    CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        email_verified INTEGER DEFAULT 0,
        password_hash TEXT,
        google_id TEXT UNIQUE,
        display_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    """
)
conn.execute(
    "INSERT INTO users VALUES (?,?,?,?,?,?,?,?)",
    ("alice", "alice@ex.com", 1, None, None, "Alice", _now, _now),
)
conn.commit()
conn.close()

os.environ["OPENDRAFT_DATA_DIR"] = str(_data_dir)
os.environ["COLLAB_JWT_SECRET"] = "sekret"
os.environ["COLLAB_DB_PATH"] = str(_collab_db)
os.environ["FREE_PLAN_FILE_LIMIT"] = "3"  # smaller for fast test
os.environ["MAX_UPLOAD_MB"] = "1"

import jwt  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)


def _auth():
    tok = jwt.encode(
        {"sub": "alice", "email": "alice@ex.com", "type": "access", "exp": int(time.time()) + 120},
        "sekret",
        algorithm="HS256",
    )
    return {"Authorization": f"Bearer {tok}"}


def main():
    # Create a project
    r = client.post("/api/projects/", json={"name": "Test"}, headers=_auth())
    assert r.status_code == 200, r.text

    # Create 3 scripts — all should succeed
    for i in range(3):
        r = client.post(
            "/api/projects/test/scripts/",
            json={"title": f"Script {i}", "format": "json"},
            headers=_auth(),
        )
        assert r.status_code == 200, f"script {i}: {r.status_code} {r.text}"
    print(f"  ok: created {3} scripts within limit")

    # 4th should 402
    r = client.post(
        "/api/projects/test/scripts/",
        json={"title": "Script 4", "format": "json"},
        headers=_auth(),
    )
    assert r.status_code == 402, f"expected 402, got {r.status_code} {r.text}"
    body = r.json()["detail"]
    assert body["error"] == "quota_exceeded"
    assert body["limit"] == 3
    assert body["current"] == 3
    assert body["current_plan"] == "free"
    print(f"  ok: 4th script blocked with 402: {body['message']}")

    # Duplicate should also 402
    # Find a script id
    r = client.get("/api/projects/test/scripts/", headers=_auth())
    script_id = r.json()[0]["id"]
    r = client.post(
        f"/api/projects/test/scripts/{script_id}/duplicate",
        headers=_auth(),
    )
    assert r.status_code == 402, f"duplicate should 402, got {r.status_code}"
    print("  ok: duplicate also blocked")

    assert body["kind"] == "files"

    # Saving an existing script is never blocked, even at the limit
    r = client.put(
        f"/api/projects/test/scripts/{script_id}",
        json={"content": {"type": "doc", "content": [{"type": "action", "content": [{"type": "text", "text": "Still saves."}]}]}},
        headers=_auth(),
    )
    assert r.status_code == 200, f"save at the limit: {r.status_code} {r.text}"
    print("  ok: saving an existing script at the limit still works")

    # Account usage reports the limits
    r = client.get("/api/account/usage", headers=_auth())
    assert r.status_code == 200, r.text
    usage = r.json()
    assert usage["files"] == {"used": 3, "limit": 3}, usage
    assert usage["storage_bytes"]["limit"] is None and usage["storage_bytes"]["used"] > 0, usage
    assert usage["max_upload_bytes"] == 1024 * 1024, usage
    print("  ok: account usage reports files, storage and the upload limit")

    # A batch (opening a project archive) is checked whole before anything is written
    check = lambda **body: client.post("/api/account/check-additions", json=body, headers=_auth())
    r = check(files=1, bytes=100)
    assert r.status_code == 402 and r.json()["detail"]["kind"] == "files", f"{r.status_code} {r.text}"
    assert r.json()["detail"]["error"] == "quota_exceeded"
    r = check(files=0, bytes=100, largest_upload_bytes=100)
    assert r.status_code == 200 and r.json() == {"fits": True}, f"{r.status_code} {r.text}"
    r = check(largest_upload_bytes=1024 * 1024 + 1, bytes=1024 * 1024 + 1)
    assert r.status_code == 402 and r.json()["detail"]["kind"] == "upload", f"{r.status_code} {r.text}"
    r = check(files=-1)
    assert r.status_code == 422, f"negative counts are refused: {r.status_code}"
    r = client.post("/api/account/check-additions", json={"files": 1})
    assert r.status_code == 401, f"signed out: {r.status_code}"
    assert client.get("/api/account/usage", headers=_auth()).json()["files"]["used"] == 3
    print("  ok: a batch over the file or upload limit is refused before it starts")

    # Uploads over MAX_UPLOAD_MB are refused; smaller ones are stored
    r = client.post("/api/projects/test/assets/upload", files={"file": ("big.png", b"x" * (1024 * 1024 + 1), "image/png")}, headers=_auth())
    assert r.status_code == 402 and r.json()["detail"]["kind"] == "upload", f"{r.status_code} {r.text}"
    r = client.post("/api/projects/test/assets/upload", files={"file": ("small.png", b"x" * 1000, "image/png")}, headers=_auth())
    assert r.status_code == 200, f"small upload: {r.status_code} {r.text}"
    print("  ok: oversized upload refused, small upload stored")

    # A plugin can lift or set limits per account
    from app.services.entitlements import CLOUD_FILES, STORAGE_BYTES, Entitlements, set_entitlements_provider
    try:
        set_entitlements_provider(lambda user: Entitlements("studio", "Studio", {CLOUD_FILES: None}))
        r = client.post("/api/projects/test/scripts/", json={"title": "Script 4", "format": "json"}, headers=_auth())
        assert r.status_code == 200, f"lifted limit: {r.status_code} {r.text}"
        assert client.get("/api/account/usage", headers=_auth()).json()["files"]["limit"] is None
        print("  ok: a plugin lifted the file limit")

        set_entitlements_provider(lambda user: Entitlements("studio", "Studio", {CLOUD_FILES: None, STORAGE_BYTES: 10}))
        r = client.post("/api/projects/test/scripts/", json={"title": "Script 5", "format": "json"}, headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["kind"] == "storage", f"{r.status_code} {r.text}"
        assert "Studio" in r.json()["detail"]["message"]
        print("  ok: a plugin's storage limit refused a new script")
        r = client.post("/api/account/check-additions", json={"files": 0, "bytes": 10_000}, headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["kind"] == "storage", f"{r.status_code} {r.text}"
        print("  ok: a batch over the storage limit is refused before it starts")

        def broken(user):
            raise RuntimeError("provider down")
        set_entitlements_provider(broken)
        r = client.post("/api/projects/test/scripts/", json={"title": "Script 6", "format": "json"}, headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["limit"] == 3, f"{r.status_code} {r.text}"
        print("  ok: a failing provider falls back to the server defaults")

        set_entitlements_provider(lambda user: Entitlements("studio", None, {}))
        r = client.post("/api/projects/test/scripts/", json={"title": "Script 7", "format": "json"}, headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["limit"] == 3, f"{r.status_code} {r.text}"
        print("  ok: a plan without a label is ignored")
    finally:
        set_entitlements_provider(None)

    # Restoring a version cannot bring scripts back past the limit.
    r = client.post("/api/projects/", json={"name": "Restore"}, headers=_auth())
    assert r.status_code == 200, r.text
    try:
        set_entitlements_provider(lambda user: Entitlements("studio", "Studio", {CLOUD_FILES: 8}))
        listed = client.get("/api/projects/test/scripts/", headers=_auth()).json()
        have = len(listed)
        made = [client.post("/api/projects/restore/scripts/", json={"title": f"R{i}", "format": "json"}, headers=_auth()).json()["meta"]["id"]
                for i in range(8 - have)]
        r = client.post("/api/projects/restore/versions/checkin", json={"message": "all"}, headers=_auth())
        assert r.status_code == 200, r.text
        version = r.json()["hash"]
        for sid in made:
            assert client.delete(f"/api/projects/restore/scripts/{sid}", headers=_auth()).status_code == 200
        client.post("/api/projects/restore/scripts/", json={"title": "Newer", "format": "json"}, headers=_auth())
        r = client.post(f"/api/projects/restore/versions/restore/{version}", headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["kind"] == "files", f"{r.status_code} {r.text}"
        assert client.get("/api/account/usage", headers=_auth()).json()["files"]["used"] <= 8
        set_entitlements_provider(lambda user: Entitlements("studio", "Studio", {CLOUD_FILES: None}))
        r = client.post(f"/api/projects/restore/versions/restore/{version}", headers=_auth())
        assert r.status_code == 200, r.text
        print("  ok: restoring a version is checked against the file limit")

        # The trash does not count towards storage, so deleting frees space.
        used = client.get("/api/account/usage", headers=_auth()).json()["storage_bytes"]["used"]
        set_entitlements_provider(lambda user: Entitlements("studio", "Studio", {CLOUD_FILES: None, STORAGE_BYTES: used + 600_000}))
        r = client.post("/api/projects/test/assets/upload", files={"file": ("a.png", b"x" * 500_000, "image/png")}, headers=_auth())
        assert r.status_code == 200, r.text
        r = client.post("/api/projects/test/assets/upload", files={"file": ("b.png", b"x" * 500_000, "image/png")}, headers=_auth())
        assert r.status_code == 402 and r.json()["detail"]["kind"] == "storage", r.text
        assert client.delete("/api/projects/test", headers=_auth()).status_code == 200
        r = client.post("/api/projects/restore/assets/upload", files={"file": ("b.png", b"x" * 500_000, "image/png")}, headers=_auth())
        assert r.status_code == 200, f"after deleting, space is free again: {r.status_code} {r.text}"
        print("  ok: deleted items in the trash do not use storage")

        # Version history does not use storage, so deleting a checked-in file frees it.
        before = client.get("/api/account/usage", headers=_auth()).json()["storage_bytes"]["used"]
        assert client.post("/api/projects/restore/versions/checkin", json={"message": "with image"}, headers=_auth()).status_code == 200
        after_checkin = client.get("/api/account/usage", headers=_auth()).json()["storage_bytes"]["used"]
        assert abs(after_checkin - before) < 10_000, (before, after_checkin)
        assets = client.get("/api/projects/restore/assets/", headers=_auth()).json()["assets"]
        assert client.delete(f"/api/projects/restore/assets/{assets[0]['id']}", headers=_auth()).status_code == 200
        freed = client.get("/api/account/usage", headers=_auth()).json()["storage_bytes"]["used"]
        assert before - freed > 400_000, (before, freed)
        print("  ok: version history does not count, deleting a checked-in file frees space")
    finally:
        set_entitlements_provider(None)


if __name__ == "__main__":
    print("Running quota gate tests…")
    try:
        main()
        print("All tests passed.")
    finally:
        shutil.rmtree(_tmp, ignore_errors=True)
