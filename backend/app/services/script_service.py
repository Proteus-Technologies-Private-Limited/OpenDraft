import hashlib
import json
import logging
import os
import stat
import tempfile
import uuid
from functools import lru_cache
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path

from filelock import FileLock

from app.config import get_projects_dir, project_dir, resolve_project_id
from app.services import trash_service
from app.services.owner_only_fields import with_owner_fields, without_owner_fields

logger = logging.getLogger(__name__)


class EmptyOverwriteError(Exception):
    """Raised when a save would blank a script that currently has content.

    The blank-document data-loss guard. Routes map this to HTTP 409.
    """


class ScriptRevisionConflict(Exception):
    """The cloud script changed after the device downloaded it."""


def _revision(content: dict) -> str:
    body = json.dumps(content, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _write_json(path: Path, value: dict) -> None:
    """Publish the complete file at once, including for unlocked readers."""
    # Keep incomplete files outside the Git-versioned project, on the same
    # filesystem as the destination. Replacements retain the original mode.
    staging = get_projects_dir() / ".script-staging"
    staging.mkdir(mode=0o700, exist_ok=True)
    if path.exists():
        file_mode = stat.S_IMODE(path.stat().st_mode)
    else:
        # A temporary file is owner-only. A new script gets the usual mode.
        file_mode = 0o644
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=staging, delete=False,
        ) as stream:
            temporary = Path(stream.name)
            json.dump(value, stream, indent=2)
            stream.flush()
            if file_mode is not None:
                os.chmod(temporary, file_mode)
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def _script_lock(project_id: str, script_id: str) -> FileLock:
    # The lock lives outside the project, so deletion and version snapshots
    # do not remove or commit it. Hash the IDs to keep it a single path part.
    key = hashlib.sha256(f"{resolve_project_id(project_id)}/{script_id}".encode()).hexdigest()
    directory = get_projects_dir() / ".locks"
    directory.mkdir(exist_ok=True)
    return FileLock(str(directory / key), timeout=10)


def _scripts_dir(project_id: str) -> Path:
    """Return the scripts directory for the active user's project."""
    scripts_path = project_dir(project_id) / "scripts"
    if not scripts_path.exists():
        raise FileNotFoundError(f"Project '{project_id}' not found")
    return scripts_path


def create_script(
    project_id: str,
    title: str,
    content: dict | None = None,
    format: str = "json",
) -> dict:
    """Create a new script with a UUID, saving content and metadata files."""
    scripts_path = _scripts_dir(project_id)

    script_id = str(uuid.uuid4())
    return _create_script(scripts_path, script_id, title, content, format)


def ensure_device_script(
    project_id: str, script_id: str, title: str, content: dict | None, format: str,
) -> dict:
    """A retry returns the existing cloud document without replacing it."""
    with _script_lock(project_id, script_id):
        scripts_path = _scripts_dir(project_id)
        if (scripts_path / f"{script_id}.meta.json").exists():
            return get_script(project_id, script_id)
        return _create_script(scripts_path, script_id, title, content, format)


def _format_meta(content: dict | None) -> dict:
    """The format a script names, for lists that do not open it. Mirrors
    ``scriptFormatMeta`` in frontend utils/savedFormat.ts."""
    content = content if isinstance(content, dict) else {}
    snapshot = content.get("_templateSnapshot")
    if isinstance(snapshot, str):
        try:
            snapshot = json.loads(snapshot)
        except ValueError:
            snapshot = None
    if not isinstance(snapshot, dict):
        snapshot = {}
    template_id = content.get("_templateId")
    if "_templateId" not in content:
        template_id = snapshot.get("id")
    return {
        "template_id": template_id if isinstance(template_id, str) and template_id else None,
        "template_for_series": snapshot.get("forSeries") is True,
    }


@lru_cache(maxsize=4096)
def _read_format_meta(content_file: Path, modified: int) -> dict:
    """``_format_meta`` of a script last saved before its metadata had it. Read
    once per saved file: listing never writes to the version-controlled project."""
    return _format_meta(json.loads(content_file.read_text(encoding="utf-8")))


def _create_script(
    scripts_path: Path, script_id: str, title: str, content: dict | None, format: str,
) -> dict:
    now = datetime.now(timezone.utc).isoformat()

    meta = {
        "id": script_id,
        "title": title,
        "author": "",
        "format": format,
        "created_at": now,
        "updated_at": now,
        **_format_meta(content),
    }

    script_content = content if content is not None else {}

    _write_json(scripts_path / f"{script_id}.json", script_content)
    _write_json(scripts_path / f"{script_id}.meta.json", meta)
    return {"meta": meta, "content": script_content, "content_revision": _revision(script_content)}


def _extract_preview(content: dict, max_chars: int = 200) -> str:
    """Extract plain text preview from TipTap JSON content."""
    if not content or "content" not in content:
        return ""
    texts: list[str] = []
    char_count = 0
    for node in content.get("content", []):
        if char_count >= max_chars:
            break
        line_parts: list[str] = []
        for child in node.get("content", []):
            if child.get("type") == "text":
                t = child.get("text", "")
                line_parts.append(t)
                char_count += len(t)
                if char_count >= max_chars:
                    break
        if line_parts:
            texts.append("".join(line_parts))
    result = "\n".join(texts)
    return result[:max_chars]


def list_scripts(project_id: str, include_preview: bool = False) -> list[dict]:
    """List all script metadata in a project, enriched with file size."""
    scripts_path = _scripts_dir(project_id)

    metas = []
    for meta_file in sorted(scripts_path.glob("*.meta.json")):
        data = json.loads(meta_file.read_text(encoding="utf-8"))
        # Add file size from the content file
        script_id = data.get("id", "")
        content_file = scripts_path / f"{script_id}.json"
        data["size_bytes"] = content_file.stat().st_size if content_file.exists() else 0
        if "template_id" not in data and content_file.exists():
            try:
                data.update(_read_format_meta(content_file, content_file.stat().st_mtime_ns))
            except (OSError, ValueError) as exc:
                logger.warning("Failed to read the format of script %s in project %s: %s", script_id, project_id, exc)
        data.setdefault("page_count", 0)
        data.setdefault("color", "")
        data.setdefault("pinned", False)
        data.setdefault("sort_order", 0)
        data.setdefault("preview", "")
        if include_preview and content_file.exists():
            try:
                content = json.loads(content_file.read_text(encoding="utf-8"))
                data["preview"] = _extract_preview(content)
            except Exception as exc:
                logger.warning(
                    "Failed to build preview for script %s in project %s: %s",
                    script_id,
                    project_id,
                    exc,
                )
                data["preview"] = ""
        metas.append(data)
    return metas


def get_script(project_id: str, script_id: str) -> dict:
    """Read a script's metadata and content."""
    scripts_path = _scripts_dir(project_id)

    meta_file = scripts_path / f"{script_id}.meta.json"
    content_file = scripts_path / f"{script_id}.json"

    if not meta_file.exists():
        raise FileNotFoundError(f"Script '{script_id}' not found")

    meta = json.loads(meta_file.read_text(encoding="utf-8"))
    content = json.loads(content_file.read_text(encoding="utf-8")) if content_file.exists() else {}

    return {"meta": meta, "content": content, "content_revision": _revision(content)}


def for_reader(script: dict) -> dict:
    """``get_script``'s answer as someone other than the script's owner may see it."""
    content = without_owner_fields(script["content"])
    return {**script, "content": content, "content_revision": _revision(content)}


def _has_body_text(content: dict | None) -> bool:
    """True when a TipTap/ProseMirror doc has any non-whitespace text in its body.

    Only ``content`` arrays are walked, so app-metadata keys (e.g. ``_notes``)
    don't count as body text. Mirrors ``docHasAnyText`` on the frontend.
    """
    if not isinstance(content, dict):
        return False
    if content.get("type") == "text":
        text = content.get("text")
        if isinstance(text, str) and text.strip():
            return True
    children = content.get("content")
    if isinstance(children, list):
        for child in children:
            if _has_body_text(child):
                return True
    return False


def update_script(
    project_id: str,
    script_id: str,
    title: str | None = None,
    content: dict | None = None,
    color: str | None = None,
    pinned: bool | None = None,
    sort_order: int | None = None,
    allow_empty_body: bool = False,
    expected_content_revision: str | None = None,
    before_write: Callable[[], None] | None = None,
    owner_save: bool = False,
) -> dict:
    """Update a script's title and/or content.

    Only the owner's own save (``owner_save``) changes the fields that are the
    owner's alone. Any other content, such as a live session's, arrives
    without them, so the stored ones are kept.
    """
    with _script_lock(project_id, script_id):
        scripts_path = _scripts_dir(project_id)

        meta_file = scripts_path / f"{script_id}.meta.json"
        content_file = scripts_path / f"{script_id}.json"

        if not meta_file.exists():
            raise FileNotFoundError(f"Script '{script_id}' not found")

        meta = json.loads(meta_file.read_text(encoding="utf-8"))
        existing = None
        if expected_content_revision is not None or (
            content is not None and (not owner_save or (not allow_empty_body and not _has_body_text(content)))
        ):
            existing = json.loads(content_file.read_text(encoding="utf-8")) if content_file.exists() else {}
        if content is not None and not owner_save:
            content = with_owner_fields(content, existing)
        if expected_content_revision is not None:
            current_revision = _revision(existing)
            # Exact retries are read-only, including an unchanged first save.
            if content == existing:
                return {
                    "meta": meta, "content": existing,
                    "content_revision": current_revision, "offline_applied": False,
                }
            if current_revision != expected_content_revision:
                raise ScriptRevisionConflict()
        if content is not None and not allow_empty_body and not _has_body_text(content) and _has_body_text(existing):
            raise EmptyOverwriteError(
                f"Refusing to overwrite script '{script_id}' with an empty document — "
                "the saved script has content but the incoming one has none. This "
                "guards against accidental data loss. If you really meant to clear it, "
                "delete the script instead."
            )

        if before_write is not None:
            before_write()

        if title is not None:
            meta["title"] = title
        if color is not None:
            meta["color"] = color
        if pinned is not None:
            meta["pinned"] = pinned
        if sort_order is not None:
            meta["sort_order"] = sort_order

        meta["updated_at"] = datetime.now(timezone.utc).isoformat()

        if content is not None:
            meta.update(_format_meta(content))
            _write_json(content_file, content)
        _write_json(meta_file, meta)

        current_content = content if content is not None else (
            existing if existing is not None else (
                json.loads(content_file.read_text(encoding="utf-8")) if content_file.exists() else {}
            )
        )

        meta.setdefault("color", "")
        meta.setdefault("pinned", False)
        meta.setdefault("sort_order", 0)

        result = {"meta": meta, "content": current_content}
        if expected_content_revision is not None:
            result["content_revision"] = _revision(current_content)
            result["offline_applied"] = True
        return result


def stored_size(project_id: str, script_id: str) -> int:
    """Bytes a script takes on disk (content and metadata); 0 when missing."""
    scripts = _scripts_dir(project_id)
    total = 0
    for name in (f"{script_id}.json", f"{script_id}.meta.json"):
        try:
            total += (scripts / name).stat().st_size
        except OSError:
            continue
    return total


def duplicate_script(project_id: str, script_id: str) -> dict:
    """Duplicate a script with a new UUID and '(Copy)' title suffix."""
    original = get_script(project_id, script_id)
    scripts_path = _scripts_dir(project_id)

    new_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()

    # Determine next sort_order
    existing = list_scripts(project_id)
    max_order = max((s.get("sort_order", 0) for s in existing), default=0)

    meta = {
        "id": new_id,
        "title": f"{original['meta'].get('title', 'Untitled')} (Copy)",
        "author": original["meta"].get("author", ""),
        "format": original["meta"].get("format", "json"),
        "created_at": now,
        "updated_at": now,
        "color": original["meta"].get("color", ""),
        "pinned": False,
        "sort_order": max_order + 1,
    }

    content = original.get("content", {})
    meta.update(_format_meta(content))

    (scripts_path / f"{new_id}.meta.json").write_text(
        json.dumps(meta, indent=2), encoding="utf-8"
    )
    (scripts_path / f"{new_id}.json").write_text(
        json.dumps(content, indent=2), encoding="utf-8"
    )

    return {"meta": meta, "content": content}


def read_meta(project_id: str, script_id: str) -> dict | None:
    """A script's metadata, or None when it is missing or unreadable."""
    try:
        meta_file = _scripts_dir(project_id) / f"{script_id}.meta.json"
        return json.loads(meta_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def delete_script(project_id: str, script_id: str) -> dict:
    """Delete a script: move its files to the account's trash, or remove them
    when the trash is turned off. Returns what was deleted."""
    with _script_lock(project_id, script_id):
        scripts_path = _scripts_dir(project_id)

        meta_file = scripts_path / f"{script_id}.meta.json"
        content_file = scripts_path / f"{script_id}.json"

        if not meta_file.exists():
            raise FileNotFoundError(f"Script '{script_id}' not found")

        if trash_service.enabled():
            return trash_service.trash_script(project_id, script_id, scripts_path)

        try:
            title = json.loads(meta_file.read_text(encoding="utf-8")).get("title")
        except (OSError, ValueError):
            title = None
        meta_file.unlink()
        if content_file.exists():
            content_file.unlink()
        return {"kind": "script", "projectId": project_id, "scriptId": script_id, "scriptTitle": title or "Untitled"}
