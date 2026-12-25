"""The project's Idea Inbox is kept when other properties are saved from an older copy."""
import asyncio

import pytest

from app.api import projects
from app.schemas.project import ProjectUpdate
from app.services import shared_projects


@pytest.fixture
def stored(monkeypatch):
    project = {"id": "p", "name": "Film", "properties": {"logline": "old", "ideas": [{"id": "a", "text": "Rain"}]}}

    def update(project_id, name=None, properties=None, **_):
        project["properties"] = properties
        return project

    monkeypatch.setattr(projects.project_service, "get_project", lambda _id: project)
    monkeypatch.setattr(projects.project_service, "update_project", update)
    return project


def save(properties):
    body = ProjectUpdate.model_validate({"properties": properties})
    asyncio.run(projects.update_project("p", body))


def test_leaving_the_ideas_out_keeps_them(stored):
    save({"logline": "new"})
    assert stored["properties"]["logline"] == "new"
    assert [i["id"] for i in stored["properties"]["ideas"]] == ["a"]


def test_an_empty_list_clears_them(stored):
    save({"ideas": []})
    assert stored["properties"]["ideas"] == []


def test_an_idea_keeps_where_it_is_filed(stored):
    idea = {"id": "b", "text": "x", "created": "2026-12-25T00:00:00Z", "script_id": "s", "scene_uid": "u",
            "scene_heading": "INT. BAR", "scene_index": 3}
    save({"ideas": [idea]})
    assert stored["properties"]["ideas"] == [idea]


def test_people_a_project_is_shared_with_do_not_get_the_ideas(tmp_path, monkeypatch):
    (tmp_path / "p").mkdir()
    (tmp_path / "p" / "project.json").write_text(
        '{"id": "p", "name": "Film", "properties": {"logline": "x", "ideas": [{"id": "a", "text": "Rain"}]}}')
    monkeypatch.setattr(shared_projects, "user_projects_dir", lambda _owner: tmp_path)
    shared = shared_projects.SharedProject(key="k", owner_id="o", owner_name="Ann", project_id="p", role="editor")
    assert shared_projects._read_project(shared)["properties"] == {"logline": "x"}
