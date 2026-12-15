import os
import re
import sys
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path


def _get_base_dir() -> Path:
    """Return the backend root directory, handling PyInstaller frozen mode."""
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent.parent


def _get_data_dir() -> Path:
    """Return the user data directory for project storage.

    In desktop mode the OPENDRAFT_DATA_DIR env var is set by the Tauri shell
    to a platform-appropriate location.  Otherwise fall back to the local
    ``data/projects`` directory used during development.
    """
    env_dir = os.environ.get("OPENDRAFT_DATA_DIR")
    if env_dir:
        p = Path(env_dir) / "projects"
        p.mkdir(parents=True, exist_ok=True)
        return p
    return _get_base_dir() / "data" / "projects"


BASE_DIR = _get_base_dir()

# Root data directory — shared files (e.g. formatting templates) live directly
# under this. Per-user project files live under PROJECTS_DIR_BASE / "users" / <id>.
PROJECTS_DIR_BASE = _get_data_dir()

# Legacy name — kept so existing imports work. Equals the base; call
# get_projects_dir() to get the per-request, per-user scoped directory.
PROJECTS_DIR = PROJECTS_DIR_BASE

DEFAULT_PROJECT = "Default Project"

# ── Per-request user context ──
# FastAPI dependencies set this before handling a request; services resolve
# per-user paths through get_projects_dir(). Unset (None) means "unscoped"
# which maps to a shared "legacy" namespace — used only for migration/legacy
# endpoints. Authenticated endpoints must always set this.
current_user_id: ContextVar[str | None] = ContextVar("current_user_id", default=None)


@dataclass(frozen=True)
class SharedProjectScope:
    """A request on a project another account shared with the caller.

    ``ref`` is the id the caller uses for it (``~key``); ``root`` is the
    owner's projects directory and ``project_id`` the owner's id for it."""
    ref: str
    root: Path
    project_id: str


current_shared_project: ContextVar[SharedProjectScope | None] = ContextVar("current_shared_project", default=None)

_USER_ID_SAFE = re.compile(r"[^a-zA-Z0-9_-]")


def _safe_user_id(user_id: str) -> str:
    """Sanitize a user ID for safe filesystem use."""
    return _USER_ID_SAFE.sub("_", user_id)[:128]


def get_projects_dir() -> Path:
    """Return the per-user projects directory for the active request.

    Resolves to <PROJECTS_DIR_BASE>/users/<user_id>. If no user is set on the
    request context, returns the legacy shared directory (pre-auth behavior)
    — but auth-required endpoints should never reach this branch.
    """
    shared = current_shared_project.get()
    if shared is not None:
        return shared.root
    user_id = current_user_id.get()
    if user_id is None:
        # No authenticated user on this request — serve legacy files. Useful
        # for the one-time migration window and for tests that don't exercise
        # auth. Production endpoints gate on require_verified_user upstream.
        return PROJECTS_DIR_BASE / "users" / "legacy"
    return PROJECTS_DIR_BASE / "users" / _safe_user_id(user_id)


def user_projects_dir(user_id: str) -> Path:
    """The projects directory of a given account."""
    return PROJECTS_DIR_BASE / "users" / _safe_user_id(user_id)


def resolve_project_id(project_id: str) -> str:
    """The on-disk id of a project as named in this request."""
    shared = current_shared_project.get()
    if shared is not None and project_id == shared.ref:
        return shared.project_id
    return project_id


def project_dir(project_id: str) -> Path:
    """The directory of a project as named in this request: the caller's own
    project, or the owner's project when it was shared with the caller."""
    return get_projects_dir() / resolve_project_id(project_id)

# Demo mode — when True, the server shows a warning banner to users
DEMO_MODE = os.environ.get("DEMO_MODE", "").lower() in ("1", "true", "yes")

# The web app's public address (https://open-draft.com for the hosted app), the
# same variable the collab server builds emailed links from. The pages the
# server answers name their canonical address on it (app/canonical.py); unset,
# they name none.
APP_URL = (os.environ.get("APP_URL") or "").strip().rstrip("/")

# ── Auth / collab integration ──
# Collab server is the identity provider. Backend validates collab-issued JWTs
# locally using the shared HS256 secret, and (when co-located) reads the user
# record from the collab SQLite file. When not co-located, /api/auth/* proxies
# to the collab server over HTTPS.
COLLAB_JWT_SECRET = os.environ.get("COLLAB_JWT_SECRET") or os.environ.get("JWT_SECRET") or ""
COLLAB_DB_PATH = os.environ.get("COLLAB_DB_PATH") or ""  # e.g. /data/collab/collab.sqlite3
COLLAB_SERVER_URL = (os.environ.get("COLLAB_SERVER_URL") or "http://localhost:4000").rstrip("/")

# Default account limits. Zero means unlimited.
def _limit_setting(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, str(default)))
    except ValueError:
        return default
    return value if value >= 0 else default


FREE_PLAN_FILE_LIMIT = _limit_setting("FREE_PLAN_FILE_LIMIT", 5)
FREE_PLAN_STORAGE_MB = _limit_setting("FREE_PLAN_STORAGE_MB", 0)
MAX_UPLOAD_MB = _limit_setting("MAX_UPLOAD_MB", 50)

# Reader copies still shared at once (stopped ones do not count): per script,
# and per account across all its scripts. Zero means unlimited.
READER_COPIES_PER_SCRIPT = _limit_setting("READER_COPIES_PER_SCRIPT", 5)
READER_COPIES_PER_USER = _limit_setting("READER_COPIES_PER_USER", READER_COPIES_PER_SCRIPT * FREE_PLAN_FILE_LIMIT)

# Import from Link on the web: the server fetches a shared file for the user.
# Downloads one account may run at once, and the largest file passed on.
# Zero means unlimited.
LINK_IMPORTS_PER_USER = _limit_setting("LINK_IMPORTS_PER_USER", 5)
LINK_IMPORT_MAX_MB = _limit_setting("LINK_IMPORT_MAX_MB", 25)

# Deleted projects and scripts are kept in a per-user trash for this many days
# so support can restore them, then purged. 0 deletes immediately, as before.
try:
    TRASH_RETENTION_DAYS = max(0, int(os.environ.get("TRASH_RETENTION_DAYS", "30")))
except ValueError:
    TRASH_RETENTION_DAYS = 30

# The backend reports project and script activity to the collab server's audit
# log (it owns accounts and the admin console). Set to 0/false to turn it off.
AUDIT_TO_COLLAB = os.environ.get("AUDIT_TO_COLLAB", "1").lower() not in ("0", "false", "no", "off")
