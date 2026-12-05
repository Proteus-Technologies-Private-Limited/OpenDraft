"""Quota gates for new cloud files and uploads."""

from collections.abc import Iterable
from contextlib import asynccontextmanager
from dataclasses import dataclass
import os
from pathlib import Path
from time import monotonic

from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from filelock import AsyncFileLock

from app.config import get_projects_dir
from app.plugins import run_gate_hooks
from app.services.auth_service import AuthUser
from app.services.entitlements import (
    CLOUD_FILES, MAX_UPLOAD_BYTES, READER_COPIES, READER_COPIES_PER_SCRIPT, STORAGE_BYTES, Entitlements,
    get_entitlements,
)

QUOTA_CHECK_CREATE_SCRIPT = "quota:check:create_script"
QUOTA_CHECK_UPLOAD_ASSET = "quota:check:upload_asset"
QUOTA_CHECK_CREATE_READER_COPY = "quota:check:create_reader_copy"
_USAGE_TTL = 30
_MAX_CACHE_ENTRIES = 1024


@dataclass(frozen=True)
class Usage:
    files: int
    bytes: int


_cache: dict[Path, tuple[float, Usage]] = {}


def invalidate_usage(root: Path) -> None:
    _cache.pop(root, None)


def count_user_scripts() -> int:
    return _count_scripts(get_projects_dir())


def _count_scripts(root: Path) -> int:
    try:
        projects = list(root.iterdir())
    except FileNotFoundError:
        return 0
    return sum(
        1 for project in projects
        if project.is_dir() and not project.is_symlink() and not project.name.startswith(".")
        for script in (project / "scripts").glob("*.meta.json")
        if script.is_file() and not script.is_symlink()
    )


def _raise_walk_error(error: OSError) -> None:
    if not isinstance(error, FileNotFoundError):
        raise error


# Kept in the account folder but not counted as storage: deleted items in the
# trash (purged after TRASH_RETENTION_DAYS), the server's own bookkeeping, and
# each project's version history (.git), whose objects are never pruned and
# so would never shrink when files are deleted.
_NOT_COUNTED_DIRS = frozenset({".trash", ".locks", ".script-staging"})
_NOT_COUNTED_ANYWHERE = frozenset({".git"})
_NOT_COUNTED_FILES = frozenset({".quota.lock"})


def _measure_root(root: Path) -> Usage:
    total_bytes = 0
    for directory, dirs, names in os.walk(root, onerror=_raise_walk_error):
        dirs[:] = [d for d in dirs if d not in _NOT_COUNTED_ANYWHERE]
        if Path(directory) == root:
            dirs[:] = [d for d in dirs if d not in _NOT_COUNTED_DIRS]
            names = [n for n in names if n not in _NOT_COUNTED_FILES]
        for name in names:
            path = Path(directory) / name
            if path.is_symlink():
                continue
            try:
                total_bytes += path.stat().st_size
            except FileNotFoundError:
                continue
    return Usage(_count_scripts(root), total_bytes)


def measure_usage(roots: Iterable[Path], *, fresh: bool = False) -> Usage:
    files = size = 0
    for root in dict.fromkeys(roots):
        cached = None if fresh else _cache.get(root)
        if cached and monotonic() - cached[0] < _USAGE_TTL:
            usage = cached[1]
        else:
            measured_at = monotonic()
            usage = _measure_root(root)
            if not fresh:
                if len(_cache) >= _MAX_CACHE_ENTRIES:
                    _cache.clear()
                _cache[root] = (measured_at, usage)
        files += usage.files
        size += usage.bytes
    return Usage(files, size)


def _quota_error(plan: Entitlements, kind: str, limit: int, current: int) -> HTTPException:
    messages = {
        "files": f"You've reached the {plan.plan_label} plan limit of {limit} files.",
        "storage": f"There's not enough cloud storage on the {plan.plan_label} plan.",
        "upload": f"This file is too large for the {plan.plan_label} plan.",
        "reader_copies_script": f"This script already has {current} shared copies. Stop sharing one to make another.",
        "reader_copies": f"You already have {current} shared copies. Stop sharing one to make another.",
    }
    return HTTPException(402, {
        "error": "quota_exceeded", "kind": kind, "message": messages[kind],
        "current_plan": plan.plan_id, "plan_label": plan.plan_label, "limit": limit, "current": current,
    })


@asynccontextmanager
async def quota_write():
    """Serialize new files and uploads across workers sharing a storage root."""
    root = get_projects_dir()
    root.mkdir(parents=True, exist_ok=True)
    async with AsyncFileLock(root / ".quota.lock", timeout=10):
        try:
            yield root
        finally:
            invalidate_usage(root)


async def gate_create_script(user: AuthUser) -> None:
    """Plugin gates for a new script. Run before quota_write(), so a slow gate
    does not hold up the account's other writes."""
    await run_gate_hooks(QUOTA_CHECK_CREATE_SCRIPT, user=user)


async def gate_upload_asset(user: AuthUser, size: int) -> None:
    """Plugin gates for a new asset. Run before quota_write()."""
    await run_gate_hooks(QUOTA_CHECK_UPLOAD_ASSET, user=user, size=size)


async def check_additions(user: AuthUser, root: Path, *, files: int = 0, size: int = 0) -> None:
    """Refuse adding ``files`` scripts and ``size`` bytes when that would pass
    the account's limits. Call inside quota_write()."""
    plan = await get_entitlements(user)
    file_limit = plan.limits[CLOUD_FILES] if files else None
    storage_limit = plan.limits[STORAGE_BYTES]
    if file_limit is None and storage_limit is None:
        return
    if storage_limit is not None:
        usage = await run_in_threadpool(measure_usage, (root,), fresh=True)
        if usage.bytes >= storage_limit or usage.bytes + max(size, 0) > storage_limit:
            raise _quota_error(plan, "storage", storage_limit, usage.bytes)
        count = usage.files
    else:
        count = await run_in_threadpool(_count_scripts, root)
    if file_limit is not None and count + files > file_limit:
        raise _quota_error(plan, "files", file_limit, count)


async def check_create_script(user: AuthUser, root: Path, size: int = 0) -> None:
    """Refuse a new script past the file or storage limit. Call inside quota_write()."""
    await check_additions(user, root, files=1, size=size)


async def check_upload_asset(user: AuthUser, root: Path, size: int) -> None:
    """Refuse an upload past the upload or storage limit. Call inside quota_write()."""
    plan = await get_entitlements(user)
    upload_limit = plan.limits[MAX_UPLOAD_BYTES]
    if upload_limit is not None and size > upload_limit:
        raise _quota_error(plan, "upload", upload_limit, size)
    await check_additions(user, root, size=size)


async def check_planned_additions(user: AuthUser, *, files: int, size: int, largest_upload: int) -> None:
    """Refuse a batch before any of it is written: ``files`` new scripts and
    ``size`` bytes in all, the biggest single upload being ``largest_upload``.

    For work that adds many files at once (opening an archive as a project),
    so it can be turned away whole instead of failing part-way. The same
    plugin gates and limits run as for one script or one upload; each write
    that follows is still checked on its own, so this is a forecast, not a
    reservation."""
    if files > 0:
        await gate_create_script(user)
    if largest_upload > 0:
        await gate_upload_asset(user, largest_upload)
    plan = await get_entitlements(user)
    upload_limit = plan.limits[MAX_UPLOAD_BYTES]
    if upload_limit is not None and largest_upload > upload_limit:
        raise _quota_error(plan, "upload", upload_limit, largest_upload)
    async with quota_write() as root:
        await check_additions(user, root, files=files, size=size)


async def gate_create_reader_copy(
    user: AuthUser, script_id: str, project_id: str | None = None, mode: str = "frozen",
) -> None:
    """Plugin gates for a new reader copy (mode: frozen or live)."""
    await run_gate_hooks(
        QUOTA_CHECK_CREATE_READER_COPY, user=user, script_id=script_id, project_id=project_id, mode=mode,
    )


async def reader_copy_limits(user: AuthUser):
    """The account's plan and its shared-copy limits (per script, in all), None for unlimited."""
    plan = await get_entitlements(user)
    return plan, plan.limits.get(READER_COPIES_PER_SCRIPT), plan.limits.get(READER_COPIES)


def reader_copy_quota_error(plan: Entitlements, kind: str, limit: int, current: int) -> HTTPException:
    """402 for a reader copy past a limit: kind is reader_copies_script or reader_copies."""
    return _quota_error(plan, kind, limit, current)
