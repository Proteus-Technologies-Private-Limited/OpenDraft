"""The web app's files go out compressed and cacheable when no proxy sits in
front of the backend to do it."""
import gzip

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.static_files import IMMUTABLE, CompressedStaticFiles, accepts_gzip

SCRIPT = "export const line = 'INT. HOUSE - DAY';\n" * 200


@pytest.fixture
def folder(tmp_path):
    (tmp_path / "index-abc.js").write_text(SCRIPT)
    (tmp_path / "engine-abc.wasm").write_bytes(b"\0asm" + bytes(5000))
    (tmp_path / "small-abc.js").write_text("export {};")
    (tmp_path / "font-abc.ttf").write_bytes(bytes(5000))
    return tmp_path


@pytest.fixture
def client(folder):
    app = FastAPI()
    app.mount("/assets", CompressedStaticFiles(directory=folder, cache_control=IMMUTABLE))
    app.mount("/dictionaries", CompressedStaticFiles(directory=folder))
    return TestClient(app)


def raw(client, path, method="GET", **headers):
    """The answer with its body as sent, not decompressed by the client."""
    with client.stream(method, path, headers=headers) as response:
        return response, b"".join(response.iter_raw())


def test_script_is_compressed_and_kept(client):
    response, body = raw(client, "/assets/index-abc.js", **{"Accept-Encoding": "gzip, br"})
    assert response.status_code == 200
    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["content-type"].startswith("text/javascript")
    assert response.headers["cache-control"] == IMMUTABLE
    assert response.headers["vary"] == "Accept-Encoding"
    assert "accept-ranges" not in response.headers
    assert int(response.headers["content-length"]) == len(body) < len(SCRIPT)
    assert gzip.decompress(body).decode() == SCRIPT


def test_wasm_keeps_its_type(client):
    # The browser refuses to compile it while it downloads under any other type.
    response, _ = raw(client, "/assets/engine-abc.wasm", **{"Accept-Encoding": "gzip"})
    assert response.headers["content-encoding"] == "gzip"
    assert response.headers["content-type"] == "application/wasm"


def test_plain_for_a_client_without_gzip(client):
    response, body = raw(client, "/assets/index-abc.js", **{"Accept-Encoding": "identity"})
    assert "content-encoding" not in response.headers
    assert response.headers["vary"] == "Accept-Encoding"
    assert body.decode() == SCRIPT


@pytest.mark.parametrize("name", ["small-abc.js", "font-abc.ttf"])
def test_not_worth_compressing(client, name):
    response, _ = raw(client, f"/assets/{name}", **{"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert "content-encoding" not in response.headers
    assert response.headers["cache-control"] == IMMUTABLE


def test_range_is_of_the_file_itself(client):
    response, body = raw(client, "/assets/index-abc.js", Range="bytes=0-5", **{"Accept-Encoding": "gzip"})
    assert response.status_code == 206
    assert "content-encoding" not in response.headers
    assert body == b"export"


def test_unchanged_file_is_not_sent_again(client):
    first, _ = raw(client, "/dictionaries/index-abc.js", **{"Accept-Encoding": "gzip"})
    assert "cache-control" not in first.headers
    again, body = raw(
        client, "/dictionaries/index-abc.js", **{"Accept-Encoding": "gzip", "If-None-Match": first.headers["etag"]},
    )
    assert again.status_code == 304
    assert again.headers["vary"] == "Accept-Encoding"
    assert body == b""


def test_head_has_the_headers_only(client):
    response, body = raw(client, "/assets/index-abc.js", method="HEAD", **{"Accept-Encoding": "gzip"})
    assert response.headers["content-encoding"] == "gzip"
    assert body == b""


def test_changed_file_is_compressed_again(client, folder):
    raw(client, "/dictionaries/index-abc.js", **{"Accept-Encoding": "gzip"})
    (folder / "index-abc.js").write_text(SCRIPT + "// changed\n")
    _, body = raw(client, "/dictionaries/index-abc.js", **{"Accept-Encoding": "gzip"})
    assert gzip.decompress(body).decode().endswith("// changed\n")


def test_missing_file_is_not_cached(client):
    response, _ = raw(client, "/assets/gone.js", **{"Accept-Encoding": "gzip"})
    assert response.status_code == 404
    assert "cache-control" not in response.headers


@pytest.mark.parametrize(
    "header, expected",
    [
        ("gzip, deflate, br", True),
        ("GZIP;q=0.5", True),
        ("*", True),
        ("gzip;q=0, *", False),
        ("*;q=0", False),
        ("gzip;q=x", False),
        ("br", False),
        ("", False),
    ],
)
def test_accept_encoding(header, expected):
    assert accepts_gzip(header) is expected
