"""Frozen reader copies (services/reader_copy_service).

Two routers: the writer's, behind sign-in, to make, list, stop sharing and
delete copies and read or delete their feedback; and the reader's, open to
anyone holding a copy's link, to read it and leave feedback on a paragraph.
Request bodies are capped by BODY_LIMITS (middleware/body_limit, set up in
app.main).
"""

import re
import threading
import time
from collections import defaultdict, deque
from typing import Annotated, Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from filelock import Timeout as FileLockTimeout
from pydantic import BaseModel, Field, StringConstraints

from app.dependencies import client_ip, require_verified_user
from app.services import reader_copy_service as copies
from app.services.auth_service import AuthUser
from app.services.quota_service import gate_create_reader_copy, reader_copy_limits, reader_copy_quota_error

router = APIRouter()
public_router = APIRouter()

NOT_SHARED = "This reader copy does not exist or is no longer shared."
#: Feedback per address per window on the public route.
FEEDBACK_PER_WINDOW = 20
FEEDBACK_WINDOW_SECONDS = 60
MAX_CREATE_BODY = 8 * 1024 * 1024
MAX_FEEDBACK_BODY = 16 * 1024
#: For BodySizeLimitMiddleware: bodies past these are refused while they arrive.
BODY_LIMITS = [
    ("POST", re.compile(r"^/api/reader-copies/?$"), MAX_CREATE_BODY),
    ("POST", re.compile(r"^/api/read/[^/]+/feedback/?$"), MAX_FEEDBACK_BODY),
]

Id = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]


class Block(BaseModel):
    type: str
    text: str


class Source(BaseModel):
    script_id: Id
    project_id: Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=128)]] = None


class CreateCopy(BaseModel):
    title: str = ""
    blocks: list[Block]
    source: Source


class NewFeedback(BaseModel):
    paragraph: int
    text: str = Field(max_length=copies.MAX_FEEDBACK_TEXT)
    name: str = Field(default="", max_length=copies.MAX_NAME)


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


@router.post("")
async def create_copy(body: CreateCopy, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    await gate_create_reader_copy(user, body.source.script_id)
    plan, per_script, total = await reader_copy_limits(user)
    try:
        # File work and the writer's lock off the event loop; the limits are
        # counted inside, under that lock.
        return await run_in_threadpool(
            copies.create, user.id, body.title, [b.model_dump() for b in body.blocks],
            body.source.model_dump(exclude_none=True), per_script, total,
        )
    except copies.ReaderCopyLimit as err:
        raise reader_copy_quota_error(plan, err.kind, err.limit, err.current)
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()


@router.get("")
def list_copies(user: AuthUser = Depends(require_verified_user)) -> list[dict[str, Any]]:
    try:
        return copies.list_for(user.id)
    except FileLockTimeout:
        # Only when a damaged index is being rebuilt under the writer's lock.
        raise _busy()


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
def revoke_copy(
    token: str, permanently: bool = False, user: AuthUser = Depends(require_verified_user),
) -> Optional[dict[str, Any]]:
    """Stop sharing a copy; with ``permanently``, delete a stopped one and its notes."""
    try:
        if permanently:
            copies.forget(user.id, token)
            return None
        return copies.revoke(user.id, token)
    except KeyError:
        raise _not_found()
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()


@public_router.get("/{token}")
def read_copy(token: str) -> dict[str, Any]:
    copy = copies.read(token)
    if copy is None:
        raise HTTPException(status_code=404, detail=NOT_SHARED)
    return copy


@public_router.post("/{token}/feedback", dependencies=[Depends(_limit_feedback)])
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
