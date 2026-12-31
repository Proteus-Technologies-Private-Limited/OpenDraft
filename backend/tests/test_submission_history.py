"""The submission log keeps each change of status (the project's Submissions tab)."""
import asyncio
import json

from app.api import projects
from app.schemas.project import ProjectProperties
from app.services import shared_projects


def test_a_submission_keeps_its_history():
    entry = {
        "id": "a",
        "submitted_to": "Bright Lane Pictures",
        "status": "requested",
        "history": [{"date": "2026-12-01", "status": "sent"}, {"date": "2026-12-05", "status": "requested"}],
    }
    props = ProjectProperties.model_validate({"submissions": [entry]})
    assert props.model_dump()["submissions"][0]["history"] == [{**h, "kind": ""} for h in entry["history"]]


def test_a_log_kept_before_the_tracker_still_loads():
    props = ProjectProperties.model_validate({"submissions": [{"id": "b", "status": "Pending"}]})
    assert props.submissions[0].history == []
    assert props.submissions[0].status == "Pending"


def test_a_follow_up_is_kept_apart_from_a_change_of_status():
    history = [{"date": "2026-10-01", "status": "sent"}, {"date": "2026-11-15", "status": "sent", "kind": "followUp"}]
    props = ProjectProperties.model_validate({"submissions": [{"id": "c", "status": "sent", "history": history}]})
    assert [h["kind"] for h in props.model_dump()["submissions"][0]["history"]] == ["", "followUp"]


def test_a_submission_keeps_its_representation_buyer_and_deal():
    entry = {
        "id": "d",
        "agency": "North Agency",
        "management": "Elm Management",
        "buyer": "Harbour Studios",
        "deal": "option",
        "history": [{"date": "2026-12-01", "status": "sent", "kind": ""}, {"date": "2026-12-05", "status": "sent", "kind": "option"}],
    }
    saved = ProjectProperties.model_validate({"submissions": [entry]}).model_dump()["submissions"][0]
    assert {key: saved[key] for key in entry} == entry


def test_a_contest_keeps_its_deadlines_fees_and_reminder():
    deadlines = [
        {"id": "1", "name": "Early", "date": "2027-01-15", "fee": "$45"},
        {"id": "2", "name": "Late", "date": "2027-03-01", "fee": "$70"},
    ]
    saved = ProjectProperties.model_validate({"submissions": [
        {"id": "e", "status": "planned", "deadlines": deadlines, "remind_days": 14},
        {"id": "f", "status": "planned", "deadlines": deadlines, "remind_days": None},
        {"id": "g", "status": "sent"},
    ]}).model_dump()["submissions"]
    assert saved[0]["deadlines"] == deadlines
    # No reminder stays none; a log kept before deadlines gets the usual week.
    assert [entry["remind_days"] for entry in saved] == [14, None, 7]


def test_people_a_project_is_shared_with_do_not_get_the_log_or_the_representation(tmp_path, monkeypatch):
    private = {
        "submissions": [{"id": "a", "buyer": "Harbour Studios", "deal": "option"}],
        "agent_name": "Dana Reyes", "agent_contact": "dana@example.com",
        "manager_name": "Elm Management", "manager_contact": "555-0100",
    }
    project = {"id": "p", "name": "Film", "properties": {"logline": "x", **private}}
    (tmp_path / "p").mkdir()
    (tmp_path / "p" / "project.json").write_text(json.dumps(project))
    monkeypatch.setattr(shared_projects, "user_projects_dir", lambda _owner: tmp_path)
    shared = shared_projects.SharedProject(key="k", owner_id="o", owner_name="Ann", project_id="p", role="editor")
    assert shared_projects._read_project(shared)["properties"] == {"logline": "x"}

    # The project itself, as opened by them and by its owner.
    async def summary(_user, project_id):
        return {"role": "editor"} if project_id == "~k" else None
    monkeypatch.setattr(shared_projects, "project_summary", summary)
    monkeypatch.setattr(projects.project_service, "get_project", lambda _id: dict(project))
    assert asyncio.run(projects.get_project("~k", user=None))["properties"] == {"logline": "x"}
    assert asyncio.run(projects.get_project("p", user=None))["properties"] == project["properties"]
