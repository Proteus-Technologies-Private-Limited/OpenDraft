"""Serve the built web app (frontend/dist, or OPENDRAFT_DIST) on a local port.

For checks written against a dev server, such as test-script/themes-shortcuts-e2e.py:

    venv/bin/python test-script/whats_new_2_20/serve_built.py 5199 &
    OPENDRAFT_TEST_URL=http://127.0.0.1:5199 venv/bin/python test-script/themes-shortcuts-e2e.py

/api goes to OPENDRAFT_BACKEND when that is set, and is answered 502 otherwise
(those checks stub the API in the browser).
"""
import http.server
import sys

from harness import DIST, _AppServer


def main():
    try:
        port = int(sys.argv[1]) if len(sys.argv) > 1 else 5199
    except ValueError:
        sys.exit(f"not a port number: {sys.argv[1]!r}")
    if not (DIST / "index.html").is_file():
        sys.exit(f"no built app at {DIST}: run `npm run build` in frontend first")
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", port), _AppServer)
    except OSError as err:
        sys.exit(f"could not listen on 127.0.0.1:{port}: {err}")
    print(f"serving {DIST} on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
