"""Cloud sync waits for a verified email and resumes on its own afterwards.

  test-script/built-app-sync/local_stack.sh <state-dir>
  python3 test-script/qa-post-2.20/sync_verify.py <state-dir>

Drives the desktop QA app (see apps.py) against the isolated servers with a
throwaway account; the address is marked verified in their own database.
"""
import json
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
SRC = (HERE / "web.py").read_text().rsplit("\nmain()", 1)[0].replace("from playwright.sync_api import sync_playwright", "")
WEB = {"__file__": str(HERE / "web.py"), "__name__": "web"}
exec(compile(SRC, "web.py", "exec"), WEB)
DB = Path(sys.argv[1]) / "collab/collab.sqlite3"


def app(js):
    reply = json.load(urlopen("http://127.0.0.1:47811/run", js.encode(), timeout=60))
    if not reply["ok"]:
        raise RuntimeError(reply["value"])
    return reply["value"]


def step(js, timeout=60):
    """Run one async step in the app through apps.py and return its value."""
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as f:
        f.write(js)
    r = subprocess.run([sys.executable, str(HERE / "apps.py"), "desktop", "--timeout", str(timeout), f.name], capture_output=True, text=True)
    Path(f.name).unlink()
    print(r.stdout.strip()[:900] or r.stderr.strip()[-500:], flush=True)
    return r.returncode == 0


def verified(user, on):
    with sqlite3.connect(DB, timeout=10) as db:
        db.execute("UPDATE users SET email_verified = ? WHERE id = ?", (on, user))


def reload(js):
    app(js + "; setTimeout(() => location.assign('/'), 200); 1")
    time.sleep(7)


auth = WEB["sign_up"]()
verified(auth["user"]["id"], 0)
auth["user"]["emailVerified"] = False
ok = False
try:
    reload(f"localStorage.setItem('opendraft:cloudApiUrl', '{WEB['STACK']}'); localStorage.setItem('opendraft:collabServerUrl', 'ws://127.0.0.1:4137'); localStorage.setItem('opendraft:collabAuth', {json.dumps(json.dumps(auth))})")
    ok = step("""
const chip = () => document.querySelector('.device-sync-chip'); const { raw } = QA;
return QA.run([['sync of an unverified account waits, and says it needs the email verified', async () => {
  await QA.fill(); window.__qaSync = await QA.saveToProject('QA sync ' + Date.now()); await QA.go(window.__qaSync.split('/edit/')[0]); (await QA.waitFor(chip)).click();
  (await QA.waitFor(() => [...document.querySelectorAll('.device-sync-popover button')].find((b) => !b.disabled))).click();
  await QA.waitFor(() => /Verify email to sync/.test(raw(chip())), 25000, 'the chip, now: ' + raw(chip())); return raw(document.querySelector('.device-sync-popover [role=status]') || chip());
}]]);""")
    verified(auth["user"]["id"], 1)
    ok &= step("""
const chip = () => document.querySelector('.device-sync-chip'); const { raw, button } = QA;
return QA.run([['once verified, sync resumes without being switched off and on', async () => {
  if (!document.querySelector('.device-sync-popover')) { chip().click(); await QA.sleep(300); }
  // The 30-second retry may already have picked it up; otherwise ask through the dialog.
  const ask = [...document.querySelectorAll('.device-sync-popover button')].find((b) => /Verify email/.test(raw(b))); let how = 'the retry picked it up';
  if (ask) { ask.click(); const d = await QA.waitFor(() => [...document.querySelectorAll('.dialog-box')].find((x) => /6-digit/.test(raw(x)))); [...d.querySelectorAll('button')].find((b) => /Resend/.test(raw(b))).click(); how = 'the verify dialog noticed'; }
  await QA.waitFor(() => /Synced/i.test(raw(chip())), 45000, 'synced, now: ' + raw(chip())); return [how, raw(chip())];
}]]);""")
    with urlopen(Request(WEB["STACK"] + "/api/projects/", headers={"authorization": "Bearer " + auth["accessToken"]}), timeout=20) as r:
        projects = json.load(r)
    projects = projects.get('projects', projects) if isinstance(projects, dict) else projects
    names = [p["name"] for p in projects]
    print("PASS" if any(n.startswith("QA sync") for n in names) else "FAIL", "| the project reached the server |", names)
    with urlopen(Request(f"{WEB['STACK']}/api/projects/{projects[0]['id']}/scripts/", headers={"authorization": "Bearer " + auth["accessToken"]}), timeout=20) as r:
        scripts = json.load(r)
    print("PASS" if scripts else "FAIL", "| the script reached the server |", [x.get("title") for x in scripts])
    ok &= bool(scripts)
finally:
    reload("for (const k of ['cloudApiUrl', 'collabServerUrl', 'collabAuth']) localStorage.removeItem('opendraft:' + k)")
sys.exit(0 if ok else 1)
