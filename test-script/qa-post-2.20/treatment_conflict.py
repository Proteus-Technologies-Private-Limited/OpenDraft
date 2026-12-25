"""A cloud treatment changed here and on another device, in the desktop QA app.

  test-script/built-app-sync/local_stack.sh <state-dir>
  python3 test-script/qa-post-2.20/treatment_conflict.py <state-dir> [setup|confirm N|delete [script-id]|cloud|teardown]

Covers the choices that need no native question box: Review and merge, and Save
as a new treatment once the cloud copy is gone. `confirm` leaves a conflict on
screen for "Use cloud version" / "Upload my version", which ask in a native box.
"""
import json
import sys
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
SYNC = {"__file__": str(HERE / "sync_verify.py"), "__name__": "sync"}
exec(compile((HERE / "sync_verify.py").read_text().split("\nauth = ")[0], "sync_verify.py", "exec"), SYNC)
app, step, reload, WEB = SYNC["app"], SYNC["step"], SYNC["reload"], SYNC["WEB"]
STATE = Path(sys.argv[1]) / "treatment.json"
MODE = sys.argv[2] if len(sys.argv) > 2 else "setup"

HELPERS = """const { raw, must } = QA; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const ed = () => document.querySelector('.ProseMirror').editor; const text = () => ed().getText();
const banner = () => document.querySelector('.cloud-sync-banner'); const press = (re, root = document) => { const b = [...root.querySelectorAll('button')].filter(vis).find((x) => re.test(raw(x))); must(b && !b.disabled, 'no button ' + re + ' in: ' + raw(root === document ? banner() || document.body : root).slice(0, 300)); b.click(); };
"""


def call(token, method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    with urlopen(Request(WEB["STACK"] + "/api" + path, data, {"content-type": "application/json", "authorization": "Bearer " + token}, method=method), timeout=20) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def doc(line):
    return {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": line}]}]}


def words(token, pid, sid):
    return json.dumps(call(token, "GET", f"/projects/{pid}/scripts/{sid}")["content"])


def conflict(token, pid, sid, n):
    """Change the cloud copy, then type here; the app must notice both."""
    call(token, "PUT", f"/projects/{pid}/scripts/{sid}", {"content": doc(f"CLOUDSIDE {n}")})
    return step(HELPERS + """return QA.run([['conflict %d is noticed', async () => { ed().chain().focus('end').insertContent(' DEVICESIDE %d').run();
      await QA.waitFor(() => banner() && /Cloud conflict/.test(raw(banner())), 45000, 'the conflict banner'); return raw(banner()); }]]);""" % (n, n))


if MODE == "teardown":
    reload("for (const k of ['cloudApiUrl', 'collabServerUrl', 'collabAuth', 'defaultProjectFolder', 'defaultFileFormat']) localStorage.removeItem('opendraft:' + k)")
    STATE.unlink(missing_ok=True)
    sys.exit(0)

if MODE == "setup":
    auth = WEB["sign_up"]()
    token = auth["accessToken"]
    pid = call(token, "POST", "/projects/", {"name": "QA treatment"})["id"]
    made = call(token, "POST", f"/projects/{pid}/scripts/", {"title": "QA story", "content": doc("Start."), "format": "treatment"})
    sid = (made.get("meta") or made)["id"]
    reload(f"localStorage.setItem('opendraft:cloudApiUrl', '{WEB['STACK']}'); localStorage.setItem('opendraft:collabServerUrl', 'ws://127.0.0.1:4137'); localStorage.setItem('opendraft:collabAuth', {json.dumps(json.dumps(auth))})")
    STATE.write_text(json.dumps({"token": token, "pid": pid, "sid": sid}))
    ok = step(HELPERS + """return QA.run([['a cloud treatment opens and saves', async () => { await QA.go('/projects'); await QA.sleep(1500); press(/^OpenDraft Cloud$/);
      const at = (sel, t) => QA.waitFor(() => [...document.querySelectorAll(sel)].filter(vis).find((e) => raw(e).includes(t)), 15000, t); (await at('.project-card-body', 'QA treatment')).click();
      await QA.waitFor(() => location.pathname.startsWith('/project/%s')); (await at('.project-script-title', 'QA story')).click(); await QA.waitFor(() => location.pathname.includes('/treatment/%s'));
      await QA.waitFor(() => document.querySelector('.ProseMirror')?.editor && /Start/.test(text()), 20000, 'the treatment: ' + location.pathname); ed().chain().focus('end').insertContent(' First edit.').run(); await QA.sleep(5000); return text(); }]]);""" % (pid, sid))
    print("PASS" if "First edit" in words(token, pid, sid) else "FAIL", "| the edit reached the cloud |")
    ok &= conflict(token, pid, sid, 1)
    ok &= step(HELPERS + """return QA.run([['Review and merge opens with both versions', async () => { press(/Review and merge/, banner()); const d = await QA.waitFor(() => [...document.querySelectorAll('.dialog-box, [role=dialog]')].find((x) => /CLOUDSIDE 1/.test(raw(x)))); must(/DEVICESIDE 1/.test(raw(d)), raw(d).slice(0, 300)); return raw(d).slice(0, 500); }]]);""")
    sys.exit(0 if ok else 1)

s = json.loads(STATE.read_text())
if MODE == "confirm":
    sys.exit(0 if conflict(s["token"], s["pid"], s["sid"], int(sys.argv[3])) else 1)
if MODE == "cloud":
    print(words(s["token"], s["pid"], s["sid"]))
    print([(x["title"], x.get("format")) for x in call(s["token"], "GET", f"/projects/{s['pid']}/scripts/")])
if MODE == "delete":
    sid = sys.argv[3] if len(sys.argv) > 3 else s["sid"]
    call(s["token"], "DELETE", f"/projects/{s['pid']}/scripts/{sid}")
    sys.exit(0 if step(HELPERS + """return QA.run([['a treatment deleted from the cloud is noticed', async () => { ed().chain().focus('end').insertContent(' AFTERDELETE').run();
      await QA.waitFor(() => banner() && /Cloud conflict/.test(raw(banner())), 45000, 'the conflict banner'); press(/Review and merge/, banner());
      await QA.waitFor(() => banner() && /deleted from the cloud/.test(raw(banner())), 45000, 'the deleted banner'); return raw(banner()); }]]);""") else 1)
