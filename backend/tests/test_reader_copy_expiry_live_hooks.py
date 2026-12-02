"""Reader copies: expiry, live copies read from their script, and the plugin
hooks around making, opening and stopping them."""

import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import config, plugins
from app.api import auth, reader_copies
from app.dependencies import require_verified_user
from app.services import reader_copy_service as copies
from app.services import shared_projects
from app.services.auth_service import AuthUser
from app.services.shared_projects import SharedProject

WRITER = AuthUser(id="writer-1", email="w@example.invalid", display_name="Writer", email_verified=True)
OTHER = AuthUser(id="writer-2", email="o@example.invalid", display_name="Other", email_verified=True)
BLOCKS = [
    {"type": "sceneHeading", "text": "INT. KITCHEN - NIGHT"},
    {"type": "action", "text": "Maya grips the knife."},
]


def doc(*paragraphs):
    return {"type": "doc", "content": [
        {"type": kind, "content": [{"type": "text", "text": text}]} for kind, text in paragraphs
    ]}


def soon(**delta):
    return (datetime.now(timezone.utc) + timedelta(**(delta or {"days": 7}))).isoformat()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "PROJECTS_DIR_BASE", tmp_path)
    monkeypatch.setattr(reader_copies, "feedback_rate_limit", reader_copies._RateLimit(1000, 60))
    monkeypatch.setattr(plugins, "_hooks", {})
    app = FastAPI()
    app.include_router(reader_copies.router, prefix="/api/reader-copies")
    app.include_router(reader_copies.public_router, prefix="/api/read")
    who = {"user": WRITER}
    app.dependency_overrides[require_verified_user] = lambda: who["user"]
    test = TestClient(app)
    test.who = who  # type: ignore[attr-defined]
    test.root = tmp_path  # type: ignore[attr-defined]
    yield test
    shared_projects.set_shared_projects_provider(None)


def save_script(root, owner, project, script, content):
    scripts = root / "users" / owner / project / "scripts"
    scripts.mkdir(parents=True, exist_ok=True)
    (scripts / f"{script}.meta.json").write_text(json.dumps({"id": script, "title": "Pilot"}), encoding="utf-8")
    (scripts / f"{script}.json").write_text(json.dumps(content), encoding="utf-8")
    return scripts


def make(client, **extra):
    body = {"title": "Pilot", "blocks": BLOCKS, "source": {"script_id": "s1"}, **extra}
    response = client.post("/api/reader-copies", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def expire(client, token):
    """Move a copy's expiry into the past, as time passing would."""
    meta_path = client.root / "reader_copies" / f"{token}.meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta["expires_at"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    meta_path.write_text(json.dumps(meta), encoding="utf-8")


# ── Expiry ──────────────────────────────────────────────────────────────

def test_a_copy_has_no_expiry_unless_one_is_set(client):
    made = make(client)
    assert (made["mode"], made["expires_at"], made["expired"]) == ("frozen", None, False)
    timed = make(client, expires_at=soon())
    assert timed["expires_at"] and not timed["expired"]


@pytest.mark.parametrize("expires_at,status", [
    ((datetime.now(timezone.utc) - timedelta(days=1)).isoformat(), 400),
    ("2030-01-01T00:00:00", 422),  # no time zone
])
def test_an_expiry_must_lie_ahead_and_carry_a_time_zone(client, expires_at, status):
    body = {"title": "x", "blocks": BLOCKS, "source": {"script_id": "s1"}, "expires_at": expires_at}
    assert client.post("/api/reader-copies", json=body).status_code == status


def test_an_expired_link_says_so_and_takes_no_feedback(client):
    token = make(client, expires_at=soon())["token"]
    expire(client, token)
    read = client.get(f"/api/read/{token}")
    assert read.status_code == 410 and read.json()["detail"]["error"] == "expired"
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Late"}).status_code == 410
    listed = client.get("/api/reader-copies").json()[0]
    assert listed["expired"] is True and listed["revoked_at"] is None


def test_an_expired_copy_frees_its_slot_and_extending_it_brings_the_link_back(client, monkeypatch):
    monkeypatch.setattr(config, "READER_COPIES_PER_SCRIPT", 1)
    token = make(client, expires_at=soon())["token"]
    assert client.post("/api/reader-copies", json={"title": "x", "blocks": BLOCKS, "source": {"script_id": "s1"}}).status_code == 402
    expire(client, token)
    make(client)  # the expired copy no longer counts
    extended = client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon(days=30)})
    assert extended.status_code == 200 and extended.json()["expired"] is False
    assert client.get(f"/api/read/{token}").status_code == 200
    cleared = client.patch(f"/api/reader-copies/{token}", json={"expires_at": None})
    assert cleared.json()["expires_at"] is None


def test_only_the_writer_sets_the_expiry_of_a_shared_copy(client):
    token = make(client)["token"]
    assert client.patch(f"/api/reader-copies/{token}", json={}).status_code == 422  # null must be explicit
    client.who["user"] = OTHER
    assert client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon()}).status_code == 404
    client.who["user"] = WRITER
    client.delete(f"/api/reader-copies/{token}")
    assert client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon()}).status_code == 400


# ── Live copies ─────────────────────────────────────────────────────────

def test_a_live_copy_shows_the_script_as_last_saved(client):
    scripts = save_script(client.root, WRITER.id, "p1", "s1", doc(("sceneHeading", "INT. HALL - DAY")))
    made = make(client, mode="live", blocks=None, source={"project_id": "p1", "script_id": "s1"})
    assert (made["mode"], made["paragraphs"]) == ("live", 1)
    assert not (client.root / "reader_copies" / f"{made['token']}.json").exists()
    first = client.get(f"/api/read/{made['token']}").json()
    assert first["mode"] == "live" and first["blocks"] == [{"type": "sceneHeading", "text": "INT. HALL - DAY"}]
    (scripts / "s1.json").write_text(json.dumps(doc(("sceneHeading", "INT. HALL - NIGHT"), ("action", "Rain."))), encoding="utf-8")
    assert [b["text"] for b in client.get(f"/api/read/{made['token']}").json()["blocks"]] == ["INT. HALL - NIGHT", "Rain."]


def test_a_frozen_copy_stays_as_it_was_when_the_script_changes(client):
    scripts = save_script(client.root, WRITER.id, "p1", "s1", doc(("action", "Before.")))
    token = make(client, blocks=[{"type": "action", "text": "Before."}], source={"project_id": "p1", "script_id": "s1"})["token"]
    (scripts / "s1.json").write_text(json.dumps(doc(("action", "After."))), encoding="utf-8")
    assert client.get(f"/api/read/{token}").json()["blocks"] == [{"type": "action", "text": "Before."}]


def test_feedback_on_a_live_copy_keeps_the_paragraph_it_was_left_on(client):
    scripts = save_script(client.root, WRITER.id, "p1", "s1", doc(("action", "Original line.")))
    token = make(client, mode="live", source={"project_id": "p1", "script_id": "s1"})["token"]
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Nice."}).status_code == 200
    (scripts / "s1.json").write_text(json.dumps(doc(("action", "Rewritten line."))), encoding="utf-8")
    note = client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"][0]
    assert note["paragraph_text"] == "Original line."
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "text": "No such"}).status_code == 400


def test_a_live_copy_stops_showing_once_its_script_is_gone(client):
    scripts = save_script(client.root, WRITER.id, "p1", "s1", doc(("action", "Here.")))
    token = make(client, mode="live", source={"project_id": "p1", "script_id": "s1"})["token"]
    (scripts / "s1.meta.json").unlink()  # deleted, or moved to the trash
    assert client.get(f"/api/read/{token}").status_code == 404
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Hi"}).status_code == 404


@pytest.mark.parametrize("source", [
    {"script_id": "s1"},                                 # no project
    {"project_id": "p1", "script_id": "missing"},        # no such script
    {"project_id": "..", "script_id": "s1"},             # not a single path part
    {"project_id": "p1/../../writer-2/p1", "script_id": "s1"},
])
def test_a_live_copy_is_only_made_of_a_saved_script_the_writer_owns(client, source):
    save_script(client.root, WRITER.id, "p1", "s1", doc(("action", "Mine.")))
    save_script(client.root, OTHER.id, "p1", "s1", doc(("action", "Theirs.")))
    body = {"title": "x", "mode": "live", "source": source}
    assert client.post("/api/reader-copies", json=body).status_code == 400


def test_a_frozen_copy_still_needs_its_paragraphs(client):
    assert client.post("/api/reader-copies", json={"title": "x", "source": {"script_id": "s1"}}).status_code == 422


class Provider:
    def __init__(self, shared):
        self.shared = shared

    def shared_with(self, user):
        return [self.shared] if self.shared else []

    def shared_project(self, user, key):
        return self.shared if self.shared and user.id == WRITER.id and key == self.shared.key else None

    def live_script_ids(self, user, owner_id, project_id):
        return []

    def join(self, user, owner_id, project_id, script_id):
        return None


def test_a_live_copy_of_a_shared_script_lasts_while_the_writer_can_read_it(client):
    save_script(client.root, "owner-9", "theirs", "s1", doc(("action", "Shared text.")))
    provider = Provider(SharedProject(key="k1", owner_id="owner-9", owner_name="Owner", project_id="theirs", role="viewer"))
    shared_projects.set_shared_projects_provider(provider)
    token = make(client, mode="live", source={"project_id": "~k1", "script_id": "s1"})["token"]
    assert client.get(f"/api/read/{token}").json()["blocks"] == [{"type": "action", "text": "Shared text."}]
    provider.shared = SharedProject(key="k1", owner_id="owner-9", owner_name="Owner", project_id="theirs",
                                    role="viewer", script_ids=frozenset({"other"}))
    assert client.get(f"/api/read/{token}").status_code == 404  # this script no longer shared with them
    provider.shared = None
    assert client.get(f"/api/read/{token}").status_code == 404  # the project no longer shared


def test_the_server_reads_a_script_as_the_app_does():
    content = {"type": "doc", "content": [
        {"type": "titlePageTitle", "content": [{"type": "text", "text": "TITLE"}]},
        {"type": "sceneHeading", "content": [{"type": "text", "text": "EXT. ROOF"}]},
        {"type": "note", "content": [{"type": "text", "text": "private"}]},
        {"type": "section", "content": [{"type": "text", "text": "ACT ONE"}]},
        {"type": "action", "content": []},
        {"type": "dualDialogue", "content": [
            {"type": "dualDialogueColumn", "content": [{"type": "dialogue", "content": [{"type": "text", "text": "Left"}]}]},
            {"type": "dualDialogueColumn", "content": [{"type": "dialogue", "content": [{"type": "text", "text": "Right"}]}]},
        ]},
        {"type": "dialogue", "content": [
            {"type": "text", "text": "One"}, {"type": "hardBreak"}, {"type": "text", "text": "Two"},
        ]},
    ], "_notes": {"ignored": True}}
    assert copies.blocks_from_content(content) == [
        {"type": "sceneHeading", "text": "EXT. ROOF"},
        {"type": "dialogue", "text": "Left"},
        {"type": "dialogue", "text": "Right"},
        {"type": "dialogue", "text": "One\nTwo"},
    ]
    assert copies.blocks_from_content({}) == []


# ── Hooks ───────────────────────────────────────────────────────────────

def test_hooks_hear_of_copies_made_opened_and_stopped(client):
    heard = []
    plugins.register_hook("quota:check:create_reader_copy", lambda **kw: heard.append(("gate", kw["project_id"], kw["mode"])))
    plugins.register_hook("reader_copy:created", lambda **kw: heard.append(("created", kw["token"], kw["mode"])))
    plugins.register_hook("reader_copy:opened", lambda **kw: heard.append(("opened", kw["token"])))
    plugins.register_hook("reader_copy:revoked", lambda **kw: heard.append(("revoked", kw["token"], kw["permanently"])))
    token = make(client, source={"project_id": "p1", "script_id": "s1"})["token"]
    client.get(f"/api/read/{token}")
    client.delete(f"/api/reader-copies/{token}")
    client.delete(f"/api/reader-copies/{token}?permanently=true")
    assert heard == [
        ("gate", "p1", "frozen"), ("created", token, "frozen"), ("opened", token),
        ("revoked", token, False), ("revoked", token, True),
    ]


def test_an_open_gate_can_refuse_a_reader_after_core_finds_the_copy(client):
    calls = []

    def gate(token, request, action, **_):
        calls.append(action)
        if request.headers.get("x-pass") != "yes":
            raise HTTPException(401, {"error": "access_check"})

    plugins.register_hook("reader_copy:check:open", gate)
    token = make(client)["token"]
    assert client.get(f"/api/read/{token}").status_code == 401
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "x"}).status_code == 401
    assert client.get(f"/api/read/{token}", headers={"x-pass": "yes"}).status_code == 200
    assert calls == ["read", "feedback", "read"]
    # Core's own answers come first: a missing or expired copy never reaches the gate.
    assert client.get("/api/read/" + "a" * 43).status_code == 404
    timed = make(client, expires_at=soon())["token"]
    expire(client, timed)
    assert client.get(f"/api/read/{timed}").status_code == 410
    assert calls == ["read", "feedback", "read"]


def test_a_host_can_stop_every_copy_of_a_project_or_script(client):
    heard = []
    plugins.register_hook("reader_copy:revoked", lambda **kw: heard.append(kw["token"]))
    a = make(client, source={"project_id": "p1", "script_id": "s1"})["token"]
    b = make(client, source={"project_id": "p1", "script_id": "s2"})["token"]
    c = make(client, source={"project_id": "p2", "script_id": "s1"})["token"]
    import asyncio
    stopped = asyncio.run(reader_copies.stop_sharing_source(WRITER.id, project_id="p1", script_id="s2"))
    assert stopped == [b] and heard == [b]
    assert sorted(asyncio.run(reader_copies.stop_sharing_source(WRITER.id, project_id="p1"))) == [a]
    assert client.get(f"/api/read/{c}").status_code == 200
    with pytest.raises(copies.ReaderCopyError):
        copies.revoke_for_source(WRITER.id)


def test_account_deletion_reports_the_copies_it_deleted(client, tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "PROJECTS_DIR_BASE", tmp_path)
    token = make(client)["token"]
    assert auth._wipe_user_projects(WRITER.id) == [token]
