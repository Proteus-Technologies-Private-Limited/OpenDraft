"""The project's Season Board is kept when other properties are saved, and stays its owner's."""
import asyncio

import pytest

from app.api import projects
from app.schemas.project import ProjectUpdate
from app.services import shared_projects

BOARD = [{"id": "e", "kind": "episode", "title": "Pilot", "stage": "prep", "script_id": ""}, {"id": "e:a", "kind": "beat", "text": "Rain"}]


@pytest.fixture
def stored(monkeypatch):
    project = {"id": "p", "name": "Show", "properties": {"logline": "old", "season_board": BOARD}}

    def update(project_id, name=None, properties=None, **_):
        project["properties"] = properties
        return project

    monkeypatch.setattr(projects.project_service, "get_project", lambda _id: project)
    monkeypatch.setattr(projects.project_service, "update_project", update)
    return project


def save(properties):
    asyncio.run(projects.update_project("p", ProjectUpdate.model_validate({"properties": properties})))


def test_leaving_the_board_out_keeps_it(stored):
    save({"logline": "new"})
    assert stored["properties"]["logline"] == "new"
    assert stored["properties"]["season_board"] == BOARD


def test_the_board_is_stored_as_sent(stored):
    newer = [{"id": "x", "kind": "storyline", "name": "A Story", "color": "#fff", "added_later": 1}]
    save({"season_board": newer})
    assert stored["properties"]["season_board"] == newer
    save({"season_board": []})
    assert stored["properties"]["season_board"] == []


def test_people_a_project_is_shared_with_do_not_get_the_board():
    assert shared_projects.without_private_lists({"logline": "x", "ideas": [], "season_board": BOARD}) == {"logline": "x"}
