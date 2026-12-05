"""Download a file shared by link (Dropbox, Google Drive, Google Docs) for a
project's Import.

The web app cannot read those links itself: the browser refuses a download
from another site. So the server fetches it, but only from the download hosts
of those services, every redirect included, so the endpoint cannot be pointed
at anything else, inside the network or out. The desktop and mobile apps fetch
the links themselves.

Failures are reported as a code the app puts into words: `unsupported` (not a
share link of one of these services), `not_shared` (the link does not lead to
the file: private, deleted, or a sign-in page) and `too_large`.
"""

from urllib.parse import urljoin, urlparse

import httpx
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel

router = APIRouter()

MAX_BYTES = 100 * 1024 * 1024
_TIMEOUT = 60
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


def is_allowed(url: str) -> bool:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and (host in _HOSTS or host.endswith(_HOST_SUFFIXES))


def _fail(status: int, code: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"error": code})


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(follow_redirects=False, timeout=_TIMEOUT, headers={"User-Agent": _UA})


class LinkRequest(BaseModel):
    url: str


@router.post("/link")
async def download_link(body: LinkRequest) -> Response:
    url = body.url.strip()
    if not is_allowed(url):
        raise _fail(400, "unsupported")
    async with _client() as client:
        for _ in range(_MAX_REDIRECTS):
            async with client.stream("GET", url) as resp:
                if resp.is_redirect:
                    url = urljoin(url, resp.headers.get("location", ""))
                    # A private file sends the reader to a sign-in page.
                    if not is_allowed(url):
                        raise _fail(422, "not_shared")
                    continue
                content_type = resp.headers.get("content-type", "")
                # The services answer a link that does not lead to the file
                # with a page, never with the file.
                if resp.status_code != 200 or "text/html" in content_type.lower():
                    raise _fail(422, "not_shared")
                if int(resp.headers.get("content-length") or 0) > MAX_BYTES:
                    raise _fail(413, "too_large")
                data = bytearray()
                async for chunk in resp.aiter_bytes():
                    data.extend(chunk)
                    if len(data) > MAX_BYTES:
                        raise _fail(413, "too_large")
                disposition = resp.headers.get("content-disposition")
                return Response(
                    content=bytes(data),
                    media_type=content_type or "application/octet-stream",
                    headers={"Content-Disposition": disposition} if disposition else None,
                )
    raise _fail(422, "not_shared")
