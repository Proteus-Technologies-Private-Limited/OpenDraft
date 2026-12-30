"""What a script keeps for its owner alone never reaches the people it is shared with, and their saves never change it."""
import json

import pytest
from fastapi import Depends, FastAPI, Request
from fastapi.testclient import TestClient

from app import config
from app.api import projects, versions
from app.config import current_user_id
from app.dependencies import require_verified_user
from app.services import git_service, script_service, shared_projects
from app.services.auth_service import AuthUser
from app.services.owner_only_fields import OWNER_ONLY_SCRIPT_FIELDS

FIELDS = sorted(OWNER_ONLY_SCRIPT_FIELDS)
ID = "11111111-1111-4111-8111-111111111111"


def script(line, secret=None):
    body = {"type": "doc", "content": [{"type": "action", "content": [{"type": "text", "text": line}]}], "_notes": []}
    return body | ({f: {"people": [{"email": secret}]} for f in FIELDS} if secret else {})


def write(path, content):
    (path / "scripts" / f"{ID}.json").write_text(json.dumps(content, indent=2))


@pytest.fixture
def film(tmp_path, monkeypatch):
    """Ann's project, checked in twice, with the text and the owner's fields changed in between."""
    monkeypatch.setattr(config, "PROJECTS_DIR_BASE", tmp_path)
    path = tmp_path / "users" / "ann" / "film"
    (path / "scripts").mkdir(parents=True)
    (path / "project.json").write_text(json.dumps({"id": "film", "name": "Film", "properties": {}}))
    (path / "scripts" / f"{ID}.meta.json").write_text(json.dumps(
        {"id": ID, "title": "Pilot", "author": "", "format": "json", "created_at": "x", "updated_at": "x"}))
    write(path, script("Before", "secret-one@example.com"))
    git_service.init_repo(path)
    first = git_service.get_log(path)[0]["hash"]
    write(path, script("After", "secret-two@example.com"))
    second = git_service.commit(path, "two")["hash"]
    token = current_user_id.set("ann")
    yield path, first, second
    current_user_id.reset(token)


@pytest.fixture
def client(film, monkeypatch):
    class Provider:
        def shared_project(self, user, key):
            return shared_projects.SharedProject(key=key, owner_id="ann", owner_name="Ann", project_id="film",
                                                 role="editor", can_create_scripts=True)

        def live_script_ids(self, user, owner_id, project_id):
            return ()

    monkeypatch.setattr(shared_projects, "_provider", Provider())

    async def allowed(*args, **kwargs):
        return None
    monkeypatch.setattr(projects, "gate_create_script", allowed)
    monkeypatch.setattr(projects, "check_create_script", allowed)

    async def signed_in(request: Request):
        """Ben on the shared project's id, Ann on her own."""
        who = "ben" if "~k" in request.url.path else "ann"
        current_user_id.set(who)
        return AuthUser(id=who, email=f"{who}@example.com", display_name=who, email_verified=True)
    app = FastAPI()
    app.dependency_overrides[require_verified_user] = signed_in
    for router in (projects.router, versions.router):
        app.include_router(router, prefix="/api/projects", dependencies=[Depends(shared_projects.project_access)])
    return TestClient(app)


def read(client, url, **params):
    response = client.get(f"/api/projects/~k/{url}", params=params)
    assert response.status_code == 200, response.text
    assert "secret" not in response.text and not any(f in response.text for f in FIELDS)
    return response.json()


def stored(path):
    return json.loads((path / "scripts" / f"{ID}.json").read_text())


def test_a_shared_script_comes_without_the_owners_fields(client, film):
    got = read(client, f"scripts/{ID}")
    assert got["content"] == script("After")
    assert got["content_revision"] == script_service._revision(script("After"))


def test_the_owner_reads_the_whole_script(client, film):
    content = script("After", "secret-two@example.com")
    assert client.get(f"/api/projects/film/scripts/{ID}").json()["content"] == content


def test_a_shared_earlier_version_comes_without_them(client, film):
    _, first, _ = film
    assert read(client, f"versions/{first}/scripts/{ID}")["content"] == script("Before")
    assert "secret-one" in client.get(f"/api/projects/film/versions/{first}/scripts/{ID}").text


def test_a_shared_diff_comes_without_them(client, film):
    path, first, second = film
    text = read(client, "versions/diff", from_hash=first, to_hash=second)["diff"]
    assert "Before" in text and "After" in text
    assert "secret-two" in git_service.get_diff(path, first, second)


@pytest.mark.parametrize("to", ["secret-three@example.com", None])
def test_a_version_that_only_changed_them_shows_no_change(client, film, to):
    path, _, second = film
    write(path, script("After", to))
    third = git_service.commit(path, "three")["hash"]
    assert read(client, "versions/diff", from_hash=second, to_hash=third)["diff"] == ""


def test_an_unreadable_script_is_left_out_of_a_shared_diff(client, film):
    path, first, _ = film
    (path / "scripts" / f"{ID}.json").write_text('{"_distribution": "secret')
    broken = git_service.commit(path, "broken")["hash"]
    read(client, "versions/diff", from_hash=first, to_hash=broken)


def test_reading_a_shared_diff_adds_nothing_to_the_repository(client, film):
    path, first, second = film
    before = sorted(str(p) for p in (path / ".git").rglob("*"))
    read(client, "versions/diff", from_hash=first, to_hash=second)
    assert sorted(str(p) for p in (path / ".git").rglob("*")) == before


@pytest.mark.parametrize("sent", [None, "secret-theirs@example.com"])
def test_a_live_sessions_save_keeps_the_owners_fields(film, sent):
    """It arrives without them; anything it did carry is not the owner's."""
    path, *_ = film
    script_service.update_script("film", ID, content=script("Live", sent))
    assert stored(path) == script("Live", "secret-two@example.com")


def test_a_live_save_adds_no_field_the_owner_does_not_have(film):
    path, *_ = film
    write(path, script("After"))
    script_service.update_script("film", ID, content=script("Live", "secret-theirs@example.com"))
    assert stored(path) == script("Live")


def test_a_live_save_can_be_sent_again(film):
    revision = script_service.get_script("film", ID)["content_revision"]
    first = script_service.update_script("film", ID, content=script("Live"), expected_content_revision=revision)
    again = script_service.update_script("film", ID, content=script("Live"), expected_content_revision=revision)
    assert first["offline_applied"] and not again["offline_applied"]


@pytest.mark.parametrize("secret", ["secret-new@example.com", None])
def test_the_owners_own_save_changes_or_clears_them(client, film, secret):
    path, *_ = film
    response = client.put(f"/api/projects/film/scripts/{ID}", json={"content": script("Mine", secret)})
    assert response.status_code == 200, response.text
    assert stored(path) == script("Mine", secret)


def test_the_owners_offline_changes_can_clear_them_too(client, film):
    path, *_ = film
    revision = client.get(f"/api/projects/film/scripts/{ID}").json()["content_revision"]
    response = client.put(f"/api/projects/film/scripts/{ID}/offline-content",
                          json={"content": script("Mine"), "expected_content_revision": revision})
    assert response.status_code == 200, response.text
    assert stored(path) == script("Mine")


def test_a_script_someone_else_adds_brings_none(client, film):
    path, *_ = film
    response = client.post("/api/projects/~k/scripts/", json={"title": "New", "content": script("New", "secret@example.com")})
    assert response.status_code == 200, response.text
    assert "secret" not in response.text
    made = json.loads((path / "scripts" / f"{response.json()['meta']['id']}.json").read_text())
    assert made == script("New")
