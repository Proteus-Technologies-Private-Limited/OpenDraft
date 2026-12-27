"""A location keeps a map: a picture of the area with other locations pinned on it."""
import pytest

from app.api.locations import LocationUpdate
from app.services import location_service

PIN = {"locationId": "loc-2", "x": 0.25, "y": 0.5}


@pytest.fixture(autouse=True)
def _locations_in_tmp(tmp_path, monkeypatch):
    monkeypatch.setattr(location_service, "_locations_file", lambda project_id: tmp_path / "locations.json")


def test_map_is_kept_until_it_is_taken_off():
    loc = location_service.create_location("p", {"name": "Kingdom"})
    assert "map" not in loc
    # As the route hands it over.
    payload = {k: v for k, v in LocationUpdate(map={"imageAssetId": "a1", "pins": [PIN]}).model_dump().items() if v is not None}
    assert location_service.update_location("p", loc["id"], payload)["map"] == {"imageAssetId": "a1", "pins": [PIN]}
    # Left out of an update, it stays.
    assert "map" in location_service.update_location("p", loc["id"], {"notes": "x"})
    assert "map" not in location_service.update_location("p", loc["id"], {"map": {"imageAssetId": "", "pins": []}})


def test_only_well_formed_pins_are_kept():
    loc = location_service.create_location("p", {"name": "Kingdom", "map": {
        "imageAssetId": "a1",
        "pins": [{**PIN, "y": 1.4}, PIN, {"locationId": "", "x": 0, "y": 0}, {"locationId": "loc-3", "x": "left", "y": 0}, None],
    }})
    assert loc["map"]["pins"] == [{**PIN, "y": 1}]


def test_a_map_in_the_file_is_cleaned_when_read_or_synced():
    bad = {"imageAssetId": "a1", "pins": [PIN, PIN, {"locationId": "loc-3"}]}
    stored = {"id": "loc-1", "name": "KINGDOM", "map": bad}
    location_service._write("p", {"locations": [stored, {"id": "loc-2", "name": "INN", "map": {"imageAssetId": ""}}]})
    kingdom, inn = location_service.list_locations("p")
    assert kingdom["map"] == {"imageAssetId": "a1", "pins": [PIN]}
    assert "map" not in inn
    revision = location_service.read_location_list("p")["revision"]
    assert location_service.replace_location_list("p", [stored], revision)["locations"][0]["map"]["pins"] == [PIN]


def test_action_sequences_are_kept_with_their_events_in_order():
    event = {"id": "evt-1", "text": "The door gives way", "sceneId": "s1", "x": 0.5, "y": 0.5}
    loose = {"id": "evt-2", "text": "", "x": 0, "y": 1}
    sequences = [{"id": "seq-1", "name": "Fight", "events": [event, loose]}]
    loc = location_service.create_location("p", {"name": "House"})
    payload = LocationUpdate(map={"imageAssetId": "a1", "sequences": sequences}).model_dump(exclude_none=True)
    assert location_service.update_location("p", loc["id"], payload)["map"] == {"imageAssetId": "a1", "pins": [], "sequences": sequences}
    assert location_service.list_locations("p")[0]["map"]["sequences"] == sequences


def test_only_well_formed_sequences_are_kept():
    event = {"id": "evt-1", "text": "Falls", "x": 0.5, "y": 0.5}
    loc = location_service.create_location("p", {"name": "House", "map": {"imageAssetId": "a1", "sequences": [
        {"id": "seq-1", "name": " Fight ", "events": [{**event, "x": 7}, event, {"id": "evt-3", "x": "left", "y": 0}, None]},
        {"id": "seq-1", "name": "Again", "events": []},
        {"id": "seq-2", "events": "none"},
        {"name": "No id"},
        None,
    ]}})
    assert loc["map"]["sequences"] == [
        {"id": "seq-1", "name": "Fight", "events": [{**event, "x": 1}]},
        {"id": "seq-2", "name": "", "events": []},
    ]
