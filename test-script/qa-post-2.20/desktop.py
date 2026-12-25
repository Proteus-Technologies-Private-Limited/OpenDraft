"""The Mac app under test, for apps.py desktop.

  desktop.py prepare <dist> <qa-dist>   copy a web build and add the QA page script
  desktop.py config <qa-dist> [x]       print the --config for an isolated QA app
  desktop.py serve                      hand scripts from apps.py to the app (127.0.0.1:47811)

Build:  tauri build --debug --bundles app --config "$(desktop.py config <qa-dist>)"
The QA app has its own identifier, so its library is not the real one, and no
file types or Finder preview. Only it allows eval; never ship this build.
"""
import json
import queue
import shutil
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PAGE = """(() => {
  const label = window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label;
  if (label !== 'main') return;
  const at = 'http://127.0.0.1:47811';
  (async () => { for (;;) {
    try {
      const r = await fetch(at + '/next'); if (r.status !== 200) continue;
      const code = await r.text(); let out;
      try { out = { ok: true, value: String((0, eval)(code)) }; } catch (e) { out = { ok: false, value: String(e && e.stack || e) }; }
      await fetch(at + '/result', { method: 'POST', body: JSON.stringify(out) });
    } catch { await new Promise((r) => setTimeout(r, 1000)); }
  } })();
})();
"""
todo, done = queue.Queue(), queue.Queue()


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body=b""):
        self.send_response(status)
        self.send_header("access-control-allow-origin", "*")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        try:
            self.reply(200, todo.get(timeout=10))
        except queue.Empty:
            self.reply(204)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length", 0)))
        if self.path == "/result":
            done.put(body)
            return self.reply(200)
        while not done.empty():
            done.get()
        todo.put(body)
        try:
            self.reply(200, done.get(timeout=50))
        except queue.Empty:
            self.reply(200, json.dumps({"ok": False, "value": "the app did not answer"}).encode())

    def log_message(self, *args):
        pass


def main():
    what = sys.argv[1]
    if what == "prepare":
        out = Path(sys.argv[3])
        shutil.copytree(sys.argv[2], out, dirs_exist_ok=True)
        page = (out / "index.html").read_text()
        (out / "qa-page.js").write_text(PAGE)
        if "qa-page.js" not in page:
            (out / "index.html").write_text(page.replace("</body>", '<script src="/qa-page.js"></script></body>'))
    elif what == "config":
        app = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text())["app"]
        csp, windows = app["security"]["csp"], app["windows"]
        # macOS stops drawing a covered window, and the checks stall. This keeps a strip
        # of it at the screen's right edge, above other windows, out of the way.
        for w in windows:
            if w["label"] == "main":
                w.update(x=int(sys.argv[3]) if len(sys.argv) > 3 else 1460, y=120, alwaysOnTop=True, visibleOnAllWorkspaces=True, focus=False)
        print(json.dumps({
            "identifier": "com.proteus.opendraft.qa221", "productName": "OpenDraft QA",
            "build": {"frontendDist": str(Path(sys.argv[2]).resolve()), "beforeBuildCommand": None, "beforeBundleCommand": None},
            "app": {"windows": windows, "security": {"csp": csp.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'")}},
            "bundle": {"fileAssociations": None, "macOS": {"files": None}},
        }))
    elif what == "serve":
        ThreadingHTTPServer(("127.0.0.1", 47811), Handler).serve_forever()


main()
