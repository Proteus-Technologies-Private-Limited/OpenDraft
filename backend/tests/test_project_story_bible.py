"""The Story Bible a project's scripts share is kept with the project's properties."""
import asyncio

import pytest

from app.api import projects
from app.schemas.project import ProjectUpdate
from app.services import project_service

ENTRY = {"id": "a", "name": "Amulet", "kind": "secret", "knownBy": [{"character": "MAYA"}], "later": 1}


@pytest.fixture
def project_id(tmp_path, monkeypatch):
    monkeypatch.setattr(project_service, "resolved_project_dir", lambda _id: tmp_path)
    (tmp_path / "project.json").write_text('{"id": "p", "name": "Series", "properties": {}}', encoding="utf-8")
    return "p"


def _put(project_id, properties):
    body = ProjectUpdate.model_validate({"properties": properties})
    return asyncio.run(projects.update_project(project_id, body))["properties"]


def test_entries_are_kept_as_sent(project_id):
    assert _put(project_id, {"story_bible": [ENTRY]})["story_bible"] == [ENTRY]


def test_a_client_that_does_not_send_them_leaves_them_alone(project_id):
    _put(project_id, {"story_bible": [ENTRY]})
    after = _put(project_id, {"logline": "A new logline."})
    assert after["logline"] == "A new logline."
    assert after["story_bible"] == [ENTRY]


def test_sending_none_empties_them(project_id):
    _put(project_id, {"story_bible": [ENTRY]})
    assert _put(project_id, {"story_bible": []})["story_bible"] == []
