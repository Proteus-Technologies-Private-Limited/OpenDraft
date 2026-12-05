# Switching a Script's Format: Research and Plan

Status: phases 1–3 implemented on `feat/format-switch-preview` (December 2026); phase 4 not built.

**As built.** Apply on a script with content opens `FormatChangeDialog`, a
confirmation that also absorbs the old `TemplateConflictDialog` (now
`TemplateConflictSections`). Nothing changes until the writer confirms; an
empty script still takes the format and its outline at once. The act planner
offers one mode (divide scenes into acts, editable, add/remove acts); "wrap in
one act" is a one-act plan, and "insert the outline at the top" was dropped as
it would duplicate placeholder scenes. Undo is option A, from an action button
on the toast. There is no separate menu command for act breaks. Selecting
the script's current format turns Apply into **Re-apply**, which brings the
script back in line with its format — conflicts after a template edit, and the
act breaks a format written in acts expects — or says it already matches.
(Final Draft's *Apply a Template* and Arc Studio's *Apply template* likewise
re-apply a template to the existing script; none of the apps surveyed documents
inserting act breaks into one, so that part is OpenDraft's own.) Code: `utils/templateDiff.ts`, `utils/actStructure.ts`,
`utils/formatChange.ts`, `components/FormatChangeDialog.tsx`,
`components/ActStructureEditor.tsx`.

## The problem

A writer on r/Screenwriting switched an existing script from **Film Screenplay**
to **1-Hour TV Drama** with *Format → Formatting Template* and reported that
"nothing happens".

The switch does apply. On a script that already has pages, though, almost
nothing visible changes:

| What 1-Hour TV Drama changes | Effect on an existing film script |
|---|---|
| Indents for Action, Character, Dialogue, Parenthetical and Transition | None: they are the same as Film Screenplay |
| Scene Heading space before: 1 line (Film uses 2) | Small, easy to miss; may be pinned by `_sceneHeadingSpaceBefore` |
| Page timing (60 s/page) | None: Film uses the same |
| `forceBreakBefore: ['newAct']` | None: a film script has no New Act elements |
| Starting outline (TEASER / ACT ONE / TAG + END OF …) | Not added: `TemplateSelectDialog.tsx` only adds it to an **empty** document |
| Mode `enforce` → `override` | Not visible |

The only hint is one clause in `select.hint`: "for an empty document, choosing a
script type also seeds starter content". The writer expected act structure,
and the app quietly skipped it.

Other gaps in the current flow:

- **No way back.** The template lives in `formattingTemplateStore`, not in the
  editor's history, so Undo does not revert a switch.
- **No preview.** `TemplateConflictDialog` only appears when elements are
  disabled or formatting is locked. A switch with no conflicts gives no feedback
  at all.
- **No tool to add acts to an existing script** apart from inserting New Act /
  End of Act elements one at a time.

## How other apps do it

| App | Where | What happens to existing content | Act structure on an existing script | Safety |
|---|---|---|---|---|
| Final Draft | Format → Elements → Apply a Template | Element styles from the template are applied to the whole script; Tools → Reformat reassigns paragraphs one block at a time | Not documented (TV act breaks come with *New from Template*) | Not documented |
| Fade In | File → Templates → Apply Template | Underlying template replaced (e.g. screenplay → stage play) | Not documented | Not documented |
| WriterDuet | Format → Document Template (also project settings) | "This will affect the entire document and adjust all formatting" | Not documented | **Asks to confirm if the document has content** |
| Arc Studio | Settings → Page Layout → Elements template / Apply template | Elements template switches Film ↔ Television; Apply template "will overwrite your existing formatting" | TV template makes act breaks *available*; not stated that they are inserted | **States the change is irreversible** |
| Celtx | Script menu → Adapt To… | Makes a version of the script in another format (screenplay ↔ stage play) | n/a | Original appears to be kept (not explicitly stated) |

Takeaways:

1. **Every app treats a template switch as restyling only.** None documents
   inserting act structure into existing pages, so OpenDraft's behaviour matches
   the industry. The problem is what the user expects, not a bug.
2. **The best of them confirm before switching** (WriterDuet) or create a copy
   (Celtx). Arc Studio warns that the change can't be undone; nobody offers
   undo.
3. **Nobody shows what will change** or offers to build the act structure. That
   is where OpenDraft can do better than the field.

Sources: [Final Draft — Tech Tip: Applying a Template](https://www.finaldraft.com/blog/tech-tip-applying-a-final-draft-template),
[Final Draft KB — Change a script's format](https://kb.finaldraft.com/hc/en-us/articles/15575252790548-How-do-I-change-a-script-s-format-from-a-screenplay-to-some-other-format),
[Fade In KB — Change the template of a document](https://fadeinpro.com/kb/content/3/21/en/how-to-change-the-template-of-a-document.html),
[WriterDuet — Change Document Template](https://writerduet.com/article/168-change-document-template),
[Arc Studio — Film to TV formats](https://help.arcstudiopro.com/how-tos/document-script-management/how-do-i-change-from-film-to-tv-formats),
[Arc Studio — Apply a template to an existing script](https://help.arcstudiopro.com/how-tos/editing-format-and-layout/how-do-i-apply-a-format-template-to-an-existing-script/),
[Arc Studio — Advanced Formatting](https://help.arcstudiopro.com/guides/advanced-formatting),
[Celtx support — Adapt To](https://support.celtx.com/hc/en-us/articles/207127918).
Final Draft's and Celtx's KB pages refused automated reads, so their rows come
from search summaries and are less certain.

## Plan

Four phases, each shippable on its own. Phases 1 and 2 answer the report;
3 and 4 go further.

### Phase 1: Show what a switch will change (small)

**1a. "What changes" preview in the format dialog.**
Add `utils/templateDiff.ts`: `diffTemplates(from, to, doc)` returns a list of
human-readable differences, limited to element types that actually occur in
the document:

- per-element rule changes (indents, alignment, case, bold/italic/underline,
  space before, enabled/disabled), e.g. "Scene Heading: space before 2 lines → 1"
- page timing (`pageTimeSeconds`)
- new forced page breaks (`forceBreakBefore`), and whether the script has any
  of those elements yet
- whether the format has a starting outline that **won't be added** because the
  script has content (this links into Phase 2)

`TemplateSelectDialog` shows this list under the selected format. If the list
is empty, it says so: "This format looks the same as your current one. Only the
act structure differs."

**1b. Confirmation after the switch.** After Apply on a non-empty script, show a
toast: "Switched to 1-Hour TV Drama · N changes", with **Undo** (Phase 3) and,
when relevant, **Add act structure…** (Phase 2).

**1c. Clearer wording.** Rewrite `select.hint` so it no longer hides the
empty-document rule in a subordinate clause.

### Phase 2: Add act structure to an existing script (the core ask)

New command: **Format → Add Act Structure…**. It is also offered from the
dialog and the toast whenever the target format has `newAct` in its
`starterDocument` and the script has no `newAct` elements.

The act names and their order come from the template's own `starterDocument`
(TEASER, ACT ONE, …, TAG for the drama; the sitcom's acts for multi-cam; the
writer's own templates likewise). Nothing is hard-coded per format.

The dialog offers three choices:

1. **Divide scenes into acts** (default). Split existing scenes into the
   template's acts at scene boundaries, balanced by page count (reuse
   `scriptTiming`'s page estimates), with an optional Teaser/Tag of the first or
   last scene. The writer sees the proposed breaks ("ACT TWO starts at scene 9 ·
   p. 14") and can move each break to another scene before applying.
2. **Wrap the whole script in one act.** Put a New Act before the first element
   and an End of Act after the last; the writer splits it by hand later.
3. **Insert the outline at the top.** Add the starter outline above the
   existing content.

Rules:

- Only `newAct` and `endOfAct` nodes are inserted. No existing text, element
  type or scene number is touched.
- One ProseMirror transaction, so a single Cmd/Ctrl+Z removes it all, and it
  syncs through collab like any other edit.
- `forceBreakBefore` then gives each act its own page in the editor and in
  PDF/Word exports, which already works today.

New code: `utils/actStructure.ts` (pure function: doc + template + choice +
break positions → list of insertions), `components/ActStructureDialog.tsx`.

### Phase 3: Make the switch undoable

Today Undo cannot reach a template switch. Options:

- **A (recommended):** store the previous template id and its document-template
  snapshot when applying. The toast's **Undo** and a *Format → Undo Format
  Change* entry (valid until the next switch or reload) restore them, and also
  revert any conflict resolution done in the same step.
- B: record the switch as a ProseMirror step (doc attribute) so the normal undo
  stack reverts it. This is cleaner but touches collab and saving, so it is more
  work and more risk.

Start with A. Revisit B if writers expect Cmd/Ctrl+Z itself to undo the switch.

### Phase 4: "Apply to a copy" (optional)

Add a checkbox in the format dialog: **Make a copy in the new format**. It
duplicates the script, applies the format to the duplicate, and opens it, the
same idea as Celtx's Adapt To. This is most useful for lossy switches (film →
stage play, radio, AV) where `TemplateConflictDialog` remaps elements. It reuses
the existing duplicate-script path.

### Also

- **Audit of system format pairs.** For each pair of built-in formats, write a
  test asserting that `diffTemplates` reports the expected differences. That
  catches a future format that silently becomes identical to another.
- **User manual:** add a "Changing a script's format" section covering what
  changes, what doesn't, Add Act Structure, and Undo. Use platform-neutral
  wording.
- **What's New:** one item in the next release's entry.
- **Translations:** every new string goes in every `frontend/src/locales/*`.

## Files touched

| File | Change |
|---|---|
| `frontend/src/utils/templateDiff.ts` | new: compare two templates against the current doc |
| `frontend/src/utils/actStructure.ts` | new: compute act break insertions |
| `frontend/src/components/ActStructureDialog.tsx` | new: choose and adjust act breaks |
| `frontend/src/components/TemplateSelectDialog.tsx` | preview list, "Add act structure" entry, copy checkbox, undo snapshot |
| `frontend/src/stores/formattingTemplateStore.ts` | remember previous template for Undo |
| `frontend/src/components/MenuBar.tsx` | Format menu entries; What's New |
| `frontend/src/locales/*/templates.json` | new strings, rewritten hint |
| user manual | new section |
| tests | `templateDiff`, `actStructure`, system format pair audit |

## Order and size

| Phase | Size | Ship |
|---|---|---|
| 1 — Preview + toast + wording | S | Next beta |
| 2 — Add Act Structure | M | Next beta, with 1 |
| 3 — Undo (option A) | S | With 1–2 if time allows, else following beta |
| 4 — Apply to a copy | S–M | Later, on demand |
