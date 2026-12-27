"""The submission log keeps each change of status (the project's Submissions tab)."""
from app.schemas.project import ProjectProperties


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
