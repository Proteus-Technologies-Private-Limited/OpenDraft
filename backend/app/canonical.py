"""The canonical address of each public page of the web app.

The server answers the app's root and every route of the app with the same
index.html, so to a search engine /, /?tool=convert, /?sample=short-film and
/convert all look like one page under many addresses ("Duplicate without
user-selected canonical" in Search Console). A ``<link rel="canonical">`` in
the served page names the one address to index.

Only the pages worth finding in search get one: the app's root and the
screenplay tools. The rest of the app is per-user (projects, reader copies,
collaboration invites, settings) and robots.txt keeps it out of search.

The address is built from APP_URL, the server's public address, never from the
request's Host, so a page reached on another name for the server (a www name,
a bare IP) still names the one preferred address. Without APP_URL no tag is
added.
"""

from __future__ import annotations

import html
from urllib.parse import parse_qs

# The tools' own routes, as frontend/src/components/tools/toolRoutes.ts has
# them (MODE_ROUTES). /tools opens the converter, so it names /convert.
TOOL_ROUTES = {
    "convert": "/convert",
    "script-timer": "/script-timer",
    "compare": "/compare",
    "watermark": "/watermark",
    "sides": "/sides",
    "reports": "/reports",
    "character-names": "/character-names",
    "tools": "/convert",
}

# /?tool=<name> opens a tool, and the app then moves to that tool's route
# (toolRoutes.ts, QUERY_ALIASES).
TOOL_QUERY_ALIASES = {
    "convert": "/convert",
    "converter": "/convert",
    "script-timer": "/script-timer",
    "timer": "/script-timer",
    "compare": "/compare",
    "diff": "/compare",
    "watermark": "/watermark",
    "sides": "/sides",
    "reports": "/reports",
    "character-names": "/character-names",
    "names": "/character-names",
}


def canonical_path(full_path: str, query: str = "") -> str | None:
    """The path of the page's canonical address, or None for no tag.

    ``full_path`` is the request path without its leading slash, as the SPA
    catch-all receives it; ``query`` is the raw query string. Any other query
    (``?sample=``, tracking tags) names the same page, so it is dropped.
    """
    path = full_path.strip("/")
    if path == "":
        tool = (parse_qs(query).get("tool") or [""])[0].strip().lower()
        return TOOL_QUERY_ALIASES.get(tool, "/")
    return TOOL_ROUTES.get(path)


def canonical_url(app_url: str, full_path: str, query: str = "") -> str | None:
    base = (app_url or "").strip().rstrip("/")
    if not base:
        return None
    path = canonical_path(full_path, query)
    if path is None:
        return None
    return base + path


def with_canonical(index_html: str, url: str) -> str:
    """index.html with a canonical link to ``url`` at the end of its head."""
    tag = f'<link rel="canonical" href="{html.escape(url, quote=True)}" />'
    head_end = index_html.find("</head>")
    if head_end == -1:
        return index_html
    return index_html[:head_end] + "  " + tag + "\n  " + index_html[head_end:]
