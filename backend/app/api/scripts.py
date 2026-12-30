import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.config import DEFAULT_PROJECT
from app.dependencies import require_verified_user
from app.schemas.script import ScriptCreate, ScriptUpdate, ScriptMeta, ScriptResponse
from app.services import activity_service, project_service, script_service, shared_projects
from app.services.auth_service import AuthUser
from app.services.quota_service import check_create_script, gate_create_script, quota_write

router = APIRouter()


def _default_project_id() -> str:
    """Ensure the default project exists and return its ID."""
    data = project_service.ensure_default_project(DEFAULT_PROJECT)
    return data["id"]


@router.get("/", response_model=list[ScriptMeta])
async def list_scripts():
    project_id = _default_project_id()
    return script_service.list_scripts(project_id)


@router.post("/", response_model=ScriptResponse)
async def create_script(
    body: ScriptCreate,
    user: AuthUser = Depends(require_verified_user),
):
    await gate_create_script(user)
    async with quota_write() as root:
        await check_create_script(user, root, size=len(json.dumps(body.content).encode("utf-8")) if body.content is not None else 0)
        project_id = _default_project_id()
        result = script_service.create_script(
            project_id, body.title, body.content, body.format
        )
    activity_service.record("script_created", project=DEFAULT_PROJECT, projectId=project_id,
                            script=result["meta"].get("title"), scriptId=result["meta"].get("id"))
    return result


@router.get("/{script_id}", response_model=ScriptResponse)
async def get_script(script_id: str):
    project_id = _default_project_id()
    try:
        return script_service.get_script(project_id, script_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.put("/{script_id}", response_model=ScriptResponse)
async def update_script(script_id: str, body: ScriptUpdate, user: AuthUser = Depends(require_verified_user)):
    project_id = _default_project_id()
    if body.content is not None:
        await shared_projects.ensure_not_live(user, project_id, script_id)
    try:
        old_meta = script_service.read_meta(project_id, script_id) if body.title is not None else None
        result = await run_in_threadpool(
            script_service.update_script, project_id, script_id, body.title, body.content,
            allow_empty_body=body.allow_empty_body, owner_save=True,
        )
        if old_meta is not None and body.title != old_meta.get("title"):
            activity_service.record("script_renamed", project=DEFAULT_PROJECT, projectId=project_id,
                                    script=body.title, renamedFrom=old_meta.get("title"), scriptId=script_id)
        return result
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except script_service.EmptyOverwriteError as exc:
        raise HTTPException(status_code=409, detail=str(exc))


@router.delete("/{script_id}")
async def delete_script(script_id: str):
    project_id = _default_project_id()
    try:
        gone = await run_in_threadpool(script_service.delete_script, project_id, script_id)
        activity_service.record("script_deleted", project=DEFAULT_PROJECT, projectId=project_id,
                                script=gone.get("scriptTitle"), scriptId=script_id, trash=gone.get("id"))
        return {"message": f"Script '{script_id}' deleted"}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
