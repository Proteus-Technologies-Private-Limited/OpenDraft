# EN 301 549 V4.1.1 conformance report

**Product:** OpenDraft 2.19 (web app; desktop and mobile apps sharing the same interface)
**Standard:** ETSI EN 301 549 V4.1.1, clauses 9 (web), 11 (software) and 12
(documentation). Clauses 9 and 11.2–11.4 incorporate WCAG 2.2 level A and AA.
**Date:** 16 December 2026 · **Method:** self-assessment; axe-core 4.14 in
Chromium and WebKit, keyboard tests, code review. No third-party audit.
**Summary:** partially conformant. See the [accessibility statement](accessibility-statement.md).

Terms: **Supports** – no known failures; **Partially supports** – some content
or functions fail; **Does not support**; **Not applicable**.

## WCAG 2.2 success criteria (clauses 9.x and 11.x)

| Criterion | Level | Result | Remarks |
|---|---|---|---|
| 1.1.1 Non-text Content | A | Partially supports | Icon controls and colour swatches are named. Images users add to boards keep the name the user gives them; untitled images have none. |
| 1.2.1–1.2.5 Time-based media | A/AA | Not applicable | OpenDraft ships no prerecorded or live media. Table Read audio is generated from the visible script text. |
| 1.3.1 Info and Relationships | A | Partially supports | Elements, scenes, pages, acts, speakers and colour marks are exposed by announcements and Where Am I?. Graphical boards are spatial layouts without a described structure. Script, sides and report PDFs are tagged when the Settings › Accessibility switch is on (headings, paragraphs, tables with headers, alt text). |
| 1.3.2 Meaningful Sequence | A | Supports | |
| 1.3.3 Sensory Characteristics | A | Supports | |
| 1.3.4 Orientation | AA | Supports | |
| 1.3.5 Identify Input Purpose | AA | Supports | Sign-in email and password fields carry `autocomplete`. |
| 1.4.1 Use of Color | A | Supports | Revision colours, act bands, tags, Who Wrote What (underline styles), scene status and plotlines have names or patterns. |
| 1.4.2 Audio Control | A | Supports | Table Read and Run Lines play only when started and can be paused. |
| 1.4.3 Contrast (Minimum) | AA | Supports | Checked by axe in light, dark and increased-contrast themes. Colours a writer picks for their own cards and notes are their choice. |
| 1.4.4 Resize Text | AA | Partially supports | The script zooms to 300% (View › Zoom, keys, or a pinch on the page) in every app. Interface text: browser zoom on the web and the system Font size on Android; the iOS app does not yet follow iOS Text Size. Page zoom stays locked in the apps, the same on iOS as on Android. |
| 1.4.5 Images of Text | AA | Supports | |
| 1.4.10 Reflow | AA | Partially supports | The interface reflows at 320 CSS px. The script page keeps its printed width by design (essential layout) and scrolls horizontally when zoomed past the window. |
| 1.4.11 Non-text Contrast | AA | Supports | Increased contrast adds full-strength borders and a 3 px focus outline. |
| 1.4.12 Text Spacing | AA | Supports | Optional Wider Text Spacing; no clipping with the WCAG values. The script page's spacing is part of its format. |
| 1.4.13 Content on Hover or Focus | AA | Supports | |
| 2.1.1 Keyboard | A | Supports | Every drag has a keyboard and single-click alternative. |
| 2.1.2 No Keyboard Trap | A | Supports | |
| 2.1.4 Character Key Shortcuts | A | Supports | Single-key shortcuts can be turned off; they act only while the Teleprompter or Table Read has focus. |
| 2.2.1 Timing Adjustable | A | Supports | Sprints can be paused and extended; messages pause on hover/focus; Run Lines has no limit. |
| 2.2.2 Pause, Stop, Hide | A | Supports | Teleprompter and Table Read pause; reduced motion honoured. |
| 2.3.1 Three Flashes | A | Supports | |
| 2.4.1 Bypass Blocks | A | Supports | Landmarks, menu bar, and focusable editor. |
| 2.4.2 Page Titled | A | Supports | |
| 2.4.3 Focus Order | A | Supports | |
| 2.4.4 Link Purpose (In Context) | A | Supports | |
| 2.4.5 Multiple Ways | AA | Supports | Menus, Navigator, Go To Scene, Find. |
| 2.4.6 Headings and Labels | AA | Supports | |
| 2.4.7 Focus Visible | AA | Supports | The writing caret replaces the outline inside the script. |
| 2.4.11 Focus Not Obscured (Minimum) | AA | Supports | Scroll padding keeps the caret and focused rows clear of sticky bars. |
| 2.5.1 Pointer Gestures | A | Supports | Pinching the script has the zoom control and keys as single-pointer alternatives. |
| 2.5.2 Pointer Cancellation | A | Supports | |
| 2.5.3 Label in Name | A | Supports | |
| 2.5.4 Motion Actuation | A | Supports | The fold posture of foldable devices changes layout only. |
| 2.5.7 Dragging Movements | AA | Supports | Move menus, move buttons and Alt+arrow keys. |
| 2.5.8 Target Size (Minimum) | AA | Partially supports | Controls are at least 24 px or spaced to the minimum. Inline text links and the script's own text are exempt; a few dense table cells in reports rely on spacing. |
| 3.1.1 Language of Page | A | Supports | Follows the interface language. |
| 3.1.2 Language of Parts | AA | Supports | Format › Language of Text marks passages and characters' lines; tagged PDFs carry it on whole elements. |
| 3.2.1 On Focus | A | Supports | |
| 3.2.2 On Input | A | Supports | |
| 3.2.3 Consistent Navigation | AA | Supports | |
| 3.2.4 Consistent Identification | AA | Supports | |
| 3.2.6 Consistent Help | A | Supports | Help menu in the same place on every editor screen; Settings › Accessibility links its manual page. |
| 3.3.1 Error Identification | A | Supports | |
| 3.3.2 Labels or Instructions | A | Supports | |
| 3.3.3 Error Suggestion | AA | Supports | Errors say what to do next. |
| 3.3.4 Error Prevention (Legal, Financial, Data) | AA | Supports | Deletes are confirmed or undoable; version history. |
| 3.3.7 Redundant Entry | A | Supports | |
| 3.3.8 Accessible Authentication (Minimum) | AA | Supports | Password fields allow paste and password managers; Google sign-in. |
| 4.1.2 Name, Role, Value | A | Supports | |
| 4.1.3 Status Messages | AA | Supports | Polite status and alert live regions. |

## Clause 11: software-specific requirements

| Clause | Result | Remarks |
|---|---|---|
| 11.5.2 Platform accessibility service support | Partially supports | Desktop and mobile apps expose the interface through the platform web view's accessibility tree. Not verified with every screen reader. |
| 11.6 Authoring tools (11.6.1–11.6.5) | Partially supports | Accessibility information is preserved through save, FDX, Fountain, EPUB (with EPUB Accessibility 1.1 metadata) and tagged PDF export (language, structure, alt text). PDFs use non-embedded standard fonts, so they are not fully PDF/UA (11.6.2). |
| 11.7 User preferences | Supports | Follows system contrast, forced colours, reduced motion, text size and language. |
| 11.8 Authoring tools (ATAG Part A) | Partially supports | Editing views meet WCAG as above (A.1, A.3); A.2 previews follow the same rules. A.3.6 preferences are saved per device. |

## Clause 12: documentation and support

| Clause | Result | Remarks |
|---|---|---|
| 12.1.1 Accessibility and compatibility features | Supports | User manual › Accessibility. |
| 12.1.2 Accessible documentation | Supports | The manual is HTML with headings and labelled navigation. |
| 12.2 Support services | Partially supports | Support is through GitHub issues, which is itself web content outside this project's control. |

## Not covered

Hardware (clause 8), two-way voice (clause 6), video (clause 7) and closed
functionality (clause 5.1) do not apply to OpenDraft.
