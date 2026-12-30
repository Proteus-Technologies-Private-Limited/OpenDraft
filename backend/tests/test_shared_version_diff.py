"""Someone a project is shared with sees what changed in it, but not the owner's Idea Inbox or room notes."""
import json

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app import config
from app.api import versions
from app.dependencies import require_verified_user
from app.services import git_service, shared_projects
from app.services.auth_service import AuthUser


def write(path, logline, ideas, line):
    (path / "project.json").write_text(json.dumps(
        {"id": "film", "name": "Film", "properties": {"logline": logline, "ideas": ideas,
                                                      "room_notes": [{"id": "r", "notes": ideas[0]["text"]}]}}, indent=2))
    (path / "scripts" / "s.json").write_text(json.dumps({"text": line}, indent=2))


@pytest.fixture
def film(tmp_path, monkeypatch):
    """Ann's project, checked in twice; its ideas and its logline both changed."""
    monkeypatch.setattr(config, "PROJECTS_DIR_BASE", tmp_path)
    path = tmp_path / "users" / "ann" / "film"
    (path / "scripts").mkdir(parents=True)
    write(path, "Old logline", [{"id": "a", "text": "Secret rain"}], "Before")
    git_service.init_repo(path)
    first = git_service.get_log(path)[0]["hash"]
    write(path, "New logline", [{"id": "a", "text": "Secret snow"}], "After")
    second = git_service.commit(path, "two")["hash"]
    write(path, "New logline", [{"id": "a", "text": "Secret hail"}], "After")
    third = git_service.commit(path, "three")["hash"]
    return path, first, second, third


@pytest.fixture
def client(film, monkeypatch):
    class Provider:
        def shared_project(self, user, key):
            return shared_projects.SharedProject(
                key=key, owner_id="ann", owner_name="Ann", project_id="film", role="viewer")

    monkeypatch.setattr(shared_projects, "_provider", Provider())
    app = FastAPI()
    app.dependency_overrides[require_verified_user] = lambda: AuthUser(
        id="ben", email="ben@example.com", display_name="Ben", email_verified=True)
    app.include_router(versions.router, prefix="/api/projects", dependencies=[Depends(shared_projects.project_access)])
    return TestClient(app)


def diff(client, project, a, b):
    response = client.get(f"/api/projects/{project}/versions/diff", params={"from_hash": a, "to_hash": b})
    assert response.status_code == 200, response.text
    return response.json()["diff"]


def test_a_shared_projects_diff_leaves_the_ideas_out(client, film):
    _, first, second, _ = film
    text = diff(client, "~k", first, second)
    assert "Secret" not in text and "ideas" not in text and "room_notes" not in text
    assert "New logline" in text and "After" in text


def test_a_version_that_only_changed_the_ideas_shows_no_change(client, film):
    _, _, second, third = film
    assert diff(client, "~k", second, third) == ""


def test_the_owner_still_sees_the_whole_change(film):
    path, first, second, _ = film
    assert "Secret snow" in git_service.get_diff(path, first, second)


def test_an_unreadable_project_file_is_left_out(client, film):
    path, first, _, _ = film
    (path / "project.json").write_text('{"properties": {"ideas": ["Secret')
    broken = git_service.commit(path, "broken")["hash"]
    assert "Secret" not in diff(client, "~k", first, broken)


def test_reading_a_shared_diff_adds_nothing_to_the_repository(client, film):
    path, first, second, _ = film
    before = sorted(str(p) for p in (path / ".git").rglob("*"))
    diff(client, "~k", first, second)
    assert sorted(str(p) for p in (path / ".git").rglob("*")) == before
