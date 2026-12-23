"""Export and import checks for the 2.20 What's New list, plus the exports
that were already there (they must still work)."""
from __future__ import annotations

import re
import zipfile

import fitz  # PyMuPDF

from harness import App, sample_script


def pdf_text(path) -> list[str]:
    try:
        with fitz.open(str(path)) as pdf:
            return [page.get_text() for page in pdf]
    except Exception as err:
        raise AssertionError(f"{path.name} is not a readable PDF: {err}")


def dialog(app: App):
    return app.page.locator(".dialog-box:visible, [role=dialog]:visible").last


def tick(app: App, label: str, on: bool = True):
    box = dialog(app).locator("label", has_text=label).locator("input[type=checkbox]").first
    if box.is_checked() != on:
        box.click()
    assert box.is_checked() == on, f"checkbox {label!r} did not change"


def export_pdf(app: App, name: str, before_export=None):
    app.menu("File", "Export", "PDF…", exact_last=True)
    dialog(app).get_by_role("button", name="Export PDF", exact=True).wait_for()
    if before_export:
        before_export()
    return app.download(lambda: dialog(app).get_by_role("button", name="Export PDF", exact=True).click(), name)


# ── exports that were already in 2.19 ──
def existing_exports(app: App):
    app.set_doc(sample_script())
    notes = []
    for label, ext, needle in [
        ("Final Draft (.fdx)", ".fdx", b"INT. KITCHEN - DAY"),
        ("Fountain (.fountain)", ".fountain", b"INT. KITCHEN - DAY"),
        ("Plain Text (.txt)", ".txt", b"He always does."),
        ("Web Page (.html)", ".html", b"He always does."),
        ("OpenDraft (.odraft)", ".odraft", None),
        ("Microsoft Word (.docx)", ".docx", None),
        ("Fade In (.fadein)", ".fadein", None),
    ]:
        path = app.download(lambda: app.menu("File", "Export", label, exact_last=True), "existing")
        data = path.read_bytes()
        # The Android save picker renames a repeat save "name.txt (1)" for some types.
        assert re.sub(r" \(\d+\)$", "", path.name).endswith(ext), f"{label}: got {path.name}"
        assert len(data) > 200, f"{label}: only {len(data)} bytes"
        if needle:
            assert needle in data, f"{label}: text missing from the file"
        if ext in (".docx", ".fadein"):
            with zipfile.ZipFile(path) as z:
                assert z.testzip() is None, f"{label}: damaged zip"
                joined = b"".join(z.read(n) for n in z.namelist() if n.endswith(".xml"))
            assert b"KITCHEN" in joined, f"{label}: text missing inside the package"
        notes.append(f"{ext} {len(data)}b")
        app.close_dialogs()
    return ", ".join(notes)


def plain_pdf(app: App):
    app.set_doc(sample_script())
    path = export_pdf(app, "plain")
    pages = pdf_text(path)
    text = "\n".join(pages)
    for needle in ("INT. KITCHEN - DAY", "MAYA", "(not looking up)", "He always does.", "CUT TO:"):
        assert needle in text, f"{needle!r} missing from the PDF"
    return f"{len(pages)} page(s), {path.stat().st_size} bytes"


# ── new in 2.20 ──
def odt_export(app: App):
    app.set_doc(sample_script())
    path = app.download(lambda: app.menu("File", "Export", "OpenDocument Text (.odt)"), "odt")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        assert z.testzip() is None, "damaged .odt"
        assert names[0] == "mimetype", f"mimetype must be the first entry, got {names[0]}"
        assert z.read("mimetype") == b"application/vnd.oasis.opendocument.text"
        content = z.read("content.xml").decode()
        styles = z.read("styles.xml").decode()
    for needle in ("INT. KITCHEN - DAY", "He always does.", "(not looking up)"):
        assert needle in content, f"{needle!r} missing from content.xml"
    style_names = set(re.findall(r'style:(?:display-)?name="([^"]+)"', styles + content))
    for want in ("Scene Heading", "Action", "Character", "Dialogue"):
        assert any(want.replace(" ", "") in s.replace(" ", "").replace("_20_", "") for s in style_names), f"no paragraph style for {want}: {sorted(style_names)[:20]}"
    return f"{len(names)} entries, named styles present"


def subtitles(app: App):
    app.set_doc(sample_script())
    srt = app.download(lambda: app.menu("File", "Export", "Subtitles (.srt)"), "subs").read_text()
    cues = re.findall(r"(\d\d:\d\d:\d\d,\d\d\d) --> (\d\d:\d\d:\d\d,\d\d\d)", srt)
    assert len(cues) >= 7, f"expected a caption per speech, got {len(cues)}"
    assert "You said he would be here by noon." in srt
    assert "stirs a pot" not in srt, "action must not be captioned"
    starts = [c[0] for c in cues]
    assert starts == sorted(starts), "captions out of order"
    vtt = app.download(lambda: app.menu("File", "Export", "Subtitles (.vtt)"), "subs").read_text()
    assert vtt.startswith("WEBVTT"), "not a WebVTT file"
    assert "<v MAYA>" in vtt and "<v RAVI>" in vtt, "speakers are not named in the WebVTT"
    return f"{len(cues)} captions, speakers named in .vtt"


def pitch_document(app: App):
    app.set_doc(sample_script())
    app.menu("File", "Export", "Pitch Document…")
    box = dialog(app)
    box.get_by_role("button", name="Save PDF…").wait_for()
    fields = box.locator("input[type=text]:visible, textarea:visible")
    # Title, written by, genre, logline in that order.
    values = ["The Lantern", "A. Writer", "Drama", "A family waits for a man who promised to come home."]
    for i, value in enumerate(values):
        if i < fields.count():
            fields.nth(i).fill(value)
    path = app.download(lambda: box.get_by_role("button", name="Save PDF…").click(), "pitch")
    with fitz.open(str(path)) as pdf:
        first = pdf[0]
        landscape = first.rect.width > first.rect.height
        text = "\n".join(p.get_text() for p in pdf)
        count = len(pdf)
    assert landscape, "pitch pages should be landscape"
    assert "The Lantern" in text or "THE LANTERN" in text, "title missing from the pitch document"
    assert "MAYA" in text, "characters page missing"
    return f"{count} landscape page(s)"


def first_pages_pdf(app: App):
    app.set_doc(sample_script(long_speech=True))
    full = pdf_text(export_pdf(app, "full"))
    assert len(full) >= 3, f"the long sample should be 3+ pages, is {len(full)}"

    def only_one():
        tick(app, "Only the first pages")
        num = dialog(app).locator("label", has_text="Only the first pages").locator("xpath=..").locator("input[type=number], input[inputmode=numeric]").first
        if not num.count():
            num = dialog(app).locator("input[type=number]:visible, input[inputmode=numeric]:visible").last
        num.fill("1")

    path = export_pdf(app, "first-pages", only_one)
    pages = pdf_text(path)
    assert len(pages) == 1, f"asked for the first page, got {len(pages)}"
    assert "First 1 Page" in path.name or "First" in path.name, f"file name does not say it is an excerpt: {path.name}"
    return f"full {len(full)} pages → excerpt {len(pages)} page, named {path.name.split('first-pages-')[-1]}"


def highlight_lines_pdf(app: App):
    app.set_doc(sample_script())

    def fills(path):
        with fitz.open(str(path)) as pdf:
            return sum(1 for page in pdf for d in page.get_drawings() if d.get("fill") and d["fill"] != (1, 1, 1) and d["fill"] != (0, 0, 0))

    plain = fills(export_pdf(app, "no-highlight"))

    def pick():
        section = dialog(app).locator("text=Highlight lines of").locator("xpath=ancestor::*[self::div or self::fieldset][1]")
        box = section.locator("label", has_text="MAYA").locator("input[type=checkbox]").first
        box.click()
        assert box.is_checked()

    marked = fills(export_pdf(app, "highlight-maya", pick))
    assert marked > plain, f"no highlight drawn for MAYA (coloured fills {plain} → {marked})"
    return f"coloured fills {plain} → {marked}"


def long_speech_pdf(app: App):
    """#483: a speech longer than a page that starts near the foot of a page."""
    app.set_doc(sample_script(long_speech=True))
    pages = pdf_text(export_pdf(app, "long-speech"))
    text = "\n".join(pages)
    missing = [i for i in range(1, 15) if f"Paragraph {i}." not in text]
    assert not missing, f"paragraphs lost from the PDF: {missing}"
    assert "(MORE)" in text, "no (MORE) where the speech turns the page"
    assert re.search(r"MAYA \(CONT.D\)", text), "no CONT'D on the next page"
    assert "AFTER THE SPEECH marker action." in text, "the action after the speech is missing"
    # Screen and PDF agree on the page count.
    screen_pages = app.page.evaluate("""() => {
        const m = document.body.innerText.match(/Page\\s+\\d+\\s+of\\s+(\\d+)/i);
        return m ? Number(m[1]) : null;
    }""")
    note = f"{len(pages)} PDF pages, all 14 paragraphs, (MORE) and CONT'D present"
    if screen_pages:
        assert screen_pages == len(pages), f"screen says {screen_pages} pages, the PDF has {len(pages)}"
        note += f", screen also {screen_pages}"
    return note


def act_colours_pdf_option(app: App):
    app.set_doc(sample_script())
    app.menu("File", "Export", "PDF…", exact_last=True)
    box = dialog(app).locator("label", has_text="Act and sequence colors").locator("input[type=checkbox]")
    assert box.count() == 1, "no Act and sequence colors option in the PDF dialog"
    return "option present"


CHECKS = [
    ("existing exports (fdx, fountain, txt, html, odraft, docx, fadein)", existing_exports),
    ("PDF export", plain_pdf),
    ("OpenDocument Text export", odt_export),
    ("Subtitles .srt and .vtt", subtitles),
    ("Pitch document", pitch_document),
    ("PDF: only the first pages", first_pages_pdf),
    ("PDF: highlight a character's lines", highlight_lines_pdf),
    ("PDF: long speech across pages (#483)", long_speech_pdf),
    ("PDF: act and sequence colours option", act_colours_pdf_option),
]
