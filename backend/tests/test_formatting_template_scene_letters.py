"""A formatting template keeps lettered scenes (frontend utils/sceneNumbers.ts)."""
from app.services import formatting_template_service as service


def _use_tmp_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)


def test_scene_letters_are_saved_and_read_back(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "sitcom", "sceneLetters": True})
    assert service.get_template("sitcom")["sceneLetters"] is True
    assert "sceneLetters" not in service.create_template({"id": "film", "sceneLetters": "yes"})


def test_false_clears_it_and_an_omitted_field_keeps_it(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "y", "sceneLetters": True})
    assert service.update_template("y", {"name": "Renamed"})["sceneLetters"] is True
    assert "sceneLetters" not in service.update_template("y", {"sceneLetters": False})
