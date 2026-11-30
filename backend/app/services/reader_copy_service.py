"""Frozen reader copies: a script as it stood at one moment, readable by anyone
with its link, who can leave feedback on a paragraph.

A copy holds only what a reader sees — each paragraph's element and text, as
the writer's app sent them — never notes, tags, profiles or anything else the
script carries. It never changes after it is made: later edits make a new copy.

Under ``<data>/reader_copies``:

- ``<token>.json``: the paragraphs. Stopping sharing deletes this file, so the
  link stops working at once.
- ``<token>.meta.json``: who made it, from which script, its title, when,
  whether it is still shared, and the feedback. Each note keeps the text of
  the paragraph it is on, so the writer can still read the notes in context
  after the paragraphs are gone.
- ``owners/<owner>.json``: the tokens each writer has made, so listing and
  counting a writer's copies never reads anyone else's.
- ``locks/<owner>.lock``: one lock per writer, taken for every change to their
  copies, notes included. A writer's lock and index are removed with their
  account.

The token is the copy's only key and the whole of its link, so it is long and
random (``secrets.token_urlsafe``), and every path is built from a token that
has been checked against ``TOKEN_RE``.
"""

from __future__ import annotations

import json
import logging
import re
import secrets
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from filelock import FileLock

from app import config

logger = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$")
_OWNER_SAFE = re.compile(r"[^A-Za-z0-9_-]")

MAX_TITLE = 200
MAX_BLOCKS = 20_000
MAX_BLOCK_TEXT = 20_000
MAX_TOTAL_CHARS = 2_000_000
MAX_FEEDBACK_TEXT = 2_000
MAX_NAME = 80
MAX_FEEDBACK_PER_COPY = 1_000
LOCK_TIMEOUT = 10
#: Element names are the app's own (sceneHeading, dialogue…); anything else is refused.
BLOCK_TYPE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")


class ReaderCopyError(ValueError):
    """A request the service refuses: malformed, or full."""


class ReaderCopyTooLarge(ReaderCopyError):
    """A script or note larger than a reader copy holds."""


def _dir() -> Path:
    path = Path(config.PROJECTS_DIR_BASE) / "reader_copies"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _owner_key(owner: str) -> str:
    return _OWNER_SAFE.sub("_", owner)[:128] or "_"


def _index_path(owner: str) -> Path:
    path = _dir() / "owners"
    path.mkdir(exist_ok=True)
    return path / f"{_owner_key(owner)}.json"


def _lock(owner: str) -> FileLock:
    path = _dir() / "locks"
    path.mkdir(exist_ok=True)
    return FileLock(str(path / f"{_owner_key(owner)}.lock"), timeout=LOCK_TIMEOUT)


def _paths(token: str) -> tuple[Path, Path]:
    if not TOKEN_RE.match(token):
        raise KeyError(token)
    base = _dir()
    return base / f"{token}.json", base / f"{token}.meta.json"


def _read(path: Path) -> Optional[dict[str, Any]]:
    """The file's JSON, or None when it is missing or unreadable — one damaged
    file must not take down every writer's list."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        logger.warning("Skipping unreadable reader-copy file %s: %s", path.name, exc)
        return None
    return data if isinstance(data, dict) else None


def _write(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _tokens(owner: str) -> list[str]:
    index = _read(_index_path(owner)) or {}
    return [t for t in index.get("tokens", []) if isinstance(t, str) and TOKEN_RE.match(t)]


def _clean_blocks(blocks: Any) -> list[dict[str, str]]:
    if not isinstance(blocks, list) or not blocks:
        raise ReaderCopyError("A reader copy needs at least one paragraph.")
    if len(blocks) > MAX_BLOCKS:
        raise ReaderCopyTooLarge("This script is too long for a reader copy.")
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
            raise ReaderCopyTooLarge("A paragraph is too long for a reader copy.")
        total += len(text)
        out.append({"type": kind, "text": text})
    if total > MAX_TOTAL_CHARS:
        raise ReaderCopyTooLarge("This script is too long for a reader copy.")
    return out


def _summary(meta: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": meta["token"],
        "title": meta.get("title", ""),
        "created_at": meta.get("created_at", ""),
        "revoked_at": meta.get("revoked_at"),
        "paragraphs": meta.get("paragraphs", 0),
        "feedback_count": len(meta.get("feedback", [])),
        "source": meta.get("source") or {},
    }


def _metas(owner: str) -> list[dict[str, Any]]:
    out = []
    for token in _tokens(owner):
        meta = _read(_paths(token)[1])
        if meta and meta.get("owner") == owner:
            out.append(meta)
    return out


def count_shared(owner: str, script_id: str) -> tuple[int, int]:
    """Copies still shared: from this script, and from all the writer's scripts."""
    live = [m for m in _metas(owner) if not m.get("revoked_at")]
    return sum(1 for m in live if (m.get("source") or {}).get("script_id") == script_id), len(live)


def create(owner: str, title: str, blocks: Any, source: dict[str, Any]) -> dict[str, Any]:
    """Freeze `blocks` as a new copy and return its summary, token included."""
    clean = _clean_blocks(blocks)
    title = (title or "").strip()[:MAX_TITLE]
    src = {k: str(v)[:128] for k, v in (source or {}).items() if k in ("project_id", "script_id") and v}
    if not src.get("script_id"):
        raise ReaderCopyError("A reader copy is made from a saved script.")
    token = secrets.token_urlsafe(32)
    content_path, meta_path = _paths(token)
    meta = {
        "token": token, "owner": owner, "title": title, "created_at": _now(), "revoked_at": None,
        "paragraphs": len(clean), "source": src, "feedback": [],
    }
    with _lock(owner):
        _write(content_path, {"token": token, "title": title, "created_at": meta["created_at"], "blocks": clean})
        _write(meta_path, meta)
        _write(_index_path(owner), {"tokens": [*_tokens(owner), token]})
    return _summary(meta)


def list_for(owner: str) -> list[dict[str, Any]]:
    """The owner's copies, newest first, revoked ones included."""
    out = [_summary(m) for m in _metas(owner)]
    out.sort(key=lambda m: m["created_at"], reverse=True)
    return out


def _owned(owner: str, token: str) -> tuple[Path, Path]:
    content_path, meta_path = _paths(token)
    meta = _read(meta_path)
    if not meta or meta.get("owner") != owner:
        raise KeyError(token)
    return content_path, meta_path


def revoke(owner: str, token: str) -> dict[str, Any]:
    """Stop the link working: the frozen paragraphs are deleted, the feedback kept."""
    content_path, meta_path = _owned(owner, token)
    with _lock(owner):
        meta = _read(meta_path) or {}
        if not meta.get("revoked_at"):
            meta["revoked_at"] = _now()
            _write(meta_path, meta)
        content_path.unlink(missing_ok=True)
    return _summary(meta)


def feedback_for(owner: str, token: str) -> dict[str, Any]:
    """The copy's feedback, each note with the paragraph it is on, for its owner."""
    _, meta_path = _owned(owner, token)
    meta = _read(meta_path) or {}
    return {**_summary(meta), "feedback": list(meta.get("feedback", []))}


def delete_feedback(owner: str, token: str, feedback_id: str) -> dict[str, Any]:
    """Remove one note — spam, or one the writer has dealt with."""
    _, meta_path = _owned(owner, token)
    with _lock(owner):
        meta = _read(meta_path) or {}
        notes = meta.get("feedback", [])
        kept = [n for n in notes if n.get("id") != feedback_id]
        if len(kept) == len(notes):
            raise KeyError(feedback_id)
        meta["feedback"] = kept
        _write(meta_path, meta)
    return _summary(meta)


def read(token: str) -> Optional[dict[str, Any]]:
    """The copy as a reader sees it, or None when there is none (or it was revoked)."""
    try:
        content_path, meta_path = _paths(token)
    except KeyError:
        return None
    meta = _read(meta_path)
    content = _read(content_path)
    if not meta or meta.get("revoked_at") or not content or not isinstance(content.get("blocks"), list):
        return None
    return {"title": content.get("title", ""), "created_at": content.get("created_at", ""), "blocks": content["blocks"]}


def add_feedback(token: str, paragraph: Any, text: Any, name: Any = "") -> dict[str, Any]:
    """A reader's note on one paragraph of a live copy."""
    if not isinstance(text, str) or not text.strip():
        raise ReaderCopyError("Feedback cannot be empty.")
    if len(text) > MAX_FEEDBACK_TEXT:
        raise ReaderCopyError("Feedback is too long.")
    content_path, meta_path = _paths(token)
    owner = (_read(meta_path) or {}).get("owner")
    if not isinstance(owner, str):
        raise KeyError(token)
    with _lock(owner):
        meta = _read(meta_path)
        content = _read(content_path)
        if not meta or meta.get("revoked_at") or not content:
            raise KeyError(token)
        blocks = content.get("blocks") or []
        if not isinstance(paragraph, int) or isinstance(paragraph, bool) or not 0 <= paragraph < len(blocks):
            raise ReaderCopyError("No such paragraph.")
        feedback = meta.setdefault("feedback", [])
        if len(feedback) >= MAX_FEEDBACK_PER_COPY:
            raise ReaderCopyError("This copy has had as much feedback as it can take.")
        item = {
            "id": uuid.uuid4().hex,
            "paragraph": paragraph,
            "paragraph_type": blocks[paragraph].get("type"),
            "paragraph_text": blocks[paragraph].get("text"),
            "name": (name if isinstance(name, str) else "").strip()[:MAX_NAME],
            "text": text.strip(),
            "created_at": _now(),
        }
        feedback.append(item)
        _write(meta_path, meta)
    return item


def delete_owner(owner: str) -> None:
    """Everything a writer made, for account deletion: copies, notes, index, lock."""
    with _lock(owner):
        for token in _tokens(owner):
            content_path, meta_path = _paths(token)
            meta = _read(meta_path)
            if meta is None or meta.get("owner") == owner:
                content_path.unlink(missing_ok=True)
                meta_path.unlink(missing_ok=True)
        _index_path(owner).unlink(missing_ok=True)
    (_dir() / "locks" / f"{_owner_key(owner)}.lock").unlink(missing_ok=True)
