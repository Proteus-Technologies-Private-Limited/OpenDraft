"""Reader copies: a script shared by a link that anyone can read, and leave
feedback on: the whole of it, a paragraph, or words the reader selected in one.

A copy is one of two kinds (``mode``):

- ``frozen`` (the default): the script as it stood when shared. It holds only
  what a reader sees — each paragraph's element and text, as the writer's app
  sent them — never notes, tags, profiles or anything else the script carries.
  It never changes after it is made: later edits make a new copy.
- ``live``: the script as last saved, read again each time the link is opened
  (services/reader_copy_source). It stores no paragraphs, only where they come
  from, and stops showing the script once its writer can no longer read it.

A copy may have an expiry (``expires_at``). Past it the link stops working,
the copy no longer counts toward the writer's limits, and moving the expiry
later (or removing it) brings the link back.

Under ``<data>/reader_copies``:

- ``<token>.json``: a frozen copy's paragraphs. Stopping sharing deletes this
  file, so the link stops working at once.
- ``<token>.meta.json``: who made it, from which script, its title, its kind,
  when, until when, what the writer asks of readers (``stage``, ``questions``),
  whether it is still shared, and how many notes it has.
  Small, so listing and counting a writer's copies stays cheap.
- ``<token>.notes.jsonl``: the readers' notes, one per line, appended. Each
  keeps the start of the paragraph it is on (``MAX_QUOTED``), so the writer can
  read the notes in context after the paragraphs are gone.
- ``owners/<owner>.json``: the tokens each writer has made, so listing and
  counting a writer's copies never reads anyone else's. Written before a
  copy's own files, and rebuilt from the metas if it cannot be read, so no
  copy is ever left out of it.
- ``locks/<owner>.lock``: one lock per writer, taken for every change to their
  copies, notes included. A writer's lock and index are removed with their
  account.

The token is the copy's only key and the whole of its link, so it is long and
random (``secrets.token_urlsafe``), and every path is built from a token that
has been checked against ``TOKEN_RE``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import secrets
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from filelock import FileLock, Timeout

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
#: How much of the paragraph a note keeps for the writer to read it against.
MAX_QUOTED = 500
#: A project's or script's id: as long as a file name can be (project ids are
#: slugs of the project's name, with no length limit of their own).
MAX_ID = 255
LOCK_TIMEOUT = 10
#: Element names are the app's own (sceneHeading, dialogue…); anything else is refused.
BLOCK_TYPE_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")
MODES = ("frozen", "live")
#: How far along the writer says the draft is; the app names each one in the
#: reader's language (READER_STAGES in services/readerCopies.ts).
STAGES = ("rough", "first", "revised", "nearly_final")
MAX_QUESTIONS = 1_000
# What a reader sees of a saved script (blocks_from_content), as the app's
# readerBlocks() in services/readerCopies.ts: keep the two in step.
_CONTAINERS = frozenset({"dualDialogue", "dualDialogueColumn", "avBlock", "avRow", "avCell"})
_NON_PRINTING = frozenset({"section", "note"})
_BREAK = "hardBreak"


class ReaderCopyError(ValueError):
    """A request the service refuses: malformed, or full."""


class ReaderCopyTooLarge(ReaderCopyError):
    """A script or note larger than a reader copy holds."""


class ReaderCopyLimit(ReaderCopyError):
    """A new copy past a shared-copy limit: ``kind`` is reader_copies_script or reader_copies."""

    def __init__(self, kind: str, limit: int, current: int) -> None:
        super().__init__(kind)
        self.kind, self.limit, self.current = kind, limit, current


class ReaderCopyChanged(ReaderCopyError):
    """A note on a live copy's paragraph that the script no longer has: it was
    saved again after the reader opened it, and the paragraph changed or went."""


class ReaderCopyExpired(Exception):
    """A copy still shared, but past its expiry. Not a KeyError: the link
    exists, and a reader is told it has expired rather than that it is gone."""


def _dir() -> Path:
    path = Path(config.PROJECTS_DIR_BASE) / "reader_copies"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _when(value: Any) -> Optional[datetime]:
    """A stored ISO time, or None when there is none or it cannot be read."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _expiry(expires_at: Optional[datetime]) -> Optional[str]:
    """A new expiry as stored: None for none; it must carry a time zone and lie ahead."""
    if expires_at is None:
        return None
    if not isinstance(expires_at, datetime) or expires_at.tzinfo is None:
        raise ReaderCopyError("An expiry needs a date, time and time zone.")
    if expires_at <= datetime.now(timezone.utc):
        raise ReaderCopyError("Choose an expiry in the future.")
    return expires_at.astimezone(timezone.utc).isoformat()


def is_expired(meta: dict[str, Any]) -> bool:
    expires = _when(meta.get("expires_at"))
    return expires is not None and expires <= datetime.now(timezone.utc)


def _shared(meta: dict[str, Any]) -> bool:
    """Still shared and not expired: what counts toward the limits."""
    return not meta.get("revoked_at") and not is_expired(meta)


def _request(stage: Any, questions: Any) -> dict[str, Any]:
    """What the writer asks of readers, as stored: the draft's stage, or None,
    and their questions, plain text with its line breaks, or ""."""
    if stage is not None and stage not in STAGES:
        raise ReaderCopyError("Unknown draft stage.")
    text = (questions if isinstance(questions, str) else "").strip()
    if len(text) > MAX_QUESTIONS:
        raise ReaderCopyTooLarge("The questions for readers are too long.")
    return {"stage": stage, "questions": text}


def _shown_request(meta: dict[str, Any]) -> dict[str, Any]:
    """The same as read back; a copy made before there was one has none."""
    return {"stage": meta.get("stage"), "questions": meta.get("questions") or ""}


def _owner_key(owner: str) -> str:
    return _OWNER_SAFE.sub("_", owner)[:128] or "_"


def _index_path(owner: str) -> Path:
    path = _dir() / "owners"
    path.mkdir(exist_ok=True)
    return path / f"{_owner_key(owner)}.json"


def _lock_path(owner: str) -> Path:
    path = _dir() / "locks"
    path.mkdir(exist_ok=True)
    return path / f"{_owner_key(owner)}.lock"


def _lock(owner: str) -> FileLock:
    return FileLock(str(_lock_path(owner)), timeout=LOCK_TIMEOUT)


def _paths(token: str) -> tuple[Path, Path, Path]:
    """The copy's paragraphs, meta and notes files."""
    if not TOKEN_RE.match(token):
        raise KeyError(token)
    base = _dir()
    return base / f"{token}.json", base / f"{token}.meta.json", base / f"{token}.notes.jsonl"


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


def _indexed(path: Path) -> Optional[list[str]]:
    """The tokens of a readable index: [] when there is none, None when it is damaged."""
    if not path.exists():
        return []
    index = _read(path)
    if index is not None and isinstance(index.get("tokens"), list):
        return [t for t in index["tokens"] if isinstance(t, str) and TOKEN_RE.match(t)]
    return None


def _tokens(owner: str, locked: bool = True) -> list[str]:
    """The writer's tokens. An index that exists but cannot be read is rebuilt
    from the metas that name the writer, so their copies (live links among
    them) are never dropped from it.

    The rebuild is a write, so it happens under the writer's lock: ``locked``
    says the caller already holds it (a second FileLock on the same file would
    wait on the first); otherwise it is taken here, and the index read again in
    case another request rebuilt or changed it meanwhile."""
    path = _index_path(owner)
    tokens = _indexed(path)
    if tokens is not None:
        return tokens
    if not locked:
        with _lock(owner):
            return _tokens(owner, locked=True)
    logger.warning("Rebuilding the unreadable reader-copy index of %s", owner)
    tokens = sorted(
        meta_path.name[: -len(".meta.json")]
        for meta_path in _dir().glob("*.meta.json")
        if (_read(meta_path) or {}).get("owner") == owner
    )
    _write(path, {"tokens": tokens})
    return tokens


def _clean_blocks(blocks: Any, allow_empty: bool = False) -> list[dict[str, str]]:
    if not isinstance(blocks, list) or (not blocks and not allow_empty):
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


def _node_text(node: Any) -> str:
    if not isinstance(node, dict):
        return ""
    if node.get("type") == _BREAK:
        return "\n"
    if isinstance(node.get("text"), str):
        return node["text"]
    children = node.get("content")
    return "".join(_node_text(child) for child in children) if isinstance(children, list) else ""


def blocks_from_content(content: Any) -> list[dict[str, str]]:
    """What a reader sees of a saved script: its printing paragraphs, in order,
    side-by-side ones one after the other, blank ones left out — the same as
    the app sends for a frozen copy. Held to a copy's size limits."""
    out: list[dict[str, str]] = []

    def visit(node: Any) -> None:
        if not isinstance(node, dict):
            return
        kind = node.get("type")
        kind = kind if isinstance(kind, str) else ""
        if kind in _CONTAINERS:
            for child in node.get("content") or []:
                visit(child)
            return
        if kind.startswith("titlePage") or kind in _NON_PRINTING:
            return
        text = _node_text(node)
        if text.strip():
            out.append({"type": kind, "text": text})
        if len(out) > MAX_BLOCKS:
            raise ReaderCopyTooLarge("This script is too long for a reader copy.")

    for node in (content.get("content") if isinstance(content, dict) else None) or []:
        visit(node)
    return _clean_blocks(out, allow_empty=True)


def _summary(meta: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": meta["token"],
        "title": meta.get("title", ""),
        "created_at": meta.get("created_at", ""),
        "revoked_at": meta.get("revoked_at"),
        "mode": meta.get("mode") if meta.get("mode") in MODES else "frozen",
        "expires_at": meta.get("expires_at"),
        "expired": is_expired(meta),
        "show_credit": bool(meta.get("show_credit", False)),
        **_shown_request(meta),
        "paragraphs": meta.get("paragraphs", 0),
        "feedback_count": meta.get("feedback_count", 0),
        "source": meta.get("source") or {},
    }


def _metas(owner: str, locked: bool = True) -> list[dict[str, Any]]:
    out = []
    for token in _tokens(owner, locked):
        meta = _read(_paths(token)[1])
        if meta and meta.get("owner") == owner:
            out.append(meta)
    return out


def _notes(notes_path: Path) -> list[dict[str, Any]]:
    try:
        lines = notes_path.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return []
    out = []
    for line in lines:
        try:
            note = json.loads(line)
        except ValueError:
            logger.warning("Skipping an unreadable note in %s", notes_path.name)
            continue
        if isinstance(note, dict):
            out.append(note)
    return out


def count_shared(owner: str, script_id: str) -> tuple[int, int]:
    """Copies still shared and not expired: from this script, and from all the writer's scripts."""
    shared = [m for m in _metas(owner) if _shared(m)]
    return sum(1 for m in shared if (m.get("source") or {}).get("script_id") == script_id), len(shared)


def _check_limits(owner: str, script_id: str, per_script: Optional[int], total: Optional[int]) -> None:
    """ReaderCopyLimit when one more shared copy would pass a limit (None for none).
    Called under the writer's lock."""
    in_script, in_all = count_shared(owner, script_id)
    if per_script is not None and in_script >= per_script:
        raise ReaderCopyLimit("reader_copies_script", per_script, in_script)
    if total is not None and in_all >= total:
        raise ReaderCopyLimit("reader_copies", total, in_all)


def create(
    owner: str, title: str, blocks: Any, source: dict[str, Any],
    per_script: Optional[int] = None, total: Optional[int] = None,
    mode: str = "frozen", expires_at: Optional[datetime] = None,
    owner_profile: Optional[dict[str, str]] = None, show_credit: bool = False,
    stage: Optional[str] = None, questions: str = "",
) -> dict[str, Any]:
    """Make a new copy and return its summary, token included.

    A frozen copy keeps `blocks`. A live copy keeps only its source, which
    needs a project; `blocks` are then the script as it is now, read by the
    caller (services/reader_copy_source), and only checked against the size
    limits. The shared-copy limits (None for none) are checked under the
    writer's lock, so two requests at once cannot both pass them.

    `owner_profile` (email, display name) is kept for a live copy of a project
    shared with the writer, so the shared-projects provider can still be asked
    about the writer when their account cannot be looked up at read time."""
    if mode not in MODES:
        raise ReaderCopyError("Unknown kind of reader copy.")
    clean = _clean_blocks(blocks, allow_empty=mode == "live")
    title = (title or "").strip()[:MAX_TITLE]
    src = {k: str(v).strip() for k, v in (source or {}).items() if k in ("project_id", "script_id") and v}
    if any(len(v) > MAX_ID for v in src.values()):
        raise ReaderCopyError("A project's or script's id is too long.")
    if not src.get("script_id"):
        raise ReaderCopyError("A reader copy is made from a saved script.")
    if mode == "live" and not src.get("project_id"):
        raise ReaderCopyError("A live copy is made from a script saved in a project.")
    expires = _expiry(expires_at)
    asked = _request(stage, questions)
    token = secrets.token_urlsafe(32)
    content_path, meta_path, _ = _paths(token)
    meta = {
        "token": token, "owner": owner, "title": title, "created_at": _now(), "revoked_at": None,
        "mode": mode, "expires_at": expires, "show_credit": bool(show_credit), **asked,
        "paragraphs": len(clean), "source": src, "feedback_count": 0,
    }
    if mode == "live" and owner_profile:
        meta["owner_profile"] = {
            k: str(owner_profile.get(k) or "")[:MAX_TITLE] for k in ("email", "display_name")
        }
    with _lock(owner):
        _check_limits(owner, src["script_id"], per_script, total)
        # The index first: a copy whose meta never got written is skipped when
        # listed, but one missing from the index could never be found again.
        _write(_index_path(owner), {"tokens": [*_tokens(owner), token]})
        if mode == "frozen":
            _write(content_path, {"token": token, "title": title, "created_at": meta["created_at"], "blocks": clean})
        _write(meta_path, meta)
    return _summary(meta)


def list_for(owner: str) -> list[dict[str, Any]]:
    """The owner's copies, newest first, revoked ones included."""
    # Read without the writer's lock; it is taken only to rebuild a damaged index.
    out = [_summary(m) for m in _metas(owner, locked=False)]
    out.sort(key=lambda m: m["created_at"], reverse=True)
    return out


def _owned(owner: str, token: str) -> tuple[Path, Path, Path]:
    paths = _paths(token)
    meta = _read(paths[1])
    if not meta or meta.get("owner") != owner:
        raise KeyError(token)
    return paths


def _locked_meta(owner: str, meta_path: Path, token: str) -> dict[str, Any]:
    """The copy's meta read again under the writer's lock: KeyError when it was
    deleted meanwhile, so a change never writes a meta for a copy that is gone."""
    meta = _read(meta_path)
    if not meta or meta.get("owner") != owner:
        raise KeyError(token)
    return meta


def summary_for(owner: str, token: str) -> dict[str, Any]:
    """One of the writer's copies, as listed. KeyError when it is not theirs."""
    _, meta_path, _ = _owned(owner, token)
    return _summary(_locked_meta(owner, meta_path, token))


def revoke(owner: str, token: str) -> dict[str, Any]:
    """Stop the link working: the frozen paragraphs are deleted, the feedback kept."""
    content_path, meta_path, _ = _owned(owner, token)
    with _lock(owner):
        meta = _locked_meta(owner, meta_path, token)
        if not meta.get("revoked_at"):
            meta["revoked_at"] = _now()
            _write(meta_path, meta)
        content_path.unlink(missing_ok=True)
    return _summary(meta)


def set_expiry(
    owner: str, token: str, expires_at: Optional[datetime],
    per_script: Optional[int] = None, total: Optional[int] = None,
) -> dict[str, Any]:
    """Set, move or remove a shared copy's expiry. An expired copy shared again
    this way works once more, under the same limits as a new one (None for
    none), checked under the writer's lock: ReaderCopyLimit past them."""
    _, meta_path, _ = _owned(owner, token)
    expires = _expiry(expires_at)
    with _lock(owner):
        meta = _locked_meta(owner, meta_path, token)
        if meta.get("revoked_at"):
            raise ReaderCopyError("This copy is no longer shared.")
        if is_expired(meta):
            # Not counted while expired: bringing it back takes a slot.
            _check_limits(owner, str((meta.get("source") or {}).get("script_id") or ""), per_script, total)
        meta["expires_at"] = expires
        _write(meta_path, meta)
    return _summary(meta)


def set_show_credit(owner: str, token: str, show_credit: bool) -> dict[str, Any]:
    """Show or hide the attribution footer on a shared copy."""
    _, meta_path, _ = _owned(owner, token)
    with _lock(owner):
        meta = _locked_meta(owner, meta_path, token)
        if meta.get("revoked_at"):
            raise ReaderCopyError("This copy is no longer shared.")
        meta["show_credit"] = bool(show_credit)
        _write(meta_path, meta)
    return _summary(meta)


def set_request(owner: str, token: str, changes: dict[str, Any]) -> dict[str, Any]:
    """Change what a shared copy asks of its readers: `stage` (None for none),
    `questions`, or both; one that is not given stays as it is."""
    _, meta_path, _ = _owned(owner, token)
    with _lock(owner):
        meta = _locked_meta(owner, meta_path, token)
        if meta.get("revoked_at"):
            raise ReaderCopyError("This copy is no longer shared.")
        meta.update(_request(**{**_shown_request(meta), **changes}))
        _write(meta_path, meta)
    return _summary(meta)


def revoke_for_source(owner: str, project_id: Optional[str] = None, script_id: Optional[str] = None) -> list[str]:
    """Stop sharing every copy the writer made of a project, or of one script
    (both given: of that script in that project). Returns the tokens stopped.
    For a host that withdraws a writer's access to a script they shared."""
    if not project_id and not script_id:
        raise ReaderCopyError("Name a project or a script.")
    stopped = []
    with _lock(owner):
        for meta in _metas(owner):
            source = meta.get("source") or {}
            if meta.get("revoked_at"):
                continue
            if project_id and source.get("project_id") != project_id:
                continue
            if script_id and source.get("script_id") != script_id:
                continue
            content_path, meta_path, _ = _paths(meta["token"])
            meta["revoked_at"] = _now()
            _write(meta_path, meta)
            content_path.unlink(missing_ok=True)
            stopped.append(meta["token"])
    return stopped


def forget(owner: str, token: str) -> None:
    """Delete a copy that is no longer shared, and its notes, for good."""
    content_path, meta_path, notes_path = _owned(owner, token)
    with _lock(owner):
        if not (_read(meta_path) or {}).get("revoked_at"):
            raise ReaderCopyError("Stop sharing this copy before deleting it.")
        for path in (content_path, notes_path, meta_path):
            path.unlink(missing_ok=True)
        _write(_index_path(owner), {"tokens": [t for t in _tokens(owner) if t != token]})


def feedback_for(owner: str, token: str) -> dict[str, Any]:
    """The copy's feedback, each note with the paragraph it is on, for its owner."""
    _, meta_path, notes_path = _owned(owner, token)
    meta = _read(meta_path) or {}
    return {**_summary(meta), "feedback": _notes(notes_path)}


def delete_feedback(owner: str, token: str, feedback_id: str) -> dict[str, Any]:
    """Remove one note — spam, or one the writer has dealt with."""
    _, meta_path, notes_path = _owned(owner, token)
    with _lock(owner):
        _locked_meta(owner, meta_path, token)
        notes = _notes(notes_path)
        kept = [n for n in notes if n.get("id") != feedback_id]
        if len(kept) == len(notes):
            raise KeyError(feedback_id)
        tmp = notes_path.with_suffix(".tmp")
        tmp.write_text("".join(json.dumps(n, ensure_ascii=False) + "\n" for n in kept), encoding="utf-8")
        tmp.replace(notes_path)
        meta = _locked_meta(owner, meta_path, token)
        meta["feedback_count"] = len(kept)
        _write(meta_path, meta)
    return _summary(meta)


def shared_meta(token: str) -> dict[str, Any]:
    """The meta of a copy that is still shared: KeyError when there is none or
    it was stopped, ReaderCopyExpired when it is past its expiry."""
    meta = _read(_paths(token)[1])
    if not meta or meta.get("revoked_at") or not isinstance(meta.get("owner"), str):
        raise KeyError(token)
    if is_expired(meta):
        raise ReaderCopyExpired(token)
    return meta


def view(meta: dict[str, Any], live_blocks: Optional[list[dict[str, str]]] = None) -> Optional[dict[str, Any]]:
    """What a reader sees of a shared copy: a frozen copy's own paragraphs, or
    a live copy's `live_blocks` as read from its script. None when a frozen
    copy's paragraphs are missing, or a live copy's were not given."""
    shown = {
        "title": meta.get("title", ""), "created_at": meta.get("created_at", ""),
        "mode": "live" if meta.get("mode") == "live" else "frozen", "expires_at": meta.get("expires_at"),
        "show_credit": bool(meta.get("show_credit", False)), **_shown_request(meta),
    }
    if shown["mode"] == "live":
        return None if live_blocks is None else {**shown, "blocks": live_blocks}
    content = _read(_paths(meta["token"])[0])
    if not content or not isinstance(content.get("blocks"), list):
        return None
    return {**shown, "title": content.get("title", ""), "created_at": content.get("created_at", ""), "blocks": content["blocks"]}


def read(token: str) -> Optional[dict[str, Any]]:
    """A frozen copy as a reader sees it, or None when there is none, it was
    stopped, or it is live (reader_copy_source.open_copy reads those).
    Raises ReaderCopyExpired past its expiry."""
    try:
        meta = shared_meta(token)
    except KeyError:
        return None
    return view(meta)


def paragraph_hash(text: str) -> str:
    """What a reader's page sends to name the paragraph it saw: the SHA-256 of
    its text (as the app's utils/sha256), lowercase hex."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _match_paragraph(blocks: list[dict[str, str]], paragraph: int, seen: str) -> int:
    """The paragraph a reader meant, in a live copy saved again since they
    opened it: where it was if it is unchanged, else the nearest one with the
    same text. ReaderCopyChanged when there is none."""
    if 0 <= paragraph < len(blocks) and paragraph_hash(str(blocks[paragraph].get("text") or "")) == seen:
        return paragraph
    same = [i for i, block in enumerate(blocks) if paragraph_hash(str(block.get("text") or "")) == seen]
    if not same:
        raise ReaderCopyChanged("This paragraph has changed since the page was opened.")
    return min(same, key=lambda i: abs(i - paragraph))


def _shortened(text: Optional[str]) -> Optional[str]:
    return text if text is None or len(text) <= MAX_QUOTED else text[: MAX_QUOTED - 1] + "…"


def add_feedback(
    token: str, paragraph: Any, text: Any, name: Any = "", live_blocks: Optional[list[dict[str, str]]] = None,
    seen: Optional[str] = None, quote: Optional[str] = None, quote_start: Optional[int] = None,
) -> dict[str, Any]:
    """A reader's note on one paragraph of a shared copy, appended to its notes;
    on the whole script when `paragraph` is None. `quote` is the part of the
    paragraph the reader selected, if any, and `quote_start` where it starts.
    A live copy's paragraphs are passed in as the script stands now
    (`live_blocks`); `seen`, the paragraph_hash of the text the reader saw,
    finds it again there if the script was saved since (ReaderCopyChanged when
    it is gone)."""
    if not isinstance(text, str) or not text.strip():
        raise ReaderCopyError("Feedback cannot be empty.")
    if len(text) > MAX_FEEDBACK_TEXT:
        raise ReaderCopyTooLarge("Feedback is too long.")
    content_path, meta_path, notes_path = _paths(token)
    owner = (_read(meta_path) or {}).get("owner")
    if not isinstance(owner, str):
        raise KeyError(token)
    with _lock(owner):
        meta = _read(meta_path)
        if not meta or meta.get("revoked_at"):
            raise KeyError(token)
        if is_expired(meta):
            raise ReaderCopyExpired(token)
        if meta.get("mode") == "live":
            blocks = live_blocks
        else:
            content = _read(content_path)
            blocks = content.get("blocks") if content else None
        if not isinstance(blocks, list):
            raise KeyError(token)
        block = None
        if paragraph is not None:
            if not isinstance(paragraph, int) or isinstance(paragraph, bool):
                raise ReaderCopyError("No such paragraph.")
            if meta.get("mode") == "live" and seen:
                paragraph = _match_paragraph(blocks, paragraph, seen)
            if not 0 <= paragraph < len(blocks):
                raise ReaderCopyError("No such paragraph.")
            block = blocks[paragraph]
        paragraph_text = str(block.get("text") or "") if block else None
        if quote is not None and (not quote.strip() or quote not in (paragraph_text or "")):
            raise ReaderCopyError("The selected words are not in this paragraph.")
        count = meta.get("feedback_count", 0)
        if count >= MAX_FEEDBACK_PER_COPY:
            raise ReaderCopyError("This copy has had as much feedback as it can take.")
        item = {
            "id": uuid.uuid4().hex,
            "paragraph": paragraph,
            "paragraph_type": block.get("type") if block else None,
            "paragraph_text": _shortened(paragraph_text),
            **({"quote": quote, "quote_start": quote_start} if quote else {}),
            "name": (name if isinstance(name, str) else "").strip()[:MAX_NAME],
            "text": text.strip(),
            "created_at": _now(),
        }
        line = json.dumps(item, ensure_ascii=False) + "\n"
        with notes_path.open("a+b") as notes:
            # A note cut short (a full disk) leaves no newline: start on a line
            # of our own, or this note would be unreadable along with it.
            if notes.seek(0, os.SEEK_END) > 0:
                notes.seek(-1, os.SEEK_END)
                if notes.read(1) != b"\n":
                    line = "\n" + line
            notes.write(line.encode("utf-8"))
        meta["feedback_count"] = count + 1
        _write(meta_path, meta)
    return item


def delete_owner(owner: str) -> list[str]:
    """Everything a writer made, for account deletion: copies, notes, index,
    lock. Returns the tokens deleted.

    The account is going either way, so a lock that stays busy does not stop
    it: the files are deleted anyway, the paragraphs first, so no link outlives
    the account."""
    lock = _lock(owner)
    try:
        lock.acquire()
    except Timeout:
        logger.warning("Reader copies of %s were busy; deleting them without the lock", owner)
    deleted = []
    try:
        for token in _tokens(owner):
            content_path, meta_path, notes_path = _paths(token)
            meta = _read(meta_path)
            if meta is None or meta.get("owner") == owner:
                for path in (content_path, notes_path, meta_path):
                    path.unlink(missing_ok=True)
                deleted.append(token)
        _index_path(owner).unlink(missing_ok=True)
    finally:
        if lock.is_locked:
            lock.release()
    _lock_path(owner).unlink(missing_ok=True)
    return deleted
