"""Table Read and Run Lines follow the script while it is being written.

  venv/bin/python test-script/table_read_follow_edits.py --dist <frontend build> [--browser chromium|webkit|firefox]
  INVITE_CODE_SESSIONS=1 test-script/built-app-sync/local_stack.sh <new-state-dir>
  venv/bin/python test-script/table_read_follow_edits.py --dist <frontend build> --live

Types with a real keyboard. The voice is a stand-in that makes no sound and
records what it was asked to say. --live adds a co-writer in a second browser
profile, through the isolated servers. Synthetic text only.
"""
import argparse
import re
import sys
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent / "qa-post-2.20"
NS = {"__file__": str(HERE / "web.py"), "__name__": "web"}
exec(compile((HERE / "web.py").read_text().rsplit("\nmain()", 1)[0], "web.py", "exec"), NS)

VOICE = """(() => {
  const said = window.__said = []; window.__cancelled = 0; window.__lineMs = 60000;
  const voices = ['Ann', 'Bob', 'Cat', 'Dan'].map((name, i) => ({ name, voiceURI: name, lang: 'en-US', default: !i, localService: true }));
  let now = null;
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => voices, addEventListener() {}, removeEventListener() {},
    speak(u) { said.push(u.text.trim()); now = u; setTimeout(() => { u.onstart?.({}); u.dispatchEvent?.(new Event('start')); }, 0);
      u.__t = setTimeout(() => { now = null; u.onend?.({}); u.dispatchEvent?.(new Event('end')); }, window.__lineMs); },
    cancel() { if (!now) return; window.__cancelled++; const u = now; now = null; clearTimeout(u.__t); setTimeout(() => u.onerror?.({ error: 'canceled' }), 0); },
    pause() {}, resume() {} };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = class extends EventTarget { constructor(text) { super(); this.text = text; } };
})()"""
TAKEN_UP = 900  # longer than the panel waits after the last key
FILM = [["sceneHeading", "INT. HALL - DAY"], ["action", "A door slams."], ["character", "SARAH"], ["dialogue", "Hello there."],
        ["character", "JOHN"], ["dialogue", "Goodbye now."], ["action", "He leaves."]]
results = []


def check(name, fn):
    try:
        detail = fn()
        results.append(True)
        print("PASS |", name, "|", detail or "", flush=True)
    except Exception as e:  # a failed check is a result; the rest still run
        results.append(False)
        print("FAIL |", name, "|", str(e).split("\n")[0][:300], flush=True)
        if not isinstance(e, AssertionError):
            traceback.print_exc(limit=2)


class Person:
    def __init__(self, browser, a, auth=None, live=False):
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        ctx.add_init_script(VOICE)
        ctx.add_init_script("localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
        if live:
            ctx.add_init_script(NS["stack_storage"](auth))
        self.page = page = ctx.new_page()
        page.set_default_timeout(12000)
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.on("console", lambda m: self.errors.append(m.text) if "[tableRead]" in m.text and m.type in ("warning", "error") else None)
        base = "http://127.0.0.1:8137" if live else "http://opendraft.test"
        page.route(base + "/**", NS["stack_serve"](a.dist) if live else NS["serve"](a.dist))
        page.goto(base + "/")
        page.locator(".editor-main").wait_for(timeout=30000)
        blank = page.get_by_role("button", name="Blank Document")
        if blank.count():
            blank.first.click()
        page.locator(".ProseMirror").wait_for()
        page.add_script_tag(content=NS["LIB"])
        page.set_default_timeout(5000)
        # The first Table Read asks which voices to use.
        self.js("() => QA.choose('Tools', 'Table Read')")
        setup = page.get_by_role("dialog", name="Set Up Table Read Voices")
        setup.get_by_text("Use the voices installed on this computer").click()
        setup.get_by_role("button", name="Done").click()
        setup.wait_for(state="detached")
        self.close()

    def js(self, body, arg=None):
        return self.page.evaluate(body, arg)

    def script(self, blocks):
        self.js("""(blocks) => QA.editor().commands.setContent({ type: 'doc', content: blocks.map(([type, text]) =>
            ({ type, content: text ? [{ type: 'text', text }] : [] })) }, true)""", blocks)

    def open(self, item="Table Read"):
        self.close()
        self.js("(item) => QA.choose('Tools', item)", item)
        self.page.locator(".table-read-panel").wait_for()
        self.settle()

    def close(self):
        b = self.page.get_by_role("button", name="Close Table Read")
        if b.count():
            b.first.click()
            self.page.locator(".table-read-panel").wait_for(state="detached")

    def settle(self):
        self.page.wait_for_timeout(TAKEN_UP)

    def button(self, name):
        return self.page.locator(".table-read-controls").get_by_role("button", name=name, exact=True)

    def count(self):
        """How many lines the panel says it has."""
        m = re.search(r"of (\d+)", self.page.locator(".table-read-progress").inner_text())
        return int(m.group(1)) if m else 0

    def line(self):
        return self.page.locator(".table-read-line-current .table-read-text").first.inner_text()

    def caret(self, text, end=True):
        """A real click-like caret: in the line that reads `text`, at its end or start."""
        self.js("""([text, end]) => { const ed = QA.editor(); let at = -1;
            ed.state.doc.descendants((n, p) => { if (n.isTextblock && n.textContent === text) at = end ? p + 1 + n.content.size : p + 1; });
            if (at < 0) throw new Error('no line ' + text); ed.chain().focus().setTextSelection(at).run(); }""", [text, end])
        self.page.wait_for_function("document.activeElement?.classList.contains('ProseMirror')")
        self.page.wait_for_timeout(150)

    def write(self, text):
        self.page.keyboard.type(text, delay=20)

    def to_line(self, text):
        """Step the panel down to a line, a click at a time."""
        for _ in range(10):
            if self.line() == text:
                return
            self.button("Next line").click()
            self.page.wait_for_timeout(120)
        raise AssertionError(f"never reached {text!r}: on {self.line()!r}")

    def texts(self):
        return self.js("() => { const out = []; QA.editor().state.doc.descendants((n) => { if (n.isTextblock && n.textContent) out.push(n.textContent); }); return out; }")

    def said(self):
        return self.js("() => window.__said")

    def hidden(self):
        return self.page.locator(".ProseMirror .tr-rehearse-hidden").all_inner_texts()


def alone(me):
    page = me.page

    def blank():
        me.script([["action", ""]])
        me.open()
        assert me.button("Play").is_disabled() and me.count() == 0, "a blank script has lines"
        page.locator(".ProseMirror").click()
        page.keyboard.type("A door slams.", delay=15)
        me.settle()
        assert me.count() == 1, f"{me.count()} lines after typing"
        assert me.button("Play").is_enabled(), "Play is still greyed out"
        assert me.line() == "A door slams.", me.line()
    check("a panel opened on a blank script takes up what is typed", blank)

    def notes():
        me.script([["action", ""]])
        me.open("Run Lines")
        assert me.button("Line notes").is_disabled()
        me.script(FILM)
        me.settle()
        assert me.button("Line notes").is_enabled(), "Line notes is still greyed out"
        me.button("Line notes").click()
        page.get_by_role("dialog").get_by_text("Goodbye now.").wait_for()
        page.get_by_role("dialog").get_by_role("button", name="Close", exact=True).last.click()
    check("Line notes opens for a script written since", notes)

    def typing():
        me.script(FILM)
        me.open()
        me.caret("A door slams.")
        words = " Then, slowly, it opens again. Nobody is there."
        for i, word in enumerate(re.findall(r"\s\S+", words)):
            page.keyboard.type(word, delay=20)
            page.wait_for_timeout(600 if i % 2 else 30)  # stop long enough for the panel, over and over
        assert "A door slams." + words in me.texts(), me.texts()
        assert me.js("() => document.activeElement.classList.contains('ProseMirror')"), "the script lost the focus"
        mod = "Meta" if sys.platform == "darwin" else "Control"
        for _ in range(20):
            if "A door slams." in me.texts():
                break
            page.keyboard.press(mod + "+z")
        me.settle()
        assert "A door slams." in me.texts(), f"undo: {me.texts()}"
        assert me.count() == 5, me.count()
    check("typing with pauses: no letter, caret or undo step is lost", typing)

    def stays():
        me.script(FILM)
        me.open()
        me.to_line("Hello there.")
        me.caret("A door slams.")
        page.keyboard.press("Enter")
        me.write("Rain outside.")
        me.settle()
        assert me.line() == "Hello there." and me.count() == 6, (me.line(), me.count())
        me.caret("Hello there.")
        me.write(" You.")
        me.settle()
        assert me.line() == "Hello there. You.", me.line()
    check("the panel stays on its line while others are added, and shows a change to it", stays)

    def reading():
        me.script(FILM)
        me.open()
        me.js("() => { window.__said.length = 0; window.__cancelled = 0; window.__lineMs = 60000; }")
        me.to_line("Hello there.")
        me.button("Play").click()
        page.wait_for_function("window.__said.length === 1")
        me.caret("A door slams.")
        page.keyboard.press("Enter")
        me.write("Rain outside.")
        me.settle()
        assert me.js("() => window.__cancelled") == 0 and len(me.said()) == 1, ("typing interrupted the voice", me.said())
        me.button("Pause").click()
        me.settle()
        assert me.count() == 6 and me.line() == "Hello there.", (me.count(), me.line())
        me.button("Play").click()
        page.wait_for_function("window.__said.length === 2")
        assert me.said()[1] == "Hello there.", me.said()
        assert page.locator(".ProseMirror .tr-reading-line").inner_text().strip() == "Hello there."
        me.button("Stop").click()
        assert page.locator(".ProseMirror .tr-reading-line").count() == 0, "the mark stays after Stop"
    check("typing does not interrupt the voice; Pause then Play goes on from the same line", reading)

    def whole():
        me.script(FILM)
        me.open()
        me.js("() => { window.__said.length = 0; window.__lineMs = 20; }")
        me.button("Play").click()
        page.wait_for_function("window.__said.length >= 5")
        page.wait_for_timeout(1000)
        me.js("() => { window.__lineMs = 60000; }")
        assert me.said() == ["Interior. Hall. Day", "A door slams.", "Hello there.", "Goodbye now.", "He leaves."], me.said()
    check("a read with no edits says every line once, in order", whole)

    def rehearse():
        me.script(FILM)
        me.open("Run Lines")
        # The app's own list, whatever it is drawn with.
        page.locator(".table-read-rehearse button, .table-read-rehearse select").first.click()
        page.get_by_role("option", name="John").click()
        page.wait_for_function("document.querySelectorAll('.ProseMirror .tr-rehearse-hidden').length === 1")
        assert [t.strip() for t in me.hidden()] == ["Goodbye now."], me.hidden()
        me.js("() => QA.editor().commands.insertContentAt(QA.editor().state.doc.content.size, [{ type: 'character', content: [{ type: 'text', text: 'JOHN' }] }, { type: 'dialogue', content: [{ type: 'text', text: 'One' }] }])")
        me.caret("One")
        me.write(" more thing.")
        me.settle()
        assert [t.strip() for t in me.hidden()] == ["Goodbye now."], f"hid a speech as it was typed: {me.hidden()}"
        me.caret("JOHN", end=True)
        page.keyboard.press("Backspace")
        me.settle()
        assert "John" in page.locator(".table-read-rehearse").inner_text(), "the rehearsal ended"
        page.keyboard.type("N")
        me.settle()
        me.js("() => { window.__said.length = 0; window.__lineMs = 20; }")
        me.button("Play").click()
        page.locator(".table-read-your-turn").wait_for()
        assert "Goodbye now." not in me.said() and [t.strip() for t in me.hidden()] == ["Goodbye now.", "One more thing."], (me.said(), me.hidden())
        me.js("() => { window.__lineMs = 60000; }")
        me.close()
        assert me.hidden() == [], "hidden lines left after closing"
    check("Run Lines: a speech is not hidden as it is typed, and is once the rehearsal goes on", rehearse)

    def replaced():
        me.script(FILM)
        me.open()
        for _ in range(3):
            me.button("Next line").click()
        me.script([["sceneHeading", "EXT. SEA - NIGHT"], ["action", "Waves."], ["character", "MARY"], ["dialogue", "Swim!"]])
        me.settle()
        assert me.count() == 3 and me.line() == "EXT. SEA - NIGHT", (me.count(), me.line())
        me.close()
        page.keyboard.press("Escape")
        me.caret("Waves.")
        me.write(" More.")
        me.settle()
        assert page.locator(".ProseMirror [class*=tr-reading]").count() == 0
    check("another script in its place is read from the top; nothing is left after closing", replaced)

    def long_script():
        scene = [["sceneHeading", "INT. ROOM - DAY"], ["action", "Someone walks across the room and looks out of the window at the rain."]] \
            + [["character", "SARAH"], ["dialogue", "This is a speech of an ordinary length, more or less."], ["character", "JOHN"], ["dialogue", "And so is this one, said John."]] * 5
        me.script(scene * 130)
        cost = {}
        for state in ("closed", "open"):
            me.open() if state == "open" else me.close()
            me.caret("INT. ROOM - DAY")
            page.wait_for_timeout(1500)
            cost[state] = me.js("""async () => { let worst = 0, last = performance.now(), on = true;
                const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; if (on) setTimeout(tick, 0); }; tick();
                QA.editor().commands.insertContent('x'); await QA.sleep(2500); on = false; return Math.round(worst); }""")
        assert me.count() == 130 * 12, me.count()
        assert cost["open"] < cost["closed"] + 250, cost
        return f"1,560 lines; longest pause after a key in ms: {cost}"
    check("a feature-length script stays quick to type in", long_script)
    check("no errors on the page", lambda: (_ for _ in ()).throw(AssertionError(me.errors[:3])) if me.errors else None)


def together(host, guest):
    def choose(who, *path):
        who.js("(path) => QA.choose(...path)", list(path))

    def begin():
        host.script(FILM)
        host.js("QA.saveToProject('Table Read QA')")
        choose(host, "Tools", "Collaboration", "Collaborate...")
        host.page.get_by_text("Use an invite code", exact=False).first.click()
        host.page.fill("#cowrite-host-name", "Host")
        host.page.fill("#cowrite-guest-name", "Guest")
        host.page.get_by_role("button", name="Create Code").click()
        code = host.page.locator(".cowrite-code").first.inner_text().replace("\n", "")
        choose(guest, "Tools", "Collaboration", "Join Collaboration")
        guest.page.fill("#join-collab-link", code)
        guest.page.locator("#join-collab-name").fill("Guest")
        guest.page.get_by_role("button", name=re.compile("^Join")).last.click()
        guest.page.wait_for_function("document.querySelector('.ProseMirror')?.innerText.includes('Goodbye now.')")
        host.page.keyboard.press("Escape")
        host.js("""async () => { for (let i = 0; i < 4; i++) { const b = [...document.querySelectorAll('.dialog-overlay button')].find((x) => /^(Close|Done|×)$/.test(x.textContent.trim())); if (!b) break; b.click(); await QA.sleep(300); } }""")
    check("a live session with a co-writer", begin)

    def add(who, after, text):
        who.caret(after)
        who.page.keyboard.press("Enter")
        who.page.keyboard.type(text, delay=20)

    def idle():
        guest.open()
        guest.to_line("Hello there.")
        add(host, "A door slams.", "Rain outside.")
        guest.page.wait_for_function("document.querySelector('.ProseMirror')?.innerText.includes('Rain outside.')")
        guest.settle()
        assert guest.count() == 6 and guest.line() == "Hello there.", (guest.count(), guest.line())
    check("the panel takes up a co-writer's line and stays on its own", idle)

    def reading():
        guest.js("() => { window.__said.length = 0; window.__cancelled = 0; window.__lineMs = 60000; }")
        guest.button("Play").click()
        guest.page.wait_for_function("window.__said.length === 1")
        add(host, "Rain outside.", "Thunder.")
        guest.page.wait_for_function("document.querySelector('.ProseMirror')?.innerText.includes('Thunder.')")
        guest.settle()
        assert guest.js("() => window.__cancelled") == 0, "a co-writer's edit interrupted the voice"
        guest.button("Pause").click()
        guest.button("Play").click()
        guest.page.wait_for_function("window.__said.length === 2")
        assert guest.said()[1] == "Hello there.", f"lost its place: {guest.said()}"
        guest.button("Stop").click()
    check("a co-writer's edit during a read neither stops it nor loses the place", reading)

    def same():
        add(guest, "He leaves.", "The end.")
        host.page.wait_for_function("document.querySelector('.ProseMirror')?.innerText.includes('The end.')")
        host.settle()
        assert host.texts() == guest.texts(), (host.texts(), guest.texts())
    check("both scripts are the same afterwards", same)
    check("no errors on either page", lambda: (_ for _ in ()).throw(AssertionError((host.errors + guest.errors)[:3])) if host.errors or guest.errors else None)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--dist", required=True)
    a.add_argument("--browser", choices=["chromium", "webkit", "firefox"], default="chromium")
    a.add_argument("--chromium", help="the Chromium to run, when Playwright has none of its own")
    a.add_argument("--live", action="store_true")
    a = a.parse_args()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=a.chromium, args=NS["ARGS"]) if a.browser == "chromium" else getattr(p, a.browser).launch()
        if a.live:
            together(Person(browser, a, NS["sign_up"](), live=True), Person(browser, a, live=True))
        else:
            alone(Person(browser, a))
        browser.close()
    print(f"{sum(results)}/{len(results)} passed")
    sys.exit(0 if all(results) else 1)


main()
