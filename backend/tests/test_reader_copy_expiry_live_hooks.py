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


def test_an_expired_copy_frees_its_slot_and_extending_it_takes_one_again(client, monkeypatch):
    monkeypatch.setattr(config, "READER_COPIES_PER_SCRIPT", 1)
    token = make(client, expires_at=soon())["token"]
    assert client.post("/api/reader-copies", json={"title": "x", "blocks": BLOCKS, "source": {"script_id": "s1"}}).status_code == 402
    expire(client, token)
    other = make(client)["token"]  # the expired copy no longer counts
    # Bringing it back would make two shared copies of a script allowed one.
    refused = client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon(days=30)})
    assert refused.status_code == 402
    assert client.get(f"/api/read/{token}").status_code == 410
    client.delete(f"/api/reader-copies/{other}")
    extended = client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon(days=30)})
    assert extended.status_code == 200 and extended.json()["expired"] is False
    assert client.get(f"/api/read/{token}").status_code == 200
    # Moving the expiry of a copy that still counts needs no slot of its own.
    cleared = client.patch(f"/api/reader-copies/{token}", json={"expires_at": None})
    assert cleared.status_code == 200 and cleared.json()["expires_at"] is None


def test_bringing_back_an_expired_copy_passes_the_plugin_gate(client):
    token = make(client, expires_at=soon())["token"]
    seen = []

    async def gate(**kwargs):
        seen.append(kwargs)
        raise HTTPException(status_code=402, detail="plan")

    plugins.register_hook("quota:check:create_reader_copy", gate)
    assert client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon(days=30)}).status_code == 200
    assert seen == []  # not expired: no new slot, no gate
    expire(client, token)
    assert client.patch(f"/api/reader-copies/{token}", json={"expires_at": soon(days=30)}).status_code == 402
    assert seen[-1]["script_id"] == "s1" and seen[-1]["mode"] == "frozen"


def test_a_change_to_a_copy_deleted_meanwhile_leaves_nothing_behind(client, monkeypatch):
    token = make(client)["token"]
    client.delete(f"/api/reader-copies/{token}")
    paths = copies._paths(token)
    client.delete(f"/api/reader-copies/{token}?permanently=true")
    # As if each change had checked the copy was the writer's just before the delete.
    monkeypatch.setattr(copies, "_owned", lambda owner, t: paths)
    for change in (lambda: copies.set_expiry(WRITER.id, token, None), lambda: copies.revoke(WRITER.id, token)):
        with pytest.raises(KeyError):
            change()
    assert not paths[1].exists()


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


def test_a_note_on_a_live_copy_lands_on_the_paragraph_the_reader_saw(client):
    scripts = save_script(client.root, WRITER.id, "p1", "s1", doc(("action", "First."), ("action", "Maya grips the knife.")))
    token = make(client, mode="live", source={"project_id": "p1", "script_id": "s1"})["token"]
    seen = copies.paragraph_hash("Maya grips the knife.")
    # Saved again after the reader opened it: a new paragraph above theirs.
    (scripts / "s1.json").write_text(json.dumps(doc(
        ("sceneHeading", "INT. KITCHEN - NIGHT"), ("action", "First."), ("action", "Maya grips the knife."),
    )), encoding="utf-8")
    sent = client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "paragraph_hash": seen, "text": "Tense."})
    assert sent.status_code == 200
    note = client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"][0]
    assert (note["paragraph"], note["paragraph_text"]) == (2, "Maya grips the knife.")
    # Rewritten since: the note is refused rather than put on another line.
    (scripts / "s1.json").write_text(json.dumps(doc(("action", "First."), ("action", "Maya drops the knife."))), encoding="utf-8")
    changed = client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "paragraph_hash": seen, "text": "Tense."})
    assert changed.status_code == 409 and changed.json()["detail"]["error"] == "changed"
    assert client.get(f"/api/reader-copies/{token}/feedback").json()["feedback_count"] == 1


def test_a_live_copy_of_a_project_with_a_long_name_can_be_made(client):
    project = "a-" + "long-project-name-" * 10  # 182 characters, as _slugify can make
    save_script(client.root, WRITER.id, project, "s1", doc(("action", "Here.")))
    made = make(client, mode="live", source={"project_id": project, "script_id": "s1"})
    assert made["source"]["project_id"] == project
    assert client.get(f"/api/read/{made['token']}").status_code == 200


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


class EmailProvider(Provider):
    """A provider that matches the writer by email, as some hosts do."""

    def shared_project(self, user, key):
        if isinstance(self.shared, Exception):
            raise self.shared
        return self.shared if self.shared and user.email == WRITER.email and key == self.shared.key else None


def test_a_live_shared_copy_is_read_as_its_writer_when_their_account_cannot_be_looked_up(client, monkeypatch):
    from app.services import reader_copy_source

    monkeypatch.setattr(reader_copy_source, "get_user_by_id", lambda user_id: None)  # collab DB elsewhere
    save_script(client.root, "owner-9", "theirs", "s1", doc(("action", "Shared text.")))
    shared = SharedProject(key="k1", owner_id="owner-9", owner_name="Owner", project_id="theirs", role="viewer")
    provider = EmailProvider(shared)
    shared_projects.set_shared_projects_provider(provider)
    token = make(client, mode="live", source={"project_id": "~k1", "script_id": "s1"})["token"]
    assert client.get(f"/api/read/{token}").json()["blocks"] == [{"type": "action", "text": "Shared text."}]
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Hi"}).status_code == 200
    # The provider failing for a moment is not the share being withdrawn.
    provider.shared = RuntimeError("provider down")
    assert client.get(f"/api/read/{token}").status_code == 503
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Hi"}).status_code == 503
    provider.shared = shared
    assert client.get(f"/api/read/{token}").status_code == 200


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
