# OpenDraft 3.0 preview pages

Clickable mockups of the planned 3.0 layout, for anyone to try in a browser.
They are served with the rest of the website at `/about/3.0-preview/`.

- `index.html`: the page visitors land on, with links to everything else.
- `phone/`, `desktop/`: one page per mockup screen. `phone/index.html` and
  `desktop/index.html` are the two clickable prototypes.
- `assets/phone/*.js`, `assets/desktop/*.js`: the mockups themselves. Each file
  registers one design file (an HTML template with `{{ holes }}`, `<sc-if>`,
  `<sc-for>` and a small `class Component extends DCLogic` logic class) as a
  string.
- `assets/dc-lite.js`: a small player that turns those design files into live
  components with Preact.
- `assets/preact.min.js`: Preact 10.29.8, MIT licence (`assets/preact-LICENSE.txt`).
- `assets/viewer.js`, `assets/viewer.css`: the top bar and sizing of the mockup
  to the window. On a narrow screen the phone prototype puts the phone first,
  sized to the screen, and its notes under it.

The pages are marked `noindex`, so search engines leave them out, and they are
not in `sitemap.xml`.

To update a mockup, replace the string in its `assets/.../Name.js` file with
the new design file's text. Nothing here is built by CI beyond the site copy in
`.github/workflows/deploy-manual.yml`.

After adding a feature to the app, run `python3 test-script/check_v3_preview_coverage.py`.
It lists every menu command, project tab and script format that the two clickable
prototypes do not show yet.
