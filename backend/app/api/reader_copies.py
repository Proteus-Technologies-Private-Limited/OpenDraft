"""Frozen reader copies (services/reader_copy_service).

Two routers: the writer's, behind sign-in, to make, list and revoke copies and
read their feedback; and the reader's, open to anyone holding a copy's link,
to read it and leave feedback on a paragraph.
"""

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.dependencies import require_verified_user
from app.services import reader_copy_service as copies
from app.services.auth_service import AuthUser

router = APIRouter()
public_router = APIRouter()


class Block(BaseModel):
    type: str
    text: str


class CreateCopy(BaseModel):
    title: str = ""
    blocks: list[Block]
    source: Optional[dict[str, str]] = None


class NewFeedback(BaseModel):
    paragraph: int
    text: str
    name: str = Field(default="")


def _refused(err: copies.ReaderCopyError) -> HTTPException:
    return HTTPException(status_code=400, detail=str(err))


@router.post("")
def create_copy(body: CreateCopy, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.create(user.id, body.title, [b.model_dump() for b in body.blocks], body.source)
    except copies.ReaderCopyError as err:
        raise _refused(err)


@router.get("")
def list_copies(user: AuthUser = Depends(require_verified_user)) -> list[dict[str, Any]]:
    return copies.list_for(user.id)


@router.get("/{token}/feedback")
def copy_feedback(token: str, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.feedback_for(user.id, token)
    except KeyError:
        raise HTTPException(status_code=404, detail="Reader copy not found")


@router.delete("/{token}")
def revoke_copy(token: str, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.revoke(user.id, token)
    except KeyError:
        raise HTTPException(status_code=404, detail="Reader copy not found")


@public_router.get("/{token}")
def read_copy(token: str) -> dict[str, Any]:
    copy = copies.read(token)
    if copy is None:
        raise HTTPException(status_code=404, detail="This reader copy does not exist or is no longer shared.")
    return copy


@public_router.post("/{token}/feedback")
def leave_feedback(token: str, body: NewFeedback) -> dict[str, Any]:
    try:
        item = copies.add_feedback(token, body.paragraph, body.text, body.name)
    except KeyError:
        raise HTTPException(status_code=404, detail="This reader copy does not exist or is no longer shared.")
    except copies.ReaderCopyError as err:
        raise _refused(err)
    # The reader gets back only what they sent: no other reader's feedback.
    return {"id": item["id"], "created_at": item["created_at"]}
