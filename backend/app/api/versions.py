"""Version control API endpoints for OpenDraft projects."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.concurrency import run_in_threadpool

from app.config import project_dir
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser
from app.services.quota_service import check_additions, gate_create_script, quota_write
from app.schemas.version import (
    CheckinRequest,
    DiffResponse,
    VersionCommitResponse,
    VersionInfo,
)
from app.services import activity_service, git_service, shared_projects
from app.services.activity_service import project_name
from app.services.owner_only_fields import script_file_without_owner_fields, without_owner_fields

router = APIRouter()
logger = logging.getLogger(__name__)


def _project_path(project_id: str):
    """Resolve and validate project directory path."""
    path = project_dir(project_id)
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")
    return path


@router.post("/{project_id}/versions/checkin", response_model=VersionCommitResponse)
async def checkin(project_id: str, body: CheckinRequest):
    """Stage all changes and create a version checkpoint (git commit)."""
    path = _project_path(project_id)

    # Ensure repo is initialized
    git_service.init_repo(path)

    result = git_service.commit(path, body.message)
    if (result or {}).get("hash"):
        activity_service.record("version_saved", project=project_name(project_id), projectId=project_id,
                                message=body.message, version=str(result["hash"])[:12])
    return result


@router.get("/{project_id}/versions/", response_model=list[VersionInfo])
async def list_versions(
    project_id: str,
    limit: int = Query(50, ge=1, le=500),
    script_id: str | None = Query(None, description="Filter to commits containing this script"),
):
    """List version history for a project.

    When ``script_id`` is provided, only commits whose tree contains the
    matching ``scripts/<script_id>.json`` file are returned — so the client
    never sees versions where the script never existed.
    """
    path = _project_path(project_id)

    # Ensure repo is initialized
    git_service.init_repo(path)

    return git_service.get_log(path, limit=limit, script_id=script_id)


@router.get("/{project_id}/versions/diff", response_model=DiffResponse)
async def get_diff(
    project_id: str,
    from_hash: str = Query(..., description="Starting commit hash"),
    to_hash: str = Query(..., description="Ending commit hash"),
):
    """Get the unified diff between two versions.

    A version holds the whole project file, so for a project someone else
    shared, what stays the owner's own is taken out of it first."""
    path = _project_path(project_id)
    redact = None
    if shared_projects.is_shared_ref(project_id):
        redact = {
            "project.json": shared_projects.project_file_without_ideas,
            "scripts/": script_file_without_owner_fields,
        }

    try:
        diff_text = git_service.get_diff(path, from_hash, to_hash, redact)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {"diff": diff_text, "from_hash": from_hash, "to_hash": to_hash}


@router.get("/{project_id}/versions/{commit_hash}/scripts/{script_id}")
async def get_script_at_version(project_id: str, commit_hash: str, script_id: str):
    """Return script content as it existed at a specific commit."""
    path = _project_path(project_id)

    try:
        content_str = git_service.get_file_at_version(
            path, commit_hash, f"scripts/{script_id}.json"
        )
        meta_str = git_service.get_file_at_version(
            path, commit_hash, f"scripts/{script_id}.meta.json"
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    import json

    content = json.loads(content_str)
    if shared_projects.is_shared_ref(project_id):
        content = without_owner_fields(content)
    return {
        "meta": json.loads(meta_str),
        "content": content,
    }


@router.delete("/{project_id}/versions/{commit_hash}")
async def delete_version(project_id: str, commit_hash: str):
    """Delete one version checkpoint. The project's current files are untouched."""
    path = _project_path(project_id)

    try:
        result = git_service.delete_version(path, commit_hash)
        activity_service.record("version_deleted", project=project_name(project_id), projectId=project_id,
                                version=commit_hash[:12])
        return result
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        logger.exception("Deleting version %s of %s failed", commit_hash, project_id)
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/{project_id}/versions/restore/{commit_hash}", response_model=VersionCommitResponse)
async def restore_version(project_id: str, commit_hash: str, user: AuthUser = Depends(require_verified_user)):
    """Restore the project to a specific version (creates a new commit).

    Scripts deleted since that version come back, so the restore is checked
    against the account's file and storage limits first."""
    path = _project_path(project_id)

    try:
        scripts, _ = await run_in_threadpool(git_service.restore_additions, path, commit_hash)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if scripts:
        await gate_create_script(user)
    async with quota_write() as root:
        try:
            scripts, added = await run_in_threadpool(git_service.restore_additions, path, commit_hash)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if scripts or added > 0:
            await check_additions(user, root, files=scripts, size=added)
        try:
            result = git_service.restore_version(path, commit_hash)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    activity_service.record("version_restored", project=project_name(project_id), projectId=project_id,
                            version=commit_hash[:12])
    return result
