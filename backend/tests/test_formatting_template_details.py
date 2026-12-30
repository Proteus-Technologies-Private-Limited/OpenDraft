"""A formatting template keeps its starting outline and page settings (frontend utils/templateDetails.ts)."""
from app.api.formatting_templates import TemplateCreate, TemplateUpdate
from app.services import formatting_template_service as service

DETAILS = {
    "starterDocument": [{"type": "newAct", "content": [{"type": "text", "text": "TEASER"}]}],
    "pageLayout": {"headerContent": {"left": "{title}", "center": "", "right": "{page}."}},
    "pageTimeSeconds": 30,
    "lineHeightMultiplier": {"dialogue": 2},
    "sceneNumbers": True,
    "scriptTypeGroup": "TV",
}


def test_details_are_saved_and_read_back(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)
    service.create_template(TemplateCreate(id="show", **DETAILS).model_dump())
    stored = service.get_template("show")
    assert {k: stored[k] for k in DETAILS} == DETAILS
    assert "titlePageLayout" not in stored


def test_an_update_that_omits_them_keeps_them(monkeypatch, tmp_path):
    monkeypatch.setattr(service, "PROJECTS_DIR_BASE", tmp_path)
    service.create_template(TemplateCreate(id="show", **DETAILS).model_dump())
    sent = TemplateUpdate(name="Renamed", pageTimeSeconds=60).model_dump()
    updated = service.update_template("show", {k: v for k, v in sent.items() if v is not None})
    assert updated["name"] == "Renamed"
    assert updated["pageTimeSeconds"] == 60
    assert updated["starterDocument"] == DETAILS["starterDocument"]
