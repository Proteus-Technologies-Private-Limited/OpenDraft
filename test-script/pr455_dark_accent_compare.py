"""PR #455 dark-theme accent fills: main vs the PR, side by side.

Loads two built frontends (main and the PR) in the dark theme, opens the same
panels, and captures the same controls in each, then composes them into one
image with their measured colours and contrast ratios:

  * Format › Genre & Pacing chips, chosen (a fill the PR changed)
  * Beat Board  › Auto Arrange, active     (a fill the PR left as it was)

  venv/bin/python test-script/pr455_dark_accent_compare.py <main-dist> <pr-dist> [label] [out-name]

Serves each dist through Playwright's request routing (no server). Uses the
installed Google Chrome. Output: test-script/output/pr455/dark-accent-compare.png
"""
import base64
import mimetypes
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "test-script" / "output" / "pr455"
ORIGIN = "http://opendraft.test"


def router(dist: Path):
    def serve(route):
        path = route.request.url[len(ORIGIN):].split("?")[0].split("#")[0].lstrip("/")
        file = dist / path
        if not path or not file.is_file():
            file = dist / "index.html"
        try:
            body = file.read_bytes()
        except OSError as err:
            route.fulfill(status=500, body=f"could not read {file}: {err}")
            return
        route.fulfill(status=200, body=body,
                      headers={"content-type": mimetypes.guess_type(file.name)[0] or "application/octet-stream"})
    return serve


def api(route):
    url = route.request.url
    if url.endswith("/api/demo-info"):
        route.fulfill(json={"demo": False, "message": None})
    elif url.endswith("/api/auth/config"):
        route.fulfill(json={"googleEnabled": False, "emailVerificationRequired": False, "smtpConfigured": False})
    elif "/api/formatting-templates" in url:
        route.fulfill(json=[])
    else:
        route.fulfill(status=404, json={"detail": "not served in this test"})


CONTRAST_JS = """(el) => {
  const parse = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const cs = getComputedStyle(el);
  const bg = parse(cs.backgroundColor), fg = parse(cs.color);
  const [a, b] = [lum(bg), lum(fg)];
  const hex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  const edge = (cs.boxShadow.match(/rgba?\([^)]*\)/) || [null])[0];
  return { bg: hex(bg), fg: hex(fg), ratio: ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2),
           edge: edge && !/, 0\)$/.test(edge) ? hex(parse(edge)) : null };
}"""


def open_panel(page, name):
    page.locator("[role=menubar]").get_by_role("menuitem", name="View", exact=True).focus()
    page.keyboard.press("ArrowDown")
    page.locator("[role=menu]:visible [role=menuitem]").filter(has_text="Panels").first.click()
    page.locator("[role=menuitemcheckbox]:visible").filter(has_text=name).first.click()


def capture(p, dist: Path, label: str):
    browser = p.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=2)
    page.route(f"{ORIGIN}/**", router(dist))
    page.route("**/api/**", api)
    page.add_init_script("""
        localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));
        localStorage.setItem('opendraft:hiddenModeIntroShown','1');
    """)
    page.goto(f"{ORIGIN}/")
    page.locator(".editor-main").wait_for(timeout=60000)
    blank = page.get_by_role("button", name="Blank Document", exact=False)
    if blank.count():
        blank.click()
    page.locator(".ProseMirror").wait_for()
    page.evaluate("""() => {
        const ed = document.querySelector('.ProseMirror').editor;
        const scene = (h, a) => [{type:'sceneHeading',content:[{type:'text',text:h}]}, {type:'action',content:[{type:'text',text:a}]}];
        ed.commands.setContent({type:'doc',content:[...scene('INT. DOCK OFFICE - DAY','Sarah waits by the window.'),
            ...scene('EXT. DOCKS - NIGHT','Sarah and Tom run along the water.'), ...scene('INT. BOAT - NIGHT','The engine coughs.')]});
    }""")
    theme = page.evaluate("document.documentElement.dataset.theme || 'dark (default)'")
    shots = {}

    # Format › Genre & Pacing…: pick two genres so their chips show selected.
    page.locator("[role=menubar]").get_by_role("menuitem", name="Format", exact=True).focus()
    page.keyboard.press("ArrowDown")
    page.locator("[role=menu]:visible [role^=menuitem]").filter(has_text="Genre & Pacing").first.click()
    chips = page.locator(".script-profile-chip")
    chips.first.wait_for()
    chips.nth(0).click()
    chips.nth(2).click()
    page.mouse.move(2, 850)
    page.wait_for_timeout(300)
    chip = page.locator(".script-profile-chip.selected").first
    group = page.locator(".script-profile-chips").first
    shots["cards"] = (base64.b64encode(group.screenshot()).decode(), chip.evaluate(CONTRAST_JS))
    page.screenshot(path=str(OUT / f"dark-{label}-genre-chips.png"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)

    open_panel(page, "Beat Board")
    auto = page.locator(".beat-mode-btn.active").first
    auto.wait_for()
    page.mouse.move(2, 850)
    page.wait_for_timeout(300)
    shots["beats"] = (base64.b64encode(auto.locator("xpath=..").screenshot()).decode(), auto.evaluate(CONTRAST_JS))
    page.screenshot(path=str(OUT / f"dark-{label}-beat-board.png"))
    browser.close()
    return theme, shots


def verdict(ratio):
    r = float(ratio)
    return ("passes", "#2e7d32") if r >= 4.5 else ("fails", "#c62828")


def main():
    if len(sys.argv) not in (3, 4, 5):
        sys.exit(__doc__)
    main_dist, pr_dist = Path(sys.argv[1]), Path(sys.argv[2])
    label = sys.argv[3] if len(sys.argv) > 3 else "PR #455"
    out_name = sys.argv[4] if len(sys.argv) > 4 else "dark-accent-compare.png"
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        theme_a, a = capture(p, main_dist, "main")
        theme_b, b = capture(p, pr_dist, "pr455" if label == "PR #455" else "fix")
        rows = [("cards", "Format › Genre & Pacing › chosen genres", "#455 changed this fill"),
                ("beats", "Beat Board › Auto Arrange (on)", "#455 did not change this fill")]
        cells = ""
        for key, title, note in rows:
            cells += f'<div class="rowhead"><b>{title}</b><span>{note}</span></div>'
            for shots in (a, b):
                img, c = shots[key]
                word, colour = verdict(c["ratio"])
                cells += (f'<div class="cell"><img src="data:image/png;base64,{img}">'
                          f'<div class="m"><span class="sw" style="background:{c["bg"]}"></span>fill {c["bg"]} · text {c["fg"]}'
                          f' · <b style="color:{colour}">{c["ratio"]}:1 {word} AA</b>'
                          + (f' · edge {c["edge"]}' if c.get("edge") else '') + '</div></div>')
        html = f"""<html><body style="margin:0;font:14px -apple-system,Helvetica,sans-serif;background:#f4f4f4;color:#222">
        <div style="padding:20px 24px 8px"><h2 style="margin:0 0 4px">Dark theme: blue behind selected buttons</h2>
        <div style="color:#555">Real screenshots of the built app. Theme: {theme_a} (main), {theme_b} ({label}). WCAG AA needs 4.5:1 for text.</div></div>
        <div style="display:grid;grid-template-columns:260px 1fr 1fr;gap:12px;padding:12px 24px 24px;align-items:center">
          <div></div><div class="colhead">main (today)</div><div class="colhead">{label}</div>{cells}</div>
        <style>.colhead{{font-weight:600;font-size:16px}} .rowhead span{{display:block;color:#666;margin-top:4px}}
        .cell{{background:#fff;border:1px solid #ddd;border-radius:8px;padding:10px}} .cell img{{max-width:100%;height:auto;display:block;background:#2b2b2b;zoom:0.5}}
        .m{{margin-top:8px}} .sw{{display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:-2px;margin-right:6px;border:1px solid #999}}</style>
        </body></html>"""
        browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1320, "height": 400}, device_scale_factor=2)
        page.set_content(html)
        out = OUT / out_name
        page.screenshot(path=str(out), full_page=True)
        browser.close()
    for k in ("cards", "beats"):
        print(k, "main", a[k][1], "| #455", b[k][1])
    print("wrote", out)


if __name__ == "__main__":
    main()
