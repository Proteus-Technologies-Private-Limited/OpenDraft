"""Location Database service — persistent per-project location metadata.

Stored at {project_dir}/locations.json. Each location has a canonical name
(matching scene-heading parsing, case-insensitive) plus production metadata
(address, contact, photos, notes, availability, tags, aliases).
"""
from __future__ import annotations

import hashlib
import json
import logging
import math
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.config import project_dir as resolved_project_dir

logger = logging.getLogger(__name__)

TIME_WORDS_RE = re.compile(
    r"(?:\s+-\s+|\.\s*)(DAY|NIGHT|DAWN|DUSK|MORNING|AFTERNOON|EVENING|SUNSET|SUNRISE|LATER|CONTINUOUS|SAME TIME|MOMENTS LATER|SAME|MAGIC HOUR)\.?$",
    re.IGNORECASE,
)
# The prefix ends at a space or at the end of the line: a heading that is so far
# only "INT." names no place, and must not be recorded as a location called INT.
# The device storages use the same rule (frontend/src/utils/locationData.ts).
PREFIX_RE = re.compile(r"^(INT\.?\/?EXT\.?|EXT\.?\/?INT\.?|INT\.?|EXT\.?|I\/E\.?)(?:\s+|$)", re.IGNORECASE)


def _locations_file(project_id: str) -> Path:
    project_dir = resolved_project_dir(project_id)
    if not project_dir.exists():
        raise FileNotFoundError(f"Project '{project_id}' not found")
    return project_dir / "locations.json"


def _read(project_id: str) -> dict[str, Any]:
    path = _locations_file(project_id)
    if not path.exists():
        return {"locations": []}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read locations.json for %s: %s", project_id, exc)
        return {"locations": []}


def _write(project_id: str, data: dict[str, Any]) -> None:
    path = _locations_file(project_id)
    try:
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    except OSError as exc:
        logger.error("Failed to write locations.json for %s: %s", project_id, exc)
        raise


def _normalize_name(name: str) -> str:
    return re.sub(r"\s+", " ", name.strip()).upper()


def _parse_location_from_heading(heading: str) -> tuple[str, str]:
    """Return (location_name, type) where type is 'interior' | 'exterior' | 'both'."""
    text = heading.strip()
    prefix = ""
    m = PREFIX_RE.match(text)
    if m:
        prefix_raw = m.group(1).upper().rstrip(".")
        if "/" in prefix_raw:
            prefix = "both"
        elif prefix_raw.startswith("INT"):
            prefix = "interior"
        elif prefix_raw.startswith("EXT"):
            prefix = "exterior"
        else:
            prefix = ""
        text = text[m.end():]
    # Strip trailing time-of-day
    text = TIME_WORDS_RE.sub("", text)
    location = re.sub(r"^[\s.]+|[\s.]+$", "", text).strip()
    return location, prefix or "interior"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_image_alts(raw: Any) -> dict[str, dict[str, Any]]:
    """Alt text of a location's pictures, by asset id, keeping only entries that say something.

    The device storages apply the same rule (frontend/src/utils/altText.ts, cleanAltMap).
    """
    alts: dict[str, dict[str, Any]] = {}
    for asset_id, item in (raw.items() if isinstance(raw, dict) else []):
        if not isinstance(asset_id, str) or not asset_id or not isinstance(item, dict):
            continue
        entry: dict[str, Any] = {}
        alt = item.get("alt")
        if isinstance(alt, str) and alt:
            entry["alt"] = alt[:1000]
        if item.get("decorative") is True:
            entry["decorative"] = True
        if entry:
            alts[asset_id] = entry
    return alts


def _clean_looks(raw: Any) -> list[dict[str, Any]]:
    """The named looks of a location (Day, Night…), keeping only well-formed ones.

    The device storages apply the same rule (frontend/src/utils/locationData.ts).
    """
    looks: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        look_id = item.get("id")
        name = item.get("name")
        if not isinstance(look_id, str) or not look_id or look_id in seen:
            continue
        if not isinstance(name, str) or not name.strip():
            continue
        seen.add(look_id)
        image = item.get("imageAssetId")
        looks.append({
            "id": look_id,
            "name": name.strip(),
            "imageAssetId": image if isinstance(image, str) and image else None,
        })
    return looks


def _clean_map(raw: Any, stored: Any = None) -> dict[str, Any] | None:
    """A location's map with its pins and action sequences, or None when it has no picture.

    An app that predates action sequences sends a map without them. That is not a
    deletion, so the ones on the `stored` map are kept. The answer always says which
    sequences there are, none included: a device takes a map without any as coming
    from a server that cannot keep them (deviceProjectExtras.ts).

    The device storages apply the same rule (frontend/src/utils/locationData.ts, mapOf).
    """
    if not isinstance(raw, dict):
        return None
    image = raw.get("imageAssetId")
    if not isinstance(image, str) or not image:
        return None
    pins: list[dict[str, Any]] = []
    seen: set[str] = set()
    for pin in raw["pins"] if isinstance(raw.get("pins"), list) else []:
        if not isinstance(pin, dict):
            continue
        loc_id, x, y = pin.get("locationId"), pin.get("x"), pin.get("y")
        if not isinstance(loc_id, str) or not loc_id or loc_id in seen:
            continue
        if not all(isinstance(n, (int, float)) and math.isfinite(n) for n in (x, y)):
            continue
        seen.add(loc_id)
        pins.append({"locationId": loc_id, "x": min(1, max(0, x)), "y": min(1, max(0, y))})
    sequences = raw.get("sequences")
    if sequences is None and isinstance(stored, dict):
        sequences = stored.get("sequences")
    return {"imageAssetId": image, "pins": pins, "sequences": _clean_sequences(sequences)}


def _clean_sequences(raw: Any) -> list[dict[str, Any]]:
    """A map's action sequences, keeping only well-formed ones and the events that have a place.

    The device storages apply the same rule (frontend/src/utils/locationData.ts, cleanSequences).
    """
    sequences: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        seq_id, name = item.get("id"), item.get("name")
        if not isinstance(seq_id, str) or not seq_id or seq_id in seen:
            continue
        seen.add(seq_id)
        events: list[dict[str, Any]] = []
        for event in item["events"] if isinstance(item.get("events"), list) else []:
            if not isinstance(event, dict):
                continue
            event_id, text, scene_id = event.get("id"), event.get("text"), event.get("sceneId")
            x, y = event.get("x"), event.get("y")
            if not isinstance(event_id, str) or not event_id or event_id in seen:
                continue
            if not all(isinstance(n, (int, float)) and math.isfinite(n) for n in (x, y)):
                continue
            seen.add(event_id)
            kept: dict[str, Any] = {"id": event_id, "text": text if isinstance(text, str) else ""}
            if isinstance(scene_id, str) and scene_id:
                kept["sceneId"] = scene_id
            events.append({**kept, "x": min(1, max(0, x)), "y": min(1, max(0, y))})
        sequences.append({"id": seq_id, "name": name.strip() if isinstance(name, str) else "", "events": events})
    return sequences


def _set_map(loc: dict[str, Any], raw: Any, stored: Any = None) -> None:
    """Put a map on a location, or take it off when there is no picture."""
    cleaned = _clean_map(raw, stored if stored is not None else loc.get("map"))
    loc.pop("map", None)
    if cleaned:
        loc["map"] = cleaned


def _with_defaults(loc: dict[str, Any], stored_map: Any = None) -> dict[str, Any]:
    """A stored location with the fields added since it was written."""
    loc.setdefault("description", "")
    loc["looks"] = _clean_looks(loc.get("looks"))
    _set_map(loc, loc.get("map"), stored_map)
    return loc


# ── Public API ─────────────────────────────────────────────────────────────


def list_locations(project_id: str) -> list[dict[str, Any]]:
    return [_with_defaults(loc) for loc in _read(project_id).get("locations", [])]


class LocationRevisionConflict(Exception):
    """The list changed since the revision the client based its change on."""


_list_lock = threading.Lock()


def _list_revision(locations: list[dict[str, Any]]) -> str:
    canonical = json.dumps(locations, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def read_location_list(project_id: str) -> dict[str, Any]:
    """The whole list with a revision, for a device that syncs it as one document."""
    locations = list_locations(project_id)
    return {"locations": locations, "revision": _list_revision(locations)}


def replace_location_list(
    project_id: str, locations: list[dict[str, Any]], expected_revision: str | None,
) -> dict[str, Any]:
    """Replace the list only if it is still at `expected_revision` (None = no
    check, used for the first upload into an empty list)."""
    if not isinstance(locations, list) or not all(isinstance(loc, dict) and loc.get("id") for loc in locations):
        raise ValueError("Each location needs an id")
    with _list_lock:
        current = list_locations(project_id)
        if expected_revision is not None and _list_revision(current) != expected_revision:
            raise LocationRevisionConflict()
        if expected_revision is None and current:
            raise LocationRevisionConflict()
        data = _read(project_id)
        maps = {loc["id"]: loc.get("map") for loc in current if loc.get("id")}
        data["locations"] = [_with_defaults(dict(loc), maps.get(loc["id"])) for loc in locations]
        _write(project_id, data)
    return read_location_list(project_id)


def get_location(project_id: str, loc_id: str) -> dict[str, Any]:
    data = _read(project_id)
    for loc in data.get("locations", []):
        if loc.get("id") == loc_id:
            return _with_defaults(loc)
    raise FileNotFoundError(f"Location '{loc_id}' not found")


def create_location(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    if not payload.get("name"):
        raise ValueError("Location name is required")
    data = _read(project_id)
    locations = data.setdefault("locations", [])
    now = _now()
    loc = {
        "id": f"loc-{uuid4().hex[:12]}",
        "name": _normalize_name(payload["name"]),
        "fullName": payload.get("fullName", ""),
        "description": payload.get("description", "") or "",
        "type": payload.get("type", "interior"),
        "address": payload.get("address", ""),
        "notes": payload.get("notes", ""),
        "contact": payload.get("contact", ""),
        "availability": payload.get("availability", ""),
        "tags": list(payload.get("tags", [])),
        "imageAssetIds": list(payload.get("imageAssetIds", [])),
        "imageAlts": _clean_image_alts(payload.get("imageAlts")),
        "pronunciation": str(payload.get("pronunciation") or "").strip(),
        "aliases": [_normalize_name(a) for a in payload.get("aliases", [])],
        "looks": _clean_looks(payload.get("looks", [])),
        "created_at": now,
        "updated_at": now,
    }
    _set_map(loc, payload.get("map"))
    locations.append(loc)
    _write(project_id, data)
    return loc


def update_location(project_id: str, loc_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    data = _read(project_id)
    for loc in data.get("locations", []):
        if loc.get("id") == loc_id:
            # Whitelist updatable fields
            for key in ("fullName", "description", "type", "address", "notes", "contact",
                        "availability", "tags", "imageAssetIds"):
                if key in payload:
                    loc[key] = payload[key]
            if "looks" in payload:
                loc["looks"] = _clean_looks(payload["looks"])
            if "map" in payload:
                _set_map(loc, payload["map"])
            if "imageAlts" in payload:
                loc["imageAlts"] = _clean_image_alts(payload["imageAlts"])
            if "pronunciation" in payload:
                loc["pronunciation"] = str(payload["pronunciation"] or "").strip()
            if "name" in payload and payload["name"]:
                loc["name"] = _normalize_name(payload["name"])
            if "aliases" in payload:
                loc["aliases"] = [_normalize_name(a) for a in payload["aliases"]]
            loc["updated_at"] = _now()
            _write(project_id, data)
            return _with_defaults(loc)
    raise FileNotFoundError(f"Location '{loc_id}' not found")


def delete_location(project_id: str, loc_id: str) -> None:
    data = _read(project_id)
    before = len(data.get("locations", []))
    data["locations"] = [l for l in data.get("locations", []) if l.get("id") != loc_id]
    if len(data["locations"]) == before:
        raise FileNotFoundError(f"Location '{loc_id}' not found")
    _write(project_id, data)


def _iter_scene_headings(script_content: dict[str, Any]):
    """Yield (heading_text) for each sceneHeading node in a TipTap doc."""
    def walk(node):
        if not isinstance(node, dict):
            return
        if node.get("type") == "sceneHeading":
            text_parts = []
            for child in node.get("content", []) or []:
                if isinstance(child, dict) and child.get("type") == "text":
                    text_parts.append(child.get("text", ""))
            yield "".join(text_parts)
        for child in node.get("content", []) or []:
            yield from walk(child)

    yield from walk(script_content)


def discover_locations(project_id: str, script_contents: list[dict[str, Any]]) -> dict[str, Any]:
    """Scan all provided script contents and auto-create entries for unknown locations.

    Returns {"discovered": N, "locations": [full list]}.
    """
    data = _read(project_id)
    locations = data.setdefault("locations", [])

    # Build existing name set (including aliases)
    existing: set[str] = set()
    for loc in locations:
        existing.add(loc["name"])
        for alias in loc.get("aliases", []):
            existing.add(alias)

    # Collect all distinct location names from scene headings
    discovered_names: dict[str, str] = {}  # name → type
    for script in script_contents:
        content = script.get("content") if isinstance(script, dict) else None
        if not content:
            continue
        for heading in _iter_scene_headings(content):
            name, kind = _parse_location_from_heading(heading)
            if not name:
                continue
            canonical = _normalize_name(name)
            if canonical in existing:
                continue
            # Upgrade type if both INT and EXT seen
            prev = discovered_names.get(canonical)
            if prev and prev != kind:
                discovered_names[canonical] = "both"
            else:
                discovered_names[canonical] = kind

    # Create new entries
    now = _now()
    created = 0
    for name, kind in discovered_names.items():
        locations.append({
            "id": f"loc-{uuid4().hex[:12]}",
            "name": name,
            "fullName": "",
            "description": "",
            "type": kind,
            "address": "",
            "notes": "",
            "contact": "",
            "availability": "",
            "tags": [],
            "imageAssetIds": [],
            "aliases": [],
            "looks": [],
            "created_at": now,
            "updated_at": now,
        })
        created += 1

    if created:
        _write(project_id, data)

    return {"discovered": created, "locations": [_with_defaults(loc) for loc in locations]}
