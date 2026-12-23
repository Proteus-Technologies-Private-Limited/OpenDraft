"""Tools, imports, accessibility and fixes in the 2.20 What's New list."""
from __future__ import annotations

import datetime
import io
import re
import zipfile

import fitz

from checks_editor import js
from checks_exports import dialog, export_pdf
from harness import OUT, App, sample_script


# ── rehearsing and reading aloud ──
def teleprompter(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("Tools", "Teleprompter")
    box = page.locator(".teleprompter")
    box.wait_for()
    scroll = box.locator(".teleprompter-scroll")
    full = scroll.inner_text()
    assert "INT. KITCHEN - DAY" in full and "He always does." in full, "the teleprompter does not show the whole script"
    top = lambda: scroll.evaluate("e => e.scrollTop")
    start = top()
    page.keyboard.press("Space")
    page.wait_for_timeout(1800)
    moved = top()
    page.keyboard.press("Space")
    page.wait_for_timeout(300)
    paused = top()
    page.wait_for_timeout(600)
    assert moved > start, f"Space did not start the scroll ({start} → {moved})"
    assert abs(top() - paused) < 2, "Space did not pause the scroll"
    box.locator("label", has_text="Mirror").locator("input").check()
    page.wait_for_timeout(200)
    mirrored = scroll.evaluate("e => { let n = e; while (n) { const t = getComputedStyle(n).transform; if (t && t.startsWith('matrix(-1')) return true; n = n.parentElement; } return [...e.querySelectorAll('*')].some(c => getComputedStyle(c).transform.startsWith('matrix(-1')); }")
    assert mirrored, "Mirror did not flip the text"
    app.shot("teleprompter-mirror")
    box.locator("label", has_text="Mirror").locator("input").uncheck()
    box.locator("label", has_text="Spoken lines only").locator("input").check()
    page.wait_for_timeout(300)
    spoken = scroll.inner_text()
    assert "INT. KITCHEN - DAY" not in spoken and "You said he would be here by noon." in spoken, "Spoken lines only still shows headings"
    speaker = box.locator("[role=combobox]").first
    app.choose(speaker, label="MAYA")
    page.wait_for_timeout(300)
    mine = scroll.inner_text()
    assert "He said noon" not in mine and "He always does." in mine, "Lines for MAYA shows other characters' lines"
    box.locator("label", has_text="Spoken lines only").locator("input").uncheck()
    app.choose(speaker, index=0)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    assert not box.is_visible(), "Escape did not close the teleprompter"
    return f"scrolls ({start:.0f} → {moved:.0f}), pauses, mirrors, spoken-only and one-character filters work"


def run_lines(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("Tools", "Run Lines")
    page.wait_for_timeout(600)
    setup = page.locator(".voice-provider-dialog")
    if setup.count() and setup.is_visible():
        setup.get_by_text("Use the voices installed on this computer").click()
        setup.get_by_role("button", name="Done", exact=True).click()
        page.wait_for_timeout(600)
    body = page.locator("body").inner_text()
    assert "Run lines as" in body, "no Run lines as picker in the Table Read panel"
    picker = page.locator("[role=combobox]").filter(has=page.locator("xpath=self::*")).filter(has_text=re.compile("MAYA|Nobody|None|Off|Choose", re.I))
    label = page.get_by_text("Run lines as", exact=True).first
    combo = label.locator("xpath=following::*[@role='combobox'][1]")
    options = app.choose(combo)
    names = [o for o in options if o.strip().upper() in ("MAYA", "RAVI", "PRIYA")]
    assert len(names) == 3, f"the picker should list the three speaking characters: {options}"
    assert names[0].upper() == "MAYA", f"the character with most lines should come first: {names}"
    app.choose(combo, label=names[0])
    page.wait_for_timeout(500)
    blurred = js(app, "() => document.querySelectorAll('.ProseMirror [class*=rehears], .ProseMirror [class*=hidden-line], .ProseMirror [class*=tr-hidden]').length")
    app.shot("run-lines")
    body = page.locator("body").inner_text()
    note = f"picker lists {names}"
    voices = js(app, "() => (window.speechSynthesis ? speechSynthesis.getVoices().length : -1)")
    # Start the read from MAYA's first speech: it must wait there.
    app.cursor_in("character", 0)
    play = page.get_by_role("button", name=re.compile(r"^(Play|Start|Read)", re.I)).first
    if play.count():
        play.click()
        page.wait_for_timeout(2500)
        waiting = "Your line" in page.locator("body").inner_text()
        app.shot("run-lines-waiting")
        note += f"; waits at 'Your line': {waiting} (browser voices: {voices})"
        stop = page.get_by_role("button", name=re.compile(r"^(Stop)", re.I)).first
        if stop.count():
            stop.click()
        if voices > 0:
            assert waiting, "the read did not wait at the rehearsed part"
    app.choose(combo, index=0)
    close = page.locator("[class*=table-read]").get_by_role("button", name=re.compile("^Close")).first
    if close.count():
        close.click()
    return note + f"; own lines masked on screen: {blurred > 0}"


def draft_target(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("Tools", "Writing Goals & Sprints…")
    box = page.locator(".writing-goals-dialog")
    box.wait_for()
    due = (datetime.date.today() + datetime.timedelta(days=14)).isoformat()
    row = box.locator("label, div").filter(has_text=re.compile(r"^Draft target")).last
    number = box.locator("input[type=number]").nth(2)
    number.fill("30")
    box.locator("input[type=date]").first.fill(due)
    page.wait_for_timeout(500)
    text = box.inner_text()
    app.shot("draft-target")
    plan = [l for l in text.split("\n") if "a day" in l or "days left" in l]
    box.locator("input[type=date]").first.fill("")
    number.fill("0")
    box.get_by_role("button", name="Done", exact=True).click()
    assert plan, f"no daily plan shown for a 30-page target due {due}: {text[:400]!r}"
    assert "30" in plan[0], plan
    return plan[0]


# ── imports ──
def choose_file(app: App, open_chooser, path):
    def opener():
        open_chooser()
        # A changed script is asked about first.
        discard = app.page.locator(".dialog-box:visible, [role=dialog]:visible").get_by_role("button", name="Discard", exact=True)
        app.page.wait_for_timeout(300)
        if discard.count():
            discard.first.click()

    with app.page.expect_file_chooser(timeout=15000) as chooser:
        opener()
    chooser.value.set_files(str(path))
    app.page.wait_for_timeout(1500)


def confirm_import(app: App):
    """The Import Preview, or the replace-this-script question, whichever comes."""
    page = app.page
    for _ in range(3):
        for label in ("Import", "Replace", "Import Script", "Replace Script", "Continue", "Open", "OK", "Discard"):
            btn = page.locator(".dialog-box:visible, [role=dialog]:visible, dialog[open], [class*=dialog]:visible").get_by_role("button", name=label, exact=True)
            if btn.count():
                btn.last.click()
                page.wait_for_timeout(900)
                break
        else:
            return


def fountain_import(app: App):
    path = OUT / "fixture.fountain"
    OUT.mkdir(parents=True, exist_ok=True)
    path.write_text("Title: Fixture\nAuthor: QA\n\nINT. LIGHTHOUSE - NIGHT\n\nThe lamp turns.\n\nKEEPER\n(softly)\nNot tonight.\n\nEXT. ROCKS - DAWN\n\nWaves.\n")
    choose_file(app, lambda: app.menu("File", "Import", "Script File"), path)
    confirm_import(app)
    text = app.doc_text()
    app.shot("import-fountain")
    assert "INT. LIGHTHOUSE - NIGHT" in text and "Not tonight." in text, f"Fountain import: {text[:200]!r}"
    kinds = [n["type"] for n in app.doc()["content"]]
    assert "character" in kinds and "parenthetical" in kinds and kinds.count("sceneHeading") == 2, kinds
    return f"elements {kinds}"


def scrivener_zip() -> bytes:
    def rtf(heading, action, cue, line):
        return "\n".join([
            "{\\rtf1\\ansi\\ansicpg1252\\cocoartf2761",
            "{\\fonttbl\\f0\\fmodern\\fcharset0 Courier;}",
            "\\paperw12240\\paperh15840\\margl2160\\margr1440",
            f"\\pard\\li0\\ri0\\sb240\\f0\\fs24 {heading}\\par",
            f"\\pard\\li0\\ri0\\sb240 {action}\\par",
            f"\\pard\\li3168\\ri0\\sb240 {cue}\\par",
            f"\\pard\\li1440\\ri2160\\sb0 {line}\\par",
            "}",
        ])

    def item(uuid, title, include="Yes"):
        return f'<BinderItem UUID="{uuid}" Type="Text"><Title>{title}</Title><MetaData><IncludeInCompile>{include}</IncludeInCompile></MetaData></BinderItem>'

    binder = f"""<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Version="2.0"><Binder>
  <BinderItem UUID="D" Type="DraftFolder"><Title>Draft</Title><Children>{item('A', 'Observatory')}{item('B', 'Harbour')}{item('X', 'Cut scene', 'No')}</Children></BinderItem>
  <BinderItem UUID="R" Type="ResearchFolder"><Title>Research</Title><Children>{item('R1', 'Notes')}</Children></BinderItem>
</Binder></ScrivenerProject>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("Harbour.scriv/Harbour.scrivx", binder)
        z.writestr("Harbour.scriv/Files/Data/A/content.rtf", rtf("INT. OBSERVATORY - NIGHT", "Maya looks up.", "MAYA", "There it is."))
        z.writestr("Harbour.scriv/Files/Data/B/content.rtf", rtf("EXT. HARBOUR - DAWN", "The boats come in.", "JOE", "Told you."))
        z.writestr("Harbour.scriv/Files/Data/X/content.rtf", rtf("INT. CUT - DAY", "Gone.", "NOBODY", "Never seen."))
        z.writestr("Harbour.scriv/Files/Data/R1/content.rtf", rtf("INT. RESEARCH - DAY", "Not script.", "NOTE", "Ignore."))
    return buf.getvalue()


def scrivener_import(app: App):
    path = OUT / "Harbour.scriv.zip"
    OUT.mkdir(parents=True, exist_ok=True)
    path.write_bytes(scrivener_zip())
    choose_file(app, lambda: app.menu("File", "Import", "Script File"), path)
    app.shot("import-scrivener-preview")
    confirm_import(app)
    text = app.doc_text()
    app.shot("import-scrivener")
    assert "INT. OBSERVATORY - NIGHT" in text and "EXT. HARBOUR - DAWN" in text, f"Scrivener import: {text[:200]!r} toasts {app.toasts()}"
    assert "INT. CUT - DAY" not in text, "a document left out of Compile was imported"
    assert "INT. RESEARCH - DAY" not in text, "the Research folder was imported"
    order = text.index("OBSERVATORY") < text.index("HARBOUR")
    assert order, "binder order was not kept"
    return "Draft documents in binder order; excluded and Research documents left out"


def notes_from_marked_up_pdf(app: App):
    app.set_doc(sample_script())
    page = app.page
    source = export_pdf(app, "for-markup")
    marked = OUT / "marked-up.pdf"
    with fitz.open(str(source)) as pdf:
        first = pdf[0]
        hit = first.search_for("the lantern went out again")
        assert hit, "could not find the line to mark in the exported PDF"
        note = first.add_highlight_annot(hit[0])
        note.set_info(content="Is this the third time? Make it count.", title="Producer")
        note.update()
        strike = first.search_for("He always does.")
        cut = first.add_strikeout_annot(strike[0])
        cut.set_info(content="Cut?", title="Reader")
        cut.update()
        pdf.save(str(marked))
    app.menu("File", "Import", "Notes from a Marked-up PDF")
    box = page.locator(".pdf-notes-dialog")
    box.wait_for()
    choose_file(app, lambda: box.get_by_role("button", name="Choose File…").click(), marked)
    page.wait_for_timeout(1500)
    listing = box.inner_text()
    app.shot("pdf-notes-review")
    assert "Make it count" in listing and "Cut?" in listing, f"the PDF's comments are not listed: {listing[:400]!r}"
    assert "not found" not in listing.lower(), f"a mark did not find its words in the script: {listing[:500]!r}"
    add = box.get_by_role("button", name=re.compile(r"^Add Notes \((\d+)\)$"))
    count = int(re.search(r"\((\d+)\)", add.inner_text()).group(1))
    assert count == 2, f"both notes should be ticked to add, {count} are"
    add.click()
    page.wait_for_timeout(700)
    notes = js(app, "() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.descendants(n => { (n.marks || []).forEach(m => { if (m.type.name === 'scriptNote') out.push(n.text); }); }); return out; }")
    joined = " ".join(notes)
    assert "lantern went out again" in joined and "He always does." in joined, f"notes are not anchored on the marked words: {notes}"
    js(app, "() => document.querySelector('.ProseMirror').editor.commands.focus()")
    page.keyboard.press("ControlOrMeta+z")
    page.wait_for_timeout(300)
    left = js(app, "() => { let n = 0; document.querySelector('.ProseMirror').editor.state.doc.descendants(x => { (x.marks || []).forEach(m => { if (m.type.name === 'scriptNote') n++; }); }); return n; }")
    assert left == 0, f"one undo should take both imported notes back, {left} marked run(s) remain"
    return f"2 notes anchored on {notes}; one undo removes both"


def add_beat(app: App):
    """A beat on the Beat Board; an empty board needs its first column."""
    page = app.page
    beat = page.get_by_role("button", name="+ Add Beat", exact=True)
    if not beat.count():
        page.get_by_role("button", name="+ Add Column", exact=True).first.click()
        page.wait_for_timeout(400)
    beat.first.click()


# ── accessibility ──
def accessibility_settings(app: App):
    page = app.page
    root = lambda name: page.evaluate("n => document.documentElement.getAttribute(n)", name)
    before = (root("data-contrast"), root("data-text-spacing"))
    app.menu("Tools", "System Settings…")
    page.locator(".settings-nav").wait_for()
    page.locator(".settings-nav-item", has_text="Accessibility").first.click()
    page.wait_for_timeout(300)
    try:
        contrast = page.locator("#a11y-contrast")
        options = app.choose(contrast, label="Increased contrast")
        page.wait_for_timeout(200)
        assert root("data-contrast") == "more", f"Increased contrast did not switch the colours ({root('data-contrast')})"
        colours = page.evaluate("() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; }")
        app.shot("contrast-more")
        spacing = page.locator("#a11y-text-spacing")
        letter = lambda: page.evaluate("() => getComputedStyle(document.querySelector('.settings-nav-item')).letterSpacing")
        tight = letter()
        spacing.check()
        page.wait_for_timeout(200)
        assert root("data-text-spacing") == "on" and letter() != tight, f"Wider Text Spacing changed nothing ({tight} → {letter()})"
        wide = letter()
        keys = page.locator("#a11y-single-keys")
        was = keys.is_checked()
        keys.click()
        assert keys.is_checked() != was, "the single-key shortcuts switch does not toggle"
        keys.click()
        announce = page.locator("#a11y-announce")
        assert announce.count(), "no switch for element and scene announcements"
    finally:
        if page.locator("#a11y-text-spacing").count():
            page.locator("#a11y-text-spacing").uncheck()
            app.choose(page.locator("#a11y-contrast"), label="Follow the system")
        page.locator(".settings-back-btn").click()
        page.locator(".ProseMirror").first.wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")
    assert (root("data-contrast"), root("data-text-spacing")) == before, "the settings did not go back to where they were"
    return f"contrast options {[o.split(chr(10))[-1] for o in options]}; colours {colours}; letter spacing {tight} → {wide}"


def cursor_announcements(app: App):
    """Screen readers hear the element, scene and page when the cursor moves to a new one."""
    app.set_doc(sample_script())
    page = app.page
    spoken = lambda: " | ".join(t.strip() for t in page.locator(".a11y-only[role=status]").all_inner_texts() if t.strip())
    app.cursor_in("action", 0)
    page.wait_for_timeout(900)
    first = spoken()
    app.cursor_in("dialogue", 2)
    page.wait_for_timeout(900)
    second = spoken()
    assert second and second != first, f"nothing new was announced when the cursor changed scene and element: {first!r} → {second!r}"
    assert "dialogue" in second.lower() and "scene 2" in second.lower() and "page 1" in second.lower(), f"the announcement should name the element, scene and page: {second!r}"
    # Typing within the same element stays quiet.
    page.keyboard.type(" more")
    page.wait_for_timeout(900)
    third = spoken()
    assert third == second, f"typing inside the same element should not announce again: {third!r}"
    return f"{first!r} → {second!r}"


def beat_board_keyboard_move(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("View", "Panels", "Beat Board")
    board = page.locator(".beat-board")
    board.wait_for()
    add_beat(app)
    page.wait_for_timeout(300)
    add_beat(app)
    page.wait_for_timeout(300)
    titles = board.locator(".beat-card .beat-card-title")
    assert titles.count() >= 2, f"expected two beats, found {titles.count()}"
    titles.nth(0).fill("First beat")
    titles.nth(1).fill("Second beat")
    titles.nth(1).blur()
    page.wait_for_timeout(300)
    order = lambda: [v for v in (titles.nth(i).input_value() for i in range(titles.count())) if v]
    start = order()
    move = board.locator(".beat-card .move-menu-trigger")
    assert move.count(), "Beat Board beats have no Move button"
    label = move.first.get_attribute("aria-label")
    move.first.focus()
    page.keyboard.press("Alt+ArrowDown")
    page.wait_for_timeout(400)
    after = order()
    app.shot("beat-move")
    app.close_panels()
    assert start == ["First beat", "Second beat"] and after == ["Second beat", "First beat"], f"Alt+Down on the Move button: {start} → {after}"
    return f"{label!r}: {start} → {after}"


def sign_in_email_message(app: App):
    """A mistyped email address is named as the problem, in a signed-out window."""
    context = app.page.context.browser.new_context(viewport={"width": 1280, "height": 900})
    page = context.new_page()
    try:
        from harness import app_origin
        page.add_init_script("localStorage.setItem('opendraft:hiddenModeIntroShown','1');")
        page.goto(app_origin() + "/")
        page.locator(".editor-main").wait_for(timeout=60000)
        # The Welcome screen of a first visit links to the website (#416).
        blank = page.get_by_text("Blank Document", exact=True)
        blank.wait_for(timeout=15000)
        links = page.evaluate("() => [...document.querySelectorAll('a')].filter(a => /About OpenDraft|Get the free apps|Blog/.test(a.textContent)).map(a => a.textContent.trim() + ' → ' + a.href)")
        assert len(links) == 3 and all("open-draft.com" in l for l in links), f"Welcome links: {links}"
        blank.click()
        page.wait_for_timeout(500)
        # A signed-out window works on this device only; the account button signs in.
        page.get_by_role("button", name="Local only").first.click()
        page.wait_for_timeout(500)
        signin = page.get_by_role("button", name=re.compile(r"^Sign In", re.I)).or_(page.get_by_role("menuitem", name=re.compile(r"^Sign In", re.I)))
        email = page.locator("input[type=email], input[name=email], input[autocomplete=username], input[autocomplete=email]")
        if not email.count() and signin.count():
            signin.first.click()
            page.wait_for_timeout(500)
        if not email.count():
            page.screenshot(path=str(OUT / "chrome-sign-in-missing.png"))
            raise AssertionError(f"could not reach the sign-in form: {[t.strip()[:30] for t in page.locator('button:visible, [role=menuitem]:visible').all_inner_texts() if t.strip()][:14]}")
        email = email.first
        email.fill("writer@example,com")
        page.locator("input[type=password]").first.fill("not-the-password-1")
        page.get_by_role("button", name=re.compile(r"^(Sign In|Log In|Sign in)$")).last.click()
        page.wait_for_timeout(1500)
        text = page.locator("body").inner_text()
        page.screenshot(path=str(OUT / "chrome-sign-in-email.png"))
        assert "That email address doesn't look right" in text, f"no plain message for a mistyped address: {text[:400]!r}"
        assert "[object Object]" not in text and "value is not a valid" not in text, "a raw validation error is shown"
    finally:
        context.close()
    return f"a comma in the address gets 'That email address doesn't look right…'; Welcome links {links}"


def keyboard_moves(app: App):
    app.set_doc(sample_script())
    page = app.page
    headings = lambda: js(app, "() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.forEach(n => { if (n.type.name === 'sceneHeading') out.push(n.textContent); }); return out; }")
    app.menu("View", "Panels", "Outline")
    page.wait_for_timeout(500)
    move = page.locator(".outline-scene .outline-move").first
    move.focus()
    page.keyboard.press("Alt+ArrowDown")
    page.wait_for_timeout(300)
    page.keyboard.press("Alt+ArrowDown")
    page.wait_for_timeout(300)
    outline = headings()
    app.menu("View", "Panels", "Outline")
    assert outline == ["EXT. GARDEN - DAY", "INT. HALLWAY - NIGHT", "INT. KITCHEN - DAY", "EXT. ROAD - DAWN"], f"Outline Alt+Down twice: {outline}"
    app.set_doc(sample_script())
    app.menu("View", "Panels", "Index Cards")
    page.wait_for_timeout(600)
    # The Move buttons come with the reorder mode, as the drag handles do.
    if not page.locator(".index-card .move-menu-trigger").count():
        reorder = page.locator(".index-cards-actions button").filter(has_text=re.compile("Reorder|Arrange|Move", re.I))
        if not reorder.count():
            reorder = page.locator(".index-cards-actions button[title*=eorder], .index-cards-actions button[aria-label*=eorder], .index-cards-actions button[title*=rag]")
        assert reorder.count(), f"no reorder switch on Index Cards: {page.locator('.index-cards-actions').inner_html()[:400]}"
        reorder.first.click()
        page.wait_for_timeout(300)
    card_move = page.locator(".index-card .move-menu-trigger").first
    assert card_move.count(), "Index Cards have no Move button in reorder mode"
    # As a keyboard user reaches it: focus, Enter for the menu, Alt+arrow to move.
    card_move.focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(250)
    menu = page.locator(".move-menu-list:visible").inner_text() if page.locator(".move-menu-list:visible").count() else ""
    app.shot("index-card-move-menu")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    card_move.focus()
    page.keyboard.press("Alt+ArrowRight")
    page.wait_for_timeout(400)
    shown = [" ".join(t.split()) for t in page.locator(".index-card .index-card-heading").all_inner_texts()]
    assert menu, "the Move button opened no menu"
    assert shown[:2] == ["EXT. GARDEN - DAY", "INT. KITCHEN - DAY"], f"Index Cards Alt+Right did not move the card: {shown}"
    # Reorder mode holds its moves until they are applied, as dragging does.
    actions = [b.strip() for b in page.locator(".index-cards-actions button").all_inner_texts()]
    apply = page.locator(".index-cards-actions button").filter(has_text=re.compile(r"^(Apply|Done|Save)", re.I))
    assert apply.count(), f"no way to apply the new order: {actions}"
    apply.first.click()
    page.wait_for_timeout(500)
    cards = headings()
    app.close_panels()
    assert cards[0] == "EXT. GARDEN - DAY" and cards[1] == "INT. KITCHEN - DAY", f"the applied order did not reach the script: {cards}"
    return f"Outline and Index Cards move by keyboard; Move menu: {' / '.join(menu.split(chr(10)))[:80]}"


def page_gaps_after_full_screen_view(app: App):
    """#449: an edit made on the Beat Board must not leave gaps in the pages."""
    app.set_doc(sample_script(long_speech=True))
    page = app.page
    page.wait_for_timeout(800)
    measure = """() => { const base = document.querySelector('.page-container').getBoundingClientRect().top;
        return [...document.querySelectorAll('.page-sep')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top - base) + ':' + Math.round(r.height); }); }"""
    before = js(app, measure)
    assert before, "no page furniture found on a 6-page script"
    app.menu("View", "Panels", "Beat Board")
    page.wait_for_timeout(600)
    hidden = js(app, "() => document.querySelector('.ProseMirror').getClientRects().length === 0")
    add_beat(app)
    page.wait_for_timeout(400)
    # An edit to the script while it is hidden, as moving a linked card makes.
    js(app, "() => { const ed = document.querySelector('.ProseMirror').editor; ed.commands.insertContentAt(ed.state.doc.content.size, {type: 'action', content: [{type: 'text', text: 'Added while the Beat Board was open.'}]}); }")
    page.wait_for_timeout(500)
    app.menu("View", "Panels", "Beat Board")
    page.wait_for_timeout(1200)
    after = js(app, measure)
    app.shot("after-beat-board")
    flat = [m for m in after if m.endswith(":0")]
    assert not flat, f"page breaks collapsed to nothing after the Beat Board: {after}"
    assert len(after) == len(before), f"page breaks changed after the Beat Board: {len(before)} → {len(after)}"
    drift = [(b, a) for b, a in zip(before, after) if b != a]
    assert not drift, f"page breaks moved after the Beat Board (script hidden: {hidden}): {drift[:4]}"
    return f"script hidden while editing: {hidden}; {len(before)} page breaks where they were"


def help_links(app: App):
    page = app.page
    context = page.context
    context.route("https://open-draft.com/**", lambda route: route.fulfill(status=200, content_type="text/html", body="<title>stub</title>"))
    opened = []
    for label in ("OpenDraft Website", "Get the Desktop and Mobile Apps"):
        with context.expect_page(timeout=10000) as info:
            app.menu("Help", label)
        tab = info.value
        opened.append(tab.url)
        tab.close()
    assert opened[0].rstrip("/").endswith("open-draft.com/about"), opened
    assert "open-draft.com/about" in opened[1] and "download" in opened[1], opened
    return " | ".join(opened)


def whats_new_in_about(app: App):
    app.menu("Help", "About Open Draft")
    box = app.page.locator(".about-dialog")
    box.wait_for()
    text = box.inner_text()
    app.shot("about")
    app.close_dialogs()
    assert "v2.20.0" in text, "no v2.20.0 entry in Help → About"
    first = text.index("v2.20.0")
    assert first < text.index("v2.19.0"), "v2.20.0 should come first"
    entry = text[first:text.index("v2.19.0")]
    for title in ("Manuscripts and Books", "Dialogue Beside the Character Name", "Collapse Scenes", "Accessibility", "Fixes and Improvements"):
        assert title in entry, f"{title!r} missing from the 2.20 entry"
    return f"{entry.count(' — ')} items listed under v2.20.0"


# ── project features: these need a script saved into a project ──
def save_into_project(app: App) -> str:
    import time
    page = app.page
    app.set_doc(sample_script())
    app.menu("File", "Save Script As…")
    box = page.locator(".dialog-box:visible").last
    name = f"QA Lantern {int(time.time() * 10) % 1000000}"
    box.locator("input").last.fill(name)
    project = box.locator("input").first
    if project.count() and box.locator("input").count() > 1 and not project.input_value().strip():
        # A new account has no project yet: the dialog makes one with the name typed here.
        project.fill("QA 2.20")
        page.keyboard.press("Escape") if page.locator("[role=listbox]:visible").count() else None
    box.get_by_role("button", name="Save to Cloud", exact=True).click()
    page.wait_for_url(re.compile(r"/project/.+/edit/"), timeout=15000)
    page.wait_for_timeout(800)
    return name


def save_stamp() -> str:
    import time
    return str(int(time.time() * 10) % 10000000)


def png_bytes(width=640, height=360, colour=(200, 60, 40)) -> bytes:
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, width, height), False)
    pix.set_rect(pix.irect, colour)
    return pix.tobytes("png")


def research_pane(app: App):
    page = app.page
    save_into_project(app)
    OUT.mkdir(parents=True, exist_ok=True)
    stamp = save_stamp()
    notes = OUT / f"lighthouse-{stamp}.txt"
    notes.write_text("Fresnel lenses were first used in the Cordouan lighthouse in 1823.\n")
    picture = OUT / f"harbour-{stamp}.png"
    picture.write_bytes(png_bytes())
    app.menu("Tools", "Asset Manager")
    manager = page.locator(".asset-manager")
    manager.wait_for()
    upload = manager.locator("input[type=file]").first
    upload.set_input_files([str(notes), str(picture)])
    manager.get_by_text(notes.name).first.wait_for(timeout=15000)
    manager.get_by_text(picture.name).first.wait_for(timeout=15000)
    manager.locator(".asset-manager-close").click()
    app.menu("View", "Panels", "Split Screen", "Second Pane", "Research")
    pane = page.locator(".research-pane")
    pane.wait_for()
    picker = pane.locator(".research-pane-select")
    picker.wait_for(timeout=10000)
    options = app.choose(picker)
    assert any(notes.name in o for o in options) and any(picture.name in o for o in options), f"project files are not offered: {options}"
    seen = []
    page.on("response", lambda r: seen.append(f"{r.status} {r.request.method} {r.url.split('/api/')[-1][:90]} {r.headers.get('content-type', '')}") if "/assets" in r.url else None)
    app.choose(picker, label=notes.name)
    try:
        pane.get_by_text("Cordouan").wait_for(timeout=10000)
    except Exception:
        body = pane.locator(".research-pane-body").inner_html()[:500]
        raise AssertionError(f"the text file does not show in the research pane. Body: {body!r}. Requests: {seen[-4:]}. Console: {app.console[-3:]}")
    # The script stays beside it, and stays editable.
    # The script's own pane: the nearest scrolling box around the page. In a
    # narrow window the page is wider than it and scrolls sideways inside it.
    script = page.evaluate("""() => { let n = document.querySelector('.ProseMirror');
        while (n && n !== document.body) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') break; n = n.parentElement; }
        const r = n.getBoundingClientRect(); return {x: r.x, width: r.width, scrolls: n.scrollWidth > n.clientWidth + 1, overflow: getComputedStyle(n).overflowX, cls: n.className}; }""")
    side = pane.bounding_box()
    apart = script["x"] + script["width"] <= side["x"] + 2 or side["x"] + side["width"] <= script["x"] + 2
    assert apart, f"the research pane covers the script's pane: script {script}, pane {side}"
    assert not script["scrolls"] or script["overflow"] in ("auto", "scroll"), f"the page is cut off beside research with no way to scroll to the rest: {script}"
    app.cursor_in("action", 0)
    page.keyboard.press("End")
    page.keyboard.type(" Typed beside research.")
    assert "Typed beside research." in app.doc_text(), "could not type in the script while research is open"
    app.choose(picker, label=picture.name)
    pane.locator("img").first.wait_for(timeout=10000)
    loaded = pane.locator("img").first.evaluate("i => i.complete && i.naturalWidth")
    app.shot("research-pane")
    pane.get_by_label("Close research").click() if pane.get_by_label("Close research").count() else pane.locator(".panel-close-btn").last.click()
    page.wait_for_timeout(300)
    assert loaded == 640, f"the picture did not load in the research pane (naturalWidth {loaded})"
    assert not pane.is_visible(), "the research pane did not close"
    return "text file and picture open beside the script; the script stays editable"


def beat_board_photos(app: App):
    """#406: a picture put on a beat becomes a file of the project."""
    page = app.page
    save_into_project(app)
    picture = OUT / f"beat-photo-{save_stamp()}.png"
    picture.write_bytes(png_bytes(800, 450, (40, 90, 200)))
    app.menu("View", "Panels", "Beat Board")
    board = page.locator(".beat-board")
    board.wait_for()
    add_beat(app)
    page.wait_for_timeout(500)
    card = board.locator(".beat-card").first
    card.wait_for()
    card.click()
    page.wait_for_timeout(300)
    board.locator("input[type=file][accept='image/*']").first.set_input_files(str(picture))
    card.locator(".beat-card-image img").first.wait_for(timeout=10000)
    # Wait for the upload: the picture leaves the script for the project's files.
    stored = None
    for _ in range(40):
        page.wait_for_timeout(500)
        src = card.locator(".beat-card-image img").first.get_attribute("src") or ""
        if not src.startswith("data:"):
            stored = src
            break
    app.shot("beat-photo")
    toasts = app.toasts()
    app.close_panels()
    assert stored, f"the picture is still held inside the script after 20s (toasts {toasts})"
    app.menu("Tools", "Asset Manager")
    manager = page.locator(".asset-manager")
    manager.wait_for()
    page.wait_for_timeout(1200)
    listing = manager.inner_text()
    app.shot("beat-photo-asset")
    manager.locator(".asset-manager-close").click()
    assert re.search(r"\.(png|jpe?g|webp)", listing, re.I), f"the beat's picture is not among the project's files: {listing[:300]!r}"
    return f"picture served from the project ({stored[:60]}…) and listed in the Asset Manager"


# ── merged after the first pass: themes (#478), shortcuts (#479), saved filters ──
THEMES = ["Catppuccin Mocha", "Catppuccin Latte", "Dracula", "Gruvbox Dark", "Gruvbox Light", "Nord", "Solarized Dark", "Solarized Light"]


def colour_themes(app: App):
    app.set_doc(sample_script())
    page = app.page
    root = lambda name: page.evaluate("n => document.documentElement.getAttribute(n)", name)
    offered = app.menu_items("View", "Theme")
    missing = [t for t in THEMES if not any(t in o for o in offered)]
    assert not missing and any("Customize Themes" in o for o in offered), f"View → Theme is missing {missing}: {offered}"
    plain = page.evaluate("() => getComputedStyle(document.querySelector('.menu-bar, [role=menubar]')).backgroundColor")
    app.menu("View", "Theme", "Nord")
    page.wait_for_timeout(300)
    try:
        assert root("data-color-theme") == "nord", f"Nord was not applied ({root('data-color-theme')})"
        themed = page.evaluate("() => getComputedStyle(document.querySelector('.menu-bar, [role=menubar]')).backgroundColor")
        assert themed != plain, f"the toolbar kept its colour under Nord ({plain})"
        app.shot("theme-nord")
        # A theme is for the screen: the PDF stays black on white.
        pdf = export_pdf(app, "under-nord")
        with fitz.open(str(pdf)) as doc:
            pix = doc[0].get_pixmap(dpi=40)
            corner = pix.pixel(3, 3)
            fills = [d for d in doc[0].get_drawings() if d.get("fill") and d["fill"] != (1.0, 1.0, 1.0)]
        assert corner[:3] == (255, 255, 255) and not fills, f"the theme leaked into the PDF: paper {corner}, {len(fills)} coloured fills"
    finally:
        app.menu("View", "Theme", "Dark", exact_last=True)
        page.wait_for_timeout(300)
    assert root("data-color-theme") is None, "picking Dark should leave the colour theme"
    return f"8 themes offered; Nord recolours the toolbar ({plain} → {themed}); PDF stays white"


def settings_themes_and_shortcuts(app: App):
    """The two Settings sections the notes name are where the notes say they are."""
    page = app.page
    app.menu("Tools", "System Settings…")
    page.locator(".settings-nav").wait_for()
    try:
        page.locator(".settings-nav-item", has_text="General").first.click()
        themes = page.locator("#themes")
        themes.scroll_into_view_if_needed()
        tiles = themes.locator(".theme-tile").count()
        assert tiles == 11, f"expected Light, Dark, Dark Pages and eight themes, found {tiles} tiles"
        for label in ("New Theme", "Import…"):
            assert themes.get_by_role("button", name=label).count(), f"no {label} button under Themes"
        assert page.get_by_label("Use the theme's colors for script pages").count(), "no option to keep the script pages white"
        app.shot("settings-themes")
        page.locator(".settings-nav-item", has_text="Writing Tools").first.click()
        shortcuts = page.locator("#shortcuts")
        shortcuts.scroll_into_view_if_needed()
        rows = shortcuts.locator(".shortcut-row").count()
        for label in ("Import…", "Export…", "Reset All Shortcuts"):
            assert shortcuts.get_by_role("button", name=label).count(), f"no {label} button under Keyboard Shortcuts"
        assert rows >= 20, f"only {rows} commands can be remapped"
        app.shot("settings-shortcuts")
    finally:
        page.locator(".settings-back-btn").click()
        page.locator(".ProseMirror").first.wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")
    return f"{tiles} theme tiles with New Theme and Import; {rows} commands with Import, Export and Reset"


def saved_scene_filters(app: App):
    app.set_doc(sample_script())
    page = app.page
    nav = page.locator(".scene-navigator, .navigator").first
    rows = lambda: [" ".join(t.split()) for t in page.locator(".scene-item .scene-heading-text, .scene-item .scene-title").all_inner_texts()]
    funnel = page.locator("button.scene-filter-btn").last
    funnel.click()
    filters = page.locator(".scene-filters")
    filters.wait_for()
    # INT. scenes only.
    picked = None
    for select in filters.locator("[role=combobox]").all():
        options = app.choose(select)
        match = next((o for o in options if o.strip().upper().startswith("INT")), None)
        if match:
            app.choose(select, label=match)
            picked = match
            break
        page.keyboard.press("Escape")
    assert picked, "no INT./EXT. filter among the scene filters"
    page.wait_for_timeout(300)
    count = lambda: page.locator(".scene-navigator .scene-number-badge").count()
    filtered = count()
    assert filtered == 2, f"the INT. filter should leave 2 of 4 scenes, it leaves {filtered}"
    page.get_by_role("button", name="Save Filter…", exact=True).click()
    name = page.get_by_label("Filter name").or_(page.locator(".saved-scene-filter-new input"))
    name.first.fill("Interiors")
    name.first.press("Enter")
    page.wait_for_timeout(300)
    saved = page.locator(".saved-scene-filter-name", has_text="Interiors")
    assert saved.count() == 1, "the saved filter is not listed"
    page.get_by_role("button", name="Clear All", exact=True).first.click()
    page.wait_for_timeout(300)
    assert count() == 4, f"Clear All should show all 4 scenes again, {count()} shown"
    funnel.click()  # the saved filter stays with the panel closed
    page.wait_for_timeout(300)
    saved.click()
    page.wait_for_timeout(300)
    app.shot("saved-filter")
    again = count()
    saved.click()  # pressing it again takes the filter off
    page.wait_for_timeout(300)
    if count() != 4:
        funnel.click()
        page.get_by_role("button", name="Clear All", exact=True).first.click()
        funnel.click()
    assert again == 2, f"the saved filter should show the 2 interior scenes, it shows {again}"
    return f"saved as a button above the scenes; applying it shows {again} of 4"


def custom_shortcuts_run(app: App):
    """#479 end to end: a remapped shortcut runs its command, the old keys stop,
    Clear turns one off, and the change survives a reload."""
    page = app.page
    mod = "Meta" if page.evaluate("navigator.platform").startswith("Mac") else "Control"

    def zoom() -> int:
        label = next((i for i in app.menu_items("View") if i.startswith("Zoom")), "")
        m = re.search(r"(\d+)%", label)
        assert m, f"no zoom level in the View menu: {label!r}"
        return int(m.group(1))

    def focus_on() -> bool:
        return bool(page.locator(".app-container.focus-mode").count())

    def to_editor():
        app.set_doc(sample_script())
        js(app, "() => document.querySelector('.ProseMirror').editor.chain().focus('end').run()")
        page.wait_for_timeout(200)

    def open_shortcuts():
        app.menu("Tools", "System Settings…")
        page.locator(".settings-nav").wait_for()
        page.locator(".settings-nav-item", has_text="Writing Tools").first.click()
        section = page.locator("#shortcuts")
        section.scroll_into_view_if_needed()
        return section

    def leave_settings():
        page.locator(".settings-back-btn").click()
        page.locator(".ProseMirror").first.wait_for()
        page.wait_for_function("!!document.querySelector('.ProseMirror').editor")

    new_keys = f"{mod}+Shift+KeyK"
    try:
        section = open_shortcuts()
        page.locator("#shortcut-zoom-in").click()
        page.keyboard.press(new_keys)
        page.wait_for_timeout(300)
        shown = page.locator("#shortcut-zoom-in").inner_text().strip()
        assert "K" in shown.upper(), f"Zoom In did not take the new keys: {shown!r}"
        row = section.locator(".shortcut-row").filter(has=page.locator("#shortcut-zoom-in"))
        assert not row.locator(".shortcut-row-clash").count(), "the new keys clash with another command"
        focus_row = section.locator(".shortcut-row").filter(has=page.locator("#shortcut-focus-mode"))
        focus_row.get_by_role("button", name="Clear", exact=True).click()
        page.wait_for_timeout(200)
        app.shot("shortcuts-remapped")
        leave_settings()

        to_editor()
        start = zoom()
        page.keyboard.press(new_keys)
        page.wait_for_timeout(400)
        after_new = zoom()
        assert after_new > start, f"{new_keys} did not zoom in ({start}% → {after_new}%)"
        page.keyboard.press(f"{mod}+Equal")
        page.wait_for_timeout(400)
        assert zoom() == after_new, "the old Zoom In keys still zoom in"
        page.keyboard.press(f"{mod}+Shift+KeyF")
        page.wait_for_timeout(500)
        assert not focus_on(), "Focus Mode still starts from its cleared shortcut"
        # The command itself still works from its menu.
        app.menu("View", "Focus Mode", "Enter Focus Mode")
        page.wait_for_timeout(400)
        assert focus_on(), "Focus Mode no longer starts from the View menu"
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
        if focus_on():
            app.menu("View", "Focus Mode", "Exit Focus Mode")

        # Kept after a reload.
        app.reload()
        to_editor()
        before = zoom()
        page.keyboard.press(new_keys)
        page.wait_for_timeout(400)
        assert zoom() > before, "after a reload the remapped Zoom In keys do nothing"
        page.keyboard.press(f"{mod}+Shift+KeyF")
        page.wait_for_timeout(400)
        assert not focus_on(), "after a reload the cleared Focus Mode shortcut works again"
        return f"⇧K zooms in ({start}% → {after_new}%), the old keys do not; cleared Focus Mode keys do nothing, its menu still works; both kept after a reload"
    finally:
        try:
            section = open_shortcuts()
            section.get_by_role("button", name="Reset All Shortcuts").click()
            page.wait_for_timeout(300)
            leave_settings()
            to_editor()
            while zoom() > 100:
                page.keyboard.press(f"{mod}+Minus")
                page.wait_for_timeout(250)
        except Exception as err:  # say so rather than leave the next check guessing
            print(f"  (could not reset the shortcuts and zoom: {err})")


CHECKS = [
    ("Help → About shows the 2.20 notes", whats_new_in_about),
    ("Teleprompter", teleprompter),
    ("Run Lines", run_lines),
    ("draft target with a deadline", draft_target),
    ("import: Fountain (existing)", fountain_import),
    ("import: Scrivener project", scrivener_import),
    ("import: notes from a marked-up PDF", notes_from_marked_up_pdf),
    ("keyboard moves in Outline and Index Cards", keyboard_moves),
    ("Beat Board beats move by keyboard", beat_board_keyboard_move),
    ("accessibility settings", accessibility_settings),
    ("cursor announcements for screen readers", cursor_announcements),
    ("sign-in names a mistyped email address", sign_in_email_message),
    ("page gaps after the Beat Board (#449)", page_gaps_after_full_screen_view),
    ("Help menu website links", help_links),
    ("colour themes (#478)", colour_themes),
    ("Settings: Themes and Keyboard Shortcuts (#479)", settings_themes_and_shortcuts),
    ("saved scene filters", saved_scene_filters),
    ("your own shortcuts run, Clear turns one off, kept after a reload (#479)", custom_shortcuts_run),
    ("Research beside the script", research_pane),
    ("Beat Board photos as project files (#406)", beat_board_photos),
]
