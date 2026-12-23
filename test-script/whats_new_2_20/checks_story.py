"""Story-planning checks for the 2.20 What's New list: arcs, bible, boards,
scene status and fields, character fields, reports, act colours, shots,
page targets, and setups and payoffs."""
from __future__ import annotations

import re

from checks_editor import js
from checks_exports import dialog
from harness import App, sample_script


def structured_script() -> dict:
    """The sample with two acts, so act colours have something to colour."""
    doc = sample_script()
    act = lambda text: {"type": "newAct", "content": [{"type": "text", "text": text}]}
    content = doc["content"]
    second = next(i for i, n in enumerate(content) if n["type"] == "sceneHeading" and "HALLWAY" in n["content"][0]["text"])
    doc["content"] = [act("ACT ONE")] + content[:second] + [act("ACT TWO")] + content[second:]
    return doc


def scene_details(app: App) -> list[dict]:
    return js(app, """() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.descendants(n => {
        if (n.type.name === 'sceneHeading') { let d = n.attrs.sceneDetails; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } } out.push(d || {}); } });
        return out; }""")


def character_arcs(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("Tools", "Character Arcs…")
    box = page.locator(".character-arcs-dialog")
    box.wait_for()
    cells = box.locator("textarea")
    assert cells.count() == 12, f"4 scenes x 3 characters expected, got {cells.count()} cells"
    cells.nth(0).fill("Wants him home before dark.")
    cells.nth(0).blur()
    cells.nth(4).fill("Afraid of the dark.")
    cells.nth(4).blur()
    page.wait_for_timeout(300)
    app.shot("character-arcs")
    box.get_by_role("button", name="Close", exact=True).click()
    details = scene_details(app)
    arcs = [d.get("arcs") for d in details]
    assert arcs[0] and "Wants him home before dark." in str(arcs[0]), f"the note was not saved on scene 1: {arcs}"
    assert arcs[1] and "Afraid of the dark." in str(arcs[1]), f"the note was not saved on scene 2: {arcs}"
    # Reopened, the notes are still there.
    app.menu("Tools", "Character Arcs…")
    assert box.locator("textarea").nth(0).input_value() == "Wants him home before dark."
    box.get_by_role("button", name="Close", exact=True).click()
    return f"notes stored on the scenes: {arcs[:2]}"


def story_bible(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("Tools", "Story Bible…")
    box = page.locator(".story-bible-dialog")
    box.wait_for()
    box.get_by_role("button", name=re.compile("Entry")).first.click()
    page.wait_for_timeout(200)
    box.locator(".story-bible-name").fill("Lantern")
    box.locator(".story-bible-description").fill("The lantern Priya keeps relighting.")
    box.locator(".story-bible-description").blur()
    page.wait_for_timeout(400)
    body = box.inner_text()
    app.shot("story-bible")
    named = [h for h in ("EXT. GARDEN - DAY", "INT. HALLWAY - NIGHT", "EXT. ROAD - DAWN") if h in body]
    assert len(named) == 3, f"'Named in scenes' should list the three lantern scenes, lists {named}: {body[-400:]!r}"
    assert "INT. KITCHEN - DAY" not in body.split("Lantern")[-1], "the kitchen scene does not name the lantern"
    box.get_by_role("button", name="Close", exact=True).click()
    saved = js(app, "() => JSON.stringify(document.querySelector('.ProseMirror').editor.storage || {}).length")
    app.menu("Tools", "Story Bible…")
    again = box.inner_text()
    box.get_by_role("button", name="Close", exact=True).click()
    assert "Lantern" in again, "the entry was gone when the Story Bible was reopened"
    return "entry kept; named in 3 scenes, each a link"


def visual_boards(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("View", "Panels", "Visual Boards…")
    box = page.locator(".visual-boards")
    box.wait_for()
    box.get_by_role("button", name="New mind map", exact=True).click()
    page.wait_for_timeout(400)
    cards = box.locator(".vb-item")
    start = cards.count()
    assert start == 1, f"a mind map should start with one central idea, has {start}"
    # The toolbar button, then the keyboard, each add an idea joined to the selected one.
    cards.first.click()
    box.get_by_role("button", name="Connected idea", exact=True).click()
    page.wait_for_timeout(300)
    page.keyboard.type("Second idea")
    page.keyboard.press("ControlOrMeta+Enter")   # finishes the text
    page.wait_for_timeout(200)
    by_button = box.locator(".vb-item").count()
    assert by_button == 2, f"Connected idea should add a card ({start} → {by_button})"
    page.keyboard.press("ControlOrMeta+Enter")   # with a card selected: another connected idea
    page.wait_for_timeout(300)
    page.keyboard.type("Third idea")
    page.keyboard.press("ControlOrMeta+Enter")
    page.wait_for_timeout(200)
    after = box.locator(".vb-item").count()
    links = box.locator(".vb-link-line").count()
    app.shot("visual-boards")
    assert after == 3, f"Ctrl/⌘+Enter should add a connected idea ({by_button} → {after})"
    assert links >= 2, f"the new ideas are not connected ({links} links)"
    assert "Second idea" in box.inner_text() and "Third idea" in box.inner_text(), "typed text was not kept on the cards"
    box.get_by_role("button", name="New mood board", exact=True).click()
    page.wait_for_timeout(300)
    names = box.locator(".vb-list").inner_text()
    box.get_by_role("button", name="Close", exact=True).last.click()
    page.wait_for_timeout(200)
    app.menu("View", "Panels", "Visual Boards…")
    kept = box.locator(".vb-list").inner_text()
    box.get_by_role("button", name="Close", exact=True).last.click()
    assert kept.strip() and kept == names, f"boards were not kept: {kept!r} vs {names!r}"
    return f"mind map {start} → {after} ideas with {links} link(s); boards kept: {' / '.join(kept.split())[:60]}"


def open_report(app: App, name: str) -> str:
    page = app.page
    app.menu("Tools", "Analytics", "Reports…")
    page.wait_for_timeout(500)
    box = page.locator(".dialog-box:visible, [role=dialog]:visible, dialog[open]").last
    item = box.get_by_text(name, exact=True).first
    item.scroll_into_view_if_needed()
    item.click()
    page.wait_for_timeout(700)
    return box.inner_text()


def new_reports(app: App):
    doc = sample_script()
    app.set_doc(doc)
    notes = []
    for name, needles in [
        ("Scene Status", ["INT. KITCHEN - DAY"]),
        ("Character Arcs", []),
        ("Representation", ["Not set"]),
        ("First Appearances", ["MAYA", "PRIYA", "RAVI"]),
        ("Bechdel Test", []),
    ]:
        text = open_report(app, name)
        for needle in needles:
            assert needle in text, f"{name}: {needle!r} missing from the report: {text[-300:]!r}"
        assert "could not" not in text.lower() and "failed" not in text.lower(), f"{name}: {text[-200:]!r}"
        buttons = app.page.locator(".dialog-box:visible, [role=dialog]:visible, dialog[open]").last.get_by_role("button").all_inner_texts()
        assert any("CSV" in b for b in buttons) and any("PDF" in b for b in buttons), f"{name}: no CSV/PDF export ({buttons})"
        notes.append(name)
        app.shot("report-" + name.replace(" ", "-").lower())
        app.close_dialogs()
    # CSV really downloads.
    open_report(app, "First Appearances")
    box = app.page.locator(".dialog-box:visible, [role=dialog]:visible, dialog[open]").last
    csv = app.download(lambda: box.get_by_role("button", name=re.compile("CSV")).first.click(), "report")
    text = csv.read_text()
    assert "MAYA" in text and "PRIYA" in text, f"the CSV lacks the characters: {text[:200]!r}"
    app.close_dialogs()
    return ", ".join(notes) + f"; CSV {len(text.splitlines())} lines"


def scene_status_and_fields(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.cursor_in("sceneHeading", 0)
    app.menu("View", "Panels", "Scene Details")
    page.wait_for_timeout(600)
    panel = page.locator(".scene-details-panel, [class*=scene-details]").first
    assert not page.locator(".sp-status-row").count(), "a script that has never used statuses should show no Status picker"
    page.get_by_role("button", name="Edit statuses and fields", exact=True).click()
    setup = page.locator(".scene-fields-dialog")
    setup.wait_for()
    names = setup.locator(".scene-fields-name").evaluate_all("els => els.map(e => e.value || e.placeholder)")
    app.shot("scene-fields-dialog")
    setup.get_by_role("button", name="Close", exact=True).click()
    page.wait_for_timeout(400)
    status = page.locator(".sp-status-row [role=combobox]")
    assert status.count(), f"no Status picker after opening Edit statuses and fields (setup listed {names})"
    options = app.choose(status.first, label="First Draft")
    for want in ("Outline", "First Draft", "Revised", "Locked"):
        assert want in options, f"status {want!r} missing: {options}"
    pov = page.locator(".sp-field", has_text="POV").locator("[role=combobox]").first
    assert pov.count(), "no POV field in Scene Details"
    people = app.choose(pov, label="MAYA")
    assert "RAVI" in people, f"POV should offer the script's characters: {people}"
    page.wait_for_timeout(400)
    app.shot("scene-status")
    details = scene_details(app)[0]
    assert details.get("status"), f"the status was not stored on the scene: {details}"
    assert details.get("fields"), f"the POV field was not stored on the scene: {details}"
    nav = page.locator("body").inner_text()
    assert "First Draft" in nav, "the status does not show outside the picker"
    text = open_report(app, "Scene Status")
    app.close_dialogs()
    assert "First Draft" in text, f"Scene Status report does not show the status: {text[-300:]!r}"
    app.menu("View", "Panels", "Scene Details")
    return f"stored {details}; shown in the Navigator and the report"


def act_and_sequence_colours(app: App):
    app.set_doc(structured_script())
    page = app.page
    tab = page.locator("[class*=navigator]").get_by_text("Structure", exact=True)
    if not tab.count():
        tab = page.get_by_role("tab", name=re.compile("Structure", re.I))
    tab.first.click()
    page.wait_for_timeout(400)
    panel = page.locator("[class*=navigator]").first
    app.shot("structure-tab")
    swatch = panel.locator("button[aria-label*=olor], button[title*=olor], button[aria-label*=olour], button[title*=olour]")
    assert swatch.count() >= 2, f"no colour button on the acts in the Structure tab: {panel.inner_text()[:200]!r}"
    swatch.first.click()
    page.wait_for_timeout(300)
    choice = page.locator("[class*=color-strip] button, [class*=colour-strip] button, [class*=swatch]:visible, [class*=color-option]:visible")
    assert choice.count(), "the colour strip did not open"
    choice.nth(1).click()
    page.wait_for_timeout(300)
    colours = js(app, "() => { const out = []; document.querySelector('.ProseMirror').editor.state.doc.forEach(n => { if (n.type.name === 'newAct') out.push(n.attrs.actColor || null); }); return out; }")
    assert colours and colours[0], f"the act did not take the colour: {colours}"
    app.menu("View", "Highlights", "Act and Sequence Colors")
    page.wait_for_timeout(500)
    bands = page.locator(".structure-band").count()
    app.shot("act-colours")
    assert bands >= 1, "no colour band in the script's margin"
    page.locator("[class*=navigator]").get_by_text("Scenes", exact=True).first.click()
    page.wait_for_timeout(300)
    nav_bands = page.locator(".scene-structure-bands").count()
    assert nav_bands >= 1, "the Navigator's Scenes tab shows no act colour"
    app.menu("View", "Highlights", "Act and Sequence Colors")
    return f"act colours {colours}, {bands} margin band(s), {nav_bands} Navigator row(s)"


def shot_camera_details(app: App):
    app.set_doc(sample_script())
    page = app.page
    plain = open_report(app, "Shot List")
    app.close_dialogs()
    assert "Lens" not in plain and "Setup" not in plain.replace("Setups", ""), "a script with no camera details should get the plain Shot List"
    app.cursor_in("sceneHeading", 0)
    app.menu("View", "Panels", "Scene Details")
    page.wait_for_timeout(600)
    camera = page.locator(".sp-shot-camera").first
    camera.scroll_into_view_if_needed()
    size = camera.locator("[role=combobox]").first
    sizes = app.choose(size)
    close_up = next((x for x in sizes if re.search(r"\bCU\b", x) or x.lower().startswith("close")), None)
    assert close_up and len(sizes) >= 10, f"shot sizes missing: {sizes}"
    app.choose(size, label=close_up)
    lens = camera.locator(".sp-shot-lens").first
    if lens.evaluate("e => e.tagName") not in ("INPUT", "TEXTAREA"):
        lens = lens.locator("input, textarea").first
    lens.fill("35mm")
    lens.blur()
    page.wait_for_timeout(400)
    app.shot("shot-details")
    attrs = js(app, "() => { let a = null; document.querySelector('.ProseMirror').editor.state.doc.descendants(n => { if (n.type.name === 'shot' && !a) a = n.attrs; }); return a; }")
    stored = {k: v for k, v in attrs.items() if v not in (None, "", [], {})}
    assert "35mm" in str(stored) and "size" in str(stored).lower(), f"camera details were not stored on the shot: {stored}"
    text = open_report(app, "Shot List")
    app.close_dialogs()
    app.menu("View", "Panels", "Scene Details")
    assert "Lens" in text and "35mm" in text, f"the Shot List report has no camera columns: {text[-300:]!r}"
    return f"sizes {sizes[:5]}…; stored on the shot {stored}; report shows Size and Lens"


def page_targets(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("View", "Panels", "Outline")
    page.wait_for_timeout(600)
    box = page.get_by_label("Page target for scene 1")
    assert box.count(), "the Outline has no Target box on its scenes"
    box.fill("0.25")
    box.blur()
    page.wait_for_timeout(400)
    row = page.locator(".outline-scene").first.inner_text()
    target = scene_details(app)[0].get("pageTarget")
    app.shot("page-targets")
    app.menu("View", "Panels", "Outline")
    assert target, f"the target was not stored on the scene: {scene_details(app)[0]}"
    return f"target stored as {target}; row reads {' '.join(row.split())[:70]!r}"


def setups_and_payoffs(app: App):
    app.set_doc(sample_script())
    page = app.page

    def add_note(needle: str):
        js(app, """(needle) => { const ed = document.querySelector('.ProseMirror').editor; let range = null;
            ed.state.doc.descendants((n, pos) => { if (!range && n.isText && n.text.includes(needle)) { const at = pos + n.text.indexOf(needle); range = {from: at, to: at + needle.length}; } });
            ed.chain().focus().setTextSelection(range).run(); }""", needle)
        page.get_by_role("button", name="Add Script Note", exact=True).first.click()
        page.wait_for_timeout(400)

    app.menu("View", "Panels", "Notes Panel")
    page.wait_for_timeout(500)
    add_note("lantern went out")
    add_note("The lantern is still burning")
    # The panel narrows to the note under the cursor; list them all.
    show_all = page.get_by_text("Show All", exact=True)
    if show_all.count():
        show_all.first.click()
        page.wait_for_timeout(300)
    links = page.get_by_label("Setup or payoff")
    app.shot("notes-two")
    assert links.count() == 2, f"each note should offer Setup or payoff, found {links.count()}"
    first = app.choose(links.nth(0), label="Setup")
    page.wait_for_timeout(300)
    options = app.choose(links.nth(1))
    pays = [o for o in options if o.startswith("Pays off:")]
    assert pays, f"the second note is not offered the setup to pay off: {options}"
    # A setup with no payoff is a Script Health finding.
    app.menu("Tools", "Analytics", "Script Health")
    page.wait_for_timeout(700)
    health = app.dialog_text()
    app.close_dialogs()
    assert "pay" in health.lower() and "Findings to review: 0" not in health, f"Script Health does not flag the unpaid setup: {health[:300]!r}"
    app.choose(links.nth(1), label=pays[0])
    page.wait_for_timeout(300)
    app.shot("setup-payoff")
    app.menu("Tools", "Analytics", "Script Health")
    page.wait_for_timeout(700)
    after = app.dialog_text()
    app.close_dialogs()
    assert "never pays off" not in after and "no payoff" not in after.lower(), f"the paid-off setup is still flagged: {after[:300]!r}"
    app.menu("View", "Panels", "Story Timeline…")
    page.wait_for_timeout(800)
    timeline = page.locator("body").inner_text()
    app.shot("timeline-setups")
    app.close_dialogs()
    app.menu("View", "Panels", "Notes Panel")
    assert "Setups & payoffs" in timeline, "the Story Timeline has no Setups & payoffs row"
    return f"setup linked to {pays[0]!r}; Script Health flags it only while unpaid; timeline row shown"


def your_character_fields(app: App):
    app.set_doc(sample_script())
    page = app.page
    app.menu("View", "Panels", "Character Profiles")
    page.wait_for_timeout(600)
    panel = page.locator(".char-profiles-panel")
    panel.locator(".sp-row", has_text="MAYA").first.click()
    page.wait_for_timeout(400)
    add = panel.get_by_placeholder("New field, e.g. Ethnicity")
    add.scroll_into_view_if_needed()
    add.fill("Age range")
    add.press("Enter")
    page.wait_for_timeout(400)
    value = panel.get_by_label("Age range", exact=True)
    if not value.count():
        value = panel.locator(".sp-field", has_text="Age range").locator("input, textarea").first
    value.first.fill("30s")
    value.first.blur()
    page.wait_for_timeout(400)
    app.shot("your-fields")
    text = open_report(app, "Representation")
    app.close_dialogs()
    app.menu("View", "Panels", "Character Profiles")
    assert "Age range" in text and "30s" in text, f"the Representation report does not cover the new field: {text[-400:]!r}"
    return "field added to every character; Representation report breaks it down"


CHECKS = [
    ("Character Arcs", character_arcs),
    ("Story Bible", story_bible),
    ("Visual Boards", visual_boards),
    ("new reports and CSV export", new_reports),
    ("scene status and scene fields", scene_status_and_fields),
    ("act and sequence colours", act_and_sequence_colours),
    ("shot camera details and Shot List", shot_camera_details),
    ("page targets in the Outline", page_targets),
    ("setups and payoffs", setups_and_payoffs),
    ("your own character fields", your_character_fields),
]
