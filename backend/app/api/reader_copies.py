"""Reader copies, frozen or live (services/reader_copy_service).

Two routers: the writer's, behind sign-in, to make, list and change (the
expiry, the credit, what readers are asked), stop sharing and delete copies,
and read or delete their feedback; and the reader's, open to anyone holding a copy's link, to read it and leave feedback
on the whole script, a paragraph, or words of one. Request bodies are capped by
BODY_LIMITS (middleware/body_limit, set up in app.main).

Plugin hooks (app.plugins): ``reader_copy:created`` after a copy is made;
``reader_copy:check:open``, a gate on both public routes once core has found
the copy shared and unexpired; ``reader_copy:opened`` after a copy is read;
``reader_copy:revoked`` when one stops being shared or is deleted.
"""

import re
import threading
import time
from collections import defaultdict, deque
from datetime import datetime
from typing import Annotated, Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from filelock import Timeout as FileLockTimeout
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, model_validator

from app.dependencies import client_ip, require_verified_user
from app.plugins import run_gate_hooks, run_hooks
from app.services import reader_copy_service as copies
from app.services import reader_copy_source as source
from app.services import shared_projects
from app.services.auth_service import AuthUser
from app.services.quota_service import gate_create_reader_copy, reader_copy_limits, reader_copy_quota_error

router = APIRouter()
public_router = APIRouter()

NOT_SHARED = "This reader copy does not exist or is no longer shared."
EXPIRED = "This reader copy's link has expired."
LIVE_SOURCE_MISSING = "A live copy needs a script saved in a project on this account."
READER_COPY_CREATED = "reader_copy:created"
READER_COPY_CHECK_OPEN = "reader_copy:check:open"
READER_COPY_OPENED = "reader_copy:opened"
READER_COPY_REVOKED = "reader_copy:revoked"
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

Stage = Literal[copies.STAGES]
Questions = Annotated[str, StringConstraints(strip_whitespace=True, max_length=copies.MAX_QUESTIONS)]
Id = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=copies.MAX_ID)]


class Block(BaseModel):
    type: str
    text: str


class Source(BaseModel):
    script_id: Id
    project_id: Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=copies.MAX_ID)]] = None


class CreateCopy(BaseModel):
    title: str = ""
    #: A frozen copy's paragraphs. A live copy is read from its script instead.
    blocks: Optional[list[Block]] = None
    source: Source
    mode: Literal["frozen", "live"] = "frozen"
    expires_at: Optional[AwareDatetime] = None
    show_credit: bool = False
    #: What the writer tells readers before they start: how far along the draft
    #: is, and the notes they are after.
    stage: Optional[Stage] = None
    questions: Questions = ""

    @model_validator(mode="after")
    def _blocks_for_frozen(self) -> "CreateCopy":
        if self.mode == "frozen" and self.blocks is None:
            raise ValueError("A frozen copy needs its paragraphs.")
        return self


class UpdateCopy(BaseModel):
    #: At least one field must be set explicitly (null removes the expiry or the stage).
    expires_at: Optional[AwareDatetime] = None
    show_credit: Optional[bool] = None
    stage: Optional[Stage] = None
    questions: Optional[Questions] = None

    @model_validator(mode="after")
    def _at_least_one(self) -> "UpdateCopy":
        if not self.model_fields_set:
            raise ValueError("Provide expires_at, show_credit, stage or questions.")
        for name in ("show_credit", "questions"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name} cannot be null.")
        return self


class NewFeedback(BaseModel):
    #: None for a note on the whole script.
    paragraph: Optional[int] = None
    #: The SHA-256 (hex) of the paragraph's text as the reader saw it, so a note
    #: on a live copy saved again since lands on that paragraph, or is refused.
    paragraph_hash: Optional[Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]] = None
    #: The words of the paragraph the reader selected, and where they start in
    #: it, counted as the reader's browser counts (UTF-16 units).
    quote: Optional[Annotated[str, StringConstraints(min_length=1, max_length=copies.MAX_QUOTED)]] = None
    quote_start: Optional[int] = Field(default=None, ge=0, le=2 * copies.MAX_BLOCK_TEXT)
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


def _not_shared() -> HTTPException:
    return HTTPException(status_code=404, detail=NOT_SHARED)


def _expired() -> HTTPException:
    return HTTPException(status_code=410, detail={"error": "expired", "message": EXPIRED})


def _live_source_missing() -> HTTPException:
    return HTTPException(status_code=400, detail={"error": "live_source_missing", "message": LIVE_SOURCE_MISSING})


def _changed(err: copies.ReaderCopyChanged) -> HTTPException:
    return HTTPException(status_code=409, detail={"error": "changed", "message": str(err)})


async def _revoked(owner: str, tokens: list[str], permanently: bool) -> None:
    for token in tokens:
        await run_hooks(READER_COPY_REVOKED, owner=owner, token=token, permanently=permanently)


async def stop_sharing_source(owner: str, project_id: Optional[str] = None, script_id: Optional[str] = None) -> list[str]:
    """Stop sharing every copy `owner` made of a project or script, telling
    plugins about each (reader_copy:revoked). For a host withdrawing access."""
    tokens = await run_in_threadpool(copies.revoke_for_source, owner, project_id, script_id)
    await _revoked(owner, tokens, False)
    return tokens


async def _shared_meta(token: str) -> dict[str, Any]:
    try:
        return await run_in_threadpool(copies.shared_meta, token)
    except KeyError:
        raise _not_shared()
    except copies.ReaderCopyExpired:
        raise _expired()


@router.post("")
async def create_copy(body: CreateCopy, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    src = body.source.model_dump(exclude_none=True)
    await gate_create_reader_copy(user, body.source.script_id, body.source.project_id, body.mode)
    plan, per_script, total = await reader_copy_limits(user)
    profile = None
    try:
        if body.mode == "live":
            # Read as the writer now, so a copy is only made of a script they can read.
            try:
                blocks = await source.live_blocks(user.id, src, user)
            except source.SourceUnavailable:
                raise _live_source_missing()
            if shared_projects.is_shared_ref(src.get("project_id", "")):
                profile = {"email": user.email, "display_name": user.display_name}
        else:
            blocks = [b.model_dump() for b in body.blocks or []]
        # File work and the writer's lock off the event loop; the limits are
        # counted inside, under that lock.
        made = await run_in_threadpool(
            copies.create, user.id, body.title, blocks, src, per_script, total,
            body.mode, body.expires_at, profile, body.show_credit, body.stage, body.questions,
        )
    except shared_projects.ProviderUnavailable:
        raise _busy()
    except copies.ReaderCopyLimit as err:
        raise reader_copy_quota_error(plan, err.kind, err.limit, err.current)
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()
    await run_hooks(
        READER_COPY_CREATED, user=user, token=made["token"], script_id=body.source.script_id,
        project_id=body.source.project_id, mode=body.mode,
    )
    return made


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


@router.patch("/{token}")
async def update_copy(token: str, body: UpdateCopy, user: AuthUser = Depends(require_verified_user)) -> dict[str, Any]:
    """Update a shared copy's expiry (null for none), attribution footer, or
    what it asks of readers (a null stage for none).
    An expired copy brought back takes a slot again, so expiry changes pass
    the same gates and limits as a new copy."""
    try:
        current = await run_in_threadpool(copies.summary_for, user.id, token)
    except KeyError:
        raise _not_found()
    fields = body.model_fields_set
    updated = current
    try:
        if "expires_at" in fields:
            if current["expired"] and not current["revoked_at"]:
                src = current["source"]
                await gate_create_reader_copy(user, src.get("script_id", ""), src.get("project_id"), current["mode"])
            plan, per_script, total = await reader_copy_limits(user)
            try:
                updated = await run_in_threadpool(copies.set_expiry, user.id, token, body.expires_at, per_script, total)
            except copies.ReaderCopyLimit as err:
                raise reader_copy_quota_error(plan, err.kind, err.limit, err.current)
        if "show_credit" in fields and body.show_credit is not None:
            updated = await run_in_threadpool(copies.set_show_credit, user.id, token, body.show_credit)
        asked = {name: getattr(body, name) for name in ("stage", "questions") if name in fields}
        if asked:
            updated = await run_in_threadpool(copies.set_request, user.id, token, asked)
    except KeyError:
        raise _not_found()
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()
    return updated


@router.delete("/{token}")
async def revoke_copy(
    token: str, permanently: bool = False, user: AuthUser = Depends(require_verified_user),
) -> Optional[dict[str, Any]]:
    """Stop sharing a copy; with ``permanently``, delete a stopped one and its notes."""
    try:
        if permanently:
            await run_in_threadpool(copies.forget, user.id, token)
            result = None
        else:
            result = await run_in_threadpool(copies.revoke, user.id, token)
    except KeyError:
        raise _not_found()
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()
    await _revoked(user.id, [token], permanently)
    return result


@public_router.get("/{token}")
async def read_copy(token: str, request: Request) -> dict[str, Any]:
    meta = await _shared_meta(token)
    await run_gate_hooks(READER_COPY_CHECK_OPEN, token=token, request=request, action="read")
    try:
        copy = await source.view(meta)
    except KeyError:
        raise _not_shared()
    except shared_projects.ProviderUnavailable:
        raise _busy()
    except copies.ReaderCopyError as err:
        raise _refused(err)
    await run_hooks(READER_COPY_OPENED, token=token, request=request)
    return copy


@public_router.post("/{token}/feedback", dependencies=[Depends(_limit_feedback)])
async def leave_feedback(token: str, body: NewFeedback, request: Request) -> dict[str, Any]:
    meta = await _shared_meta(token)
    await run_gate_hooks(READER_COPY_CHECK_OPEN, token=token, request=request, action="feedback")
    try:
        blocks = None
        if meta.get("mode") == "live":
            # The script as it stands now: the paragraph the reader saw is found
            # in it again (paragraph_hash), and the note keeps its opening.
            blocks = await source.live_blocks(meta["owner"], meta.get("source") or {}, profile=meta.get("owner_profile"))
        item = await run_in_threadpool(
            copies.add_feedback, token, body.paragraph, body.text, body.name, blocks, body.paragraph_hash,
            body.quote, body.quote_start,
        )
    except (KeyError, source.SourceUnavailable):
        raise _not_shared()
    except shared_projects.ProviderUnavailable:
        raise _busy()
    except copies.ReaderCopyExpired:
        raise _expired()
    except copies.ReaderCopyChanged as err:
        raise _changed(err)
    except copies.ReaderCopyError as err:
        raise _refused(err)
    except FileLockTimeout:
        raise _busy()
    # The reader gets back only what they sent: no other reader's feedback.
    return {"id": item["id"], "created_at": item["created_at"]}
