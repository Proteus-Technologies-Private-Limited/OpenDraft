"""A formatting template keeps its first-line indents (frontend utils/firstLineIndent.ts)."""
from app.services import formatting_template_service as service


def _use_tmp_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)


def test_indents_are_saved_and_read_back(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "prose", "firstLineIndent": {"action": 0.5}})
    assert service.get_template("prose")["firstLineIndent"] == {"action": 0.5}


def test_malformed_indents_are_dropped_not_refused(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    template = service.create_template({
        "id": "x",
        "firstLineIndent": {"action": 0.5, "__proto__": 1, "general": -1, "dialogue": 9, "lyrics": True},
    })
    assert template["firstLineIndent"] == {"action": 0.5, "dialogue": 3.0}


def test_an_empty_object_clears_them_and_an_omitted_field_keeps_them(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "y", "firstLineIndent": {"action": 0.5}})
    assert service.update_template("y", {"name": "Renamed"})["firstLineIndent"] == {"action": 0.5}
    assert "firstLineIndent" not in service.update_template("y", {"firstLineIndent": {}})
