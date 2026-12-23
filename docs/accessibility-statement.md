# OpenDraft accessibility statement

OpenDraft aims to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at
level AA, and Part A of the Authoring Tool Accessibility Guidelines (ATAG) 2.0,
in the web app and in the desktop and mobile apps that share its interface.
This statement says what that covers today, what does not yet meet it, and
how to report a barrier. It was last reviewed on 16 December 2026, for
version 2.19.

## Status

**Partially conformant.** Most of the interface meets WCAG 2.2 AA; the known
exceptions are listed below. The detailed, criterion-by-criterion results are in
the [EN 301 549 V4.1.1 conformance report](accessibility-conformance-report.md).

## What OpenDraft provides

- **Screen readers.** The script is a labelled multiline text box. Moving into
  a different element or scene announces the element, scene and page; Where Am
  I? (Ctrl+Alt+P, ⌥⌘P on a Mac) says the speaker, scene heading, page, act,
  sequence, revision colour, author, tags and language at the cursor. Dialogs,
  menus, tabs, listboxes and splitters follow the WAI-ARIA Authoring Practices.
- **Keyboard only.** Every command is reachable from the keyboard, and every
  drag (Index Cards, Outline, Beat Board, Visual Boards, shooting schedule,
  storyboard, AV columns, sidebars) has a keyboard and single-click
  alternative. Single-key shortcuts can be turned off (WCAG 2.1.4).
- **Seeing the interface.** An Increase Contrast mode, which can also follow the
  system's `prefers-contrast`, in all three themes; forced colours and reduced
  motion are honoured; information shown in colour (revision colours, act
  bands, Who Wrote What, tags, scene status, plotlines) also has a name or a
  pattern. Optional WCAG text spacing. A screen-only reading font for the
  script page (Atkinson Hyperlegible Mono or OpenDyslexic Mono) that keeps
  lines and page breaks. Pinch to zoom the script on phones and tablets, and
  reflow at 400% in browsers.
- **Time.** The Teleprompter, Table Read and writing sprints can be paused,
  slowed or extended; Run Lines has no time limit.
- **Languages.** Passages and a character's lines can be marked as another
  language for screen readers, Table Read, spell check and EPUB export (and
  PDF export for whole elements). Character and location names can be given a
  pronunciation that Table Read uses. The interface is translated into 19
  languages, including right-to-left ones.
- **Accessible files.** With Settings › Accessibility › Tag exported PDFs on (off
  by default), script, sides and report PDFs are tagged PDFs, and
  every EPUB carries EPUB Accessibility 1.1 metadata (access modes, features,
  hazards, summary). No WCAG conformance claim is made for the writer's words.
- **Help and errors.** Help sits in the same place on every Settings page and
  in the Help menu; error messages say what to do next.

## Known limitations

- **PDFs are tagged but not fully PDF/UA.** Script, sides and report PDFs have
  a structure tree (headings, paragraphs, tables, alt text, reading order,
  language, page furniture as artifacts) and pass veraPDF's PDF/UA-1 checks
  except font embedding: the standard Courier and Helvetica are supplied by
  the reader, not the file. Words marked as another language inside an
  element are not tagged in PDF; whole elements are. Pages printed two-up or
  several to a sheet are not tagged.
- **Graphical boards** (Beat Board free layout, Visual Boards) move items by
  keyboard nudges; their layout is spatial and is not described as a structure.
- **Shortcuts cannot be remapped** yet beyond turning single-key shortcuts off.
- **Assistive-technology testing is limited.** Automated checks (axe-core,
  keyboard tests in Chromium and WebKit) run on every change. Manual testing
  with NVDA, JAWS, Narrator and Orca and with the screen readers built into
  phones has not been done systematically, so speech output may differ between
  screen readers.
- **Content you add.** Images, PDFs and plugin panels added by users or
  add-ons are outside OpenDraft's control.

## How this was assessed

Self-assessment by the OpenDraft maintainers, using automated axe-core 4.14
checks for WCAG 2 A/AA, 2.1 AA and 2.2 AA in Chromium and WebKit
(`test-script/accessibility/regressions.py`), unit tests, and manual keyboard
review. See [Keyboard and accessibility foundations](accessibility.md).

## Feedback

Please [open an issue](https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/issues)
describing what you were trying to do, what happened, and which browser,
device and assistive technology you use. Accessibility issues are treated as
bugs.
