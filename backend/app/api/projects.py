import json
import logging
from functools import partial
from uuid import UUID

from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.dependencies import require_verified_user
from app.schemas.project import ProjectCreate, ProjectUpdate, ProjectResponse, ProjectList, ReorderRequest
from app.schemas.script import OfflineScriptUpdate, ScriptCreate, ScriptUpdate, ScriptMeta, ScriptResponse
from app.plugins import run_hooks, run_gate_hooks
from app.services import activity_service, project_service, script_service, shared_projects
from app.services.activity_service import project_name
from app.services.auth_service import AuthUser
from app.services.owner_only_fields import without_owner_fields
from app.services.quota_service import check_create_script, gate_create_script, quota_write

router = APIRouter()
logger = logging.getLogger(__name__)

# Properties an older client does not know, kept when an update leaves them out.
KEPT_PROPERTIES = {
    "story_bible", "ideas", "season_board", "room_notes",
    "series_world", "series_tone", "series_season_one", "series_later_seasons",
    "series_format", "series_formula", "series_dos", "series_donts",
}


def _content_size(content) -> int:
    """Roughly what a new script adds to storage."""
    return len(json.dumps(content).encode("utf-8")) if content is not None else 0


# ── Project endpoints ──────────────────────────────────────────────────────────

@router.post("/", response_model=ProjectResponse)
async def create_project(body: ProjectCreate):
    try:
        data = project_service.create_project(body.name)
        activity_service.record("project_created", project=data.get("name"), projectId=data.get("id"))
        await run_hooks("project:created", project=data)
        return data
    except FileExistsError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/", response_model=ProjectList)
async def list_projects(user: AuthUser = Depends(require_verified_user)):
    projects = project_service.list_projects()
    projects += await shared_projects.list_shared(user)
    return {"projects": projects}


@router.put("/device-sync/{binding_id}", response_model=ProjectResponse)
async def ensure_device_project(
    binding_id: UUID, body: ProjectCreate, user: AuthUser = Depends(require_verified_user),
):
    try:
        data, created = await run_in_threadpool(project_service.ensure_device_project, str(binding_id), body.name)
        if created:
            activity_service.record("project_created", project=data.get("name"), projectId=data.get("id"),
                                    via="device sync")
            await run_hooks("project:created", project=data)
        return data
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(project_id: str, user: AuthUser = Depends(require_verified_user)):
    try:
        data = project_service.get_project(project_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    shared = await shared_projects.project_summary(user, project_id)
    if shared:
        data["shared"] = shared
        data["properties"] = shared_projects.without_ideas(data.get("properties"))
    return data


@router.put("/reorder")
async def reorder_projects(body: ReorderRequest):
    """Batch-update sort_order for multiple projects."""
    for item in body.items:
        try:
            project_service.update_project(item.id, sort_order=item.sort_order)
        except FileNotFoundError:
            logger.warning("Skipping missing project during reorder: %s", item.id)
    return {"message": "ok"}


@router.put("/{project_id}", response_model=ProjectResponse)
async def update_project(project_id: str, body: ProjectUpdate):
    try:
        props = body.properties.model_dump() if body.properties else None
        # Properties are written whole. A client that does not send one of these
        # did not mean to empty it.
        if props is not None:
            kept = KEPT_PROPERTIES - body.properties.model_fields_set
            if kept:
                stored = project_service.get_project(project_id).get("properties") or {}
                props.update({key: stored[key] for key in kept if stored.get(key)})
        old_name = project_name(project_id) if body.name is not None else None
        data = project_service.update_project(
            project_id, body.name, props,
            color=body.color, pinned=body.pinned, sort_order=body.sort_order,
        )
        if body.name is not None and body.name != old_name:
            activity_service.record("project_renamed", project=body.name, renamedFrom=old_name, projectId=project_id)
        return data
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.delete("/{project_id}")
async def delete_project(project_id: str):
    try:
        gone = await run_in_threadpool(project_service.delete_project, project_id)
        activity_service.record(
            "project_deleted", project=gone.get("projectName"), projectId=project_id,
            scripts=gone.get("scriptCount"), trash=gone.get("id"),
        )
        await run_hooks("project:deleted", project_id=project_id)
        return {"message": f"Project '{project_id}' deleted"}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ── Script endpoints (nested under project) ───────────────────────────────────

@router.post("/{project_id}/scripts/", response_model=ScriptResponse)
async def create_script(
    project_id: str,
    body: ScriptCreate,
    user: AuthUser = Depends(require_verified_user),
):
    content = body.content
    if content is not None and shared_projects.is_shared_ref(project_id):
        # What only the owner sees is the owner's to add.
        content = without_owner_fields(content)
    try:
        limits_for = await shared_projects.limits_account(user, project_id)
        await gate_create_script(limits_for)
        async with quota_write() as root:
            await check_create_script(limits_for, root, size=_content_size(content))
            result = script_service.create_script(
                project_id, body.title, content, body.format
            )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    activity_service.record("script_created", project=project_name(project_id), projectId=project_id,
                            script=result["meta"].get("title"), scriptId=result["meta"].get("id"))
    return result


@router.put("/{project_id}/device-scripts/{script_id}", response_model=ScriptResponse)
async def ensure_device_script(
    project_id: str, script_id: UUID, body: ScriptCreate,
    user: AuthUser = Depends(require_verified_user),
):
    try:
        binding = UUID(project_id.removeprefix("sync-"))
        if project_id != f"sync-{binding}":
            raise ValueError()
    except ValueError:
        raise HTTPException(status_code=404, detail="Device sync project not found")
    try:
        try:
            return await run_in_threadpool(script_service.get_script, project_id, str(script_id))
        except FileNotFoundError:
            pass
        await gate_create_script(user)
        async with quota_write() as root:
            try:
                return await run_in_threadpool(script_service.get_script, project_id, str(script_id))
            except FileNotFoundError:
                await check_create_script(user, root, size=_content_size(body.content))
            result = await run_in_threadpool(
                script_service.ensure_device_script, project_id, str(script_id),
                body.title, body.content, body.format,
            )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    activity_service.record("script_created", project=project_name(project_id), projectId=project_id,
                            script=result["meta"].get("title"), scriptId=str(script_id), via="device sync")
    return result


@router.get("/{project_id}/scripts/", response_model=list[ScriptMeta])
async def list_scripts(project_id: str, include_preview: bool = False,
                       user: AuthUser = Depends(require_verified_user)):
    try:
        scripts = script_service.list_scripts(project_id, include_preview=include_preview)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return await shared_projects.annotate_scripts(user, project_id, scripts)


@router.get("/{project_id}/scripts/{script_id}", response_model=ScriptResponse)
async def get_script(project_id: str, script_id: str, user: AuthUser = Depends(require_verified_user)):
    try:
        result = script_service.get_script(project_id, script_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if shared_projects.is_shared_ref(project_id):
        result = script_service.for_reader(result)
    if script_id in await shared_projects.live_script_ids(user, project_id):
        result["live"] = True
    return result


@router.post("/{project_id}/scripts/{script_id}/join")
async def join_live_script(project_id: str, script_id: str, user: AuthUser = Depends(require_verified_user)):
    """Join the live session a shared script is edited in."""
    try:
        script_service.read_meta(project_id, script_id) or script_service.get_script(project_id, script_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    joined = await shared_projects.join(user, project_id, script_id)
    if joined is None:
        raise HTTPException(404, {"error": "not_live", "message": "This script is not open in a live session."})
    return {"collab_token": joined.collab_token}


@router.post("/{project_id}/scripts/{script_id}/duplicate", response_model=ScriptResponse)
async def duplicate_script(
    project_id: str,
    script_id: str,
    user: AuthUser = Depends(require_verified_user),
):
    try:
        if script_service.read_meta(project_id, script_id) is None:
            raise FileNotFoundError(f"Script '{script_id}' not found")
        await gate_create_script(user)
        async with quota_write() as root:
            await check_create_script(user, root, size=script_service.stored_size(project_id, script_id))
            result = script_service.duplicate_script(project_id, script_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    activity_service.record("script_created", project=project_name(project_id), projectId=project_id,
                            script=result["meta"].get("title"), scriptId=result["meta"].get("id"),
                            duplicatedFrom=script_id)
    return result


@router.put("/{project_id}/scripts/reorder")
async def reorder_scripts(project_id: str, body: ReorderRequest):
    """Batch-update sort_order for scripts in a project."""
    for item in body.items:
        try:
            await run_in_threadpool(script_service.update_script, project_id, item.id, sort_order=item.sort_order)
        except FileNotFoundError:
            logger.warning(
                "Skipping missing script during reorder: project=%s script=%s",
                project_id,
                item.id,
            )
    return {"message": "ok"}


@router.put("/{project_id}/scripts/{script_id}", response_model=ScriptResponse)
async def update_script(project_id: str, script_id: str, body: ScriptUpdate,
                        user: AuthUser = Depends(require_verified_user)):
    if body.content is not None:
        await shared_projects.ensure_not_live(user, project_id, script_id)
    try:
        is_content_save = body.content is not None
        old_meta = script_service.read_meta(project_id, script_id) if body.title is not None else None
        if is_content_save:
            await run_hooks("script:before_save", project_id=project_id,
                            script_id=script_id, content=body.content)
        result = await run_in_threadpool(
            script_service.update_script, project_id, script_id, body.title, body.content,
            color=body.color, pinned=body.pinned, sort_order=body.sort_order,
            allow_empty_body=body.allow_empty_body,
            owner_save=not shared_projects.is_shared_ref(project_id),
        )
        if is_content_save:
            await run_hooks("script:after_save", project_id=project_id,
                            script_id=script_id, content=body.content)
        if old_meta is not None and body.title != old_meta.get("title"):
            activity_service.record("script_renamed", project=project_name(project_id), projectId=project_id,
                                    script=body.title, renamedFrom=old_meta.get("title"), scriptId=script_id)
        return result
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except script_service.EmptyOverwriteError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.put("/{project_id}/scripts/{script_id}/offline-content", response_model=ScriptResponse)
async def update_offline_content(
    project_id: str, script_id: str, body: OfflineScriptUpdate,
    user: AuthUser = Depends(require_verified_user),
):
    # A distinct route ensures older servers cannot ignore the precondition.
    await shared_projects.ensure_not_live(user, project_id, script_id)
    try:
        before_save = partial(run_hooks, "script:before_save", project_id=project_id,
                              script_id=script_id, content=body.content)
        result = await run_in_threadpool(
            script_service.update_script, project_id, script_id, content=body.content,
            expected_content_revision=body.expected_content_revision,
            before_write=lambda: from_thread.run(before_save),
            owner_save=not shared_projects.is_shared_ref(project_id),
        )
        if result.pop("offline_applied"):
            await run_hooks("script:after_save", project_id=project_id,
                            script_id=script_id, content=body.content)
        return result
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail={"code": "offline_script_missing", "message": str(exc)})
    except script_service.EmptyOverwriteError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except script_service.ScriptRevisionConflict:
        raise HTTPException(status_code=412, detail="The cloud script changed")


@router.delete("/{project_id}/scripts/{script_id}")
async def delete_script(project_id: str, script_id: str):
    try:
        gone = await run_in_threadpool(script_service.delete_script, project_id, script_id)
        activity_service.record("script_deleted", project=gone.get("projectName") or project_name(project_id),
                                projectId=project_id, script=gone.get("scriptTitle"), scriptId=script_id,
                                trash=gone.get("id"))
        return {"message": f"Script '{script_id}' deleted"}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
