import asyncio
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from filelock import Timeout as FileLockTimeout
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

import logging

from app.api import account, scripts, auth, export, projects, versions, assets, collab, link_preview, link_import, formatting_templates, locations, admin, reader_copies
from app.config import APP_URL, COLLAB_JWT_SECRET, PROJECTS_DIR_BASE, BASE_DIR, DEMO_MODE
from app.dependencies import require_verified_user
from app.middleware.body_limit import BodySizeLimitMiddleware
from app.middleware.user_context import UserContextMiddleware
from app.plugins import get_plugin_routers, run_hooks
from app import frontend_plugins
from app.canonical import canonical_url, with_canonical
from app.services.user_migration import migrate_legacy_projects
from app.services import activity_service, shared_projects, trash_service
from app.static_files import IMMUTABLE, CompressedStaticFiles

logger = logging.getLogger(__name__)

STATIC_DIR = BASE_DIR / "static"

# Deleted projects and scripts older than TRASH_RETENTION_DAYS are purged at
# startup and then this often. With the trash off (0), whatever it still holds
# from before is purged once at startup.
TRASH_PURGE_INTERVAL_SEC = 6 * 3600


async def _purge_trash_forever() -> None:
    while True:
        try:
            await asyncio.to_thread(trash_service.purge_expired)
            if not trash_service.enabled():
                return
        except Exception:
            logger.exception("Trash purge failed; will try again in %d s", TRASH_PURGE_INTERVAL_SEC)
        await asyncio.sleep(TRASH_PURGE_INTERVAL_SEC)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: ensure projects data directory exists, then migrate any legacy
    # (pre-auth) project directories into users/legacy/.
    PROJECTS_DIR_BASE.mkdir(parents=True, exist_ok=True)
    migrate_legacy_projects(PROJECTS_DIR_BASE)

    # Auth config sanity check — make misconfiguration obvious at boot rather
    # than leaving the user to diagnose silent 401s mid-session.
    if not COLLAB_JWT_SECRET:
        logger.error(
            "=" * 72 + "\n"
            "COLLAB_JWT_SECRET is NOT SET. Every authenticated request will\n"
            "return 401 Unauthorized. Run ./setup_auth_env.sh at the project\n"
            "root to generate a shared secret for backend + collab-server.\n"
            + "=" * 72
        )
    purger = asyncio.create_task(_purge_trash_forever()) if trash_service.enabled() or trash_service.has_entries() else None
    # Plugins start after core is ready; a failing hook is logged, not fatal.
    await run_hooks("app:startup", app=app)
    try:
        yield
    finally:
        await run_hooks("app:shutdown", app=app)
        if purger is not None:
            purger.cancel()
        await activity_service.close()


app = FastAPI(
    title="OpenDraft API",
    description="Backend API for OpenDraft screenwriting application",
    version="2.21.0",
    lifespan=lifespan,
)

@app.exception_handler(FileLockTimeout)
async def script_busy_handler(request: Request, exc: FileLockTimeout):
    """Another save of the same script is still running. The caller can retry."""
    logging.getLogger(__name__).warning("Script lock timed out: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "This script is being saved elsewhere. Try again in a moment."},
        headers={"Retry-After": "2"},
    )


# Build allowed origins list — always include Tauri + localhost patterns.
# In demo/cloud mode, CORS_ORIGINS env var adds the Cloud Run URL etc.
_cors_origins = ["tauri://localhost"]
_extra_origins = os.environ.get("CORS_ORIGINS", "")
if _extra_origins:
    _cors_origins.extend([o.strip() for o in _extra_origins.split(",") if o.strip()])

# Set the per-request user context from a bearer token (runs before any route
# handler so services can resolve user-scoped paths).
app.add_middleware(UserContextMiddleware)

# Reader-copy bodies are capped while they arrive (a route's own check would
# only run once the whole body had been read).
app.add_middleware(BodySizeLimitMiddleware, limits=reader_copies.BODY_LIMITS)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    # Allow localhost and *.localhost (Tauri Windows) only.
    # The web backend is no longer used by Tauri desktop/mobile (they use
    # local SQLite), so we don't need to allow arbitrary local-network IPs.
    allow_origin_regex=r"^https?://(localhost|[\w.-]*\.localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # A file downloaded for an Import carries its name and its type here.
    expose_headers=["Content-Disposition", "X-Download-Type"],
)

app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(account.router, prefix="/api", tags=["account"])

# User-scoped file routers — require a verified user on every request. The
# UserContextMiddleware has already pushed user_id into the ContextVar so
# services resolve paths under users/<id>/.
_user_scoped = [Depends(require_verified_user)]
app.include_router(scripts.router, prefix="/api/scripts", tags=["scripts"], dependencies=_user_scoped)
# Project routes also resolve projects shared with the caller (services/shared_projects).
_project_scoped = [*_user_scoped, Depends(shared_projects.project_access)]
app.include_router(projects.router, prefix="/api/projects", tags=["projects"], dependencies=_project_scoped)
app.include_router(versions.router, prefix="/api/projects", tags=["versions"], dependencies=_project_scoped)
app.include_router(assets.router, prefix="/api/projects", tags=["assets"], dependencies=_project_scoped)
app.include_router(locations.router, prefix="/api/projects", tags=["locations"], dependencies=_project_scoped)
# Collab session management writes to a shared JSON file, so anonymous access
# would let anyone invite to / revoke sessions for any project. The frontend
# normally talks directly to the collab-server for invites; these routes are
# kept for legacy callers and require a verified user.
app.include_router(collab.router, prefix="/api/collab", tags=["collab"], dependencies=_user_scoped)

# Admin inventory for the collab server's admin console. Authorised by a
# short-lived token the collab server mints, not by a user session.
app.include_router(admin.router, prefix="/api/admin", tags=["admin"])

# Not user-scoped: export stubs, link previews, shared formatting templates.
app.include_router(export.router, prefix="/api/export", tags=["export"])
app.include_router(link_preview.router, prefix="/api/link", tags=["link-preview"])
app.include_router(link_import.router, prefix="/api/import", tags=["import"], dependencies=_user_scoped)
app.include_router(formatting_templates.router, prefix="/api/formatting-templates", tags=["formatting-templates"])
# Reader copies: the writer's routes need a verified user; reading a copy and
# leaving feedback need only its link.
app.include_router(reader_copies.router, prefix="/api/reader-copies", tags=["reader-copies"])
app.include_router(reader_copies.public_router, prefix="/api/read", tags=["reader-copies"])

# Mount plugin routers (registered by external plugins before app startup)
for _prefix, _router, _tags in get_plugin_routers():
    app.include_router(_router, prefix=_prefix, tags=_tags)

# Runtime frontend plugins: one folder each under backend/plugins (or
# OPENDRAFT_PLUGINS_DIR), listed at /api/plugins and served from /plugins —
# only the files of plugins that list includes, never hidden files or anything
# outside a plugin's folder (not a StaticFiles mount over the whole directory).
# Added before the SPA catch-all below, which would otherwise answer them.
frontend_plugins.ensure_plugins_dir()
app.include_router(frontend_plugins.router, prefix="/api/plugins", tags=["frontend-plugins"])
app.include_router(frontend_plugins.files_router, prefix="/plugins", tags=["frontend-plugins"])


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/demo-info")
async def demo_info():
    return {
        "demo": DEMO_MODE,
        "message": (
            "This is a shared demo instance of OpenDraft. "
            "All files are public — other users trying the demo can see and edit them. "
            "Do not store any confidential information. "
            "The demo server resets every hour — all data will be lost. "
            "For production use, download the app for your platform and use it on your own machine securely. "
            "For team use, try the Cloud edition of OpenDraft."
        ) if DEMO_MODE else None,
    }


# Serve the built frontend as static files
if STATIC_DIR.is_dir():
    # Serve JS/CSS/assets from /assets
    app.mount("/assets", CompressedStaticFiles(directory=STATIC_DIR / "assets", cache_control=IMMUTABLE), name="assets")

    # Serve dictionary files for spell check
    dictionaries_dir = STATIC_DIR / "dictionaries"
    if dictionaries_dir.is_dir():
        app.mount("/dictionaries", CompressedStaticFiles(directory=dictionaries_dir), name="dictionaries")

    # Catch-all: serve static files or index.html for SPA routing
    @app.get("/{full_path:path}")
    async def serve_spa(request: Request, full_path: str):
        # Don't intercept /api or /health
        if full_path.startswith("api/") or full_path == "health":
            return {"detail": "Not found"}
        # Serve static files (favicon.svg, fonts, etc.) if they exist
        static_file = STATIC_DIR / full_path
        if full_path and static_file.is_file() and STATIC_DIR in static_file.resolve().parents:
            return FileResponse(static_file)
        index = STATIC_DIR / "index.html"
        if index.exists():
            # Every route answers with this page, so the public ones name their
            # one address for search engines (app/canonical.py).
            canonical = canonical_url(APP_URL, full_path, request.url.query)
            if canonical:
                return HTMLResponse(with_canonical(index.read_text(encoding="utf-8"), canonical))
            return FileResponse(index)
        return {"app": "OpenDraft", "version": "0.5.0"}
else:
    @app.get("/")
    async def root():
        return {"app": "OpenDraft", "version": "0.5.0", "note": "Run build.sh to deploy frontend"}
