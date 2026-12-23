"""A formatting template keeps its length check (frontend utils/lengthTarget.ts)."""
from app.services import formatting_template_service as service


def _use_tmp_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)


def test_length_check_is_saved_and_read_back(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "pilot", "lengthTarget": {"minPages": 45, "maxPages": 65, "enabled": True}})
    assert service.get_template("pilot")["lengthTarget"] == {"minPages": 45, "maxPages": 65, "enabled": True}


def test_off_is_stored_without_enabled_and_malformed_is_dropped(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    assert service.create_template({"id": "a", "lengthTarget": {"minPages": 90, "maxPages": 120, "enabled": "yes"}})[
        "lengthTarget"] == {"minPages": 90, "maxPages": 120}
    assert "lengthTarget" not in service.create_template({"id": "b", "lengthTarget": {"minPages": 50, "maxPages": 10}})
    assert "lengthTarget" not in service.create_template({"id": "c", "lengthTarget": {"minPages": True, "maxPages": 10}})


def test_an_empty_object_clears_it_and_an_omitted_field_keeps_it(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "y", "lengthTarget": {"minPages": 1, "maxPages": 15, "enabled": True}})
    assert service.update_template("y", {"name": "Renamed"})["lengthTarget"]["maxPages"] == 15
    assert "lengthTarget" not in service.update_template("y", {"lengthTarget": {}})


def test_the_loose_range_is_kept_only_when_it_holds_the_target(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    kept = {"minPages": 45, "maxPages": 55, "looseMinPages": 35, "looseMaxPages": 65}
    assert service.create_template({"id": "m", "lengthTarget": kept})["lengthTarget"] == kept
    assert service.create_template({"id": "n", "lengthTarget": {**kept, "looseMinPages": 50}})[
        "lengthTarget"] == {"minPages": 45, "maxPages": 55}
