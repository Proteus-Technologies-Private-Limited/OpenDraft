"""Frozen reader copies: made and revoked by the writer, read and commented on
by anyone with the link, and nothing more."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import config
from app.api import reader_copies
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
    app = FastAPI()
    app.include_router(reader_copies.router, prefix="/api/reader-copies")
    app.include_router(reader_copies.public_router, prefix="/api/read")
    who = {"user": WRITER}
    app.dependency_overrides[require_verified_user] = lambda: who["user"]
    test = TestClient(app)
    test.who = who  # type: ignore[attr-defined]
    return test


def make(client, **extra):
    response = client.post("/api/reader-copies", json={"title": "Pilot", "blocks": BLOCKS, **extra})
    assert response.status_code == 200, response.text
    return response.json()


def test_a_copy_is_readable_by_its_link_alone(client):
    made = make(client, source={"project_id": "p1", "script_id": "s1", "ignored": "x"})
    assert len(made["token"]) >= 32
    assert made["paragraphs"] == 4
    assert made["source"] == {"project_id": "p1", "script_id": "s1"}
    read = client.get(f"/api/read/{made['token']}")
    assert read.status_code == 200
    assert read.json()["blocks"] == BLOCKS
    assert read.json()["title"] == "Pilot"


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
    {"paragraph": 0, "text": "x" * (copies.MAX_FEEDBACK_TEXT + 1)},
])
def test_feedback_that_does_not_fit_is_refused(client, body):
    token = make(client)["token"]
    assert client.post(f"/api/read/{token}/feedback", json=body).status_code == 400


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


@pytest.mark.parametrize("blocks", [
    [],
    [{"type": "bad type!", "text": "x"}],
    [{"type": "action", "text": "x" * (copies.MAX_BLOCK_TEXT + 1)}],
])
def test_a_copy_that_does_not_fit_is_refused(client, blocks):
    assert client.post("/api/reader-copies", json={"title": "x", "blocks": blocks}).status_code == 400
