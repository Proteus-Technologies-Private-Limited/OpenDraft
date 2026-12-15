"""The web app's public pages name one canonical address on APP_URL, so search
engines stop treating /, /?tool=…, /?sample=… and the tool routes as
duplicates of one another."""
import pytest

from app.canonical import canonical_url, with_canonical

APP = "https://open-draft.com"


@pytest.mark.parametrize(
    "full_path, query, expected",
    [
        ("", "", "https://open-draft.com/"),
        ("", "sample=short-film", "https://open-draft.com/"),
        ("", "utm_source=newsletter", "https://open-draft.com/"),
        ("", "tool=convert", "https://open-draft.com/convert"),
        ("", "tool=Script-Timer", "https://open-draft.com/script-timer"),
        ("", "tool=names", "https://open-draft.com/character-names"),
        ("", "tool=unknown", "https://open-draft.com/"),
        ("convert", "", "https://open-draft.com/convert"),
        ("convert/", "", "https://open-draft.com/convert"),
        ("script-timer", "ref=blog", "https://open-draft.com/script-timer"),
        ("tools", "", "https://open-draft.com/convert"),
        ("character-names", "", "https://open-draft.com/character-names"),
    ],
)
def test_public_pages_name_their_address(full_path, query, expected):
    assert canonical_url(APP, full_path, query) == expected


@pytest.mark.parametrize(
    "full_path",
    ["projects", "project/abc/edit/def", "read/token123", "collab/xyz", "settings", "verify", "no-such-page"],
)
def test_per_user_and_unknown_routes_name_none(full_path):
    assert canonical_url(APP, full_path, "") is None


def test_no_app_url_no_tag():
    assert canonical_url("", "", "") is None
    assert canonical_url("   ", "convert", "") is None


def test_trailing_slash_on_app_url_is_dropped():
    assert canonical_url("https://open-draft.com/", "", "") == "https://open-draft.com/"


def test_tag_goes_at_the_end_of_the_head():
    page = "<html>\n  <head>\n    <title>x</title>\n  </head>\n  <body></body>\n</html>"
    out = with_canonical(page, "https://open-draft.com/convert")
    assert '<link rel="canonical" href="https://open-draft.com/convert" />\n  </head>' in out
    assert out.index("<title>") < out.index('rel="canonical"') < out.index("<body>")


def test_url_is_escaped():
    out = with_canonical("<head></head>", 'https://example.com/"><script>')
    assert "<script>" not in out
    assert "&quot;&gt;&lt;script&gt;" in out


def test_page_without_head_is_left_alone():
    assert with_canonical("<p>hi</p>", APP + "/") == "<p>hi</p>"
