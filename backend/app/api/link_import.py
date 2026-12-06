"""Download a file shared by link (Dropbox, Google Drive, Google Docs) for a
project's Import.

The web app cannot read those links itself: the browser refuses a download
from another site. So the server fetches it, but only from the download hosts
of those services, every redirect included, so the endpoint cannot be pointed
at anything else, inside the network or out. The desktop and mobile apps fetch
the links themselves.

Failures are reported as a code the app puts into words: `unsupported` (not a
share link of one of these services), `not_shared` (the link does not lead to
the file: private, deleted, or a sign-in page), `too_large`, `timeout` (the
service took too long to answer) and `busy` (the account already has as many
downloads running as it may).

The file is streamed through, never held whole: past the size limit or the
deadline the download is cut off. It goes out as plain bytes with nosniff;
the type the service gave is in `X-Download-Type`, for naming a file that
arrives without a name.
"""

import asyncio
from collections import Counter

import anyio
from urllib.parse import urljoin, urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel

from app import config
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser

router = APIRouter()

_TIMEOUT = 30
# The whole download, redirects and all.
_DEADLINE = 120
_MAX_REDIRECTS = 8
_UA = "Mozilla/5.0 (compatible; OpenDraft/1.0)"
_HOSTS = {
    "www.dropbox.com",
    "dropbox.com",
    "dl.dropboxusercontent.com",
    "drive.google.com",
    "drive.usercontent.google.com",
    "docs.google.com",
}
# Where those services hand the bytes over from.
_HOST_SUFFIXES = (".dl.dropboxusercontent.com", ".googleusercontent.com")

# Downloads running now, by account.
_running: Counter[str] = Counter()


def is_allowed(url: str) -> bool:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and (host in _HOSTS or host.endswith(_HOST_SUFFIXES))


def max_bytes() -> int | None:
    return config.LINK_IMPORT_MAX_MB * 1024 * 1024 or None


def _fail(status: int, code: str) -> HTTPException:
    detail: dict[str, object] = {"error": code}
    if code == "too_large":
        detail["limit_mb"] = config.LINK_IMPORT_MAX_MB
    return HTTPException(status_code=status, detail=detail)


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(follow_redirects=False, timeout=_TIMEOUT, headers={"User-Agent": _UA})


async def _open(client: httpx.AsyncClient, url: str) -> httpx.Response:
    """The service's answer with the file, its body not yet read: every
    redirect checked before it is followed."""
    for _ in range(_MAX_REDIRECTS):
        resp = await client.send(client.build_request("GET", url), stream=True)
        if resp.is_redirect:
            await resp.aclose()
            url = urljoin(url, resp.headers.get("location", ""))
            # A private file sends the reader to a sign-in page.
            if not is_allowed(url):
                raise _fail(422, "not_shared")
            continue
        # The services answer a link that does not lead to the file with a
        # page, never with the file.
        if resp.status_code != 200 or "text/html" in resp.headers.get("content-type", "").lower():
            await resp.aclose()
            raise _fail(422, "not_shared")
        limit = max_bytes()
        if limit and int(resp.headers.get("content-length") or 0) > limit:
            await resp.aclose()
            raise _fail(413, "too_large")
        return resp
    raise _fail(422, "not_shared")


class LinkDownloadCutOff(Exception):
    """A download passed the size limit or the deadline while streaming."""


class LinkRequest(BaseModel):
    url: str


@router.post("/link")
async def download_link(body: LinkRequest, user: AuthUser = Depends(require_verified_user)) -> StreamingResponse:
    url = body.url.strip()
    if not is_allowed(url):
        raise _fail(400, "unsupported")
    allowed = config.LINK_IMPORTS_PER_USER
    if allowed and _running[user.id] >= allowed:
        raise _fail(429, "busy")
    _running[user.id] += 1
    client = _client()
    resp: httpx.Response | None = None
    finished = False

    async def finish() -> None:
        nonlocal finished
        if finished:
            return
        finished = True
        # The slot is given back before anything is awaited: when the browser
        # goes away mid-download the stream is cancelled, and an await in a
        # cancelled scope is cancelled too, so a slot released after one would
        # stay taken until the server restarts.
        _running[user.id] -= 1
        if _running[user.id] <= 0:
            del _running[user.id]
        # The connections are closed even then.
        with anyio.CancelScope(shield=True):
            try:
                if resp is not None:
                    await resp.aclose()
            finally:
                await client.aclose()

    loop = asyncio.get_running_loop()
    deadline = loop.time() + _DEADLINE
    try:
        async with asyncio.timeout_at(deadline):
            resp = await _open(client, url)
    except TimeoutError:
        await finish()
        raise _fail(504, "timeout")
    except BaseException:
        await finish()
        raise

    async def stream():
        limit = max_bytes()
        sent = 0
        try:
            async for chunk in resp.aiter_bytes():
                sent += len(chunk)
                # Cut off: the connection drops, and the app reads a download
                # that stops short as failed.
                if (limit and sent > limit) or loop.time() > deadline:
                    raise LinkDownloadCutOff(url)
                yield chunk
        finally:
            await finish()

    headers = {
        "X-Content-Type-Options": "nosniff",
        "X-Download-Type": resp.headers.get("content-type", ""),
    }
    if disposition := resp.headers.get("content-disposition"):
        headers["Content-Disposition"] = disposition
    # finish() also runs after the response, should the stream never start.
    return StreamingResponse(stream(), media_type="application/octet-stream", headers=headers, background=BackgroundTask(finish))
