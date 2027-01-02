# Keyboard and accessibility foundations

OpenDraft's interface supports keyboard operation without a foldable, Apple
device, microphone, or another person. This document describes the implemented
behavior and the automated checks. What it adds up to against WCAG 2.2 AA is in
the [accessibility statement](accessibility-statement.md) and the
[EN 301 549 V4.1.1 conformance report](accessibility-conformance-report.md);
the user-facing guide is `user-manual-3/accessibility.html`.

## Using the interface

- Custom modal overlays have an accessible name, contain Tab/Shift+Tab focus,
  and make the background inert and hidden from the accessibility tree. Existing
  autofocus choices are preserved; otherwise focus starts on the dialog title.
  Escape uses the existing dismissal handler, including busy and mandatory-choice
  guards. Closing returns focus when the command has not deliberately moved it
  elsewhere. Nested dialogs restore their parent's scope. Native dialogs keep
  browser modality and participate in the same popup/notification layering.
- Grammar tabs use Left/Right, Home and End; directions mirror in RTL. Plugin
  tabs use Up/Down, Home and End. Enter/Space selects a plugin tab; the close
  button collapses it. Tabs reference labelled panels, including inactive shells
  for lazily rendered plugin content. Removal of a focused plugin returns focus
  to a surviving tab without opening its panel, or the editor if none remain.
  The existing foldable dock continues moving its stable portal hosts without remounting panel content.
- Focusable sidebar splitters support Left/Right in 10-pixel steps, Home for
  minimum width, and End for maximum width. Their ARIA values match pointer
  limits and directions mirror with the interface.
- Formatting controls have a translated group name and retain normal Tab order.
  Text fields and comboboxes need their editing keys, so the mixed control strip
  is deliberately a `group`, rather than claiming the APG composite `toolbar`
  role with an incompatible arrow-key model. Formatting toggles expose their
  pressed state. The screenplay has a translated multiline textbox name.
- Select and font popups expose the active option without moving DOM focus out
  of their combobox. Escape cancels the popup first. Font search retains native
  text editing keys and IME composition. Color pickers have names, keyboard
  entry, validation, and Escape/return focus. Icon controls retain their translated
  titles and native button semantics. Zoom values are keyboard-editable buttons;
  Enter/Escape returns focus after committing/cancelling an edit. The floating
  zoom palette has named controls and Escape/return focus.
- Explicit operation feedback uses polite status messages; failures use alerts.
  Routine toast messages dismiss after four seconds, with the timer paused
  while hovered or focused. Errors stay until dismissed, except that the same
  error is shown once rather than stacked, and errors are cleared when the
  signed-in account changes, since they no longer apply. Clicking a toast or
  its keyboard-accessible dismiss button closes it; arrival does not move focus.
  Persistent live-region hosts move into modal scopes without remounting, including native top-layer dialogs. Dictionary
  installation announces start/completion and exposes failures as alerts. The
  editor's per-keystroke word counts and autosave cycles are not live regions.
- Focus rings remain visible, forced colors retain control boundaries and
  selected states, and reduced motion suppresses interface animation. Writing
  areas retain their caret without a permanent focus outline. Page zoom stays
  locked in the apps (`index.html`), the same on iOS as on Android, whose
  WebView has no page zoom: pinching the script sets the editor's zoom, which
  re-lays the page instead of magnifying the screen. Android's Font size
  setting enlarges the interface text; the iOS app does not yet follow iOS Text
  Size. A mobile browser may zoom the page anyway (iOS Safari ignores the
  lock), so `main.tsx` measures the keyboard from the scaled visual viewport and
  does not undo a deliberate pan while zoomed. Contrast
  corrections cover the audited editor, dialog buttons, selected options and grammar severity badges.

The workspace Layout dialog exposes a labelled panel for every tab, including
inactive panel shells. Left/Right and Home/End select tabs. Its radio groups have
one Tab stop, wrapping arrows, Home/End, disabled-choice skipping and mirrored
horizontal arrows in RTL. Group, Place on and Side of the bar use manual activation: arrows
only move focus, and Space/Enter or a click applies the move. Other choice
groups keep automatic selection. In the Opens in controls and the group-card
destination picker, arrows and typing browse the list. Enter, Space or a click
applies the destination. Escape and Tab dismiss the list without moving anything.
Activating an already checked radio leaves its value
and panel order unchanged. Moving, removing or regrouping a control retains focus
on that control or its surviving entry. Cancelling a layout name returns to Save
as; Escape during a keyboard drag cancels the drag before closing the dialog.
Opening from a bar's context menu preserves a surviving return-focus target.
One dialog focus owner observes removed, hidden or disabled controls, including
local name-form edits. It does not revive a deliberately blurred control; when
no matching control survives, the selected dialog tab is the fallback. Tab
panels contain controls and do not add a separate Tab stop.

[Group focus without activation](screenshots/accessibility/workspace-manual-group.png)
and [bar placement focus without activation](screenshots/accessibility/workspace-manual-place.png)
show how the selected choice stays in place as focus moves.

## WCAG 2.2 AA additions

- **Spoken place (1.3.1, 2.4.8).** `hooks/useCaretAnnouncements.ts` announces
  the element, scene and page when the caret enters a different element or
  scene (debounced, never per keystroke; Settings › Accessibility turns it off).
  Where Am I? (`Mod-Alt-P`, View › Where Am I?) reads `utils/whereAmI.ts`:
  speaker, scene heading, page, act and act colour, sequence, revision colour,
  author, tags and language. Announcements go through `announce()` in
  `Toast.tsx`, the same polite live region, without a visual toast.
- **Dragging alternatives (2.5.7, 2.1.1).** `MoveMenu` gives Index Cards,
  Outline rows and Beat Board beats a Move button with a one-click menu and
  Alt+arrows/Home/End (mirrored in RTL, `utils/listMoves.ts`); Beat Board
  columns via `utils/beatMoves.ts`; free-layout beats and Visual Boards items
  nudge. Each move is announced. The shooting schedule, storyboard and AV
  columns already had buttons, a Move to day list and Column Width.
- **Colour (1.4.1).** `utils/colorNames.ts` names any colour for swatches and
  Where Am I?; Who Wrote What adds a per-writer underline style
  (`editor/authorship.ts`); production tags get a dotted underline.
- **Contrast and spacing (1.4.3, 1.4.11, 1.4.12).** `stores/accessibilityStore.ts`
  sets `data-contrast` (default `standard`; `system` follows `prefers-contrast`) and
  `data-text-spacing` on `<html>`; tokens and rules are at the end of
  `styles/screenplay.css`. White text on the dark theme's accent blue was 2.8:1,
  so every filled control with text (a chosen chip, the active button of a pair,
  a primary button) uses `--fd-accent-fill` behind `--fd-on-accent` (4.8:1).
  That deeper blue is 2.9:1 against the dark panels, so the same controls carry
  a 1px inset `--fd-accent-fill-edge` in the lighter accent (5:1) to keep their
  shape visible; it is transparent in the light theme and Increase Contrast.
  Fills with no text (progress bars, resize handles, dots) keep `--fd-accent`.
  Hover and press highlights take the fill but no edge. Use these tokens for any
  new filled control rather than `var(--fd-accent)` with white text.
- **Reading fonts.** `readingFont` in the same store sets `data-reading-font`;
  `screenplay.css` then draws `.screenplay-content` in Atkinson Hyperlegible
  Mono or OpenDyslexic Mono (`public/fonts`, see its README), each scaled with
  `size-adjust` to Courier's 0.6em cell. Pagination counts characters, so a face
  of any other width would let the page on screen drift from the file. Exports
  never read it.
- **Targets and focus (2.5.8, 2.4.11).** Small toolbar, panel and dialog
  controls have a 24 px minimum; the editor and scrolling panels have scroll
  padding so the caret and focused rows are not hidden under sticky bars.
- **Single-key shortcuts (2.1.4).** Teleprompter and Table Read check
  `singleKeyShortcutsOn()`; every such command also has a button.
- **Timing (2.2.1, 2.2.2).** Teleprompter Slower/Faster, Table Read
  "Pause between lines" (`TableReadOptions.lineGap`), sprint pause/resume/+5
  minutes with a one-minute warning (`stores/writingGoalsStore.ts`).
- **Language of parts (3.1.2).** `editor/extensions/Language.ts` keeps a `lang`
  attribute on `textStyle` (older versions drop it harmlessly) or on a block for
  a character's lines. It renders `lang`/`dir`, and is read by Table Read voice
  choice (`services/tts`), spell check (skips text with no matching dictionary)
  and EPUB export (`xml:lang` spans). Tagged PDF puts a block's `lang` on its structure element (`utils/pdfTags.ts`); spans inside a block are not tagged.
- **Pronunciation.** `CharacterProfile.pronunciation` and
  `LocationEntry.pronunciation` (aliases share the location's) reach Table Read
  through `BuildOptions.pronunciations`; `services/tts/script.ts` swaps whole
  names, in any case, and keeps the map back to the written text.
- **Help and errors (3.2.6, 3.3.3).** Help › User Manual on every editor screen,
  and Settings › Accessibility links its manual page; copy, backup, font and voice failures now say what to do.

## Accessible files

- **Tagged PDF.** Off by default: `tagPdfsOn()` (Settings › Accessibility, `tagPdfs`) or `PDFExportOptions.tagged` turns it on; untagged output is byte-for-byte as before. `utils/pdfTags.ts` adds the structure tree to jsPDF output:
  `tag` / `element` + `mark` for content, `open` / `close` for groups such as
  tables, `deletePage` for pages a selection drops. Whatever is drawn outside a
  tag is wrapped as an Artifact when the page is written, so headers, page
  numbers, revision marks, bands and watermarks need no code of their own.
  Headings are levelled so none is skipped (sides that open mid-act). The
  script (`pdfExporter.ts`): title H1, acts H2, scenes H2/H3 with the scene
  number as ActualText, other elements P, notes Note, pictures Figure with alt
  text, a dual-dialogue speech one P across rows, a block's `lang`. Reports
  (`scriptReports.ts` `reportToPdf`): H1, then Table / TR / TH (Scope Column) /
  TD, a cell running over pages being one TD; repeated headers are artifacts.
  Two-up and grid sheets are not tagged (their pages become form XObjects).
  veraPDF 1.30 (`verapdf -f ua1`) passes everything but 7.21.4.1 (the standard
  14 fonts are not embedded) and 5 (no PDF/UA identifier is claimed for that
  reason). An encrypted file encrypts the tree's strings and keeps `/Lang` on
  the Document element.
- **EPUB.** `epubAccessibilityMetadata()` in `utils/epubExporter.ts` writes the
  EPUB Accessibility 1.1 package metadata (the treatment and the published
  book pass `accessibilitySummary`); it makes no `dcterms:conformsTo` claim,
  since the text is the writer's. An exporter with pictures, a page
  list or narration passes those features. EPUBCheck 5.2 reports no errors.

## Automated verification

From the repository root, install frontend dependencies and Python Playwright,
then run Vite in a separate terminal:

```sh
npm ci --prefix frontend
python -m pip install playwright==1.62.0
python -m playwright install --with-deps chromium webkit
npm run dev --prefix frontend -- --host 127.0.0.1 --port 5173
```

Run the browser checks:

```sh
OPENDRAFT_TEST_URL=http://127.0.0.1:5173/ python test-script/accessibility/regressions.py
OPENDRAFT_BROWSER=webkit OPENDRAFT_TEST_URL=http://127.0.0.1:5173/ python test-script/accessibility/regressions.py
```

`OPENDRAFT_CHROMIUM` optionally selects a Chromium executable. Otherwise the
suite uses system Chromium when available, then Playwright's bundled Chromium.
`OPENDRAFT_BROWSER=webkit` uses Playwright's Linux WebKit build instead. CDP
foldable emulation and the native AX shortcut-property assertion run only in
Chromium; shortcut attributes, roles and radio behavior run in both engines. All script text and notifications are synthetic. `OPENDRAFT_A11Y_OUTPUT` selects
the directory for axe JSON evidence; the default is a temporary directory.
No rule is disabled and no violation is tolerated: the `meta-viewport`
finding that was once recorded as deferred is fixed, and the suite asserts the
viewport allows zoom.

The suite uses real Chromium and WebKit keyboard events and pinned axe-core 4.14.0 with
WCAG 2 A/AA, 2.1 AA and 2.2 AA tags. It audits defined editor/dialog/popup states,
including light/dark editor themes, Page Setup, Header & Footer, Diagnostics,
grammar tabs, reports, Script Health, font/color popups and feedback. The
signed-out Settings page (both themes), empty project list, New Project dialog,
PDF export range/pick/watermark controls and PDF import preview are also audited.
Import preview uses a synthetic parsed document; Cancel preserves the script,
and exports are cancelled without writing a file. Additional
checks cover nested scopes, unavailable native `inert`, busy dismissal guards,
active-descendant targets, splitter values, plugin removal, reduced motion and
forced colors. The 200% reflow check uses CSS zoom; it does not claim browser-UI
zoom or physical-device validation. Existing menu and foldable browser suites
provide the integration coverage for their own interactions.

The accessibility workflow has independent Chromium/WebKit jobs and uploads
engine-labelled axe evidence. Each runs 44 accessibility cases, 16 menu cases,
and four long-script scenarios; Chromium also runs two foldable plugin cases.
See [the long-script checks](../test-script/long-script/README.md) for the
Navigator/spellcheck combinations. This adds Linux WebKit coverage, not native
Fedora/WebKitGTK, Safari, GPU or system-keyboard validation.

Settings URL fields, saving/invite selectors, project sorting/name and export
fields use their existing translated labels. Primary Settings/project buttons
use the contrast-tested action color. The import-preview listbox exposes active
rows and selection itself, without nested focusable checkbox controls. Its
visual marks retain pointer toggling. Arrows select, Home/End go to the ends,
Ctrl/Meta+arrows move the active row without clearing a multiple selection.
A visible outline marks that row while the list has keyboard focus, and after
any navigation key once the list was clicked (browsers don't count Ctrl/Meta+
arrows as keyboard use for `:focus-visible`). Space
(also Ctrl/Meta+Space) toggles that row. Shift+arrows extend the selection;
Shift+Home/End includes every unlocked visible row through the respective end,
including rows outside the virtualized viewport. Ctrl/Meta+A selects all unlocked
rows in the current filter.

The accessibility workflow runs without device credentials. An axe pass does
not establish speech output, braille behavior, native WebView compatibility,
every possible document/theme state, or full WCAG conformance. Actual assistive
technology interoperability remains a separate validation activity and is not
required to run these regressions.

## WAI-ARIA sources

The implementation was checked against the official repositories rather than
adding ARIA roles without their required behavior:

- [w3c/aria](https://github.com/w3c/aria): normative roles, states and properties.
- [w3c/aria-practices](https://github.com/w3c/aria-practices):
  [modal dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/),
  [tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/),
  [combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/),
  [listbox](https://www.w3.org/WAI/ARIA/apg/patterns/listbox/) and
  [toolbar](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/) guidance.
- [w3c-cg/aria-at](https://github.com/w3c-cg/aria-at): assistive-technology
  interoperability tests. Its initial scope is manual testing of desktop screen
  readers, so those results are kept separate from these browser checks.
- [axe-core](https://github.com/dequelabs/axe-core): automated rules, with the
  limits above. No screen-reader test result is inferred from an axe result.
