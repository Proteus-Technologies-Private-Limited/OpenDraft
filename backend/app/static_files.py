"""The built web app's files, compressed and with a cache lifetime.

A proxy in front (deploy/Caddyfile) compresses these already, but the
self-hosted image can be reached directly, and then a first visit downloaded
over 6 MB of script instead of about 2.
"""

import gzip
import threading
from collections.abc import Mapping
from pathlib import Path

import anyio
from starlette.datastructures import Headers
from starlette.responses import FileResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

# Fonts and pictures are left out: the app's gain little, or are compressed.
_COMPRESSIBLE = {".js", ".mjs", ".css", ".wasm", ".svg", ".json", ".txt", ".dic", ".aff"}
_MIN_SIZE = 1024
# Level 6: level 9 takes several times as long on the big WebAssembly files
# for about one percent.
_LEVEL = 6

# Vite puts a hash of the contents in every /assets file name, so a changed
# file is a new address and the browser never has to ask about an old one.
IMMUTABLE = "public, max-age=31536000, immutable"


def accepts_gzip(header: str) -> bool:
    """Whether an Accept-Encoding header allows gzip."""
    allowed = False
    for item in header.lower().split(","):
        name, _, params = item.partition(";")
        name = name.strip()
        if name not in ("gzip", "*"):
            continue
        key, _, value = params.strip().partition("=")
        try:
            wanted = key.strip() != "q" or float(value) > 0
        except ValueError:
            wanted = False
        if name == "gzip":
            return wanted
        allowed = wanted
    return allowed


class CompressedStaticFiles(StaticFiles):
    """StaticFiles that gzips text and WebAssembly for browsers that take it.

    Each file is compressed once, the first time it is asked for, and kept in
    memory: the whole app comes to about 25 MB, and most of that is only
    fetched by writers who turn on grammar checking or an on-device voice.
    """

    def __init__(self, *, cache_control: str | None = None, **kwargs) -> None:
        super().__init__(**kwargs)
        self._cache_control = cache_control
        self._compressed: dict[str, tuple[str, bytes]] = {}
        self._lock = threading.Lock()

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if self._cache_control and response.status_code in (200, 304):
            response.headers["Cache-Control"] = self._cache_control
        if Path(path).suffix.lower() not in _COMPRESSIBLE:
            return response
        response.headers.add_vary_header("Accept-Encoding")

        request = Headers(scope=scope)
        if (
            not isinstance(response, FileResponse)
            or response.status_code != 200
            or int(response.headers["content-length"]) < _MIN_SIZE
            # A range counts bytes of the file as it is on disk.
            or "range" in request
            or not accepts_gzip(request.get("accept-encoding", ""))
        ):
            return response

        body = await anyio.to_thread.run_sync(self._gzipped, str(response.path), response.headers["etag"])
        return Response(body, headers=_gzip_headers(response.headers))

    def _gzipped(self, path: str, etag: str) -> bytes:
        # One at a time, so two first visitors don't both do the work.
        with self._lock:
            known = self._compressed.get(path)
            if known and known[0] == etag:
                return known[1]
            body = gzip.compress(Path(path).read_bytes(), _LEVEL, mtime=0)
            self._compressed[path] = (etag, body)
            return body


def _gzip_headers(headers: Mapping[str, str]) -> dict[str, str]:
    kept = {k: v for k, v in headers.items() if k not in ("content-length", "accept-ranges")}
    # Weak: the same file as the plain answer, but not the same bytes.
    return {**kept, "etag": f"W/{headers['etag']}", "content-encoding": "gzip"}
