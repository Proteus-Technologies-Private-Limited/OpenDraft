"""Frozen reader copies: a script as it stood at one moment, readable by anyone
with its link, who can leave feedback on a paragraph.

A copy holds only what a reader sees — each paragraph's element and text, as
the writer's app sent them — never notes, tags, profiles or anything else the
script carries. It never changes after it is made: later edits make a new copy.

Each copy is two files under ``<data>/reader_copies``:

- ``<token>.json``: the paragraphs. Revoking a copy deletes this file, so the
  link stops working at once.
- ``<token>.meta.json``: who made it, its title, when, whether it is revoked,
  and the feedback, which the writer can still read after revoking.

The token is the copy's only key and the whole of its link, so it is long and
random (``secrets.token_urlsafe``), and every path is built from a token that
has been checked against ``TOKEN_RE``.
"""

from __future__ import annotations

import json
import re
import secrets
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from filelock import FileLock

from app import config

TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$")

MAX_TITLE = 200
MAX_BLOCKS = 20_000
MAX_BLOCK_TEXT = 20_000
MAX_TOTAL_CHARS = 2_000_000
MAX_FEEDBACK_TEXT = 2_000
MAX_NAME = 80
MAX_FEEDBACK_PER_COPY = 1_000
#: Element names are the app's own (sceneHeading, dialogue…); anything else is refused.
BLOCK_TYPE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")


class ReaderCopyError(ValueError):
    """A request the service refuses: too large, malformed, or full."""


def _dir() -> Path:
    path = Path(config.PROJECTS_DIR_BASE) / "reader_copies"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _paths(token: str) -> tuple[Path, Path, FileLock]:
    if not TOKEN_RE.match(token):
        raise KeyError(token)
    base = _dir()
    return base / f"{token}.json", base / f"{token}.meta.json", FileLock(str(base / f"{token}.lock"), timeout=10)


def _read(path: Path) -> Optional[dict[str, Any]]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


def _write(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _clean_blocks(blocks: Any) -> list[dict[str, str]]:
    if not isinstance(blocks, list) or not blocks:
        raise ReaderCopyError("A reader copy needs at least one paragraph.")
    if len(blocks) > MAX_BLOCKS:
        raise ReaderCopyError("This script is too long for a reader copy.")
    out: list[dict[str, str]] = []
    total = 0
    for block in blocks:
        if not isinstance(block, dict):
            raise ReaderCopyError("Malformed paragraph.")
        kind = block.get("type")
        text = block.get("text")
        if not isinstance(kind, str) or not BLOCK_TYPE_RE.match(kind) or not isinstance(text, str):
            raise ReaderCopyError("Malformed paragraph.")
        if len(text) > MAX_BLOCK_TEXT:
            raise ReaderCopyError("A paragraph is too long for a reader copy.")
        total += len(text)
        out.append({"type": kind, "text": text})
    if total > MAX_TOTAL_CHARS:
        raise ReaderCopyError("This script is too long for a reader copy.")
    return out


def _summary(meta: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": meta["token"],
        "title": meta["title"],
        "created_at": meta["created_at"],
        "revoked_at": meta.get("revoked_at"),
        "paragraphs": meta.get("paragraphs", 0),
        "feedback_count": len(meta.get("feedback", [])),
        "source": meta.get("source") or {},
    }


def create(owner: str, title: str, blocks: Any, source: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    """Freeze `blocks` as a new copy and return its summary, token included."""
    clean = _clean_blocks(blocks)
    title = (title or "").strip()[:MAX_TITLE]
    src = {k: str(v)[:128] for k, v in (source or {}).items() if k in ("project_id", "script_id") and v}
    token = secrets.token_urlsafe(32)
    content_path, meta_path, lock = _paths(token)
    meta = {
        "token": token, "owner": owner, "title": title, "created_at": _now(), "revoked_at": None,
        "paragraphs": len(clean), "source": src, "feedback": [],
    }
    with lock:
        _write(content_path, {"token": token, "title": title, "created_at": meta["created_at"], "blocks": clean})
        _write(meta_path, meta)
    return _summary(meta)


def list_for(owner: str) -> list[dict[str, Any]]:
    """The owner's copies, newest first, revoked ones included."""
    out = []
    for path in _dir().glob("*.meta.json"):
        meta = _read(path)
        if meta and meta.get("owner") == owner:
            out.append(_summary(meta))
    out.sort(key=lambda m: m["created_at"], reverse=True)
    return out


def _owned(owner: str, token: str) -> tuple[Path, Path, FileLock, dict[str, Any]]:
    try:
        content_path, meta_path, lock = _paths(token)
    except KeyError:
        raise KeyError(token)
    meta = _read(meta_path)
    if not meta or meta.get("owner") != owner:
        raise KeyError(token)
    return content_path, meta_path, lock, meta


def revoke(owner: str, token: str) -> dict[str, Any]:
    """Stop the link working: the frozen paragraphs are deleted, the feedback kept."""
    content_path, meta_path, lock, _ = _owned(owner, token)
    with lock:
        meta = _read(meta_path) or {}
        if not meta.get("revoked_at"):
            meta["revoked_at"] = _now()
            _write(meta_path, meta)
        content_path.unlink(missing_ok=True)
    return _summary(meta)


def feedback_for(owner: str, token: str) -> dict[str, Any]:
    """The copy's feedback, each item with the paragraph it is on, for its owner."""
    content_path, _, _, meta = _owned(owner, token)
    content = _read(content_path)
    blocks = content["blocks"] if content else []
    items = []
    for item in meta.get("feedback", []):
        index = item.get("paragraph", -1)
        block = blocks[index] if 0 <= index < len(blocks) else None
        items.append({**item, "paragraph_text": block["text"] if block else None, "paragraph_type": block["type"] if block else None})
    return {**_summary(meta), "feedback": items}


def read(token: str) -> Optional[dict[str, Any]]:
    """The copy as a reader sees it, or None when there is none (or it was revoked)."""
    try:
        content_path, meta_path, _ = _paths(token)
    except KeyError:
        return None
    meta = _read(meta_path)
    content = _read(content_path)
    if not meta or meta.get("revoked_at") or not content:
        return None
    return {"title": content["title"], "created_at": content["created_at"], "blocks": content["blocks"]}


def add_feedback(token: str, paragraph: Any, text: Any, name: Any = "") -> dict[str, Any]:
    """A reader's note on one paragraph of a live copy."""
    if not isinstance(text, str) or not text.strip():
        raise ReaderCopyError("Feedback cannot be empty.")
    if len(text) > MAX_FEEDBACK_TEXT:
        raise ReaderCopyError("Feedback is too long.")
    try:
        content_path, meta_path, lock = _paths(token)
    except KeyError:
        raise KeyError(token)
    with lock:
        meta = _read(meta_path)
        content = _read(content_path)
        if not meta or meta.get("revoked_at") or not content:
            raise KeyError(token)
        if not isinstance(paragraph, int) or isinstance(paragraph, bool) or not 0 <= paragraph < len(content["blocks"]):
            raise ReaderCopyError("No such paragraph.")
        feedback = meta.setdefault("feedback", [])
        if len(feedback) >= MAX_FEEDBACK_PER_COPY:
            raise ReaderCopyError("This copy has had as much feedback as it can take.")
        item = {
            "id": uuid.uuid4().hex,
            "paragraph": paragraph,
            "name": (name if isinstance(name, str) else "").strip()[:MAX_NAME],
            "text": text.strip(),
            "created_at": _now(),
        }
        feedback.append(item)
        _write(meta_path, meta)
    return item
