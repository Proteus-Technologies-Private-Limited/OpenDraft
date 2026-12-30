"""Projects that other accounts have shared with the signed-in account.

Core keeps every project in its owner's folder and never decides who else may
see it. A plugin that keeps a sharing list registers a provider with
``set_shared_projects_provider()``; without one, nothing is shared and the
API behaves as before.

A shared project appears in the caller's project list with the id
``~<key>``, where the provider chooses the key, so it can never collide with
one of the caller's own projects. Requests on that id act on the owner's
project with the caller's role:

- viewer and commenter: read the project, its scripts, locations, assets and
  versions
- editor: also change locations and upload assets
- ``can_create_scripts``: also add scripts to the project

Renaming, deleting, saving scripts directly and checking in versions stay
with the owner. A shared script is edited in a live session: the provider
reports which scripts open live and hands out the join token, and the app
opens those scripts through the live-session join, as it does for an invite.
A live script's content is never saved directly, by the owner either, so
direct saves cannot overwrite the live session.
"""

from __future__ import annotations

from collections.abc import Awaitable, Iterable
from dataclasses import dataclass
import inspect
import json
import logging
import re
from typing import Any, Literal, Protocol

from contextvars import ContextVar

from fastapi import Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from app.config import SharedProjectScope, current_shared_project, user_projects_dir
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser

logger = logging.getLogger(__name__)

SHARED_PREFIX = "~"
_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,128}$")

Role = Literal["viewer", "commenter", "editor"]


@dataclass(frozen=True)
class SharedProject:
    """One project shared with the caller, as the provider describes it."""
    key: str
    owner_id: str
    owner_name: str
    project_id: str
    role: Role
    can_create_scripts: bool = False
    # None: every script in the project; otherwise only these.
    script_ids: frozenset[str] | None = None

    @property
    def ref(self) -> str:
        return f"{SHARED_PREFIX}{self.key}"


@dataclass(frozen=True)
class LiveJoin:
    """What the app needs to open a script in its live session."""
    collab_token: str


class SharedProjectsProvider(Protocol):
    def shared_with(self, user: AuthUser) -> Iterable[SharedProject] | Awaitable[Iterable[SharedProject]]: ...
    def shared_project(self, user: AuthUser, key: str) -> SharedProject | None | Awaitable[SharedProject | None]: ...
    def live_script_ids(self, user: AuthUser, owner_id: str, project_id: str) -> Iterable[str] | Awaitable[Iterable[str]]: ...
    def join(self, user: AuthUser, owner_id: str, project_id: str, script_id: str) -> LiveJoin | None | Awaitable[LiveJoin | None]: ...


_provider: SharedProjectsProvider | None = None
# The shared project this request acts on, as resolved by project_access(),
# so the provider is asked once per request.
_current: ContextVar[SharedProject | None] = ContextVar("shared_project", default=None)


class ProviderUnavailable(Exception):
    """The provider failed while answering a question that must not fail open."""


def set_shared_projects_provider(provider: SharedProjectsProvider | None) -> None:
    """Register the provider of shared projects; None turns sharing off."""
    global _provider
    _provider = provider
    logger.info("Shared projects provider: %s", type(provider).__qualname__ if provider else "none")


def enabled() -> bool:
    return _provider is not None


async def _call(name: str, *args: Any, strict: bool = False) -> Any:
    """Call the provider. A failure counts as nothing shared, or raises
    ProviderUnavailable when ``strict`` (where failing open would be unsafe)."""
    if _provider is None:
        return None
    try:
        result = getattr(_provider, name)(*args)
        if inspect.isawaitable(result):
            result = await result
        return result
    except Exception as exc:
        logger.exception("Shared projects provider failed: %s", name)
        if strict:
            raise ProviderUnavailable(name) from exc
        return None


def _valid(shared: Any) -> bool:
    return (isinstance(shared, SharedProject) and bool(_KEY_RE.match(shared.key))
            and bool(_PROJECT_ID_RE.match(shared.project_id)) and bool(shared.owner_id)
            and shared.role in ("viewer", "commenter", "editor"))


def _summary(shared: SharedProject) -> dict:
    return {
        "owner_name": shared.owner_name,
        "role": shared.role,
        "can_create_scripts": shared.can_create_scripts,
    }


# Properties only a project's owner sees: the Idea Inbox, the Season Board, the room notes, and
# who has the script and who represents the writer. Everything that shows a
# shared project to someone else goes through ``without_ideas``.
OWNER_ONLY_PROPERTIES = frozenset({
    "ideas",
    "season_board",
    "room_notes",
    "submissions",
    "agent_name", "agent_contact",
    "manager_name", "manager_contact",
})


def without_ideas(properties: dict | None) -> dict:
    """A shared project's properties; the Idea Inbox and the rest of ``OWNER_ONLY_PROPERTIES`` stay the owner's own."""
    return {k: v for k, v in (properties or {}).items() if k not in OWNER_ONLY_PROPERTIES}


def project_file_without_ideas(raw: bytes) -> bytes | None:
    """``project.json`` as someone the project is shared with may see it, or
    None when it cannot be read and so cannot be known to be safe."""
    try:
        data = json.loads(raw)
        data["properties"] = without_ideas(data.get("properties"))
        return json.dumps(data, indent=2).encode("utf-8")
    except (ValueError, TypeError, AttributeError):
        logger.warning("Unreadable project.json left out of a shared project's version")
        return None


def _read_project(shared: SharedProject) -> dict | None:
    project_file = user_projects_dir(shared.owner_id) / shared.project_id / "project.json"
    try:
        data = json.loads(project_file.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError):
        logger.warning("Unreadable shared project %s of %s", shared.project_id, shared.owner_id)
        return None
    data["id"] = shared.ref
    data["properties"] = without_ideas(data.get("properties"))
    data.setdefault("color", "")
    data["pinned"] = False
    data.setdefault("sort_order", 0)
    data["shared"] = _summary(shared)
    return data


async def list_shared(user: AuthUser) -> list[dict]:
    """The projects shared with the caller, ready for the project list."""
    shared = await _call("shared_with", user)
    if not shared:
        return []
    projects = []
    seen = set()
    for item in shared:
        if not _valid(item) or item.owner_id == user.id or item.key in seen:
            continue
        seen.add(item.key)
        data = _read_project(item)
        if data is not None:
            projects.append(data)
    return projects


def is_shared_ref(project_id: str) -> bool:
    return project_id.startswith(SHARED_PREFIX)


# What each role may do on a shared project, by route. GET is always reading.
_CREATE_ROUTES = {("POST", "/api/projects/{project_id}/scripts/")}
_EDIT_ROUTES = {
    ("POST", "/api/projects/{project_id}/assets/upload"),
    ("PUT", "/api/projects/{project_id}/assets/{asset_id}/tags"),
    ("PUT", "/api/projects/{project_id}/location-list"),
    ("POST", "/api/projects/{project_id}/locations/"),
    ("PUT", "/api/projects/{project_id}/locations/{loc_id}"),
    ("DELETE", "/api/projects/{project_id}/locations/{loc_id}"),
    ("POST", "/api/projects/{project_id}/locations/discover"),
}
_READ_POSTS = {("POST", "/api/projects/{project_id}/scripts/{script_id}/join")}
# Reads every script in the project, so not offered when some are hidden.
_WHOLE_PROJECT_EDITS = {("POST", "/api/projects/{project_id}/locations/discover")}
_VERSION_ROUTE = re.compile(r"^/api/projects/\{project_id\}/versions/")


def _forbidden() -> HTTPException:
    return HTTPException(403, {"error": "forbidden_in_shared_project",
                               "message": "Only the project's owner can do this."})


def _check_role(request: Request, shared: SharedProject) -> None:
    route = request.scope.get("route")
    template = getattr(route, "path", "")
    key = (request.method.upper(), template)
    if request.method.upper() in ("GET", "HEAD") or key in _READ_POSTS:
        if shared.script_ids is not None and _VERSION_ROUTE.match(template):
            # Versions cover the whole project; with some scripts hidden, so are they.
            raise _forbidden()
        script_id = request.path_params.get("script_id")
        if script_id is not None and shared.script_ids is not None and script_id not in shared.script_ids:
            raise HTTPException(404, f"Script '{script_id}' not found")
        return
    if key in _CREATE_ROUTES and shared.can_create_scripts:
        return
    if key in _EDIT_ROUTES and shared.role == "editor":
        if key in _WHOLE_PROJECT_EDITS and shared.script_ids is not None:
            raise _forbidden()
        return
    raise _forbidden()


async def project_access(request: Request, user: AuthUser = Depends(require_verified_user)):
    """Router dependency: resolve a shared project id and enforce the role.

    Requests on the caller's own projects pass through untouched."""
    project_id = request.path_params.get("project_id")
    if not isinstance(project_id, str) or not is_shared_ref(project_id):
        yield
        return
    key = project_id[len(SHARED_PREFIX):]
    shared = await _call("shared_project", user, key) if _KEY_RE.match(key) else None
    if not _valid(shared) or shared.key != key or shared.owner_id == user.id:
        raise HTTPException(404, f"Project '{project_id}' not found")
    _check_role(request, shared)
    token = current_shared_project.set(SharedProjectScope(
        ref=project_id, root=user_projects_dir(shared.owner_id), project_id=shared.project_id,
    ))
    current = _current.set(shared)
    try:
        yield
    finally:
        _current.reset(current)
        current_shared_project.reset(token)


async def _scope_shared(user: AuthUser, project_id: str) -> SharedProject | None:
    if not is_shared_ref(project_id):
        return None
    resolved = _current.get()
    if resolved is not None and resolved.ref == project_id:
        return resolved
    shared = await _call("shared_project", user, project_id[len(SHARED_PREFIX):])
    return shared if _valid(shared) else None


async def shared_project_for(user: AuthUser, project_id: str, *, strict: bool = False) -> SharedProject | None:
    """The project another account shared with ``user`` under the id
    ``project_id`` (``~key``), as the provider describes it now; None when it
    is not shared with them (any more) or the provider cannot say, or with
    ``strict`` ProviderUnavailable when the provider fails. For work done for
    an account outside its own requests, such as a link it shared."""
    if not is_shared_ref(project_id):
        return None
    key = project_id[len(SHARED_PREFIX):]
    if not _KEY_RE.match(key):
        return None
    shared = await _call("shared_project", user, key, strict=strict)
    if not _valid(shared) or shared.key != key or shared.owner_id == user.id:
        return None
    return shared


async def owner_of(user: AuthUser, project_id: str) -> tuple[str, str]:
    """(owner id, owner's project id) for a project as the caller names it."""
    scope = current_shared_project.get()
    if scope is not None and scope.ref == project_id:
        shared = await _scope_shared(user, project_id)
        if shared is not None:
            return shared.owner_id, shared.project_id
    return user.id, project_id


async def project_summary(user: AuthUser, project_id: str) -> dict | None:
    """The shared-project details for a project response, or None for one's own."""
    shared = await _scope_shared(user, project_id)
    return _summary(shared) if shared else None


async def live_script_ids(user: AuthUser, project_id: str, *, strict: bool = False) -> frozenset[str]:
    """Scripts in this project that open in a live session."""
    if _provider is None:
        return frozenset()
    owner_id, owner_project = await owner_of(user, project_id)
    ids = await _call("live_script_ids", user, owner_id, owner_project, strict=strict)
    return frozenset(i for i in (ids or ()) if isinstance(i, str))


async def annotate_scripts(user: AuthUser, project_id: str, scripts: list[dict]) -> list[dict]:
    """Hide scripts the caller may not see and mark those that open live."""
    if _provider is None:
        return scripts
    shared = await _scope_shared(user, project_id)
    if shared is not None and shared.script_ids is not None:
        scripts = [s for s in scripts if s.get("id") in shared.script_ids]
    live = await live_script_ids(user, project_id)
    for script in scripts:
        if script.get("id") in live:
            script["live"] = True
    return scripts


async def ensure_not_live(user: AuthUser, project_id: str, script_id: str) -> None:
    """Refuse a direct save of a script that is edited in a live session.
    While the provider cannot say, saves wait (503) rather than risk
    overwriting a live session."""
    try:
        live = await live_script_ids(user, project_id, strict=True)
    except ProviderUnavailable:
        raise HTTPException(503, {"error": "sharing_unavailable",
                                  "message": "Saving is paused for a moment. Your changes are kept; try again shortly."})
    if script_id in live:
        raise HTTPException(409, {
            "error": "script_is_live",
            "message": "This script is shared and is edited in a live session. Reopen it to keep editing.",
        })


async def join(user: AuthUser, project_id: str, script_id: str) -> LiveJoin | None:
    owner_id, owner_project = await owner_of(user, project_id)
    result = await _call("join", user, owner_id, owner_project, script_id)
    if isinstance(result, LiveJoin) and isinstance(result.collab_token, str) and result.collab_token:
        return result
    return None


async def limits_account(user: AuthUser, project_id: str) -> AuthUser:
    """Whose limits apply to a new file here: the project's owner."""
    owner_id, _ = await owner_of(user, project_id)
    if owner_id == user.id:
        return user
    from app.services.auth_service import get_user_by_id
    owner = await run_in_threadpool(get_user_by_id, owner_id)
    return owner or AuthUser(id=owner_id, email="", display_name="", email_verified=True)

