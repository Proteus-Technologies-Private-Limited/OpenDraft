"""Invite codes (co-writing without accounts) between a host and guests.

  INVITE_CODE_SESSIONS=1 test-script/built-app-sync/local_stack.sh <new-state-dir>
  venv/bin/python test-script/qa-post-2.20/cowrite.py --dist <dist> --chromium <path>

Every person is a separate browser profile. The host has a throwaway account,
because the web app saves scripts to one; the guests have none. The page comes from <dist>; the
collaboration server is the isolated one on 4137. Synthetic text only.
"""
import argparse
import json
import re
import sys
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.argv, ARGS = sys.argv[:1], sys.argv[1:]
HERE = Path(__file__).resolve().parent
SRC = (HERE / "web.py").read_text().rsplit("\nmain()", 1)[0]
NS = {"__file__": str(HERE / "web.py"), "__name__": "web"}
exec(compile(SRC, "web.py", "exec"), NS)

BASE = "http://127.0.0.1:8137"  # an origin the isolated server accepts, and a secure context
WS = "ws://127.0.0.1:4137"
results = []


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--dist", required=True)
    a.add_argument("--chromium")
    a.add_argument("--apps", help="only host: write a code for each of these names, e.g. mac,iphone,android, and wait for them to type")
    a.add_argument("--codes", help="with --apps: the file to write the codes to")
    a = a.parse_args(ARGS)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=a.chromium, args=NS["ARGS"])

        def person(auth=None):
            ctx = browser.new_context(viewport={"width": 1280, "height": 850})
            ctx.add_init_script(NS["stack_storage"](auth))
            page = ctx.new_page()
            page.set_default_timeout(12000)
            page.route(BASE + "/**", NS["stack_serve"](a.dist))
            page.goto(BASE + "/")
            page.locator(".editor-main").wait_for()
            blank = page.get_by_role("button", name="Blank Document")
            if blank.count():
                blank.first.click()
            page.locator(".ProseMirror").wait_for()
            page.add_script_tag(content=NS["LIB"])
            return page

        def choose(page, *path):
            page.evaluate("(path) => QA.choose(...path)", list(path))

        def join(page, code, name):
            choose(page, "Tools", "Collaboration", "Join Collaboration")
            page.fill("#join-collab-link", code)
            page.locator("#join-collab-name").fill(name)
            page.get_by_role("button", name=re.compile("^Join")).last.click()

        def text(page):
            return page.locator(".ProseMirror").first.inner_text()

        def wait_text(page, needle):
            page.wait_for_function("(n) => document.querySelector('.ProseMirror')?.innerText.includes(n)", arg=needle)

        def check(name, fn):
            try:
                results.append((True, name, fn()))
            except Exception as e:  # a failed check is a result; the rest still run
                results.append((False, name, str(e).split("\n")[0][:300]))
                traceback.print_exc(limit=1)
            ok, n, d = results[-1]
            print("PASS" if ok else "FAIL", "|", n, "|", json.dumps(d, ensure_ascii=False), flush=True)

        host, guest = person(NS["sign_up"]()), person()
        host.evaluate("QA.editor().commands.insertContent('HOSTLINE one')")
        host.evaluate("QA.saveToProject('Invite QA')")
        codes = {}

        def make(label, role=None):
            host.fill("#cowrite-guest-name", label)
            if role:
                host.get_by_role("radio", name=role).check()
            before = host.locator(".cowrite-code").count()
            host.get_by_role("button", name="Create Code").click()
            host.wait_for_function("(n) => document.querySelectorAll('.cowrite-code').length > n", arg=before)
            row = host.locator(".collab-session-item", has_text=label)
            codes[label] = row.locator(".cowrite-code").inner_text().replace("\n", "")

        def start():
            choose(host, "Tools", "Collaboration", "Collaborate...")
            host.get_by_text("Use an invite code", exact=False).first.click()
            assert "Keep codes private" in host.locator(".cowrite-warning").inner_text(), "no leak warning"
            host.fill("#cowrite-host-name", "Host")
            make("Guest One")
            assert re.match(r"^([0-9A-Z]{4}-){3}[0-9A-Z]{4}@", codes["Guest One"]), codes
            return host.locator(".cowrite-note").first.inner_text()
        check("the host makes a code from a saved script, with the leak warning", start)

        def app_joined(name):
            host.wait_for_function("(n) => document.querySelector('.ProseMirror')?.innerText.includes(n)", arg=f"FROM-{name}", timeout=100000)
            return "typed into the host's script"

        if a.apps:
            for name in a.apps.split(","):
                make(name)
            Path(a.codes).write_text(json.dumps(codes))
            for name in a.apps.split(","):
                check(f"{name} joins by code and types", lambda: app_joined(name))
            browser.close()
            sys.exit(0 if all(r[0] for r in results) else 1)

        def joined():
            join(guest, codes["Guest One"], "Guest One")
            wait_text(guest, "HOSTLINE one")
            return guest.locator(".collab-encrypted").inner_text()
        check("a guest without an account joins and sees the script", joined)

        def both_ways():
            guest.evaluate("QA.editor().chain().focus('end').insertContent(' GUESTTYPED').run()")
            wait_text(host, "GUESTTYPED")
            host.evaluate("QA.editor().chain().focus('end').insertContent(' HOSTTYPED').run()")
            wait_text(guest, "HOSTTYPED")
        check("typing goes both ways", both_ways)

        def limit():
            for i in range(2, 6):
                make(f"Person {i}", "Read Only" if i == 2 else None)
            host.fill("#cowrite-guest-name", "Person 6")
            assert host.get_by_role("button", name="Create Code").is_disabled(), "a sixth code is allowed"
            return host.locator(".cowrite-note").first.inner_text()
        check("five codes per person, the sixth is refused", limit)

        viewer = person()

        def view_only():
            join(viewer, codes["Person 2"], "Viewer")
            wait_text(viewer, "HOSTLINE one")
            assert viewer.locator(".ProseMirror").first.get_attribute("contenteditable") == "false", "a viewer can type"
        check("a view-only code cannot type", view_only)

        def wrong():
            other = person()
            join(other, "0000-0000-0000-0000@" + WS, "Nobody")
            other.get_by_text("No open session has this code", exact=False).first.wait_for()
            assert "HOSTLINE" not in text(other)
        check("a made-up code is refused", wrong)

        def revoke():
            host.locator(".collab-session-item", has_text="Guest One").get_by_role("button", name=re.compile("Revoke")).click()
            guest.get_by_text("The host has revoked your invite code", exact=False).first.wait_for()
            host.evaluate("QA.editor().chain().focus('end').insertContent(' AFTERREVOKE').run()")
            wait_text(viewer, "AFTERREVOKE")
            assert "AFTERREVOKE" not in text(guest), "a revoked guest still receives text"
            assert host.get_by_role("button", name="Create Code").count(), "dialog gone"
            return "others stay connected"
        check("revoking a code cuts that guest off and nobody else", revoke)

        def rejoin():
            again = person()
            join(again, codes["Guest One"], "Guest One")
            again.get_by_text(re.compile("No open session has this code|Could not open the session")).first.wait_for()
            assert "HOSTLINE" not in text(again)
        check("a revoked code cannot be used again", rejoin)
        browser.close()
    sys.exit(0 if all(r[0] for r in results) else 1)


main()
