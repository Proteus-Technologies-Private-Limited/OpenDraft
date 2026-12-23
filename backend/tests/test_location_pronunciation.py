"""A location keeps how to say its name, for Table Read."""
from app.services import location_service


def test_pronunciation_is_kept_on_create_and_update(tmp_path, monkeypatch):
    monkeypatch.setattr(location_service, "_locations_file", lambda project_id: tmp_path / "locations.json")
    loc = location_service.create_location("p", {"name": "Llanfair", "pronunciation": "  THLAN-vire "})
    assert loc["pronunciation"] == "THLAN-vire"
    updated = location_service.update_location("p", loc["id"], {"pronunciation": "hlan-VAIR"})
    assert updated["pronunciation"] == "hlan-VAIR"
    # Left out of an update, it stays.
    assert location_service.update_location("p", loc["id"], {"notes": "x"})["pronunciation"] == "hlan-VAIR"
