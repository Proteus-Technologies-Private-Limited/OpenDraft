from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.concurrency import run_in_threadpool

from app.config import get_projects_dir
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser
from app.services.entitlements import CLOUD_FILES, MAX_UPLOAD_BYTES, STORAGE_BYTES, get_entitlements
from app.services.quota_service import measure_usage

router = APIRouter()
VerifiedUser = Annotated[AuthUser, Depends(require_verified_user)]


@router.get("/account/usage")
async def account_usage(user: VerifiedUser, response: Response):
    """Cloud files and storage used by the signed-in account, against its limits.

    A limit of null means unlimited."""
    response.headers["Cache-Control"] = "private, no-store"
    plan = await get_entitlements(user)
    usage = await run_in_threadpool(measure_usage, (get_projects_dir(),))
    return {
        "plan_id": plan.plan_id,
        "plan_label": plan.plan_label,
        "files": {"used": usage.files, "limit": plan.limits[CLOUD_FILES]},
        "storage_bytes": {"used": usage.bytes, "limit": plan.limits[STORAGE_BYTES]},
        "max_upload_bytes": plan.limits[MAX_UPLOAD_BYTES],
    }
