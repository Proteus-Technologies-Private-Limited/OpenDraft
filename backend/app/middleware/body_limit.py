"""Refuse request bodies over a size limit before the route reads them.

FastAPI parses a body before any dependency runs, so a check in a dependency
comes after the whole body is already in memory, and a chunked body (no
Content-Length) is never checked at all. This middleware refuses a declared
length over the limit at once, and counts the bytes of every body as they
arrive, answering 413 as soon as they pass it.
"""

from __future__ import annotations

import re
from typing import Any, Awaitable, Callable, Iterable

Message = dict[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]

_TOO_LARGE = b'{"detail":"Request body is too large."}'


async def _refuse(send: Send) -> None:
    await send({
        "type": "http.response.start", "status": 413,
        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(_TOO_LARGE)).encode())],
    })
    await send({"type": "http.response.body", "body": _TOO_LARGE})


def _route_path(scope: dict[str, Any]) -> str:
    """The request path without the root_path the app is served or mounted under."""
    path = scope.get("path", "")
    root = scope.get("root_path", "")
    if root and (path == root or path.startswith(root.rstrip("/") + "/")):
        return path[len(root.rstrip("/")):] or "/"
    return path


class BodySizeLimitMiddleware:
    """`limits`: (method, path pattern, bytes) — the first match sets the limit."""

    def __init__(self, app: Callable[..., Awaitable[None]], limits: Iterable[tuple[str, re.Pattern[str], int]]) -> None:
        self.app = app
        self.limits = list(limits)

    def _limit(self, scope: dict[str, Any]) -> int | None:
        # The path as the routes see it, without a root_path the app is served
        # or mounted under: matching the full path would let such a host skip the limit.
        path = _route_path(scope)
        for method, pattern, limit in self.limits:
            if scope.get("method") == method and pattern.match(path):
                return limit
        return None

    async def __call__(self, scope: dict[str, Any], receive: Receive, send: Send) -> None:
        limit = self._limit(scope) if scope["type"] == "http" else None
        if limit is None:
            await self.app(scope, receive, send)
            return
        declared = dict(scope.get("headers") or []).get(b"content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > limit):
            await _refuse(send)
            return
        received = 0
        refused = False

        async def counted_receive() -> Message:
            nonlocal received, refused
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    if not refused:
                        refused = True
                        await _refuse(send)
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message: Message) -> None:
            if not refused:
                await send(message)

        try:
            await self.app(scope, counted_receive, guarded_send)
        except Exception:
            # The route saw the body end early; the 413 has already been sent.
            if not refused:
                raise
