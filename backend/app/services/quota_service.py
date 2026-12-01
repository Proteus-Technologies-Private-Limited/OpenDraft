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
from app.services.entitlements import CLOUD_FILES, MAX_UPLOAD_BYTES, STORAGE_BYTES, Entitlements, get_entitlements

QUOTA_CHECK_CREATE_SCRIPT = "quota:check:create_script"
QUOTA_CHECK_UPLOAD_ASSET = "quota:check:upload_asset"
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


def _measure_root(root: Path) -> Usage:
    total_bytes = 0
    for directory, _, names in os.walk(root, onerror=_raise_walk_error):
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
    }
    return HTTPException(402, {
        "error": "quota_exceeded", "kind": kind, "message": messages[kind],
        "current_plan": plan.plan_id, "limit": limit, "current": current,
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


async def check_create_script(user: AuthUser, root: Path) -> None:
    plan = await get_entitlements(user)
    file_limit = plan.limits[CLOUD_FILES]
    storage_limit = plan.limits[STORAGE_BYTES]
    if storage_limit is not None:
        usage = await run_in_threadpool(measure_usage, (root,), fresh=True)
        if usage.bytes >= storage_limit:
            raise _quota_error(plan, "storage", storage_limit, usage.bytes)
        count = usage.files
    elif file_limit is not None:
        count = await run_in_threadpool(_count_scripts, root)
    else:
        count = 0
    if file_limit is not None and count >= file_limit:
        raise _quota_error(plan, "files", file_limit, count)
    await run_gate_hooks(QUOTA_CHECK_CREATE_SCRIPT, user=user)


async def upload_limit(user: AuthUser) -> int | None:
    """The largest single upload the account allows, or None for no limit."""
    return (await get_entitlements(user)).limits[MAX_UPLOAD_BYTES]


async def check_upload_asset(user: AuthUser, root: Path, size: int) -> None:
    plan = await get_entitlements(user)
    file_limit = plan.limits[MAX_UPLOAD_BYTES]
    if file_limit is not None and size > file_limit:
        raise _quota_error(plan, "upload", file_limit, size)
    storage_limit = plan.limits[STORAGE_BYTES]
    if storage_limit is not None:
        usage = await run_in_threadpool(measure_usage, (root,), fresh=True)
        if usage.bytes + size > storage_limit:
            raise _quota_error(plan, "storage", storage_limit, usage.bytes)
    await run_gate_hooks(QUOTA_CHECK_UPLOAD_ASSET, user=user, size=size)
