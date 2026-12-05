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
    assert props.model_dump()["submissions"][0]["history"] == entry["history"]


def test_a_log_kept_before_the_tracker_still_loads():
    props = ProjectProperties.model_validate({"submissions": [{"id": "b", "status": "Pending"}]})
    assert props.submissions[0].history == []
    assert props.submissions[0].status == "Pending"
