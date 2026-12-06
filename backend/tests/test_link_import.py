"""Importing a file shared by link: the server fetches only Dropbox and Google
download hosts, every redirect included, and streams the file on with its
name, within a size limit, a deadline and a number of downloads per account."""
import asyncio

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import config
from app.api import link_import
from app.dependencies import require_verified_user
from app.services.auth_service import AuthUser

USER = AuthUser(id="u1", email="writer@example.com", display_name="Writer", email_verified=True)


def make_client(monkeypatch, handler):
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        link_import, "_client", lambda: httpx.AsyncClient(transport=transport, follow_redirects=False)
    )
    app = FastAPI()
    app.include_router(link_import.router, prefix="/api/import")
    app.dependency_overrides[require_verified_user] = lambda: USER
    return TestClient(app)


DROPBOX = "https://www.dropbox.com/scl/fi/abc/Pilot.fdx?rlkey=xyz&dl=1"


def test_follows_the_service_to_the_file_and_keeps_its_name(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "www.dropbox.com":
            return httpx.Response(302, headers={"location": "https://uc123.dl.dropboxusercontent.com/cd/0/get/Pilot.fdx"})
        return httpx.Response(200, content=b"<FinalDraft/>", headers={
            "content-type": "application/octet-stream", "content-disposition": "attachment; filename=\"Pilot.fdx\"",
        })

    resp = make_client(monkeypatch, handler).post("/api/import/link", json={"url": DROPBOX})
    assert resp.status_code == 200
    assert resp.content == b"<FinalDraft/>"
    assert resp.headers["content-disposition"] == 'attachment; filename="Pilot.fdx"'
    # Passed on as bytes, never as whatever the service called them.
    assert resp.headers["content-type"] == "application/octet-stream"
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-download-type"] == "application/octet-stream"
    assert link_import._running == {}


@pytest.mark.parametrize("url", [
    "https://example.com/Pilot.fdx",
    "http://www.dropbox.com/s/abc/Pilot.fdx",
    "https://www.dropbox.com.evil.example/s/abc/Pilot.fdx",
    "https://127.0.0.1/admin",
    "file:///etc/passwd",
])
def test_reaches_nothing_but_the_share_services(monkeypatch, url):
    def handler(request):  # pragma: no cover - must not be called
        raise AssertionError(f"fetched {request.url}")

    resp = make_client(monkeypatch, handler).post("/api/import/link", json={"url": url})
    assert resp.status_code == 400
    assert resp.json()["detail"] == {"error": "unsupported"}


def test_never_follows_a_redirect_away_from_the_services(monkeypatch):
    seen = []

    def handler(request):
        seen.append(request.url.host)
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data"})

    resp = make_client(monkeypatch, handler).post("/api/import/link", json={"url": DROPBOX})
    assert resp.status_code == 422
    assert resp.json()["detail"] == {"error": "not_shared"}
    assert seen == ["www.dropbox.com"]


@pytest.mark.parametrize("status,ctype", [(200, "text/html; charset=utf-8"), (404, "text/html"), (403, "application/json")])
def test_a_page_instead_of_the_file_means_it_is_not_shared(monkeypatch, status, ctype):
    resp = make_client(monkeypatch, lambda r: httpx.Response(status, content=b"<html>", headers={"content-type": ctype})).post(
        "/api/import/link", json={"url": "https://drive.usercontent.google.com/download?id=abc&export=download&confirm=t"}
    )
    assert resp.status_code == 422
    assert resp.json()["detail"] == {"error": "not_shared"}


def test_refuses_a_file_that_says_it_is_over_the_limit(monkeypatch):
    monkeypatch.setattr(config, "LINK_IMPORT_MAX_MB", 1)
    big = b"x" * (1024 * 1024 + 1)
    resp = make_client(monkeypatch, lambda r: httpx.Response(200, content=big, headers={"content-type": "application/zip"})).post(
        "/api/import/link", json={"url": DROPBOX}
    )
    assert resp.status_code == 413
    assert resp.json()["detail"] == {"error": "too_large", "limit_mb": 1}
    assert link_import._running == {}


def test_cuts_off_a_file_that_runs_over_the_limit_unannounced(monkeypatch):
    monkeypatch.setattr(config, "LINK_IMPORT_MAX_MB", 1)

    async def body():
        for _ in range(3):
            yield b"x" * (512 * 1024)

    client = make_client(monkeypatch, lambda r: httpx.Response(200, content=body(), headers={"content-type": "application/zip"}))
    # The connection drops part way, so the app never takes it for the whole file.
    with pytest.raises(link_import.LinkDownloadCutOff):
        client.post("/api/import/link", json={"url": DROPBOX})
    assert link_import._running == {}


def test_gives_up_on_a_service_that_takes_too_long(monkeypatch):
    monkeypatch.setattr(link_import, "_DEADLINE", 0.05)

    async def slow(request):
        await asyncio.sleep(1)
        return httpx.Response(200, content=b"x")

    resp = make_client(monkeypatch, slow).post("/api/import/link", json={"url": DROPBOX})
    assert resp.status_code == 504
    assert resp.json()["detail"] == {"error": "timeout"}
    assert link_import._running == {}


def test_a_download_the_reader_walks_away_from_gives_its_slot_back(monkeypatch):
    """The browser goes away while the service is still sending. Closing the
    service's connection awaits, as a real socket's does, inside the cancelled
    stream: the slot must be given back all the same, or after five such the
    account could import nothing more until the server restarted."""

    class Stalled(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"x" * 10
            await asyncio.sleep(30)
            yield b"y"

        async def aclose(self):
            await asyncio.sleep(0.01)

    transport = httpx.MockTransport(lambda r: httpx.Response(200, stream=Stalled(), headers={"content-type": "application/pdf"}))
    monkeypatch.setattr(link_import, "_client", lambda: httpx.AsyncClient(transport=transport, follow_redirects=False))
    app = FastAPI()
    app.include_router(link_import.router, prefix="/api/import")
    app.dependency_overrides[require_verified_user] = lambda: USER

    async def walk_away():
        started = asyncio.Event()
        requests = [{"type": "http.request", "body": b'{"url": "%s"}' % DROPBOX.encode(), "more_body": False}]

        async def receive():
            if requests:
                return requests.pop(0)
            await started.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            if message["type"] == "http.response.body":
                started.set()

        scope = {
            "type": "http", "asgi": {"version": "3.0", "spec_version": "2.3"}, "http_version": "1.1", "method": "POST",
            "scheme": "http", "path": "/api/import/link", "raw_path": b"/api/import/link", "query_string": b"",
            "root_path": "", "headers": [(b"content-type", b"application/json")], "client": ("127.0.0.1", 1), "server": ("t", 80),
        }
        await asyncio.wait_for(app(scope, receive, send), 5)

    for _ in range(config.LINK_IMPORTS_PER_USER + 1):
        asyncio.run(walk_away())
        assert link_import._running == {}


def test_runs_only_so_many_downloads_for_one_account_at_once(monkeypatch):
    monkeypatch.setattr(config, "LINK_IMPORTS_PER_USER", 2)
    client = make_client(monkeypatch, lambda r: httpx.Response(200, content=b"x", headers={"content-type": "application/pdf"}))
    monkeypatch.setitem(link_import._running, USER.id, 2)
    resp = client.post("/api/import/link", json={"url": DROPBOX})
    assert resp.status_code == 429
    assert resp.json()["detail"] == {"error": "busy"}
    link_import._running[USER.id] = 1
    assert client.post("/api/import/link", json={"url": DROPBOX}).status_code == 200
    # Its own download is counted only while it runs.
    assert link_import._running[USER.id] == 1
