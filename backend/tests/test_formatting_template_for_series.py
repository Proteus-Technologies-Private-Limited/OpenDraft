"""A formatting template says whether it is for a series, and a script list says which scripts use one."""
import json

import pytest

from app.api.formatting_templates import TemplateCreate, TemplateUpdate
from app.schemas.script import ScriptMeta
from app.services import formatting_template_service as service
from app.services import script_service


def _use_tmp_dir(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)


def test_it_is_saved_and_read_back(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "show", "forSeries": True})
    assert service.get_template("show")["forSeries"] is True
    assert "forSeries" not in service.create_template({"id": "film", "forSeries": "yes"})


def test_false_clears_it_and_an_omitted_field_keeps_it(monkeypatch, tmp_path):
    _use_tmp_dir(monkeypatch, tmp_path)
    service.create_template({"id": "y", "forSeries": True})
    assert service.update_template("y", {"name": "Renamed"})["forSeries"] is True
    assert "forSeries" not in service.update_template("y", {"forSeries": False})


def test_the_api_passes_it_on():
    assert TemplateCreate(forSeries=True).model_dump()["forSeries"] is True
    assert TemplateUpdate(forSeries=False).model_dump()["forSeries"] is False


BODY = [{"type": "action", "content": [{"type": "text", "text": "Rain."}]}]
OWN = {"type": "doc", "content": BODY, "_templateId": "own", "_templateSnapshot": {"id": "own", "forSeries": True}}


@pytest.fixture
def scripts(monkeypatch, tmp_path):
    (tmp_path / "scripts").mkdir()
    monkeypatch.setattr(script_service, "project_dir", lambda _id: tmp_path)
    monkeypatch.setattr(script_service, "get_projects_dir", lambda: tmp_path)
    monkeypatch.setattr(script_service, "resolve_project_id", lambda _id: "p")
    return tmp_path / "scripts"


def _listed():
    return {s["title"]: (s["template_id"], s["template_for_series"])
            for s in (ScriptMeta(**meta).model_dump() for meta in script_service.list_scripts("p"))}


def test_a_list_says_which_format_each_script_uses(scripts):
    pilot = script_service.create_script("p", "Pilot", OWN)["meta"]["id"]
    script_service.create_script("p", "Film", {"type": "doc", "content": BODY})
    script_service.duplicate_script("p", pilot)
    assert _listed() == {"Pilot": ("own", True), "Pilot (Copy)": ("own", True), "Film": (None, False)}
    script_service.update_script("p", pilot, content={"type": "doc", "content": BODY, "_templateId": "__one_hour_drama__"})
    script_service.update_script("p", pilot, color="red")
    assert _listed()["Pilot"] == ("__one_hour_drama__", False)


def test_a_script_saved_before_that_is_read_and_not_rewritten(scripts):
    pilot = script_service.create_script("p", "Pilot", OWN)["meta"]["id"]
    meta_file = scripts / f"{pilot}.meta.json"
    old = {k: v for k, v in json.loads(meta_file.read_text()).items() if not k.startswith("template_")}
    meta_file.write_text(json.dumps(old))
    assert _listed() == {"Pilot": ("own", True)}
    assert json.loads(meta_file.read_text()) == old


def test_a_script_from_before_template_ids_answers_by_its_snapshot(scripts):
    script_service.create_script("p", "Pilot", {"content": BODY, "_templateSnapshot": json.dumps({"id": "own"})})
    assert _listed() == {"Pilot": ("own", False)}
