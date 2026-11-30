"""Frozen reader copies (services/reader_copy_service).

Two routers: the writer's, behind sign-in, to make, list and revoke copies and
read or delete their feedback; and the reader's, open to anyone holding a
copy's link, to read it and leave feedback on a paragraph.
"""

import threading
import time
from collections import defaultdict, deque
from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from filelock import Timeout as FileLockTimeout
from pydantic import BaseModel, Field

from app.dependencies import client_ip, require_verified_user
from app.plugins import run_gate_hooks
from app.services import reader_copy_service as copies
from app.services.auth_service import AuthUser
from app.services.quota_service import QUOTA_CHECK_CREATE_READER_COPY

router = APIRouter()
public_router = APIRouter()

NOT_SHARED = "This reader copy does not exist or is no longer shared."
#: Feedback per address per window on the public route.
FEEDBACK_PER_WINDOW = 20
FEEDBACK_WINDOW_SECONDS = 60
#: Request bodies larger than these are refused before they are read.
MAX_CREATE_BODY = 8 * 1024 * 1024
MAX_FEEDBACK_BODY = 16 * 1024


class Block(BaseModel):
    type: str
    text: str


class Source(BaseModel):
    script_id: str = Field(min_length=1, max_length=128)
    project_id: Optional[str] = Field(default=None, max_length=128)


class CreateCopy(BaseModel):
    title: str = ""
    blocks: list[Block]
    source: Source


class NewFeedback(BaseModel):
    paragraph: int
    text: str = Field(max_length=copies.MAX_FEEDBACK_TEXT)
    name: str = Field(default="", max_length=copies.MAX_NAME)


def _body_limit(limit: int) -> Callable[[Request], None]:
    def check(request: Request) -> None:
        length = request.headers.get("content-length")
        if length is not None and (not length.isdigit() or int(length) > limit):
            raise HTTPException(status_code=413, detail="Request body is too large.")
    return check


class _RateLimit:
    """Sliding window per address, in this process's memory."""

    def __init__(self, limit: int, window: float) -> None:
        self.limit = limit
        self.window = window
        self.hits: defaultdict[str, deque[float]] = defaultdict(deque)
        self.lock = threading.Lock()

    def __call__(self, request: Request) -> None:
        now = time.monotonic()
        key = client_ip(request)
        with self.lock:
            hits = self.hits[key]
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                raise HTTPException(
                    status_code=429,
                    detail="Too much feedback at once. Try again in a minute.",
                    headers={"Retry-After": str(int(self.window))},
                )
            hits.append(now)
            for stale in [k for k, v in self.hits.items() if not v or v[-1] <= now - self.window]:
                del self.hits[stale]


feedback_rate_limit = _RateLimit(FEEDBACK_PER_WINDOW, FEEDBACK_WINDOW_SECONDS)


def _limit_feedback(request: Request) -> None:
    feedback_rate_limit(request)


def _busy() -> HTTPException:
    return HTTPException(
        status_code=503,
        detail="Reader copies are busy. Try again in a moment.",
        headers={"Retry-After": "2"},
    )


def _refused(err: copies.ReaderCopyError) -> HTTPException:
    return HTTPException(status_code=413 if isinstance(err, copies.ReaderCopyTooLarge) else 400, detail=str(err))


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Reader copy not found")


@router.post("", dependencies=[Depends(_body_limit(MAX_CREATE_BODY))])
async def create_copy(body: CreateCopy, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    await run_gate_hooks(QUOTA_CHECK_CREATE_READER_COPY, user=user, script_id=body.source.script_id)
    try:
        return copies.create(
            user.id, body.title, [b.model_dump() for b in body.blocks], body.source.model_dump(exclude_none=True),
        )
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()


@router.get("")
def list_copies(user: AuthUser = Depends(require_verified_user)) -> list[dict[str, Any]]:
    return copies.list_for(user.id)


@router.get("/{token}/feedback")
def copy_feedback(token: str, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.feedback_for(user.id, token)
    except KeyError:
        raise _not_found()


@router.delete("/{token}/feedback/{feedback_id}")
def delete_feedback(token: str, feedback_id: str, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.delete_feedback(user.id, token, feedback_id)
    except KeyError:
        raise _not_found()
    except FileLockTimeout:
        raise _busy()


@router.delete("/{token}")
def revoke_copy(token: str, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    try:
        return copies.revoke(user.id, token)
    except KeyError:
        raise _not_found()
    except FileLockTimeout:
        raise _busy()


@public_router.get("/{token}")
def read_copy(token: str) -> dict[str, Any]:
    copy = copies.read(token)
    if copy is None:
        raise HTTPException(status_code=404, detail=NOT_SHARED)
    return copy


@public_router.post(
    "/{token}/feedback",
    dependencies=[Depends(_body_limit(MAX_FEEDBACK_BODY)), Depends(_limit_feedback)],
)
def leave_feedback(token: str, body: NewFeedback) -> dict[str, Any]:
    try:
        item = copies.add_feedback(token, body.paragraph, body.text, body.name)
    except KeyError:
        raise HTTPException(status_code=404, detail=NOT_SHARED)
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()
    # The reader gets back only what they sent: no other reader's feedback.
    return {"id": item["id"], "created_at": item["created_at"]}
