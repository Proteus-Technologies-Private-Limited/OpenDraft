"""Where a reader copy's paragraphs come from (services/reader_copy_service).

A frozen copy keeps its own. A live copy is read from its script each time:
the script as last saved, read as the writer who shared it, so the link shows
only what that writer can still read. Once the script is deleted (or moved to
the trash), or the project is no longer shared with the writer, the copy has
nothing to show and a reader is told it is no longer shared.

A script edited in a live session is read as last written to disk, which can
trail the session by the session's own save interval.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Optional

from fastapi.concurrency import run_in_threadpool

from app.config import user_projects_dir
from app.services import reader_copy_service as copies
from app.services import shared_projects
from app.services.auth_service import AuthUser, get_user_by_id

logger = logging.getLogger(__name__)

#: A project's or script's id on disk: word characters and hyphens only, so it
#: is always a single path part (project ids are slugs of the project's name).
_ID_RE = re.compile(r"^[\w-]{1,128}$")


class SourceUnavailable(Exception):
    """A live copy's script cannot be read: gone, or no longer the writer's to read."""


def _read_script(root: Path, project_id: str, script_id: str) -> dict[str, Any]:
    if not _ID_RE.match(project_id) or not _ID_RE.match(script_id):
        raise SourceUnavailable(script_id)
    scripts = (root / project_id / "scripts").resolve()
    if not scripts.is_relative_to(root.resolve()):
        raise SourceUnavailable(script_id)
    meta_file, content_file = scripts / f"{script_id}.meta.json", scripts / f"{script_id}.json"
    try:
        if not meta_file.is_file():
            raise SourceUnavailable(script_id)
        content = json.loads(content_file.read_text(encoding="utf-8")) if content_file.exists() else {}
    except (OSError, ValueError) as exc:
        logger.warning("Live reader copy could not read script %s/%s: %s", project_id, script_id, exc)
        raise SourceUnavailable(script_id) from exc
    return content if isinstance(content, dict) else {}


async def live_blocks(owner: str, source: dict[str, Any], user: Optional[AuthUser] = None) -> list[dict[str, str]]:
    """A live copy's paragraphs: its script as last saved, read as `owner`
    (the writer who shares it; `user` when the caller already has them).
    Raises SourceUnavailable, or ReaderCopyTooLarge for a script past the limits."""
    project_id, script_id = source.get("project_id"), source.get("script_id")
    if not isinstance(project_id, str) or not isinstance(script_id, str) or not project_id or not script_id:
        raise SourceUnavailable(script_id)
    if shared_projects.is_shared_ref(project_id):
        if user is None or user.id != owner:
            user = await run_in_threadpool(get_user_by_id, owner)
            user = user or AuthUser(id=owner, email="", display_name="", email_verified=True)
        shared = await shared_projects.shared_project_for(user, project_id)
        if shared is None or (shared.script_ids is not None and script_id not in shared.script_ids):
            raise SourceUnavailable(script_id)
        root, project_id = user_projects_dir(shared.owner_id), shared.project_id
    else:
        root = user_projects_dir(owner)
    content = await run_in_threadpool(_read_script, root, project_id, script_id)
    return copies.blocks_from_content(content)


async def view(meta: dict[str, Any]) -> dict[str, Any]:
    """What a reader sees of a shared copy (from reader_copy_service.shared_meta).
    KeyError when there is nothing to show."""
    blocks = None
    if meta.get("mode") == "live":
        try:
            blocks = await live_blocks(meta["owner"], meta.get("source") or {})
        except SourceUnavailable:
            raise KeyError(meta.get("token"))
    shown = await run_in_threadpool(copies.view, meta, blocks)
    if shown is None:
        raise KeyError(meta.get("token"))
    return shown


async def open_copy(token: str) -> dict[str, Any]:
    """A shared copy as a reader sees it, frozen or live. KeyError when there
    is none, it was stopped or its script is unavailable; ReaderCopyExpired
    past its expiry. For plugins that show a copy another way (an export, say):
    core's public routes also run the open gate first."""
    meta = await run_in_threadpool(copies.shared_meta, token)
    return await view(meta)
