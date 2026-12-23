"""Open Format → Formatting Template → Duplicate at a given width (phone or desktop) and report whether
the element list (Character, Dialogue, …) and its settings can be reached.

    OPENDRAFT_DIST=<built app> venv/bin/python explore_template.py [width ...]

Used to compare 2.19 and 2.20 builds: point OPENDRAFT_DIST at each in turn.
"""
import json
import os
import sys

from harness import launch, sample_script

PROBE = """() => {
  const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  const q = s => document.querySelector(s);
  const ed = q('.template-editor-overlay');
  const list = q('.template-editor-elements-list');
  const item = list && [...list.querySelectorAll('*')].find(e => e.children.length === 0 && /^Character$/.test((e.textContent || '').trim()));
  let reach = null;
  if (item) {
    item.scrollIntoView({block: 'center', inline: 'center'});
    const b = item.getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    reach = {onScreen: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth,
             hit: !!top && (top === item || item.contains(top) || top.contains(item)),
             topIs: top ? (top.className || top.tagName).toString().slice(0, 50) : null};
  }
  const body = q('.template-editor-body');
  const dlg = q('.template-editor-dialog');
  const detailBox = q('.template-editor-detail');
  const edge = Math.min(dlg ? dlg.getBoundingClientRect().right : innerWidth, detailBox ? detailBox.getBoundingClientRect().right : innerWidth);
  // Scroll the detail into view, then list anything that reaches past the dialog's right edge.
  const detailEl = q('.template-editor-detail');
  if (detailEl) detailEl.scrollIntoView({block: 'start'});
  const past = dlg ? [...dlg.querySelectorAll('input, select, button, textarea, label')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > edge + 1)
    .slice(0, 6).map(e => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 24) + '@' + Math.round(e.getBoundingClientRect().right)) : [];
  const overflowX = dlg ? dlg.scrollWidth - dlg.clientWidth : null;
  return {vw: innerWidth, vh: innerHeight, dialog: r(q('.template-editor-dialog')), body: r(body),
          bodyStyle: body && [getComputedStyle(body).flexDirection, getComputedStyle(body).overflow, body.scrollHeight],
          elements: r(q('.template-editor-elements')), detail: r(q('.template-editor-detail')),
          item: r(item), reach, overflowX, pastRightEdge: past};
}"""


def main(widths):
    for width in widths:
        phone = width < 700
        p, browser, app = launch(viewport={"width": width, "height": (874 if width >= 400 else 667) if phone else 820},
                                 label=f"template-{width}", has_touch=phone, is_mobile=phone, device_scale_factor=2 if phone else 1)
        try:
            app.open()
            app.set_doc(sample_script())
            app.menu("Format", "Formatting Template")
            box = app.page.locator(".template-select-dialog")
            box.wait_for()
            box.get_by_role("button", name="Duplicate", exact=True).first.click()
            app.page.locator(".template-editor-overlay").wait_for()
            app.page.wait_for_timeout(500)
            # Character's indent row is the widest: Space before, Left, Right, First-line.
            app.page.locator(".template-editor-elements-list").get_by_text("Character", exact=True).first.click()
            app.page.wait_for_timeout(300)
            print(width, json.dumps(app.page.evaluate(PROBE)))
            app.shot(f"template-editor-{width}-{os.path.basename(os.environ.get('OPENDRAFT_DIST', 'dist').rstrip('/'))}")
        except Exception as error:  # report and go on to the next width
            print(width, "error:", repr(error)[:300])
        finally:
            browser.close()
            p.stop()


if __name__ == "__main__":
    main([int(w) for w in sys.argv[1:]] or [375, 402])
