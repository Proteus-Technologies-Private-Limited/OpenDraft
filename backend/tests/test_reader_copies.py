"""Frozen reader copies: made and revoked by the writer, read and commented on
by anyone with the link, and nothing more."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from filelock import Timeout as FileLockTimeout

from app import config
from app.api import auth, reader_copies
from app.middleware.body_limit import BodySizeLimitMiddleware
from app.dependencies import require_verified_user
from app.services import reader_copy_service as copies
from app.services.auth_service import AuthUser

WRITER = AuthUser(id="writer-1", email="w@example.invalid", display_name="Writer", email_verified=True)
OTHER = AuthUser(id="writer-2", email="o@example.invalid", display_name="Other", email_verified=True)
BLOCKS = [
    {"type": "sceneHeading", "text": "INT. KITCHEN - NIGHT"},
    {"type": "action", "text": "Maya grips the knife."},
    {"type": "character", "text": "MAYA"},
    {"type": "dialogue", "text": "You came back."},
]


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "PROJECTS_DIR_BASE", tmp_path)
    monkeypatch.setattr(reader_copies, "feedback_rate_limit", reader_copies._RateLimit(1000, 60))
    app = FastAPI()
    app.add_middleware(BodySizeLimitMiddleware, limits=reader_copies.BODY_LIMITS)
    app.include_router(reader_copies.router, prefix="/api/reader-copies")
    app.include_router(reader_copies.public_router, prefix="/api/read")
    who = {"user": WRITER}
    app.dependency_overrides[require_verified_user] = lambda: who["user"]
    test = TestClient(app)
    test.who = who  # type: ignore[attr-defined]
    return test


def make(client, script_id="s1", **extra):
    body = {"title": "Pilot", "blocks": BLOCKS, "source": {"script_id": script_id}, **extra}
    response = client.post("/api/reader-copies", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_a_copy_is_readable_by_its_link_alone(client):
    made = make(client, source={"project_id": "p1", "script_id": "s1"})
    assert len(made["token"]) >= 32
    assert made["paragraphs"] == 4
    assert made["source"] == {"project_id": "p1", "script_id": "s1"}
    read = client.get(f"/api/read/{made['token']}")
    assert read.status_code == 200
    assert read.json()["blocks"] == BLOCKS
    assert read.json()["title"] == "Pilot"


def test_feedback_can_be_on_words_of_a_paragraph_or_the_whole_script(client):
    token = make(client)["token"]
    url = f"/api/read/{token}/feedback"
    assert client.post(url, json={"paragraph": 1, "text": "Which?", "quote": "knife", "quote_start": 15}).status_code == 200
    assert client.post(url, json={"text": "Loved it."}).status_code == 200
    on_words, on_script = client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"]
    assert (on_words["paragraph_text"], on_words["quote"], on_words["quote_start"]) == ("Maya grips the knife.", "knife", 15)
    assert (on_script["paragraph"], on_script["paragraph_text"], on_script["text"]) == (None, None, "Loved it.")
    assert "quote" not in on_script


@pytest.mark.parametrize("bad", [
    {"paragraph": 1, "quote": "spoon"},
    {"quote": "knife"},
    {"paragraph": 1, "quote": ""},
    {"paragraph": 1, "quote": " "},
    {"paragraph": 1, "quote": "x" * (copies.MAX_QUOTED + 1)},
    {"paragraph": 1, "quote": "knife", "quote_start": -1},
])
def test_selected_words_must_be_in_the_paragraph(client, bad):
    token = make(client)["token"]
    assert client.post(f"/api/read/{token}/feedback", json={"text": "Hm", **bad}).status_code in (400, 422)
    assert client.get("/api/reader-copies").json()[0]["feedback_count"] == 0


def test_feedback_goes_to_the_writer_with_its_paragraph(client):
    token = make(client)["token"]
    sent = client.post(f"/api/read/{token}/feedback", json={"paragraph": 3, "text": "  Lovely line. ", "name": "Ana"})
    assert sent.status_code == 200
    assert set(sent.json()) == {"id", "created_at"}
    feedback = client.get(f"/api/reader-copies/{token}/feedback").json()
    assert feedback["feedback_count"] == 1
    item = feedback["feedback"][0]
    assert (item["paragraph"], item["text"], item["name"], item["paragraph_text"]) == (3, "Lovely line.", "Ana", "You came back.")
    assert client.get("/api/reader-copies").json()[0]["feedback_count"] == 1


@pytest.mark.parametrize("body", [
    {"paragraph": 4, "text": "out of range"},
    {"paragraph": -1, "text": "negative"},
    {"paragraph": 0, "text": "   "},
])
def test_feedback_that_does_not_fit_is_refused(client, body):
    token = make(client)["token"]
    assert client.post(f"/api/read/{token}/feedback", json=body).status_code == 400


@pytest.mark.parametrize("body", [
    {"paragraph": 0, "text": "x" * (copies.MAX_FEEDBACK_TEXT + 1)},
    {"paragraph": 0, "text": "ok", "name": "n" * (copies.MAX_NAME + 1)},
])
def test_oversized_feedback_fields_are_refused(client, body):
    token = make(client)["token"]
    assert client.post(f"/api/read/{token}/feedback", json=body).status_code == 422


@pytest.mark.parametrize("chunked", [False, True])
def test_an_oversized_feedback_body_is_refused_while_it_arrives(client, chunked):
    token = make(client)["token"]

    def body():
        for _ in range(4):
            yield b"x" * 65536

    if chunked:
        sent = client.post(f"/api/read/{token}/feedback", content=body(), headers={"content-type": "application/json"})
    else:
        huge = '{"paragraph": 0, "text": "' + "x" * reader_copies.MAX_FEEDBACK_BODY + '"}'
        sent = client.post(f"/api/read/{token}/feedback", content=huge, headers={"content-type": "application/json"})
    assert sent.status_code == 413
    assert client.get(f"/api/reader-copies/{token}/feedback").json()["feedback_count"] == 0


def test_revoking_stops_the_link_and_keeps_the_feedback(client, tmp_path):
    token = make(client)["token"]
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "text": "Tighten this."})
    revoked = client.delete(f"/api/reader-copies/{token}")
    assert revoked.status_code == 200 and revoked.json()["revoked_at"]
    assert client.get(f"/api/read/{token}").status_code == 404
    assert client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "text": "Late"}).status_code == 404
    # The paragraphs are gone from disk, the feedback is still the writer's to read.
    assert not (tmp_path / "reader_copies" / f"{token}.json").exists()
    assert client.get(f"/api/reader-copies/{token}/feedback").json()["feedback_count"] == 1


def test_only_its_writer_sees_or_revokes_a_copy(client):
    token = make(client)["token"]
    client.who["user"] = OTHER
    assert client.get("/api/reader-copies").json() == []
    assert client.get(f"/api/reader-copies/{token}/feedback").status_code == 404
    assert client.delete(f"/api/reader-copies/{token}").status_code == 404
    assert client.get(f"/api/read/{token}").status_code == 200


@pytest.mark.parametrize("token", ["short", "../../etc/passwd", "a" * 31, "x/" + "a" * 40])
def test_a_token_is_never_a_path(client, token):
    assert client.get(f"/api/read/{token}").status_code == 404


@pytest.mark.parametrize("blocks,status", [
    ([], 400),
    ([{"type": "bad type!", "text": "x"}], 400),
    ([{"type": "action", "text": "x" * (copies.MAX_BLOCK_TEXT + 1)}], 413),
])
def test_a_copy_that_does_not_fit_is_refused(client, blocks, status):
    body = {"title": "x", "blocks": blocks, "source": {"script_id": "s1"}}
    assert client.post("/api/reader-copies", json=body).status_code == status


@pytest.mark.parametrize("source", [None, {}, {"project_id": "p1"}, {"script_id": ""}])
def test_a_copy_needs_the_script_it_came_from(client, source):
    body = {"title": "x", "blocks": BLOCKS, **({} if source is None else {"source": source})}
    assert client.post("/api/reader-copies", json=body).status_code == 422


def test_shared_copies_are_limited_per_script_and_stopping_one_frees_a_slot(client, monkeypatch):
    monkeypatch.setattr(config, "READER_COPIES_PER_SCRIPT", 2)
    first = make(client)["token"]
    client.post(f"/api/read/{first}/feedback", json={"paragraph": 0, "text": "Keep me."})
    make(client)
    refused = client.post("/api/reader-copies", json={"title": "x", "blocks": BLOCKS, "source": {"script_id": "s1"}})
    assert refused.status_code == 402
    detail = refused.json()["detail"]
    assert (detail["error"], detail["limit"], detail["current"]) == ("quota_exceeded", 2, 2)
    assert detail["kind"] == "reader_copies_script"
    make(client, script_id="s2")  # another script has its own allowance
    client.delete(f"/api/reader-copies/{first}")
    make(client)
    assert client.get(f"/api/reader-copies/{first}/feedback").json()["feedback_count"] == 1


def test_shared_copies_are_limited_per_user(client, monkeypatch):
    monkeypatch.setattr(config, "READER_COPIES_PER_USER", 2)
    make(client, script_id="a")
    make(client, script_id="b")
    refused = client.post("/api/reader-copies", json={"title": "x", "blocks": BLOCKS, "source": {"script_id": "c"}})
    assert refused.status_code == 402
    assert refused.json()["detail"]["kind"] == "reader_copies"
    client.who["user"] = OTHER
    make(client, script_id="c")


def test_a_writer_can_delete_one_note(client):
    token = make(client)["token"]
    note = client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Spam"}).json()
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 1, "text": "Real"})
    client.who["user"] = OTHER
    assert client.delete(f"/api/reader-copies/{token}/feedback/{note['id']}").status_code == 404
    client.who["user"] = WRITER
    assert client.delete(f"/api/reader-copies/{token}/feedback/{note['id']}").json()["feedback_count"] == 1
    assert client.delete(f"/api/reader-copies/{token}/feedback/{note['id']}").status_code == 404
    assert [n["text"] for n in client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"]] == ["Real"]


def test_public_feedback_is_rate_limited_per_address(client, monkeypatch):
    monkeypatch.setattr(reader_copies, "feedback_rate_limit", reader_copies._RateLimit(2, 60))
    token = make(client)["token"]
    statuses = [client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Hi"}).status_code
                for _ in range(3)]
    assert statuses == [200, 200, 429]


def test_one_damaged_file_does_not_break_the_list(client, tmp_path):
    good = make(client)["token"]
    bad = make(client)["token"]
    (tmp_path / "reader_copies" / f"{bad}.meta.json").write_text("{not json", encoding="utf-8")
    assert [c["token"] for c in client.get("/api/reader-copies").json()] == [good]


def test_a_writers_list_reads_only_their_own_copies(client, monkeypatch):
    mine = make(client)["token"]
    client.who["user"] = OTHER
    make(client)
    client.who["user"] = WRITER
    read = []
    original = copies._read
    monkeypatch.setattr(copies, "_read", lambda path: read.append(path.name) or original(path))
    assert [c["token"] for c in client.get("/api/reader-copies").json()] == [mine]
    assert all(name.startswith(mine) or not name.endswith(".meta.json") for name in read)


def test_a_busy_lock_is_a_reader_copy_message_not_a_script_one(client, monkeypatch):
    token = make(client)["token"]

    def busy(*_args, **_kwargs):
        raise FileLockTimeout("locked")

    monkeypatch.setattr(copies, "add_feedback", busy)
    sent = client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Hi"})
    assert sent.status_code == 503
    assert "Reader copies" in sent.json()["detail"]


def test_deleting_the_account_removes_everything_the_writer_shared(client, tmp_path, monkeypatch):
    monkeypatch.setattr(auth, "PROJECTS_DIR_BASE", tmp_path)
    token = make(client)["token"]
    client.who["user"] = OTHER
    theirs = make(client)["token"]
    auth._wipe_user_projects(WRITER.id)
    base = tmp_path / "reader_copies"
    assert client.get(f"/api/read/{token}").status_code == 404
    assert not list(base.glob(f"{token}*"))
    assert not (base / "owners" / f"{WRITER.id}.json").exists()
    assert not (base / "locks" / f"{WRITER.id}.lock").exists()
    assert client.get(f"/api/read/{theirs}").status_code == 200


@pytest.mark.parametrize("script_id", [" ", "\t"])
def test_a_blank_script_id_does_not_get_round_the_limit(client, script_id):
    body = {"title": "x", "blocks": BLOCKS, "source": {"script_id": script_id}}
    assert client.post("/api/reader-copies", json=body).status_code == 422


def test_an_unreadable_index_is_rebuilt_and_loses_no_copy(client, tmp_path):
    first = make(client)["token"]
    (tmp_path / "reader_copies" / "owners" / f"{WRITER.id}.json").write_text("{broken", encoding="utf-8")
    second = make(client)["token"]
    assert {c["token"] for c in client.get("/api/reader-copies").json()} == {first, second}


def test_a_note_keeps_only_the_start_of_a_long_paragraph(client):
    long = [{"type": "action", "text": "word " * 2000}]
    token = client.post("/api/reader-copies", json={"title": "x", "blocks": long, "source": {"script_id": "s1"}}).json()["token"]
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Long."})
    quoted = client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"][0]["paragraph_text"]
    assert len(quoted) == copies.MAX_QUOTED and quoted.endswith("…")


def test_a_stopped_copy_can_be_deleted_with_its_notes(client, tmp_path):
    token = make(client)["token"]
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Note."})
    # Still shared: stop sharing first.
    assert client.delete(f"/api/reader-copies/{token}?permanently=true").status_code == 400
    client.delete(f"/api/reader-copies/{token}")
    assert client.delete(f"/api/reader-copies/{token}?permanently=true").status_code == 200
    assert client.get("/api/reader-copies").json() == []
    assert not list((tmp_path / "reader_copies").glob(f"{token}*"))


def test_two_copies_at_once_cannot_both_pass_the_limit(client, monkeypatch):
    import threading
    monkeypatch.setattr(config, "READER_COPIES_PER_SCRIPT", 1)
    results = []
    threads = [threading.Thread(target=lambda: results.append(
        client.post("/api/reader-copies", json={"title": "x", "blocks": BLOCKS, "source": {"script_id": "s1"}}).status_code
    )) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [200, 402, 402, 402]


def test_account_deletion_removes_copies_even_when_their_lock_is_busy(client, tmp_path, monkeypatch):
    token = make(client)["token"]
    monkeypatch.setattr(copies, "LOCK_TIMEOUT", 0.1)
    held = copies._lock(WRITER.id)
    held.acquire()
    try:
        copies.delete_owner(WRITER.id)
    finally:
        held.release()
    assert client.get(f"/api/read/{token}").status_code == 404


def test_the_body_limit_stops_reading_a_chunked_body_at_the_limit():
    import asyncio
    import re as regex

    pieces = [{"type": "http.request", "body": b"x" * 10_000, "more_body": True} for _ in range(100)]
    pulled = []
    sent = []

    async def receive():
        pulled.append(1)
        return pieces[len(pulled) - 1]

    async def send(message):
        sent.append(message)

    async def app(scope, receive, send):
        while (await receive())["type"] == "http.request":
            pass
        raise RuntimeError("client disconnected")  # as Starlette's ClientDisconnect would

    limited = BodySizeLimitMiddleware(app, [("POST", regex.compile(r"^/x$"), 25_000)])
    asyncio.run(limited({"type": "http", "method": "POST", "path": "/x", "headers": []}, receive, send))
    assert len(pulled) == 3
    assert sent[0]["status"] == 413



def test_a_damaged_index_is_rebuilt_under_the_writers_lock(client, tmp_path, monkeypatch):
    token = make(client)["token"]
    (tmp_path / "reader_copies" / "owners" / f"{WRITER.id}.json").write_text("{broken", encoding="utf-8")
    monkeypatch.setattr(copies, "LOCK_TIMEOUT", 0.1)
    held = copies._lock(WRITER.id)
    held.acquire()
    try:
        # Listing waits for the lock to rebuild, and says busy rather than racing a write.
        assert client.get("/api/reader-copies").status_code == 503
    finally:
        held.release()
    assert [c["token"] for c in client.get("/api/reader-copies").json()] == [token]


def test_a_note_after_one_cut_short_is_still_read(client, tmp_path):
    token = make(client)["token"]
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "First."})
    notes = tmp_path / "reader_copies" / f"{token}.notes.jsonl"
    notes.write_bytes(notes.read_bytes() + b'{"id": "half", "te')  # a write cut short
    client.post(f"/api/read/{token}/feedback", json={"paragraph": 0, "text": "Second."})
    assert [n["text"] for n in client.get(f"/api/reader-copies/{token}/feedback").json()["feedback"]] == ["First.", "Second."]


def test_the_body_limit_matches_the_path_under_a_root_path():
    import asyncio
    import re as regex

    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    async def app(scope, receive, send):
        raise AssertionError("the body should have been refused")

    limited = BodySizeLimitMiddleware(app, [("POST", regex.compile(r"^/x$"), 10)])
    scope = {"type": "http", "method": "POST", "path": "/mounted/x", "root_path": "/mounted",
             "headers": [(b"content-length", b"11")]}
    asyncio.run(limited(scope, receive, send))
    assert sent[0]["status"] == 413


def test_show_credit_is_optional_and_toggleable_by_writer(client):
    hidden = make(client)
    assert hidden["show_credit"] is False
    assert client.get(f"/api/read/{hidden['token']}").json()["show_credit"] is False

    shown = make(client, show_credit=True)
    assert shown["show_credit"] is True
    assert client.get(f"/api/read/{shown['token']}").json()["show_credit"] is True

    client.who["user"] = OTHER
    assert client.patch(f"/api/reader-copies/{shown['token']}", json={"show_credit": False}).status_code == 404
    client.who["user"] = WRITER

    updated = client.patch(f"/api/reader-copies/{shown['token']}", json={"show_credit": False})
    assert updated.status_code == 200
    assert updated.json()["show_credit"] is False
    assert client.get(f"/api/read/{shown['token']}").json()["show_credit"] is False
    assert client.patch(f"/api/reader-copies/{shown['token']}", json={"show_credit": None}).status_code == 422


def test_a_writer_tells_readers_the_stage_and_what_notes_they_want(client):
    plain = make(client)
    assert (plain["stage"], plain["questions"]) == (None, "")
    read = client.get(f"/api/read/{plain['token']}").json()
    assert (read["stage"], read["questions"]) == (None, "")

    asked = make(client, stage="first", questions="  Big picture only.\nDoes the ending work?  ")
    url = f"/api/reader-copies/{asked['token']}"
    read = client.get(f"/api/read/{asked['token']}").json()
    assert (read["stage"], read["questions"]) == ("first", "Big picture only.\nDoes the ending work?")

    # One of the two can change without the other.
    assert client.patch(url, json={"stage": "revised"}).json()["questions"] == read["questions"]
    changed = client.patch(url, json={"questions": "Is it funny?"}).json()
    assert (changed["stage"], changed["questions"]) == ("revised", "Is it funny?")
    cleared = client.patch(url, json={"stage": None, "questions": ""}).json()
    assert (cleared["stage"], cleared["questions"]) == (None, "")

    client.who["user"] = OTHER
    assert client.patch(url, json={"questions": "Mine now"}).status_code == 404
    client.who["user"] = WRITER
    client.delete(url)
    assert client.patch(url, json={"questions": "Still there?"}).status_code == 400


def test_a_copy_made_before_there_were_questions_still_opens(client):
    token = make(client)["token"]
    meta_path = copies._paths(token)[1]
    meta = copies._read(meta_path)
    del meta["stage"], meta["questions"]
    copies._write(meta_path, meta)
    read = client.get(f"/api/read/{token}").json()
    assert (read["stage"], read["questions"]) == (None, "")
    assert client.get("/api/reader-copies").json()[0]["questions"] == ""


@pytest.mark.parametrize("bad", [
    {"stage": "shooting"}, {"questions": None}, {"questions": "x" * (copies.MAX_QUESTIONS + 1)},
])
def test_an_unknown_stage_or_overlong_questions_are_refused(client, bad):
    token = make(client)["token"]
    assert client.patch(f"/api/reader-copies/{token}", json=bad).status_code == 422
    body = {"title": "Pilot", "blocks": BLOCKS, "source": {"script_id": "s1"}, **bad}
    assert client.post("/api/reader-copies", json=body).status_code == 422
