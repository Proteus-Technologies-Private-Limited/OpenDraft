# Local script health (#243)

Open **Tools → Analytics → Script Health** for an on-device report of concrete
issues to review before sharing a script. It is available without an account,
network connection, API key or paid service. It reads the open editor and its
script notes; it never changes text or numbering and sends no script content
to a model or service.

The first version covers:

- No printable body text, excluding title-page fields and Fountain notes/sections.
- Empty scene headings.
- Repeated scene numbers and repeated displayed element references. Element
  references are compared within the active format's counter/reset scopes,
  including shared `countWith` counters. Sparse imported references without a
  counter definition are compared conservatively per element type and scene.
- Empty character cues, character cues without nonempty dialogue, and
  dialogue/parentheticals without a preceding cue in their speech block. Each dual-dialogue column has its own
  flow. Lyrics may follow a cue. AV cells are excluded, and these checks only
  run when the active format enables Character/Dialogue and sends Enter from
  Character to Dialogue. The dialog and the Reports/PDF summary explain when
  dialogue checks are skipped, including when a custom format sends Character
  → Enter to Parenthetical instead.
  Nonprinting annotations and custom elements with `customTypeId: stageDirection`
  do not interrupt speech in any format. A direction such as “[Enter OPHELIA.]”
  does not change the speaker: later dialogue remains attributed to HAMLET until
  a new cue or speech boundary. This structural check does not interpret entrances
  or infer a speaker from stage-direction text.
- Page count outside the format's `lengthTarget`, only once the writer
  switches the check on for that format in Edit Document Format
  (`lengthTarget.enabled`, `utils/lengthTarget.ts`). It is off for every
  built-in format; their ranges (Film Screenplay 90–120, 1-Hour TV Drama 52–60,
  Multi-Cam Sitcom 45–55, Animation 30–36) are the starting values, and a format
  without one starts at 90–120. A range may also carry the wider one many contests
  accept (`looseMinPages`/`looseMaxPages`, from one source: the Black List takes half-hour 20–45,
  multi-cam 35–65, one-hour 45–75). Outside the target but inside that is the
  lighter warning; outside both says so. Edit Document Format offers typical
  lengths (`LENGTH_PRESETS`): half-hour single-cam 28–34, multi-cam 45–55,
  one-hour network 52–60, cable 55–65, streaming 48–58, and animation at about
  1.5 pages a minute, 15–18 for 11 minutes and 30–36 for 22. Formats imported
  from another app carry no range. The
  switch and range are saved with the format in the template library (backend
  `formatting_template_service.py`, desktop `formatting_templates.length_target`).
- All unresolved script notes, including empty roots with replies, except a
  content warning with no text, reply or assignee. Resolved notes are excluded.
  General notes and Fountain notes are not threaded script notes and are not treated as open
  review tasks by this report. Note anchors are shared with Open Notes and include
  Sections, Fountain notes, title-page content and nested blocks.
- Setups and payoffs (`utils/setupPayoff.ts`): a script note marked as a setup
  with no payoff, a payoff whose setup is missing or no longer a setup, and a
  payoff anchored before its setup. A payoff can name a setup in another script
  of the project (`stores/storySeriesStore.ts` reads them, once per save): it is
  flagged only when that setup is known to be gone, or its script comes later in
  the project's order. While those scripts are being read no setup is called
  unpaid, and the dialog says when one could not be read. These notes are story structure rather than
  review tasks, so they are never reported as open notes and resolving one does
  not hide it from these checks.
- Similar character names (`utils/similarNames.ts`), among characters with a cue:
  names that sound alike (same rough sound and at least half the letters, using
  the profile's pronunciation when it has one), names spelled almost the same (one
  letter apart from three letters up, or three quarters the same), and names with the same first two
  letters. Titles, ranks, trailing numbers and words both names share are left
  out first. Each pair gets one finding, at the first cue of the second name;
  names that start alike share one finding however many they are, and it is
  dropped when all its pairs are already listed. Sound needs the Latin alphabet.
  The dialog's checkbox turns the check off on this device (`utils/similarNamesInput.ts`),
  for the Reports version too. `utils/nameLikeness.ts` is shared with dictation.
- Network standards (`utils/networkLevel.ts`), once the writer picks a level in
  the dialog. The level is saved with the script (`networkLevel` in
  `_scriptProfile`) and shared in collaboration. English scripts only, and only in
  formats whose `scriptTypeGroup` is TV; the choice is hidden elsewhere.
  Broadcast lists strong language, nudity and sex, and graphic violence; basic
  cable only the strongest language, with the script's total, and nudity or
  explicit sex; premium cable and streaming nothing. Language is read in dialogue,
  lyrics, text messages and quoted words in the action; the rest in the action
  and shots, outside quotation marks. One finding per paragraph and kind. The word lists are
  a judgement, since networks publish none: the levels follow the Black List's
  episodic guide, the FCC's indecency rules (broadcast only, 6 a.m. to 10 p.m.)
  and press reports on basic cable. Slurs are not covered.
- Action lines (`utils/actionLines.ts`), off until the writer ticks it
  (`utils/actionLinesInput.ts`), for the Reports version too. English scripts
  only, and not in formats whose `scriptTypeGroup` is Audio, Stage, Prose,
  Comics or AV; the dialog says so when the box is ticked and the check cannot run.
  It finds "begins/starts to" plus a verb (or its -ing form) unless the action is cut
  short, "we see/hear", a beat or pause with nothing else in it (parenthetical,
  brackets in dialogue, or a sentence of its own in the action), and paragraphs
  of 40 words or more that turn to four or more subjects. Subjects are counted
  sentence by sentence from the first words, so the number is approximate:
  pronouns, a subject already named and a sentence that opens with its verb go
  on with the same one. It also finds the past tense (`utils/pastTense.ts`), once
  a sentence, from word lists and word order at the start of each clause. An
  -ed form counts only after a pronoun or before an object, because it is as
  often a description ("a man dressed in black"). What happened earlier ("the
  man who shot her", "was once") is left alone, so some slips are missed.
  A sentence that opens with a character's name (from the cues and the profiles)
  is not read as opening with a verb: "Drew opens the door".
  Text in quotation marks, struck suggestions and passages in another language are skipped. Passive voice stays with Writing Suggestions.
- Long speeches and talking scenes (`utils/talkingScenes.ts`), off until the
  writer ticks it (`utils/talkingScenesInput.ts`), for the Reports version too.
  Any language; the same formats as the action line check, and the dialog says so
  when it cannot run. The writer sets both limits, kept on the device: a speech of
  more than 8 lines, and a stretch of dialogue longer than 1 page. Both are counted
  with pagination's own columns, spacing and line heights. A speech is the dialogue
  under one name; parentheticals, notes and empty lines do not end it, and each side
  of dual dialogue is its own speech, in its narrower column. A stretch needs at
  least two speeches and ends at anything else with text (action, scene heading,
  shot, lyrics, text message) or a picture. Struck suggestions are not counted.

**Go to finding** closes the report and selects the current text location.
An unresolved note whose mark is missing offers **Open notes**, filtered to that
specific note. The report updates while open when the document, format,
numbering visibility or script notes change. Navigation checks document
identity before using a position, so a result from an older document cannot
silently jump to different text.

The dialog previews up to 300 findings and explains that excerpts are shortened
to 180 characters, using the browser's Unicode grapheme boundaries when available.
Older runtimes fall back to Unicode code points, avoiding broken surrogate pairs
but potentially separating emoji sequences or combining signs. Conjunct boundaries
also depend on the runtime's Unicode version. Its CSV export includes every finding, with separate scene
number, scene heading, explanation and excerpt columns. Exports use the
production scene number with an ordinal fallback, matching the other reports.
An empty script title falls back to `Untitled` in the filename.

Script Health also appears in **Tools → Analytics → Reports**, using the same
pure `scriptHealthReport(findings)` table projection. The report summary holds
the scope, count and excerpt limit, above the table in previews and PDF. CSV
contains only column headers and actual findings, so sorting/filtering does not
include a fake summary row. Both dialogs use the existing CSV exporter with
UTF-8, quotation and spreadsheet-formula protection; the Reports dialog also
provides PDF export. The navigation dialog keeps export success/failure and
stale-document feedback inside its modal live region. Feedback belongs to the
document current when the result is set, and clears on the next document edit.
A refused stale-position jump stays visible after the racing refresh. An export's
success or failure also remains visible if a collaborator edited while saving;
the exported report is still the snapshot selected when Export was clicked. Cancellation does not
report success. Jump buttons describe their finding, context and excerpt;
findings without a navigation target do not show a disabled jump button.

This is the local script-health portion of issue #243, not full narrative
coverage. A clean report means these particular checks found nothing. It does
not evaluate plot, originality, character arcs or commercial prospects, assign
a story-quality grade, or establish compliance with a producer's submission
requirements. Empty headings and unfinished dialogue can be intentional in a
draft; findings are prompts for review, not automatic corrections. Existing
editor housekeeping may already repair some references before analysis runs.

## Validation

`frontend/src/utils/scriptHealth.test.ts` checks speech boundaries, lyrics,
dual dialogue, AV exclusions, title/nonprinting content, counter resets/shared
counters, stored automatic references, sparse imports, note marks, immutable
document updates and read-only behavior. Shared-anchor tests compare JSON and
ProseMirror documents, including nonprinting and nested blocks. Report tests
cover built-in registration, skipped-dialogue scope in summaries, scene columns, summary metadata, formula protection
and full exports beyond the preview limit.

With Vite running and Python Playwright installed:

```sh
OPENDRAFT_TEST_URL=http://127.0.0.1:5173/ python test-script/script_health.py
```

The browser regression exercises the real menu and dialog, CSV bytes, live
note updates, navigation after a document edit, unanchored-note navigation,
Escape, phone-width/Arabic layouts, offline CSV export, built-in Reports and PDF
downloads, nonprinting-note jumps, blank-note replies, accessible jump descriptions,
modal feedback and the Untitled filename fallback. Set
`OPENDRAFT_HEALTH_SCREENSHOTS` to capture synthetic desktop/phone evidence.
