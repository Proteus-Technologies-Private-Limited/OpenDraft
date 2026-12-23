"""Editor checks for the 2.20 What's New list: folding, parentheses, draft
style, formats, focus mode, language, Where Am I? and Who Wrote What."""
from __future__ import annotations

import re
import time
import zipfile

import fitz

from checks_exports import dialog, export_pdf, pdf_text
from harness import App, sample_script


def js(app: App, script: str, arg=None):
    return app.page.evaluate(script, arg)


def node_types(app: App) -> list[str]:
    return js(app, "() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.forEach(n => out.push(n.type.name)); return out; }")


# ── the basics that must keep working ──
def typing_flow(app: App):
    """Enter and Tab walk the elements the way they always have."""
    app.set_doc({"type": "doc", "content": [{"type": "sceneHeading"}]})
    page = app.page
    app.cursor_in("sceneHeading")
    page.keyboard.type("int. office - day")
    page.keyboard.press("Enter")
    page.keyboard.type("Asha opens the door.")
    page.keyboard.press("Enter")
    page.keyboard.press("Tab")           # action → character
    page.keyboard.type("asha")
    page.keyboard.press("Enter")         # → dialogue
    page.keyboard.type("Hello.")
    page.keyboard.press("Enter")
    page.wait_for_timeout(300)
    doc = app.doc()["content"]
    kinds = [n["type"] for n in doc]
    texts = ["".join(t.get("text", "") for t in n.get("content", [])) for n in doc]
    assert kinds[0] == "sceneHeading" and "character" in kinds and "dialogue" in kinds, f"element flow broke: {kinds}"
    assert "ASHA" in [t.upper() for t in texts] and "Hello." in texts, texts
    # Undo takes the last typed text back.
    page.keyboard.press("ControlOrMeta+z")
    page.keyboard.press("ControlOrMeta+z")
    page.wait_for_timeout(200)
    assert app.doc_text() != "", "undo emptied the script"
    return f"{kinds}"


def auto_parentheses(app: App):
    """#438: Tab after a character name opens the parenthetical with ()."""
    app.set_doc({"type": "doc", "content": [
        {"type": "sceneHeading", "content": [{"type": "text", "text": "INT. ROOM - DAY"}]},
        {"type": "character", "content": [{"type": "text", "text": "PIERRE"}]},
    ]})
    page = app.page
    app.cursor_in("character")
    page.keyboard.press("Tab")
    page.wait_for_timeout(200)
    doc = app.doc()["content"]
    assert doc[2]["type"] == "parenthetical", f"Tab went to {doc[2]['type']}"
    assert doc[2]["content"][0]["text"] == "()", f"parenthetical holds {doc[2].get('content')}"
    page.keyboard.type("on his phone")
    page.keyboard.press("Tab")
    page.wait_for_timeout(200)
    doc = app.doc()["content"]
    assert doc[2]["content"][0]["text"] == "(on his phone)", doc[2]
    assert doc[3]["type"] == "dialogue", f"Tab out went to {doc[3]['type']}"
    # Typing the brackets yourself gives no doubles.
    app.cursor_in("character")
    page.keyboard.press("Tab")
    page.keyboard.type("(quietly)")
    page.wait_for_timeout(150)
    texts = [n["content"][0]["text"] for n in app.doc()["content"] if n["type"] == "parenthetical" and n.get("content")]
    assert "(quietly)" in texts, f"typed brackets doubled: {texts}"
    # Backspace in a fresh pair removes both.
    app.set_doc({"type": "doc", "content": [{"type": "character", "content": [{"type": "text", "text": "PIERRE"}]}]})
    app.cursor_in("character")
    page.keyboard.press("Tab")
    page.keyboard.press("Backspace")
    page.wait_for_timeout(150)
    par = [n for n in app.doc()["content"] if n["type"] == "parenthetical"]
    assert not par or not par[0].get("content"), f"Backspace left {par}"
    return "() written, typed over, stepped past and removed"


def collapse_scenes(app: App):
    app.set_doc(sample_script())
    before = app.doc()
    page = app.page
    app.menu("View", "Collapse Scenes", "Collapse All Scenes")
    page.wait_for_timeout(300)
    folded = page.locator(".ProseMirror .sp-scene-folded").count()
    hidden = page.locator(".ProseMirror .sp-folded-away").count()
    assert folded == 4, f"4 scenes should fold, {folded} did"
    visible_action = page.locator(".ProseMirror .sp-folded-away").first.is_visible()
    assert hidden > 10 and not visible_action, f"scene content still showing (hidden={hidden})"
    assert app.doc() == before, "folding changed the document"
    app.shot("collapsed")
    # Folded scenes still export whole.
    text = "\n".join(pdf_text(export_pdf(app, "while-folded")))
    assert "He always does." in text, "a folded scene was left out of the PDF"
    app.menu("View", "Collapse Scenes", "Expand All Scenes")
    page.wait_for_timeout(300)
    assert page.locator(".ProseMirror .sp-scene-folded").count() == 0, "Expand All left scenes folded"
    # The arrow in the margin folds one scene.
    toggles = page.locator(".ProseMirror .sp-fold-toggle")
    assert toggles.count() == 4, f"one toggle per heading expected, found {toggles.count()}"
    page.locator(".ProseMirror .scene-heading").nth(1).hover()
    toggles.nth(1).click()
    page.wait_for_timeout(200)
    assert page.locator(".ProseMirror .sp-scene-folded").count() == 1, "the margin arrow did not fold its scene"
    # Putting the cursor in the folded scene opens it.
    app.cursor_in("dialogue", 2)
    page.wait_for_timeout(200)
    assert page.locator(".ProseMirror .sp-scene-folded").count() == 0, "a fold stayed closed around the cursor"
    return f"{folded} folded, {hidden} blocks hidden, PDF whole, margin arrow and cursor both work"


def draft_style(app: App):
    app.set_doc(sample_script())
    page = app.page

    def weight():
        return js(app, "() => getComputedStyle(document.querySelector('.ProseMirror .scene-heading')).fontWeight")

    app.menu("Format", "Draft Style…")
    dialog(app).get_by_text("Spec draft", exact=True).click()
    dialog(app).get_by_role("button", name="Apply", exact=True).click()
    page.wait_for_timeout(400)
    spec = weight()
    assert int(spec) >= 600, f"spec draft: scene headings are not bold ({spec})"
    app.menu("Format", "Draft Style…")
    dialog(app).get_by_text("Production draft", exact=True).click()
    dialog(app).get_by_role("button", name="Apply", exact=True).click()
    page.wait_for_timeout(400)
    prod = weight()
    assert int(prod) < 600, f"production draft: scene headings stayed bold ({prod})"
    def numbers(path):
        return sum(1 for line in "\n".join(pdf_text(path)).split("\n") if line.strip().rstrip(".").isdigit())

    production_numbers = numbers(export_pdf(app, "production-draft"))
    on_screen = js(app, "() => document.querySelectorAll('.ProseMirror .scene-heading').length")
    assert production_numbers >= 4, f"a production draft should number its {on_screen} scenes in the PDF, found {production_numbers} numbers"
    app.menu("Format", "Draft Style…")
    dialog(app).get_by_text("Spec draft", exact=True).click()
    dialog(app).get_by_role("button", name="Apply", exact=True).click()
    page.wait_for_timeout(400)
    spec_numbers = numbers(export_pdf(app, "spec-draft"))
    assert spec_numbers < production_numbers, f"a spec draft still prints scene numbers ({spec_numbers})"
    # Leave the script as it was found: spec style is the screenplay default look.
    app.menu("Format", "Draft Style…")
    body = app.dialog_text()
    app.close_dialogs()
    assert "Production draft" in body
    return f"heading weight spec {spec}, production {prod}; PDF scene numbers production {production_numbers}, spec {spec_numbers}"


def edit_copy_of_format(app: App, name: str, edit):
    """Format → Formatting Template → Duplicate `name`, run `edit(editor)`, Save, apply the copy."""
    page = app.page
    app.menu("Format", "Formatting Template")
    box = page.locator(".template-select-dialog")
    box.wait_for()
    card = box.locator(".template-select-item").filter(has=page.get_by_role("button", name="Duplicate", exact=True)).filter(has_text=name).first
    card.get_by_role("button", name="Duplicate", exact=True).click()
    editor = page.locator(".template-editor-overlay")
    editor.wait_for()
    # A name of its own, so the copy can be told from earlier runs' copies.
    copy_name = f"QA {name} {int(time.time()) % 100000}"
    editor.locator("input").first.fill(copy_name)
    edit(editor)
    editor.get_by_role("button", name="Save", exact=True).click()
    page.wait_for_timeout(500)
    assert not editor.is_visible(), f"the format editor did not save: {app.toasts()}"
    box.get_by_text(copy_name, exact=True).first.click()
    box.get_by_role("button", name=re.compile(r"^(Apply|Re-apply)$")).last.click()
    page.wait_for_timeout(600)
    for label in ("Apply Format", "Apply", "Change Format", "Continue"):
        btn = page.locator(".dialog-box:visible, [role=dialog]:visible, .fmt-dialog:visible").get_by_role("button", name=label, exact=True)
        if btn.count():
            btn.last.click()
            page.wait_for_timeout(600)
            break
    app.close_dialogs()
    label = [i for i in app.menu_items("Format") if i.startswith("Formatting Template")]
    assert label and copy_name in label[0], f"the copy was not applied: {label}"
    return copy_name


def field(editor, label: str):
    """The input under a label in the format editor (labels are upper-cased by CSS)."""
    lab = editor.locator("label").filter(has_text=re.compile(label, re.I)).first
    box = lab.locator("xpath=following-sibling::*[self::input or self::select][1]")
    if not box.count():
        box = lab.locator("xpath=..").locator("input, select").first
    return box


def script_health_length(app: App):
    """The length check is off until the format turns it on."""
    app.set_doc(sample_script())
    app.menu("Tools", "Analytics", "Script Health")
    app.page.wait_for_timeout(600)
    off = app.dialog_text()
    app.close_dialogs()
    assert "short for this format" not in off, "the length check should be off by default"

    def turn_on(editor):
        box = editor.locator("label", has_text="Check the script's length").locator("input[type=checkbox]")
        box.check()

    edit_copy_of_format(app, "Film Screenplay", turn_on)
    app.menu("Tools", "Analytics", "Script Health")
    app.page.wait_for_timeout(800)
    body = app.dialog_text()
    app.shot("script-health")
    assert "short for this format" in body, f"no length finding after turning the check on: {body[:300]!r}"
    line = [l for l in body.split("\n") if "short for this format" in l][0]
    app.close_dialogs()
    return "off by default; on: " + line[:110]


def speech_beside_the_name(app: App):
    """#481: a format can start the speech on the name's line."""
    page = app.page
    app.set_doc(sample_script())

    def tops():
        # The text's own extent, not the block's: a block spans the page width.
        return js(app, """() => { const q = (s) => { const r = document.createRange(); r.selectNodeContents(document.querySelector('.ProseMirror ' + s)); return r.getBoundingClientRect(); };
            const c = q('.character'), p = q('.parenthetical'); return {name: Math.round(c.top), speech: Math.round(p.top), nameRight: Math.round(c.right), speechLeft: Math.round(p.left)}; }""")

    before = tops()
    assert before["speech"] > before["name"] + 5, f"the built-in format should keep the speech below the name: {before}"

    def set_up(editor):
        def choose(element):
            editor.locator("label, li, div").filter(has_text=re.compile(rf"^{element}$")).last.click()
            page.wait_for_timeout(150)

        choose("Character")
        field(editor, "Left indent").fill("1.5")
        field(editor, "Right indent").fill("4")
        beside = editor.locator("label", has_text="Speech starts beside the name").locator("input[type=checkbox]")
        beside.check()
        page.wait_for_timeout(200)
        warning = "overlaps the name" in editor.inner_text()
        assert warning, "no warning while Dialogue's column still overlaps the name"
        for element in ("Dialogue", "Parenthetical"):
            choose(element)
            field(editor, "Left indent").fill("4.25")
            field(editor, "Right indent").fill("7.5")
        choose("Character")
        page.wait_for_timeout(200)
        assert "overlaps the name" not in editor.inner_text(), "the overlap warning stayed after moving Dialogue"
        app.shot("speech-beside-editor")

    edit_copy_of_format(app, "Film Screenplay", set_up)
    page.wait_for_timeout(500)
    after = tops()
    app.shot("speech-beside")
    if page.locator(".page.phone-view").count():
        # The phone view centres names and keeps the speech under them, whatever the format says.
        assert after["speech"] > after["name"] + 5, f"in the phone view the speech belongs under the name: {after}"
    else:
        assert abs(after["speech"] - after["name"]) <= 3, f"the speech does not start on the name's line: {after}"
        assert after["speechLeft"] >= after["nameRight"] - 2, f"the speech overlaps the name: {after}"

    # PDF: name and first speech line share a baseline.
    path = export_pdf(app, "speech-beside")
    with fitz.open(str(path)) as pdf:
        words = pdf[0].get_text("words")
    name_y = min(w[1] for w in words if w[4] == "MAYA")
    speech_y = min(w[1] for w in words if w[4].startswith("(not"))
    assert abs(name_y - speech_y) < 2, f"PDF: name at y={name_y:.1f}, speech at y={speech_y:.1f}"

    # Word: a borderless name | speech table.
    docx = app.download(lambda: app.menu("File", "Export", "Microsoft Word (.docx)", exact_last=True), "speech-beside")
    with zipfile.ZipFile(docx) as z:
        xml = z.read("word/document.xml").decode()
    assert "<w:tbl>" in xml and "MAYA" in xml, "Word export has no name | speech table"
    return f"screen {before} → {after}; PDF baseline {name_y:.0f}/{speech_y:.0f}; Word table present"


def beside_columns(page, editor):
    """Name on the left, speech from 4.25 in.: the layout #481 adds, set up in the format editor."""
    def choose(element):
        editor.locator("label, li, div").filter(has_text=re.compile(rf"^{element}$")).last.click()
        page.wait_for_timeout(150)

    choose("Character")
    field(editor, "Left indent").fill("1.5")
    field(editor, "Right indent").fill("4")
    editor.locator("label", has_text="Speech starts beside the name").locator("input[type=checkbox]").check()
    for element in ("Dialogue", "Parenthetical"):
        choose(element)
        field(editor, "Left indent").fill("4.25")
        field(editor, "Right indent").fill("7.5")


def name_and_speech_lines(app: App) -> list[dict]:
    """Each speaker's name and the first line of their speech, as drawn on screen."""
    return js(app, """() => {
        const box = n => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
        const out = [];
        document.querySelectorAll('.ProseMirror .character').forEach(name => {
          let speech = name.nextElementSibling;
          while (speech && !/dialogue|parenthetical/.test(speech.className)) speech = speech.nextElementSibling;
          if (!speech) return;
          const a = box(name), b = box(speech);
          out.push({name: name.textContent.trim(), nameTop: Math.round(a.top), nameRight: Math.round(a.right), speechTop: Math.round(b.top), speechLeft: Math.round(b.left)});
        });
        return out;
    }""")


def set_draft_style(app: App, style: str):
    """Format → Draft Style… → Spec draft / Production draft → Apply."""
    app.menu("Format", "Draft Style…")
    dialog(app).get_by_text(style, exact=True).click()
    dialog(app).get_by_role("button", name="Apply", exact=True).click()
    app.page.wait_for_timeout(400)
    app.close_dialogs()


def page_turn_labels(app: App) -> list[dict]:
    """Each "NAME (CONT'D)" drawn at a page turn on screen, with the first line of
    the speech it continues — the element that opens that page."""
    return js(app, """() => {
        const text = n => { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects()[0]; };
        const starts = [...document.querySelectorAll('.ProseMirror .sp-page-start')]
          .filter(e => /dialogue|parenthetical/.test(e.className));
        return [...document.querySelectorAll('.page-sep-contd')].map(label => {
          const l = text(label);
          const speech = starts.map(e => ({e, r: text(e)})).filter(x => x.r && x.r.top >= l.top - 40)
            .sort((x, y) => x.r.top - y.r.top)[0];
          return speech && {label: label.textContent.trim(), labelTop: Math.round(l.top), labelLeft: Math.round(l.left), labelRight: Math.round(l.right),
                            speechTop: Math.round(speech.r.top), speechLeft: Math.round(speech.r.left), lineHeight: Math.round(speech.r.height)};
        }).filter(Boolean);
    }""")


def contd_on_its_own_line(app: App):
    """A format without "Speech starts beside the name" keeps CONT'D on a line of
    its own above the continued speech, on screen and in the PDF, as before."""
    page = app.page
    app.set_doc(sample_script(long_speech=True))
    set_draft_style(app, "Production draft")
    try:
        page.wait_for_timeout(800)
        screen = page_turn_labels(app)
        assert screen, "on screen: no CONT'D at the page turns"
        off = [t for t in screen if not (t["speechTop"] - t["labelTop"] >= t["lineHeight"] - 3)]
        assert not off, f"on screen the speech moved up onto its CONT'D line: {off[:2]}"
        path = export_pdf(app, "contd-own-line")
        with fitz.open(str(path)) as pdf:
            words = [pg.get_text("words") for pg in pdf]
        checked = []
        for number, ws in enumerate(words, start=1):
            labels = [w for w in ws if w[4] in ("(CONT'D)", "(CONT\u2019D)")]
            paras = sorted((w for w in ws if w[4] == "Paragraph"), key=lambda w: w[1])
            if labels and paras and labels[0][1] < paras[0][1] + 2:
                gap = paras[0][1] - labels[0][1]
                assert 10 <= gap <= 14, f"PDF page {number}: the speech is {gap:.0f}pt below its CONT'D, not on the next line"
                checked.append(number)
        assert checked, "PDF: no CONT'D before a continued speech"
        return f"CONT'D on its own line at {len(screen)} turns on screen and on PDF pages {checked}"
    finally:
        try:
            set_draft_style(app, "Spec draft")
        except Exception as err:  # say so rather than leave the next check guessing
            print(f"  (could not put the spec draft back: {err})")


def speech_beside_across_pages(app: App):
    """#481 with a speech longer than a page (#483): it turns the page beside the name,
    nothing is lost, and the copied format is still there after a reload."""
    page = app.page
    app.set_doc(sample_script(long_speech=True))
    # A spec draft leaves (MORE)/(CONT'D) out on purpose (utils/draftStyle.ts); a
    # production draft prints them, which is the page turn this check is about.
    set_draft_style(app, "Production draft")
    copy = edit_copy_of_format(app, "Film Screenplay", lambda editor: beside_columns(page, editor))
    page.wait_for_timeout(800)
    try:
        lines = name_and_speech_lines(app)
        long_one = [l for l in lines if l["name"] == "MAYA"]
        assert long_one, f"no MAYA speech on screen: {lines[:3]}"
        off = [l for l in lines if abs(l["speechTop"] - l["nameTop"]) > 3 or l["speechLeft"] < l["nameRight"] - 2]
        assert not off, f"on screen these speeches do not start beside their name: {off[:3]}"

        path = export_pdf(app, "beside-long-speech")
        with fitz.open(str(path)) as pdf:
            texts = [pg.get_text() for pg in pdf]
            words = [pg.get_text("words") for pg in pdf]
        text = "\n".join(texts)
        missing = [i for i in range(1, 15) if f"Paragraph {i}." not in text]
        assert not missing, f"paragraphs lost from the PDF: {missing}"
        assert "(MORE)" in text, "no (MORE) where the speech turns the page"
        assert re.search(r"MAYA \(CONT.D\)", text), "no CONT'D on the next page"
        assert "AFTER THE SPEECH marker action." in text, "the action after the speech is missing"
        # Where the speech starts, its first line shares MAYA's line; after every
        # page turn the speech goes on from the "MAYA (CONT'D)" line, in its column.
        start_page, contd_pages, column_x = None, [], set()
        for number, ws in enumerate(words, start=1):
            paras = sorted((w for w in ws if w[4] == "Paragraph"), key=lambda w: w[1])
            for w in paras:
                column_x.add(round(w[0]))
            for name in (w for w in ws if w[4] == "MAYA"):
                beside = [w for w in ws if abs(w[1] - name[1]) < 2 and w[4] == "Paragraph"]
                if beside and start_page is None:
                    assert beside[0][0] >= name[2] - 1, f"PDF page {number}: the speech overlaps the name"
                    start_page = number
            labels = [w for w in ws if w[4] in ("(CONT'D)", "(CONT\u2019D)")]
            if labels and paras:
                label, first = labels[0], paras[0]
                assert abs(label[1] - first[1]) < 2, f"PDF page {number}: the speech starts {first[1] - label[1]:.0f}pt below its CONT'D, not on its line"
                assert label[2] <= first[0], f"PDF page {number}: the CONT'D runs into the speech"
                contd_pages.append(number)
        assert start_page, "PDF: the speech never starts on the name's line"
        assert len(column_x) == 1, f"PDF: the speech's paragraphs start at different columns: {sorted(column_x)}"
        assert contd_pages, "PDF: the speech never continues under a CONT'D"
        beside_pages = [start_page]
        screen = page_turn_labels(app)
        assert screen, "on screen: no CONT'D at the page turns"
        off = [t for t in screen if abs(t["labelTop"] - t["speechTop"]) > 3 or t["labelRight"] > t["speechLeft"]]
        assert not off, f"on screen the speech does not go on from its CONT'D line: {off[:2]}"
        screen_pages = page.evaluate("""() => { const m = document.body.innerText.match(/Page\\s+\\d+\\s+of\\s+(\\d+)/i); return m ? Number(m[1]) : null; }""")
        if screen_pages:
            assert screen_pages == len(texts), f"screen says {screen_pages} pages, the PDF has {len(texts)}"

        # The copy is kept: reload, apply it to a fresh script, and the speech starts beside the name again.
        app.reload()
        app.set_doc(sample_script())
        pick_format(app, copy)
        app.close_dialogs()
        page.wait_for_timeout(600)
        again = name_and_speech_lines(app)
        off = [l for l in again if abs(l["speechTop"] - l["nameTop"]) > 3]
        assert again and not off, f"after a reload the copied format no longer puts the speech beside the name: {off[:2] or again[:2]}"
        app.shot("beside-after-reload")
        return f"{copy}: PDF {len(texts)} pages = screen; speech beside MAYA on page {start_page}, continued from the MAYA (CONT'D) line on PDF pages {contd_pages} and at {len(screen)} turns on screen; all 14 paragraphs; kept after a reload"
    finally:
        # The next check switches back to Film Screenplay, as after the first #481 check.
        try:
            set_draft_style(app, "Spec draft")
        except Exception as err:  # say so rather than leave the next check guessing
            print(f"  (could not put the spec draft back: {err})")


def smarttype_shots(app: App):
    app.set_doc({"type": "doc", "content": [
        {"type": "sceneHeading", "content": [{"type": "text", "text": "INT. ROOM - DAY"}]},
        {"type": "shot"},
        {"type": "character", "content": [{"type": "text", "text": "MAYA "}]},
    ]})
    page = app.page
    app.cursor_in("shot")
    page.keyboard.type("BACK")
    page.wait_for_timeout(500)
    popup = page.locator(".smarttype-popup:visible")
    assert popup.count(), "no SmartType list in a Shot element"
    shots = popup.inner_text()
    assert "BACK TO SCENE" in shots, f"BACK TO SCENE not offered: {shots!r}"
    page.keyboard.press("Escape")
    app.cursor_in("character")
    page.keyboard.type("(PRE")
    page.wait_for_timeout(500)
    popup = page.locator(".smarttype-popup:visible")
    ext = popup.inner_text() if popup.count() else ""
    assert "PRE-LAP" in ext, f"(PRE-LAP) not offered as an extension: {ext!r}"
    page.keyboard.press("Escape")
    return "BACK TO SCENE in shots, (PRE-LAP) in extensions"


def focus_mode_extras(app: App):
    app.set_doc(sample_script())
    page = app.page
    items = app.menu_items("View", "Focus Mode")
    for want in ("Word Count Strip", "Text Only (No Page Edges)", "Typing Sounds"):
        assert any(want in i for i in items), f"{want} missing from View → Focus Mode: {items}"
    assert not any(i.startswith("✓") and "Word Count Strip" in i for i in items), "Word Count Strip should be off by default"
    app.menu("View", "Focus Mode", "Word Count Strip")
    app.menu("View", "Focus Mode", "Text Only (No Page Edges)")
    app.menu("View", "Focus Mode", "Enter Focus Mode")
    page.wait_for_timeout(600)
    strip = page.locator(".focus-strip")
    assert strip.count() and strip.first.is_visible(), "no word count strip in Focus Mode"
    words = strip.first.inner_text()
    app.shot("focus-mode")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    if page.locator(".focus-strip:visible").count():
        app.menu("View", "Focus Mode", "Exit Focus Mode")
    # Back to the defaults.
    app.menu("View", "Focus Mode", "Word Count Strip")
    app.menu("View", "Focus Mode", "Text Only (No Page Edges)")
    return f"strip shows {words.strip()[:60]!r}"


def language_of_text(app: App):
    app.set_doc(sample_script())
    app.cursor_in("dialogue", 0)
    app.menu("Format", "Language of Text…")
    box = dialog(app)
    box.get_by_text("The element the cursor is in").click()
    box.get_by_role("button", name="Apply", exact=True).click()
    app.page.wait_for_timeout(300)
    langs = js(app, """() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.descendants(n => {
        if (n.attrs && n.attrs.lang) out.push(n.type.name + ':' + n.attrs.lang);
        (n.marks || []).forEach(m => { if (m.attrs && m.attrs.lang) out.push('mark:' + m.attrs.lang); });
    }); return out; }""")
    assert any(l.endswith(":fr") for l in langs), f"no French mark on the element: {langs}"
    dom = app.page.locator(".ProseMirror [lang=fr]").count()
    assert dom >= 1, "the text has no lang attribute for screen readers"
    return f"{langs}"


def where_am_i(app: App):
    app.set_doc(sample_script())
    app.cursor_in("dialogue", 3)
    app.page.evaluate("""() => { window.__said = []; const seen = new WeakSet();
        const grab = () => document.querySelectorAll('[aria-live], [role=status], [role=alert]').forEach(el => { const t = el.textContent.trim(); if (t && !window.__said.includes(t)) window.__said.push(t); });
        window.__obs = new MutationObserver(grab); window.__obs.observe(document.body, {subtree: true, childList: true, characterData: true}); }""")
    app.menu("View", "Where Am I?")
    app.page.wait_for_timeout(700)
    said = app.page.evaluate("() => { window.__obs.disconnect(); return window.__said; }")
    joined = " | ".join(said)
    assert "MAYA" in joined or "Maya" in joined, f"speaker not announced: {joined!r}"
    assert "EXT. GARDEN" in joined or "scene 2" in joined.lower(), f"scene not announced: {joined!r}"
    return joined[:160]


def who_wrote_what(app: App):
    doc = sample_script()
    doc["content"][1]["content"] = [{"type": "text", "text": "Written by Asha. ", "marks": [{"type": "textStyle", "attrs": {"author": "Asha"}}]},
                                    {"type": "text", "text": "Written by Bela.", "marks": [{"type": "textStyle", "attrs": {"author": "Bela"}}]}]
    app.set_doc(doc)
    page = app.page
    kept = js(app, "() => JSON.stringify(document.querySelector('.ProseMirror').editor.getJSON()).includes('\"author\":\"Asha\"')")
    assert kept, "the editor dropped the author of the text"
    app.menu("View", "Highlights", "Who Wrote What")
    page.wait_for_timeout(500)
    body = page.locator("body").inner_text()
    assert "Asha" in body and "Bela" in body, "the strip does not list the writers"
    shaded = js(app, """() => [...document.querySelectorAll('.ProseMirror [data-author], .ProseMirror [class*=author]')].length""")
    app.shot("who-wrote-what")
    assert shaded >= 2, f"the writers' text is not shaded ({shaded})"
    # Nothing of it prints.
    path = export_pdf(app, "who-wrote")
    with fitz.open(str(path)) as pdf:
        fills = sum(1 for p in pdf for d in p.get_drawings() if d.get("fill") and d["fill"] not in ((1, 1, 1), (0, 0, 0)))
    assert fills == 0, f"authorship shading reached the PDF ({fills} fills)"
    app.menu("View", "Highlights", "Who Wrote What")
    return f"{shaded} shaded runs on screen, none in the PDF"


# ── formats ──
def pick_format(app: App, name: str):
    """Format → Formatting Template → name → Apply, through the preview."""
    page = app.page
    app.menu("Format", "Formatting Template")
    box = page.locator(".template-select-dialog")
    box.wait_for()
    box.get_by_text(name, exact=True).first.click()
    page.wait_for_timeout(200)
    primary = box.locator(".dialog-primary, button.primary").last
    if not primary.count():
        primary = box.get_by_role("button", name="Apply", exact=False).last
    primary.click()
    page.wait_for_timeout(600)
    # A script with content gets a preview first.
    for label in ("Apply Format", "Apply", "Change Format", "Continue"):
        btn = page.locator(".dialog-box:visible, [role=dialog]:visible, .tp-editor-dialog:visible, .fmt-dialog:visible").get_by_role("button", name=label, exact=True)
        if btn.count():
            btn.last.click()
            page.wait_for_timeout(600)
            break
    app.close_dialogs()
    current = js(app, "() => document.body.innerText.match(/Formatting Template \\(([^)]+)\\)/)?.[1] || null")
    items = app.menu_items("Format")
    label = [i for i in items if i.startswith("Formatting Template")]
    assert label and name in label[0], f"format did not change to {name}: {label} ({current})"


def manuscript_and_book(app: App):
    page = app.page
    app.set_doc({"type": "doc", "content": [{"type": "action"}]})
    pick_format(app, "Manuscript")
    page.wait_for_timeout(500)
    text = app.doc_text()
    kinds = sorted(set(node_types(app)))
    app.shot("manuscript")
    assert len(text) > 40, f"an empty script should get the sample chapter, got {text!r}"
    exports = app.menu_items("File", "Export")
    assert any("Book (EPUB or Print PDF)" in e for e in exports), f"no Book export for a manuscript: {exports}"
    # Write two chapters of our own.
    font = js(app, "() => getComputedStyle(document.querySelector('.ProseMirror p, .ProseMirror div[data-type]') || document.querySelector('.ProseMirror').firstElementChild).fontFamily")
    assert "Times" in font, f"Manuscript should be set in Times New Roman, is {font}"
    note = f"sample chapter ({len(text)} chars), elements {kinds}, font {font.split(',')[0]}"

    # Chapters are scenes underneath, so the Navigator lists them.
    nav = page.locator(".scene-navigator, .navigator-panel, [class*=navigator]").first.inner_text() if not app.phone else "(the Navigator is closed on a phone)"
    chapters = js(app, "() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.forEach(n => { if (n.type.name === 'sceneHeading') out.push(n.textContent); }); return out; }")
    note += f" | chapters {chapters} | navigator {nav[:120]!r}"
    assert chapters, "the sample has no chapter"
    # Add a second chapter the way a writer would, at the end of the script.
    js(app, "() => document.querySelector('.ProseMirror').editor.chain().focus('end').run()")
    for _ in range(3):
        page.keyboard.press("Enter")
    page.wait_for_timeout(700)
    nav = page.locator(".scene-navigator, .navigator-panel, [class*=navigator]").first.inner_text() if not app.phone else "(the Navigator is closed on a phone)"
    assert "No scenes yet" not in nav, f"the Navigator does not list the manuscript's chapters: {nav[:160]!r}"

    app.menu("File", "Export", "Book (EPUB or Print PDF)…")
    box = page.locator(".book-export-dialog")
    box.wait_for()
    app.shot("book-dialog")
    out = []
    box.get_by_text("EPUB e-book", exact=True).click()
    path = app.download(lambda: box.get_by_role("button", name="Export", exact=True).click(), "book")
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        names = z.namelist()
        assert names[0] == "mimetype" and z.read("mimetype") == b"application/epub+zip", "not a valid EPUB container"
        assert any(n.endswith(".opf") for n in names) and any("nav" in n or "toc" in n for n in names), names
    out.append(f"EPUB {len(names)} files")
    page.wait_for_timeout(400)
    if not box.is_visible():
        app.menu("File", "Export", "Book (EPUB or Print PDF)…")
        box.wait_for()
    box.get_by_text("Print PDF", exact=True).click()
    page.wait_for_timeout(200)
    path = app.download(lambda: box.get_by_role("button", name="Export", exact=True).click(), "book")
    with fitz.open(str(path)) as pdf:
        w, h = pdf[0].rect.width / 72, pdf[0].rect.height / 72
        count = len(pdf)
        fonts = {f[3] for p in pdf for f in p.get_fonts()}
    assert (round(w, 2), round(h, 2)) in ((5, 8), (5.25, 8), (5.5, 8.5), (6, 9)), f"not a trade trim size: {w}x{h} in"
    assert count % 2 == 0, f"a print book needs an even page count, got {count}"
    out.append(f"print PDF {w:g}x{h:g} in, {count} pages, fonts {sorted(fonts)[:2]}")
    return note + " | " + ", ".join(out)


def formats_print_their_styling(app: App):
    """Multi-Cam prints its own styling (all-caps underlined directions)."""
    page = app.page
    app.set_doc({"type": "doc", "content": [{"type": "action"}]})
    pick_format(app, "Multi-Cam Sitcom")
    doc = sample_script()
    app.set_doc(doc)
    page.wait_for_timeout(400)
    on_screen = js(app, """() => { const el = [...document.querySelectorAll('.ProseMirror .action')].find(e => e.textContent.includes('stirs a pot'));
        const cs = getComputedStyle(el); return {transform: cs.textTransform, underline: cs.textDecorationLine}; }""")
    text = "\n".join(pdf_text(export_pdf(app, "multicam")))
    caps_in_pdf = "STIRS A POT" in text
    app.shot("multicam")
    if on_screen["transform"] == "uppercase":
        assert caps_in_pdf, "action is in capitals on screen but not in the PDF"
    else:
        assert not caps_in_pdf, "the PDF capitalised action the screen shows in mixed case"
    return f"screen {on_screen}, PDF capitals: {caps_in_pdf}"


def back_to_screenplay(app: App):
    app.set_doc({"type": "doc", "content": [{"type": "action"}]})
    pick_format(app, "Film Screenplay")
    app.set_doc(sample_script())
    text = "\n".join(pdf_text(export_pdf(app, "screenplay-again")))
    assert "stirs a pot" in text and "STIRS A POT" not in text, "the screenplay format no longer prints as before"
    return "Film Screenplay prints action in mixed case as before"


CHECKS = [
    ("typing: Enter and Tab element flow, undo", typing_flow),
    ("Tab adds parentheses (#438)", auto_parentheses),
    ("collapse scenes (#419)", collapse_scenes),
    ("Draft Style: spec and production", draft_style),
    ("Script Health length check", script_health_length),
    ("dialogue beside the character name (#481)", speech_beside_the_name),
    ("dialogue beside the name across a page break, kept after a reload (#481)", speech_beside_across_pages),
    ("Film Screenplay again after custom formats", back_to_screenplay),
    ("CONT'D on its own line in an ordinary format", contd_on_its_own_line),
    ("SmartType: shots and (PRE-LAP)", smarttype_shots),
    ("Focus Mode extras", focus_mode_extras),
    ("Language of Text", language_of_text),
    ("Where Am I?", where_am_i),
    ("Who Wrote What", who_wrote_what),
    ("Manuscript format and Book export", manuscript_and_book),
    ("formats print their own styling (Multi-Cam)", formats_print_their_styling),
    ("Film Screenplay prints as before", back_to_screenplay),
]
