from typing import Annotated

from fastapi import APIRouter, Depends, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.config import get_projects_dir
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser
from app.services.entitlements import CLOUD_FILES, MAX_UPLOAD_BYTES, STORAGE_BYTES, get_entitlements
from app.services.quota_service import check_planned_additions, measure_usage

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


class PlannedAdditions(BaseModel):
    files: int = Field(0, ge=0, description="New scripts the work will create")
    bytes: int = Field(0, ge=0, description="Bytes it will add in all")
    largest_upload_bytes: int = Field(0, ge=0, description="Its biggest single upload")


@router.post("/account/check-additions")
async def check_additions_fit(body: PlannedAdditions, user: VerifiedUser):
    """Whether a batch of new files would fit the account's limits.

    402 quota_exceeded, the same body a single over-limit write gets, when it
    would not; otherwise {"fits": true}. Nothing is written or reserved."""
    await check_planned_additions(
        user, files=body.files, size=body.bytes, largest_upload=body.largest_upload_bytes,
    )
    return {"fits": True}
