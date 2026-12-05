"""Importing a file shared by link: the server fetches only Dropbox and Google
download hosts, every redirect included, and passes the file on with its name."""
import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import link_import


def make_client(monkeypatch, handler):
    transport = httpx.MockTransport(handler)
    monkeypatch.setattr(
        link_import, "_client", lambda: httpx.AsyncClient(transport=transport, follow_redirects=False)
    )
    app = FastAPI()
    app.include_router(link_import.router, prefix="/api/import")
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


def test_stops_reading_a_file_over_the_limit(monkeypatch):
    monkeypatch.setattr(link_import, "MAX_BYTES", 10)
    resp = make_client(monkeypatch, lambda r: httpx.Response(200, content=b"x" * 50, headers={"content-type": "application/zip"})).post(
        "/api/import/link", json={"url": DROPBOX}
    )
    assert resp.status_code == 413
    assert resp.json()["detail"] == {"error": "too_large"}
