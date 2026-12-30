"""Service for CRUD operations on formatting templates (file-based, like scripts)."""

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from app.config import PROJECTS_DIR_BASE


def _templates_dir() -> Path:
    """Return the global formatting templates directory, creating it if needed."""
    tpl_dir = PROJECTS_DIR_BASE / "_formatting_templates"
    tpl_dir.mkdir(parents=True, exist_ok=True)
    return tpl_dir


def list_templates() -> list[dict]:
    """List all formatting templates."""
    tpl_dir = _templates_dir()
    templates = []
    for f in sorted(tpl_dir.glob("*.json")):
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            templates.append(data)
        except (json.JSONDecodeError, KeyError):
            continue
    return templates


def _line_spacing(value: object) -> float | None:
    """A template's line spacing as stored: a positive number other than the
    standard 1, or None. Anything malformed is dropped rather than refused, so
    a bad value can never stop a template from saving."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    if number != number or number <= 0 or number > 4 or number == 1:
        return None
    return number


_MAX_FIRST_LINE_INDENT = 3.0
_UNSAFE_IDS = {"__proto__", "constructor", "prototype"}


def _first_line_indent(value: object) -> dict | None:
    """A template's first-line indents as stored: element id to inches, above
    0 and at most 3, or None when none is left. Malformed entries are dropped,
    as frontend utils/firstLineIndent.ts drops them."""
    if not isinstance(value, dict):
        return None
    out = {}
    for element_id, inches in value.items():
        if not isinstance(element_id, str) or not element_id or element_id in _UNSAFE_IDS:
            continue
        if isinstance(inches, bool) or not isinstance(inches, (int, float)):
            continue
        number = float(inches)
        if number != number or number in (float("inf"), float("-inf")) or number <= 0:
            continue
        out[element_id] = min(_MAX_FIRST_LINE_INDENT, number)
    return out or None


_MAX_LENGTH_PAGES = 2000


def _length_target(value: object) -> dict | None:
    """A template's length check as stored: whole minimum and maximum pages,
    0 <= min <= max <= 2000, the wider loose range contests accept when it
    holds that range, and "enabled" only when true; None when it is missing or
    malformed, as frontend utils/lengthTarget.ts reads it."""
    if not isinstance(value, dict):
        return None

    def pages(n: object) -> int | None:
        if isinstance(n, bool) or not isinstance(n, (int, float)):
            return None
        if n != n or n in (float("inf"), float("-inf")):
            return None
        return int(round(n))

    low = pages(value.get("minPages"))
    high = pages(value.get("maxPages"))
    if low is None or high is None or low < 0 or high < low or high > _MAX_LENGTH_PAGES:
        return None
    out: dict = {"minPages": low, "maxPages": high}
    loose_low = pages(value.get("looseMinPages"))
    loose_high = pages(value.get("looseMaxPages"))
    if loose_low is not None and loose_high is not None and 0 <= loose_low <= low and high <= loose_high <= _MAX_LENGTH_PAGES:
        out["looseMinPages"] = loose_low
        out["looseMaxPages"] = loose_high
    if value.get("enabled") is True:
        out["enabled"] = True
    return out


# The parts of a format outside its rules (frontend utils/templateDetails.ts),
# stored as sent. The app checks them again when it reads a format.
_DETAIL_FIELDS = (
    "pageLayout", "starterDocument", "pageTimeSeconds", "lineHeightMultiplier", "sceneNumbers",
    "titlePageFields", "titlePageLayout", "scriptTypeGroup", "scriptTypeTagline",
)


def _details(data: dict) -> dict:
    return {k: data[k] for k in _DETAIL_FIELDS if data.get(k) is not None}


def get_template(template_id: str) -> dict:
    """Get a single formatting template by ID."""
    path = _templates_dir() / f"{template_id}.json"
    if not path.exists():
        raise FileNotFoundError(f"Template '{template_id}' not found")
    return json.loads(path.read_text(encoding="utf-8"))


def create_template(data: dict) -> dict:
    """Create a new formatting template."""
    template_id = data.get("id") or str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    template = {
        "id": template_id,
        "name": data.get("name", "Untitled Template"),
        "description": data.get("description", ""),
        "mode": data.get("mode", "enforce"),
        "rules": data.get("rules", {}),
        "forceBreakBefore": data.get("forceBreakBefore") or [],
        "createdAt": data.get("createdAt", now),
        "updatedAt": data.get("updatedAt", now),
    }
    spacing = _line_spacing(data.get("lineSpacing"))
    if spacing is not None:
        template["lineSpacing"] = spacing
    indents = _first_line_indent(data.get("firstLineIndent"))
    if indents is not None:
        template["firstLineIndent"] = indents
    # Lettered scenes (A, B, C): stored only when true.
    if data.get("sceneLetters") is True:
        template["sceneLetters"] = True
    # A format for episodes of a series: stored only when true.
    if data.get("forSeries") is True:
        template["forSeries"] = True
    length = _length_target(data.get("lengthTarget"))
    if length is not None:
        template["lengthTarget"] = length
    template.update(_details(data))
    path = _templates_dir() / f"{template_id}.json"
    path.write_text(json.dumps(template, indent=2), encoding="utf-8")
    return template


def update_template(template_id: str, data: dict) -> dict:
    """Update an existing formatting template."""
    path = _templates_dir() / f"{template_id}.json"
    if not path.exists():
        raise FileNotFoundError(f"Template '{template_id}' not found")
    existing = json.loads(path.read_text(encoding="utf-8"))
    now = datetime.now(timezone.utc).isoformat()
    existing.update({
        k: v for k, v in data.items()
        if k in ("name", "description", "mode", "rules", "forceBreakBefore")
    })
    # Line spacing: a positive number is kept, standard (1) is stored as absent.
    if "lineSpacing" in data:
        spacing = _line_spacing(data.get("lineSpacing"))
        if spacing is None:
            existing.pop("lineSpacing", None)
        else:
            existing["lineSpacing"] = spacing
    # First-line indents: {} (or nothing usable) clears them.
    if "firstLineIndent" in data:
        indents = _first_line_indent(data.get("firstLineIndent"))
        if indents is None:
            existing.pop("firstLineIndent", None)
        else:
            existing["firstLineIndent"] = indents
    if "sceneLetters" in data:
        if data.get("sceneLetters") is True:
            existing["sceneLetters"] = True
        else:
            existing.pop("sceneLetters", None)
    if "forSeries" in data:
        if data.get("forSeries") is True:
            existing["forSeries"] = True
        else:
            existing.pop("forSeries", None)
    # Length check: {} (or nothing usable) clears it.
    if "lengthTarget" in data:
        length = _length_target(data.get("lengthTarget"))
        if length is None:
            existing.pop("lengthTarget", None)
        else:
            existing["lengthTarget"] = length
    existing.update(_details(data))
    existing["updatedAt"] = now
    path.write_text(json.dumps(existing, indent=2), encoding="utf-8")
    return existing


def delete_template(template_id: str) -> None:
    """Delete a formatting template."""
    path = _templates_dir() / f"{template_id}.json"
    if path.exists():
        path.unlink()
