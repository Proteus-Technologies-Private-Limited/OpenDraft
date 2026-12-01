"""Projects shared with another account, through a registered provider.

Covers the shared project list, what each role may do, hidden scripts, scripts
that open in a live session (and refuse direct saves, the owner's included),
limits counted against the owner, and a missing or failing provider.

Run from project root:
    venv/bin/python test-script/test_shared_projects.py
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

_tmp = Path(tempfile.mkdtemp(prefix="opendraft-shared-"))
_data_dir = _tmp / "backend_data"
_data_dir.mkdir()
_collab_db = _tmp / "collab.sqlite3"
_now = time.strftime("%Y-%m-%dT%H:%M:%S")
with sqlite3.connect(_collab_db) as conn:
    conn.execute("""CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL,
        email_verified INTEGER DEFAULT 0, password_hash TEXT, google_id TEXT UNIQUE,
        display_name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)""")
    for uid in ("alice", "bob", "carol", "dave"):
        conn.execute("INSERT INTO users VALUES (?,?,?,?,?,?,?,?)",
                     (uid, f"{uid}@ex.com", 1, None, None, uid.title(), _now, _now))

os.environ["OPENDRAFT_DATA_DIR"] = str(_data_dir)
os.environ["COLLAB_JWT_SECRET"] = "sekret"
os.environ["COLLAB_DB_PATH"] = str(_collab_db)
os.environ["FREE_PLAN_FILE_LIMIT"] = "4"

import jwt  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.config import user_projects_dir  # noqa: E402
from app.services import shared_projects  # noqa: E402
from app.services.shared_projects import LiveJoin, SharedProject  # noqa: E402

client = TestClient(app)


def auth(uid: str) -> dict:
    token = jwt.encode({"sub": uid, "email": f"{uid}@ex.com", "type": "access", "exp": int(time.time()) + 300},
                       "sekret", algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


def ok(reply, status=200):
    assert reply.status_code == status, (reply.status_code, reply.text)
    return reply.json() if reply.content else None


DOC = {"type": "doc", "content": [{"type": "action", "content": [{"type": "text", "text": "Text."}]}]}


class FakeProvider:
    def __init__(self):
        self.shares = {}
        self.live = set()

    def shared_with(self, user):
        return [s for (uid, _), s in self.shares.items() if uid == user.id]

    def shared_project(self, user, key):
        return self.shares.get((user.id, key))

    def live_script_ids(self, user, owner_id, project_id):
        return {sid for (owner, project, sid) in self.live if (owner, project) == (owner_id, project_id)}

    def join(self, user, owner_id, project_id, script_id):
        if (owner_id, project_id, script_id) in self.live:
            return LiveJoin(collab_token=f"token-{user.id}-{script_id}")
        return None


def main():
    # Alice owns "film"; Bob has a project of his own with the same id.
    ok(client.post("/api/projects/", json={"name": "Film"}, headers=auth("alice")))
    s1 = ok(client.post("/api/projects/film/scripts/", json={"title": "One", "content": DOC}, headers=auth("alice")))["meta"]["id"]
    s2 = ok(client.post("/api/projects/film/scripts/", json={"title": "Two", "content": DOC}, headers=auth("alice")))["meta"]["id"]
    ok(client.post("/api/projects/", json={"name": "Film"}, headers=auth("bob")))

    # Without a provider nothing is shared.
    assert all(not p["id"].startswith("~") for p in ok(client.get("/api/projects/", headers=auth("bob")))["projects"])
    ok(client.get("/api/projects/~k1", headers=auth("bob")), 404)

    provider = FakeProvider()
    provider.shares[("bob", "k1")] = SharedProject("k1", "alice", "Alice", "film", "editor", can_create_scripts=True)
    provider.shares[("carol", "k2")] = SharedProject("k2", "alice", "Alice", "film", "viewer", script_ids=frozenset({s1}))
    provider.live.add(("alice", "film", s1))
    shared_projects.set_shared_projects_provider(provider)
    try:
        # The list shows Bob's own Film and Alice's, without a clash.
        projects = {p["id"]: p for p in ok(client.get("/api/projects/", headers=auth("bob")))["projects"]}
        assert projects["film"].get("shared") is None
        assert projects["~k1"]["name"] == "Film" and projects["~k1"]["shared"] == {
            "owner_name": "Alice", "role": "editor", "can_create_scripts": True}
        project = ok(client.get("/api/projects/~k1", headers=auth("bob")))
        assert project["id"] == "~k1" and project["shared"]["role"] == "editor"
        assert ok(client.get("/api/projects/film", headers=auth("bob"))).get("shared") is None
        print("  ok: shared project listed beside the caller's own")

        scripts = {s["id"]: s for s in ok(client.get("/api/projects/~k1/scripts/", headers=auth("bob")))}
        assert set(scripts) == {s1, s2} and scripts[s1]["live"] and not scripts[s2]["live"]
        assert ok(client.get(f"/api/projects/~k1/scripts/{s2}", headers=auth("bob")))["content"]["content"]
        assert ok(client.post(f"/api/projects/~k1/scripts/{s1}/join", headers=auth("bob"))) == {"collab_token": f"token-bob-{s1}"}
        ok(client.post(f"/api/projects/~k1/scripts/{s2}/join", headers=auth("bob")), 404)
        print("  ok: an editor reads scripts and joins the live one")

        # Owner-only actions are refused.
        for method, url, body in [
            ("PUT", f"/api/projects/~k1/scripts/{s2}", {"content": DOC}),
            ("PUT", f"/api/projects/~k1/scripts/{s2}", {"title": "Renamed"}),
            ("DELETE", f"/api/projects/~k1/scripts/{s2}", None),
            ("PUT", "/api/projects/~k1", {"name": "Mine now"}),
            ("DELETE", "/api/projects/~k1", None),
            ("POST", "/api/projects/~k1/versions/checkin", {"message": "x"}),
            ("POST", f"/api/projects/~k1/scripts/{s2}/duplicate", None),
        ]:
            reply = client.request(method, url, json=body, headers=auth("bob"))
            assert reply.status_code == 403, (method, url, reply.status_code, reply.text)
            assert reply.json()["detail"]["error"] == "forbidden_in_shared_project"
        assert (user_projects_dir("alice") / "film").exists()
        print("  ok: rename, delete, direct saves and check-ins stay with the owner")

        # Editors change locations; a new script lands in the owner's project
        # and counts against the owner's limit (4), not the editor's.
        ok(client.post("/api/projects/~k1/locations/", json={"name": "KITCHEN"}, headers=auth("bob")))
        made = ok(client.post("/api/projects/~k1/scripts/", json={"title": "Three"}, headers=auth("bob")))["meta"]["id"]
        assert (user_projects_dir("alice") / "film" / "scripts" / f"{made}.json").exists()
        assert not (user_projects_dir("bob") / "film" / "scripts" / f"{made}.json").exists()
        ok(client.post("/api/projects/~k1/scripts/", json={"title": "Four"}, headers=auth("bob")))
        reply = client.post("/api/projects/~k1/scripts/", json={"title": "Five"}, headers=auth("bob"))
        assert reply.status_code == 402 and reply.json()["detail"]["kind"] == "files", reply.text
        print("  ok: editor adds scripts to the owner's project, within the owner's limit")

        # A viewer sees only the scripts shared with them and changes nothing.
        assert [s["id"] for s in ok(client.get("/api/projects/~k2/scripts/", headers=auth("carol")))] == [s1]
        ok(client.get(f"/api/projects/~k2/scripts/{s2}", headers=auth("carol")), 404)
        ok(client.get("/api/projects/~k2/versions/", headers=auth("carol")), 403)
        ok(client.post("/api/projects/~k2/locations/", json={"name": "HALL"}, headers=auth("carol")), 403)
        ok(client.post("/api/projects/~k2/scripts/", json={"title": "Nope"}, headers=auth("carol")), 403)
        print("  ok: a viewer sees only their scripts and changes nothing")

        # Others cannot reach it, by another user's key or a made-up one.
        for key in ("k1", "k2", "nope", "a.b", "-" * 65):
            assert client.get(f"/api/projects/~{key}", headers=auth("dave")).status_code == 404, key
        traversal = client.get("/api/projects/~..%2F..%2Falice%2Ffilm", headers=auth("dave"))
        assert "name" not in traversal.json() and "Film" not in traversal.text, traversal.text
        ok(client.get("/api/projects/~k1", headers=auth("carol")), 404)
        print("  ok: people it was not shared with get 404")

        # The owner's own live script refuses direct saves; others save as usual.
        reply = client.put(f"/api/projects/film/scripts/{s1}", json={"content": DOC}, headers=auth("alice"))
        assert reply.status_code == 409 and reply.json()["detail"]["error"] == "script_is_live", reply.text
        reply = client.put(f"/api/projects/film/scripts/{s1}/offline-content",
                           json={"content": DOC, "expected_content_revision": "0" * 64}, headers=auth("alice"))
        assert reply.status_code == 409, reply.text
        ok(client.put(f"/api/projects/film/scripts/{s2}", json={"content": DOC}, headers=auth("alice")))
        ok(client.put(f"/api/projects/film/scripts/{s1}", json={"title": "One, renamed"}, headers=auth("alice")))
        assert ok(client.get(f"/api/projects/film/scripts/{s1}", headers=auth("alice")))["live"] is True
        assert ok(client.post(f"/api/projects/film/scripts/{s1}/join", headers=auth("alice")))["collab_token"]
        print("  ok: the owner's live script opens live and refuses direct saves")

        # Uploads in a shared project count against the owner's storage.
        from app.services.entitlements import STORAGE_BYTES, Entitlements, set_entitlements_provider
        used = ok(client.get("/api/account/usage", headers=auth("alice")))["storage_bytes"]["used"]
        set_entitlements_provider(lambda u: Entitlements("p", "Plan", {STORAGE_BYTES: used + 100_000} if u.id == "alice" else {STORAGE_BYTES: None}))
        try:
            reply = client.post("/api/projects/~k1/assets/upload", files={"file": ("a.png", b"x" * 200_000, "image/png")}, headers=auth("bob"))
            assert reply.status_code == 402 and reply.json()["detail"]["kind"] == "storage", reply.text
            ok(client.post("/api/projects/film/assets/upload", files={"file": ("b.png", b"x" * 200_000, "image/png")}, headers=auth("bob")))
        finally:
            set_entitlements_provider(None)
        print("  ok: an editor's upload counts against the owner's storage")

        # An editor who sees only some scripts cannot find locations in all of them.
        provider.shares[("dave", "k3")] = SharedProject("k3", "alice", "Alice", "film", "editor", script_ids=frozenset({s1}))
        ok(client.post("/api/projects/~k3/locations/discover", headers=auth("dave")), 403)
        ok(client.post("/api/projects/~k1/locations/discover", headers=auth("bob")))
        print("  ok: finding locations needs every script")

        # While the provider cannot say what is live, saves wait instead of overwriting.
        class Down(FakeProvider):
            def live_script_ids(self, user, owner_id, project_id):
                raise RuntimeError("sharing service down")
        shared_projects.set_shared_projects_provider(Down())
        reply = client.put(f"/api/projects/film/scripts/{s2}", json={"content": DOC}, headers=auth("alice"))
        assert reply.status_code == 503 and reply.json()["detail"]["error"] == "sharing_unavailable", reply.text
        shared_projects.set_shared_projects_provider(provider)
        print("  ok: saves wait while the provider is unavailable")

        # Bad provider data and failures share nothing.
        provider.shares[("dave", "bad")] = SharedProject("bad", "alice", "Alice", "../alice", "editor")
        ok(client.get("/api/projects/~bad", headers=auth("dave")), 404)
        assert all(p["id"] != "~bad" for p in ok(client.get("/api/projects/", headers=auth("dave")))["projects"])

        class Broken(FakeProvider):
            def shared_project(self, user, key):
                raise RuntimeError("sharing service down")
        shared_projects.set_shared_projects_provider(Broken())
        ok(client.get("/api/projects/~k1", headers=auth("bob")), 404)
        ok(client.get("/api/projects/film", headers=auth("alice")))
        print("  ok: invalid or failing providers share nothing")
    finally:
        shared_projects.set_shared_projects_provider(None)


if __name__ == "__main__":
    print("Running shared project tests…")
    try:
        main()
        print("All tests passed.")
    finally:
        shutil.rmtree(_tmp, ignore_errors=True)
