import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { PageLayout } from '../stores/editorStore';
import { resolveMoresContds } from '../stores/editorStore';
import { elementIdOf as getElementId, singleLine } from '../utils/nodeText';
import { editsAtCaret } from './editAtCaret';
// Line counting lives with the PDF exporter's word wrapper — the two must
// agree exactly or the editor paginates differently from the exported file.
import { SPLIT_PARAGRAPH_TYPES, paragraphFragments, originalTextOffset } from '../utils/paragraphPagination';
import { getTextLines } from '../utils/wrapText';
import { firstLineColumns, fittedFirstLineIndents, withFirstLineIndent } from '../utils/firstLineIndent';
import { fontScaleOf, scaledCpl } from '../utils/fontScale';
import { besideSpeechIds, columnCharsPerLine, continuesBesideName, templateColumns, type BesideRuleSource, type ElementColumns } from '../utils/speechBeside';
import { DEFAULT_SPACE_BEFORE, buildSpaceBefore, getSpaceBefore, type SpaceBeforeSource } from '../utils/elementSpacing';
import { lineMultiplierFor, normalizeLineSpacing } from '../utils/lineSpacing';
import { findTitlePageRegion, titlePageNodeInfo } from '../utils/titlePageRegion';
import { customTitleBlockLines } from '../utils/customTitlePage';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { isNonPrintingType } from '../utils/nonPrinting';
import { branchTargets, withTarget } from '../utils/branches';
import { activeTargetStyle } from '../utils/branchTargetStyle';
import { laysItselfOut, templateBreakApplies, withLayoutBreaks } from '../utils/pageBreaks';
import { actScenesByPage, pageOfFromBreaks, usesActScenePage, type ActScene } from '../utils/actScenePages';
import { lockedPageLabels, lockedPageOf, startPages, startsLockedPage, type PageAnchor } from '../utils/lockedPages';
import {
  dualDialogueLineCount, dualRows, dualContinuations, fitDualRows,
  dualCellPosition, dualRefsInRows, dualChildBounds, type DualColumns,
} from '../utils/dualDialogue';
import {
  buildEndnotePages,
  packFootnotePage,
  type FootnotePlan,
  type EndnotePage,
  type NoteSlice,
} from '../utils/footnotes';

export const paginationPluginKey = new PluginKey('pagination');

/** Template hints that influence pagination — supplied by the active FormattingTemplate. */
export interface TemplateHints {
  /** Element ids that must start on a new page (e.g. sitcom: every sceneHeading). */
  forceBreakBefore: Set<string>;
  /** Per-element line-height multiplier (e.g. dialogue: 2.0 for double-spaced sitcom). */
  lineHeightMultiplier: Record<string, number>;
  /**
   * Script-wide line spacing (Format › Line Spacing), multiplying the
   * per-element value. Absent means Standard. Never read directly: go through
   * `lineMultiplierFor`, which exempts the title page, dual dialogue and the
   * rest, and rounds to the eighths the screen can draw exactly.
   */
  lineSpacing?: number;
  /**
   * Blank lines before each element, from the template's per-element
   * `marginTop`. Previously pagination used a hardcoded map, so a template that
   * changed an element's spacing moved it on screen but not in the page count.
   */
  spaceBefore: Record<string, number>;
  /** First-line indent in inches, per element (utils/firstLineIndent). */
  firstLineIndent?: Record<string, number>;
  /**
   * The template's own column per element, when it lays speeches beside the
   * name (utils/speechBeside). Absent: every element wraps on the standard
   * screenplay columns, as it always has.
   */
  columns?: ElementColumns;
  /** Speech elements that start on the character name's line. Absent or empty: none. */
  besideSpeech?: Set<string>;
}

const EMPTY_HINTS: TemplateHints = {
  forceBreakBefore: new Set(),
  lineHeightMultiplier: {},
  lineSpacing: 1,
  spaceBefore: DEFAULT_SPACE_BEFORE,
};

/** Source shape for hints — the subset of FormattingTemplate pagination cares about. */
export interface HintSource extends SpaceBeforeSource {
  forceBreakBefore?: string[];
  lineHeightMultiplier?: Record<string, number>;
  lineSpacing?: number;
  firstLineIndent?: Record<string, number>;
  rules?: Record<string, ({ marginTop?: number } & BesideRuleSource) | undefined>;
}

// computeBreaks runs on every doc change, so cache the derived Set per template
// object rather than rebuilding it on each keystroke.
const hintCache = new WeakMap<object, TemplateHints>();

const layoutHintCache = new WeakMap<TemplateHints, { key: string; hints: TemplateHints }>();

/** The hints with the script's own page breaks (PageLayout.pageBreaksBefore) added. */
function hintsWithLayoutBreaks(hints: TemplateHints, layout: PageLayout): TemplateHints {
  const merged = withLayoutBreaks(hints.forceBreakBefore, layout);
  if (merged === hints.forceBreakBefore) return hints;
  const key = [...merged].join('\u0000');
  const cached = layoutHintCache.get(hints);
  if (cached?.key === key) return cached.hints;
  const next = { ...hints, forceBreakBefore: merged };
  layoutHintCache.set(hints, { key, hints: next });
  return next;
}

/** Derive pagination hints from a formatting template (memoized per template object). */
export function buildTemplateHints(tpl: HintSource | null | undefined): TemplateHints {
  if (!tpl) return EMPTY_HINTS;
  const cached = hintCache.get(tpl as object);
  if (cached) return cached;
  const hints: TemplateHints = {
    forceBreakBefore: new Set(tpl.forceBreakBefore ?? []),
    lineHeightMultiplier: tpl.lineHeightMultiplier ?? {},
    lineSpacing: normalizeLineSpacing(tpl.lineSpacing),
    spaceBefore: buildSpaceBefore(tpl),
    ...(tpl.firstLineIndent ? { firstLineIndent: fittedFirstLineIndents(tpl) } : {}),
  };
  const columns = templateColumns(tpl);
  if (columns) {
    hints.columns = columns;
    hints.besideSpeech = besideSpeechIds(tpl);
  }
  hintCache.set(tpl as object, hints);
  return hints;
}

/**
 * Hints for the active template with any per-document spacing override applied.
 *
 * Use this, not `buildTemplateHints`, anywhere a real open document is being
 * paginated. `buildTemplateHints` is memoized on the template object and
 * deliberately knows nothing about document state, so an override would never
 * invalidate its cache.
 */
export function activeTemplateHints(): TemplateHints {
  try {
    const tpl = useFormattingTemplateStore.getState().getActiveTemplate();
    return { ...buildTemplateHints(tpl), spaceBefore: getSpaceBefore() };
  } catch (err) {
    console.warn('[pagination] could not read template hints', err);
    return EMPTY_HINTS;
  }
}

/** The columns of a dual-dialogue node, for {@link dualDialogueLineCount}. */
function pmDualColumns(node: PmNode): DualColumns {
  const columns: DualColumns = [];
  node.forEach((column) => {
    const children: DualColumns[number] = [];
    column.forEach((child) => children.push({ type: child.type.name, text: child.textContent }));
    columns.push(children);
  });
  return columns;
}

const LINE_HEIGHT_PT = 12;

// Final Draft Courier ≈ 10.33 chars/inch
const FD_CPI = 10.33;

// Final Draft absolute indents from page edge (inches)
const FD_INDENTS: Record<string, [number, number]> = {
  sceneHeading: [1.50, 7.50], action: [1.50, 7.50], character: [3.50, 7.50],
  dialogue: [2.50, 6.00], parenthetical: [3.00, 5.50], transition: [5.50, 7.50],
  general: [1.50, 7.50], shot: [1.50, 7.50], newAct: [1.50, 7.50],
  endOfAct: [1.50, 7.50], lyrics: [2.50, 6.00], showEpisode: [1.50, 7.50],
  castList: [1.50, 7.50],
};

export const CHARS_PER_LINE: Record<string, number> = {};
for (const [type, [l, r]] of Object.entries(FD_INDENTS)) {
  CHARS_PER_LINE[type] = Math.round((r - l) * FD_CPI);
}

/** Characters to a line for an element, at the script's font size. */
export function charsPerLine(typeName: string, scale: number): number {
  const indents = FD_INDENTS[typeName];
  return scaledCpl(CHARS_PER_LINE[typeName] || 62, scale, indents ? indents[1] - indents[0] : 6);
}

/**
 * Characters to a line for an element under these hints: the template's own
 * column when it has opted into its own columns (utils/speechBeside), the
 * standard screenplay column otherwise.
 */
export function charsPerLineFor(hints: TemplateHints, typeName: string, elementId: string, scale: number): number {
  const column = hints.columns?.[elementId];
  if (!column) return charsPerLine(typeName, scale);
  return scaledCpl(columnCharsPerLine(column), scale, column[1] - column[0]);
}

/** A speech element placed beside its character name, and how tall the name is. */
export interface BesidePlacement {
  /** Index of the speech element among the document's top-level blocks. */
  index: number;
  offset: number;
  nodeSize: number;
  /** The name's height in 12pt lines, line spacing included. */
  nameLines: number;
}

/**
 * Every speech element that starts on its character name's line
 * (utils/speechBeside): the first Parenthetical, Dialogue or Lyrics straight
 * after a Character, when the template puts it there. Notes and Sections in
 * between print nothing, so they do not separate the two.
 */
export function besidePlacements(doc: PmNode, hints: TemplateHints, scale: number): BesidePlacement[] {
  const ids = hints.besideSpeech;
  if (!ids || ids.size === 0) return [];
  const out: BesidePlacement[] = [];
  let name: PmNode | null = null;
  doc.forEach((node, offset, index) => {
    const typeName = node.type.name;
    if (isNonPrintingType(typeName)) return;
    // A speech that opens a page of its own cannot also sit on the name's line.
    const opensPage = node.attrs?.startsNewPage === true || startsLockedPage(node.attrs) || hints.forceBreakBefore.has(typeName);
    if (name && ids.has(typeName) && !opensPage) {
      out.push({ index, offset, nodeSize: node.nodeSize, nameLines: nameLinesOf(name, hints, scale) });
    }
    name = typeName === 'character' ? node : null;
  });
  return out;
}

/** A character name's height in 12pt lines, on its own column. */
function nameLinesOf(node: PmNode, hints: TemplateHints, scale: number): number {
  const elementId = getElementId(node);
  const text = withFirstLineIndent(node.textContent || '', firstLineColumns(hints, elementId, scale));
  const lines = getTextLines(text, charsPerLineFor(hints, node.type.name, elementId, scale));
  return lines * lineMultiplierFor(hints, node.type.name, elementId);
}

// Space before each element now comes from the template, via
// hints.spaceBefore — see utils/elementSpacing.ts for the defaults.

const DIALOGUE_BLOCK_TYPES = new Set(['dialogue', 'parenthetical', 'lyrics']);

/**
 * Page metrics in lines and pixels.
 *
 * `sepHeightPx` is the height of the visual gap BETWEEN pages — bottom margin,
 * workspace gap, top margin. Footnote height must never be added to it: a
 * footnote lives inside the page's content area, and it is paid for by
 * `computeBreaks` reporting fewer `linesOnPage`. Adding it here as well would
 * charge for the same space twice, and would shift both the decoration margin
 * and the overlay measurement that reads it back.
 */
export function getPageMetrics(layout: PageLayout) {
  const contentHeightPt = layout.pageHeight * 72 - layout.topMargin - layout.bottomMargin;
  // A script set larger or smaller than 12pt has taller or shorter lines, so
  // the page holds fewer or more of them (#270).
  const scale = fontScaleOf(layout);
  const linePt = LINE_HEIGHT_PT * scale;
  const linesPerPage = Math.floor(contentHeightPt / linePt + 1e-9);
  const lineHeightPx = linePt * (96 / 72);
  const pageContentPx = linesPerPage * lineHeightPx;
  // A page holds a whole number of lines. At 12pt that leaves nothing over on
  // the standard sheet; at another size it can leave a few points, which belong
  // to the gap between sheets — otherwise every page ends that much early and
  // the sheets drift off the page breaks (#270). Left out at 12pt so a script at
  // the standard size lays out exactly as it always has.
  const leftoverPx = scale === 1 ? 0 : (contentHeightPt - linesPerPage * linePt) * (96 / 72);
  const sepHeightPx = Math.round(
    (layout.bottomMargin / 72) * 96 + 40 + (layout.topMargin / 72) * 96 + leftoverPx
  );
  const contentStartPx = (layout.topMargin / 72) * 96;
  return { linesPerPage, pageContentPx, sepHeightPx, contentStartPx, lineHeightPx };
}

export interface BreakInfo {
  nodeIndex: number;
  /** Visual row inside an oversized dual block; never a source-document split. */
  dualRow?: number;
  offset: number;
  nodeSize: number;
  /** UTF-16 offset inside the unchanged paragraph, for a layout-only page turn. */
  contentOffset?: number;
  pageNumber: number;
  linesOnPage: number;
  isDialogueSplit: boolean;
  characterName: string;
  /**
   * For a dialogue split in a format that sets the speech beside the name: the
   * name's column, in inches from the page's left edge, when the continued
   * speech starts on the "NAME (CONT'D)" line (utils/speechBeside
   * `continuesBesideName`). The CONT'D then costs no line of its own, and the
   * (MORE) and CONT'D labels are drawn in that column. Absent otherwise.
   */
  contdBeside?: [number, number];
  /** True for the break that separates the title page from the script body.
   *  The title page is its own unnumbered page and is not part of the script
   *  page count, so this break does not consume a page number. */
  isTitlePage: boolean;
}

/** Which printing notes a page carries, and what it spilled onto the next. */
export interface FootnotePageAssignment {
  pageNumber: number;
  /** Notes whose reference lands on this page. */
  noteIds: string[];
  /** Lines carried IN from the previous page, for a note too tall to fit. */
  carryLines: number;
  /**
   * Exactly what to draw at this page's foot, already clipped to the room
   * reserved. A note longer than the page continues on the next one rather
   * than overflowing into the script.
   */
  slices: NoteSlice[];
}

export interface PaginationState {
  pageCount: number;
  breaks: BreakInfo[];
  /** Only present when notes are printing; every existing consumer ignores it. */
  footnotePages?: FootnotePageAssignment[];
  /** Present only in endnote mode: the extra sheets at the end of the script.
   *  They are counted in `pageCount`, so the status bar, the header/footer
   *  `{pages}` field and the PDF all agree without any further plumbing. */
  endnotePages?: EndnotePage[];
  /** Present only while pages are locked: the printed label of every page,
   *  index 0 being script page 1 (see utils/lockedPages). */
  pageLabels?: string[];
  /** Present only when a header or footer prints `{act-scene-page}`: the act
   *  and scene at the top of each script page, index 0 being page 1. */
  actScenes?: ActScene[];
}

/** True when two break sets would place content differently on the page. */
function breaksDiffer(a: PaginationState, b: PaginationState): boolean {
  if (a.breaks.length !== b.breaks.length) return true;
  for (let i = 0; i < a.breaks.length; i++) {
    if (a.breaks[i].contentOffset !== b.breaks[i].contentOffset) return true;
    if (a.breaks[i].offset !== b.breaks[i].offset || a.breaks[i].dualRow !== b.breaks[i].dualRow) return true;
    if (a.breaks[i].linesOnPage !== b.breaks[i].linesOnPage) return true;
  }
  return false;
}

/** Positions and node sizes shift during typing even when page geometry does not. */
function sameOrdinaryBreakGeometry(a: PaginationState, b: PaginationState): boolean {
  if (a.pageCount !== b.pageCount || a.breaks.length !== b.breaks.length) return false;
  if (a.pageLabels?.length !== b.pageLabels?.length
    || a.pageLabels?.some((label, index) => label !== b.pageLabels?.[index])) return false;
  return a.breaks.every((old, index) => {
    const next = b.breaks[index];
    // Internal paragraph/dual grids need their own rebuilt line widgets.
    if (old.contentOffset !== undefined || next.contentOffset !== undefined
      || old.dualRow !== undefined || next.dualRow !== undefined) return false;
    return old.nodeIndex === next.nodeIndex && old.pageNumber === next.pageNumber
      && old.linesOnPage === next.linesOnPage && old.isDialogueSplit === next.isDialogueSplit
      && old.characterName === next.characterName && old.isTitlePage === next.isTitlePage
      && old.contdBeside?.[0] === next.contdBeside?.[0] && old.contdBeside?.[1] === next.contdBeside?.[1];
  });
}

/** Ordinary typing/deletion inside one top-level text block, never structural edits. */
function isSimpleTextEdit(tr: Transaction): boolean {
  if (tr.steps.length !== 1 || tr.getMeta('forceRepaginate')) return false;
  const step = tr.steps[0];
  if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
  const from = tr.before.resolve(step.from), to = tr.before.resolve(step.to);
  if (from.depth !== 1 || !from.sameParent(to) || !from.parent.isTextblock) return false;
  let textOnly = true;
  step.slice.content.forEach(node => { if (!node.isText) textOnly = false; });
  return textOnly;
}

/** Nearest scrollable ancestor — the editor scrolls inside a pane, not the window. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement || null;
  while (node) {
    const { overflowY } = getComputedStyle(node);
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** Is the caret inside the visible area of the scrolling pane? */
function caretVisible(view: EditorView): boolean {
  try {
    const coords = view.coordsAtPos(view.state.selection.head);
    const pane = scrollParent(view.dom as HTMLElement);
    const box = pane
      ? pane.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight } as DOMRect;
    return coords.top >= box.top && coords.bottom <= box.bottom;
  } catch {
    // Position not renderable yet — treat as visible so we never scroll blindly.
    return true;
  }
}

export function createPaginationPlugin(
  onUpdate: (state: PaginationState) => void,
  getLayout: () => PageLayout,
  getHints: () => TemplateHints = () => EMPTY_HINTS,
  // Read fresh at compute time, like the layout and the template hints. Null
  // whenever nothing prints, which is the common case and costs nothing.
  getFootnotes: () => FootnotePlan | null = () => null,
) {
  // An edit that introduces a page break moves the caret a whole page down, but
  // the transaction's own scrollIntoView ran before these decorations existed —
  // so ProseMirror measured the pre-break position and stayed put. Re-reveal the
  // caret once the margins are actually in the DOM.
  let revealCaret = false;
  // ProseMirror asks for decorations on every view update, caret moves
  // included, and DecorationSet.create walks the whole document. What they are
  // drawn from — the breaks, the document, the layout and the footnote plan —
  // usually hasn't changed since the last time, so neither has the answer.
  let lastDecorations: {
    breaks: PaginationState;
    doc: PmNode;
    layout: PageLayout;
    plan: FootnotePlan | null;
    set: DecorationSet;
  } | null = null;

  return new Plugin({
    key: paginationPluginKey,
    state: {
      init(_, state) {
        const result = computeBreaks(state.doc, getLayout(), getHints(), getFootnotes());
        setTimeout(() => onUpdate(result), 0);
        return result;
      },
      apply(tr, oldState, _oldEditorState, newEditorState) {
        if (!tr.docChanged && !tr.getMeta('forceRepaginate')) return oldState;
        const layout = getLayout(), footnotes = getFootnotes();
        const result = computeBreaks(newEditorState.doc, layout, getHints(), footnotes);
        const last = lastDecorations;
        const mapped = last && last.doc === tr.before && last.breaks === oldState
          && last.layout === layout && last.plan === footnotes && !footnotes
          && isSimpleTextEdit(tr) && sameOrdinaryBreakGeometry(oldState, result);
        if (mapped) {
          // Preserve unchanged decoration branches instead of rebuilding a set
          // over the full document on every key. Mapping follows text offsets.
          lastDecorations = {
            ...last, doc: newEditorState.doc, breaks: result,
            set: last.set.map(tr.mapping, newEditorState.doc),
          };
        }
        // Only for edits at the caret: a template or page-layout repagination,
        // or a version switched from its arrows, must not yank the view around
        // while the writer is looking somewhere else.
        if (tr.docChanged && !mapped && breaksDiffer(oldState, result) && editsAtCaret(tr)) revealCaret = true;
        onUpdate(result);
        return result;
      },
    },

    view() {
      return {
        update(view: EditorView) {
          if (!revealCaret) return;
          revealCaret = false;
          // Wait for the decoration margins to be laid out before measuring.
          requestAnimationFrame(() => {
            if (view.isDestroyed || caretVisible(view)) return;
            // docChanged is false here, so this dispatch cannot re-arm the flag.
            view.dispatch(view.state.tr.setMeta('addToHistory', false).scrollIntoView());
          });
        },
      };
    },
    props: {
      decorations(state) {
        const ps = paginationPluginKey.getState(state) as PaginationState | undefined;
        if (!ps || ps.breaks.length === 0) return DecorationSet.empty;
        const layout = getLayout();
        const footnotes = getFootnotes();
        const last = lastDecorations;
        if (last && last.breaks === ps && last.doc === state.doc && last.layout === layout && last.plan === footnotes) {
          return last.set;
        }
        const set = buildDecorations(state, ps, layout);
        lastDecorations = { breaks: ps, doc: state.doc, layout, plan: footnotes, set };
        return set;
      },
    },
  });

  function buildDecorations(state: EditorState, ps: PaginationState, layout: PageLayout): DecorationSet {
    const { linesPerPage, sepHeightPx, lineHeightPx } = getPageMetrics(layout);
    const scale = fontScaleOf(layout);
    // Only reserve room for the CONT'D label when the marker is actually shown.
    const showDialogueBreakContd = resolveMoresContds(layout).dialogueBreakContd;
    const decos: Decoration[] = [];
    const internalBlocks = new Map(
      ps.breaks.filter((b) => b.contentOffset !== undefined).map((b) => [b.nodeIndex, b.offset]),
    );
    for (const [index, offset] of internalBlocks) {
      const node = state.doc.child(index);
      decos.push(Decoration.node(offset, offset + node.nodeSize, { class: 'sp-paragraph-grid' }));
      const plan = getFootnotes();
      const indent = firstLineColumns(getHints(), getElementId(node), scale);
      const text = withFirstLineIndent(plan ? plan.textWithMarkers(index, node.textContent) : node.textContent, indent);
      const turns = new Set(
        ps.breaks.filter((b) => b.nodeIndex === index).map((b) => b.contentOffset),
      );
      const lines = paragraphFragments(text, charsPerLineFor(getHints(), node.type.name, getElementId(node), scale))
        .flatMap((part) => part.lines);
      for (const line of lines.slice(1)) {
        const from = originalTextOffset(plan, index, Math.max(0, line.from - indent));
        if (turns.has(from) || node.textContent[from - 1] === '\n') continue;
        decos.push(
          Decoration.widget(
            offset + 1 + from,
            () => {
              const br = document.createElement('br');
              // Phone view hides these and lets the column wrap: a 62-column
              // grid on a narrow screen alternated long and short lines.
              br.className = 'sp-paragraph-line';
              br.setAttribute('aria-hidden', 'true');
              return br;
            },
            // A stable key lets ProseMirror keep the same <br> across view
            // updates; without one every line break of an oversized
            // paragraph was rebuilt on each keystroke and caret move.
            { side: -1, key: `sp-paragraph-line-${index}-${from}` },
          ),
        );
      }
    }
    decos.push(...titleRegionDecorations(state.doc, ps.breaks));
    decos.push(...dualDecorations(state.doc, ps.breaks, linesPerPage, sepHeightPx, layout, getFootnotes()));
    for (const brk of ps.breaks) {
      if (brk.dualRow !== undefined) continue;
      const whitespacePx = Math.max(0, linesPerPage - brk.linesOnPage) * lineHeightPx;
      // Dialogue splits need extra space for the CONT'D label on the next page —
      // unless the speech goes on beside it, on the label's own line.
      const contdPx = brk.isDialogueSplit && showDialogueBreakContd && !brk.contdBeside ? lineHeightPx : 0;
      const marginTop = Math.round(whitespacePx + sepHeightPx + contdPx);
      if (brk.contentOffset !== undefined) {
        decos.push(
          Decoration.widget(
            brk.offset + 1 + brk.contentOffset,
            () => {
              const spacer = document.createElement('span');
              spacer.className = 'sp-paragraph-page-break';
              spacer.dataset.pageNumber = String(brk.pageNumber);
              spacer.setAttribute('aria-hidden', 'true');
              spacer.contentEditable = 'false';
              spacer.style.height = `${marginTop}px`;
              return spacer;
            },
            { side: -1, key: `paragraph-page-${brk.pageNumber}-${marginTop}`, ignoreSelection: true },
          ),
        );
        continue;
      }
      decos.push(
        Decoration.node(brk.offset, brk.offset + brk.nodeSize, {
          // No `!important`: an inline declaration already beats every
          // stylesheet rule that sets a margin on these elements, none of
          // which is important either — and leaving it off is what lets
          // the print rules take this filler back out. It is whitespace
          // standing in for the foot of a page, and in print the foot of
          // the page is real.
          style: `margin-top: ${marginTop}px`,
          // Names the first element of each page, so print can break where
          // the editor breaks instead of paginating the flow a second time
          // and putting the page turns somewhere else.
          class: 'sp-page-start',
        })
      );
    }
    return DecorationSet.create(state.doc, decos);
  }
}

/** Class on every top-level block above the title-page break (issue #98). */
export const TITLE_REGION_CLASS = 'sp-title-region';

/**
 * Marks the title-page region so Print can drop it when the writer has asked
 * for a script without one (`.print-skip-title-page .sp-title-region`). Marked
 * by model index rather than by node type: the region takes in the blank
 * spacers and any images above the title, and only the titlePage nodes carry a
 * class of their own. The title-page break is where the body starts, so its
 * nodeIndex is the region's length.
 *
 * A decoration, not a class added to the DOM: ProseMirror's DOM observer
 * treated an added class as a foreign change and redrew the node without it,
 * so the class never stayed and the title page printed regardless.
 */
export function titleRegionDecorations(doc: PmNode, breaks: readonly BreakInfo[]): Decoration[] {
  const titleBreak = breaks.find((b) => b.isTitlePage);
  if (!titleBreak) return [];
  const end = Math.min(titleBreak.nodeIndex, doc.childCount);
  const decos: Decoration[] = [];
  let pos = 0;
  for (let i = 0; i < end; i++) {
    const node = doc.child(i);
    decos.push(Decoration.node(pos, pos + node.nodeSize, { class: TITLE_REGION_CLASS }));
    pos += node.nodeSize;
  }
  return decos;
}

const EMPTY_IDS: string[] = [];

export function computeBreaks(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints = EMPTY_HINTS,
  // Defaulted, so every existing caller and test is untouched — and when it is
  // null not one line below behaves differently from before footnotes existed.
  plan: FootnotePlan | null = null,
): PaginationState {
  let result = computeBreaksUnlabelled(doc, layout, hintsWithLayoutBreaks(hints, layout), plan);
  const labels = lockedLabelsFor(doc, result);
  if (labels) result = { ...result, pageLabels: labels };
  if (usesActScenePage(layout)) {
    const nodes: { type: string }[] = [];
    doc.forEach((node) => { nodes.push({ type: node.type.name }); });
    result = { ...result, actScenes: actScenesByPage(nodes, pageOfFromBreaks(result.breaks), result.pageCount) };
  }
  return result;
}

/**
 * How many pages the script would run with a different line spacing — the
 * figure Format › Line Spacing shows before the writer applies it. The same
 * computation the editor paginates with, so it is the count the status bar
 * will show afterwards, not an estimate.
 */
export function pageCountAtLineSpacing(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints,
  lineSpacing: number,
  plan: FootnotePlan | null = null,
): number {
  return computeBreaks(doc, layout, { ...hints, lineSpacing: normalizeLineSpacing(lineSpacing) }, plan).pageCount;
}

/** Page labels while pages are locked, or null when no block is anchored. */
function lockedLabelsFor(doc: PmNode, result: PaginationState): string[] | null {
  const found: Array<{ index: number; label: string; mid: boolean }> = [];
  const seen = new Set<string>();
  doc.forEach((node, _offset, index) => {
    const a = lockedPageOf(node.attrs);
    // A label seen twice (a block copied with its anchor) counts once.
    if (!a || seen.has(a.label)) return;
    seen.add(a.label);
    found.push({ index, ...a });
  });
  if (found.length === 0) return null;
  const pages = startPages(doc.childCount, result.breaks);
  const anchors: PageAnchor[] = found.map((f) => ({ page: pages[f.index] ?? 1, label: f.label, mid: f.mid }));
  return lockedPageLabels(result.pageCount, anchors);
}

// ProseMirror reuses unchanged paragraph nodes across edits. Cache only their
// grid measurement; text, marker width or column changes invalidate the entry.
const paragraphMeasures = new WeakMap<PmNode, { text: string; cpl: number; lines: number }>();
function measuredParagraphLines(node: PmNode, text: string, cpl: number): number {
  const cached = paragraphMeasures.get(node);
  if (cached?.text === text && cached.cpl === cpl) return cached.lines;
  const lines = getTextLines(text, cpl);
  paragraphMeasures.set(node, { text, cpl, lines });
  return lines;
}

function computeBreaksUnlabelled(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints,
  plan: FootnotePlan | null,
): PaginationState {
  const { linesPerPage } = getPageMetrics(layout);
  const scale = fontScaleOf(layout);

  interface NodeInfo {
    typeName: string;
    elementId: string;
    spaceBefore: number;
    text: string;
    offset: number;
    nodeSize: number;
    lineMul: number;
    fixedLines?: number;
    /**
     * Printed lines of text, before line spacing. Final Draft's rule of two
     * lines of dialogue either side of a page turn counts these — a
     * double-spaced line is still one line of dialogue — and so does the PDF.
     */
    printedLines: number;
    startsNewPage: boolean;
    hasTitleData: boolean;
    sourceIndex: number;
    contentOffset?: number;
    continuation?: boolean;
    noteIds?: string[];
  }
  const nodes: NodeInfo[] = [];
  const titleNodes: ReturnType<typeof titlePageNodeInfo>[] = [];
  const titleWidth = layout.pageWidth - layout.leftMargin - layout.rightMargin;
  let isFirst = true;
  let hasFragments = false;
  const targets = branchTargets(doc, activeTargetStyle());
  doc.forEach((node, offset, index) => {
    const typeName = node.type.name;
    const customTitle = node.attrs.tpCustom === true
      && (typeName === 'titlePage' || typeName === 'screenplayImage');
    const elementId = getElementId(node);
    const sb = isFirst ? 0 : (hints.spaceBefore[elementId] ?? 0);
    const lineMul = lineMultiplierFor(hints, typeName, elementId);
    // Images occupy a fixed estimated number of lines (no text to wrap).
    // Sections and Notes are structure, not script — they never reach the page,
    // so they occupy no lines and claim no space before them. Counted like any
    // other block they would push the page break somewhere the printed script
    // has no element at all, and the page count on screen would stop matching
    // the PDF.
    const nonPrinting = isNonPrintingType(typeName);
    const fixedLines = nonPrinting
      ? 0
      : customTitle
        ? customTitleBlockLines(node, titleWidth) / scale
        : typeName === 'screenplayImage'
        ? Math.max(1, Number(node.attrs?.heightLines) || 8)
        : typeName === 'dualDialogue'
          // Two speeches side by side: as deep as the deeper column, not as
          // deep as both run together, which is what measuring the node's own
          // textContent came to. See utils/dualDialogue.
          ? dualDialogueLineCount(pmDualColumns(node))
          : undefined;
    // A bracketed marker is ordinary inline text and so occupies cells in the
    // character grid; a superscript one overhangs and occupies none. Either way
    // the placeholder count matches exactly what the PDF will wrap, which is
    // what keeps the page count on screen equal to the page count in the file.
    // Where a choice leads is printed after it (utils/branches).
    const rawText = withTarget(node.textContent || '', targets.get(offset));
    // A first-line indent is measured as leading spaces; offsets into the
    // measured text step back over them to reach the paragraph's own.
    const indent = firstLineColumns(hints, elementId, scale);
    const markedText = withFirstLineIndent(plan ? plan.textWithMarkers(index, rawText) : rawText, indent);
    const sourceOffset = (measured: number) => originalTextOffset(plan, index, Math.max(0, measured - indent));
    // Detailed offsets are allocated only for a paragraph taller than a page.
    const textLines =
      fixedLines ?? measuredParagraphLines(node, markedText, charsPerLineFor(hints, typeName, elementId, scale));
    const measuredLines = fixedLines ?? textLines * lineMul;
    const cueLines =
      (typeName === 'dialogue' || typeName === 'lyrics') && resolveMoresContds(layout).dialogueBreakContd
        ? 1 : 0;
    const split =
      fixedLines === undefined && SPLIT_PARAGRAPH_TYPES.has(typeName) &&
      measuredLines + cueLines > linesPerPage;
    const titleInfo = titlePageNodeInfo(typeName, rawText, node.attrs);
    const base = {
      typeName,
      elementId,
      spaceBefore: nonPrinting || customTitle ? 0 : sb,
      text: markedText,
      offset,
      nodeSize: node.nodeSize,
      lineMul,
      fixedLines: fixedLines ?? measuredLines,
      printedLines: textLines,
      startsNewPage: node.attrs?.startsNewPage === true || startsLockedPage(node.attrs),
      hasTitleData: titleInfo.hasTitleData,
      sourceIndex: index,
    };
    titleNodes.push(titleInfo);
    if (!split) nodes.push(base);
    else {
      hasFragments = true;
      const parts = paragraphFragments(markedText, charsPerLineFor(hints, typeName, elementId, scale));
      parts.forEach((fragment, part) => {
        const from = sourceOffset(fragment.from);
        const to = sourceOffset(fragment.to);
        const noteIds = plan
          ? (plan.refsByNode.get(index) ?? [])
              .filter(
                (ref) =>
                  (ref.charOffset > from || part === 0) &&
                  ref.charOffset <= to &&
                  plan.footnoteIds.has(ref.noteId),
              )
              .map((ref) => ref.noteId)
          : EMPTY_IDS;
        nodes.push({
          ...base,
          contentOffset: from,
          continuation: part > 0,
          noteIds,
          spaceBefore: part > 0 ? 0 : base.spaceBefore,
          text: fragment.text,
          fixedLines: fragment.lines.length * lineMul,
          printedLines: fragment.lines.length,
          startsNewPage: part === 0 && base.startsNewPage,
        });
      });
    }
    // A Note or Section above the first element of the script does not make
    // that element the second thing on the page — nothing was printed before
    // it, so it still gets no space above it, exactly as the exporters lay it
    // out (they never see the non-printing blocks at all).
    if (!nonPrinting) isFirst = false;
  });

  // A speech beside its name (utils/speechBeside) starts on the name's line:
  // lifted by the name's height, and at least as tall as the name, so the pair
  // takes max(name, speech) lines — what the editor draws and the PDF prints.
  if (hints.besideSpeech && hints.besideSpeech.size > 0) {
    const besideAt = new Set(besidePlacements(doc, hints, scale).map((b) => b.index));
    let name: NodeInfo | null = null;
    for (const n of nodes) {
      if (isNonPrintingType(n.typeName)) continue;
      if (name && !n.continuation && besideAt.has(n.sourceIndex)) {
        const nameLines = name.fixedLines ?? 0;
        n.spaceBefore = -nameLines;
        n.fixedLines = Math.max(nameLines, n.fixedLines ?? 0);
      }
      name = n.typeName === 'character' && !n.continuation ? n : null;
    }
  }

  const breaks: BreakInfo[] = [];
  const footnotePages: FootnotePageAssignment[] = [];
  // Notes committed to the page being filled, and any footnote lines spilled
  // onto it by a block on the page before. The page being filled is always
  // `pageNumber - 1`.
  let pageNotes: string[] = EMPTY_IDS;
  /** Parts of a note still to be drawn, continuing onto the next page. */
  let pendingSlices: NoteSlice[] = [];
  /** Footnote text left over once the script has run out of pages. */
  let tailSlices: NoteSlice[] = [];
  let carryLines = 0;
  let lineCount = 0;
  let pageNumber = 2;
  let i = 0;
  /** What a (CONT'D) costs the page it opens — nothing when it is not shown. */
  const mores = resolveMoresContds(layout);
  const contdLine = mores.dialogueBreakContd ? 1 : 0;
  const nameColumn = hints.columns?.character;
  const nameCpl = charsPerLineFor(hints, 'character', 'character', scale);
  /**
   * The name's column when a speech continued at an element of `typeName`
   * starts on its "NAME (CONT'D)" line (utils/speechBeside) — the label then
   * costs nothing, the speech's own lines being the page's first. Undefined
   * keeps the label on a line of its own, as in every other format.
   */
  const contdBesideAt = (speaker: string, typeName: string): [number, number] | undefined =>
    mores.dialogueBreakContd && nameColumn
      && continuesBesideName(hints.besideSpeech, typeName, `${speaker} ${mores.contdText}`, nameCpl)
      ? nameColumn : undefined;

  /**
   * How many lines an element occupies — its own measure, read the same way
   * wherever the page is being filled. An image is a fixed block, a Section or
   * Note is nothing at all, and everything else is its wrapped text.
   */
  const linesOf = (n: NodeInfo): number => (
    n.fixedLines !== undefined
      ? n.fixedLines
      : getTextLines(n.text, charsPerLineFor(hints, n.typeName, n.elementId, scale)) * n.lineMul
  );

  /**
   * The next element that reaches the page, from `from` onwards.
   *
   * Sections and Notes are invisible to the page, so they have to be invisible
   * to the grouping too: the exporters never see them at all, and a Note
   * dropped between a scene heading and its action used to leave the heading
   * grouped with nothing and orphaned at the page foot in the editor alone.
   */
  const nextPrinting = (from: number): number => {
    let j = from;
    while (j < nodes.length && isNonPrintingType(nodes[j].typeName)) j++;
    return j;
  };
  // Title page handling: the leading title-page region forms a separate,
  // unnumbered page, and the script body starts on a fresh one after it.
  //
  // The region is resolved by the same helper the PDF and DOCX exporters use, so
  // the break the writer sees on screen is the break they get in the file — the
  // two used to part company as soon as anything sat above the title (#52).
  const titleRegion = findTitlePageRegion(titleNodes);
  const bodyStart = nodes.findIndex((node) => node.sourceIndex >= titleRegion.length);
  const titleRegionLength = titleRegion.isReal ? (bodyStart < 0 ? nodes.length : bodyStart) : 0;
  // The title page is laid out on its own 12pt grid (its spacer lines are how
  // the title is positioned) and the exporters draw it that way whatever the
  // line spacing, so nothing in the region is opened up.
  for (let t = 0; t < titleRegionLength; t++) {
    const n = nodes[t];
    if (n.lineMul !== 1) {
      n.fixedLines = n.printedLines;
      n.lineMul = 1;
    }
  }
  let titleBroken = false;

  while (i < nodes.length) {
    const node = nodes[i];

    if (!titleBroken && titleRegionLength > 0 && i >= titleRegionLength && lineCount > 0) {
      // First script element after the title page → start it on a fresh page.
      // pageNumber stays at its current value (the title page does not consume a
      // number); the body's first page remains the implicit unnumbered page 1.
      titleBroken = true;
      // The title page is not script: nothing anchored above the break prints,
      // and the body's first page starts with a clean slate.
      pageNotes = EMPTY_IDS;
      carryLines = 0;
      breaks.push({
        nodeIndex: i,
        offset: node.offset, nodeSize: node.nodeSize,
        pageNumber: 1, linesOnPage: lineCount,
        isDialogueSplit: false, characterName: '', isTitlePage: true,
      });
      lineCount = 0; // fall through and lay this node out at the top of the body page
      // At the top of a page, so no space above it — the break decoration
      // replaces that element's margin on screen, and the exporters draw it
      // flush with the top margin. Counting the space here made the body's
      // first page a line or two shorter than the one in the file. It is the
      // first element that actually prints: a Note above it takes no space in
      // either, so the space would simply move down onto the next one.
      const firstBody = nextPrinting(i);
      if (firstBody < nodes.length) nodes[firstBody].spaceBefore = 0;
    }

    const textLines = linesOf(node);
    const totalLines = node.spaceBefore + textLines;

    // An element that must open its own page can never be absorbed into the
    // block above it — doing so would skip past it and its break would never be
    // evaluated (e.g. a scene heading swallowing the act that follows it).
    const opensOwnPage = (n: NodeInfo) =>
      !n.continuation && (n.startsNewPage || hints.forceBreakBefore.has(n.elementId));

    // Build character+dialogue block
    let blockLines = totalLines;
    let blockEnd = i;
    /**
     * The character node of the speech in this block, if it is one — `i`
     * itself, or the element after a scene heading that introduces it. Only a
     * speech can be split across a page turn, and only after its character
     * name.
     */
    let speechAt = -1;
    let oversizedSpeech = false;

    const partner = nextPrinting(i + 1);
    if (node.typeName === 'character' && partner < nodes.length) {
      speechAt = i;
    } else if (node.typeName === 'sceneHeading' && partner < nodes.length
               && !opensOwnPage(nodes[partner]) && !laysItselfOut(nodes[partner].typeName)) {
      const nn = nodes[partner];
      blockLines += nn.spaceBefore + linesOf(nn);
      blockEnd = partner;
      // A heading whose next element is a character keeps the whole speech
      // with it, not just the name. Grouping it with the name alone skipped
      // past the character, so the speech never went through the rule that
      // keeps two lines of dialogue under it, and a page could end on a
      // character name with nothing said (issue #123).
      if (nn.typeName === 'character' && nextPrinting(partner + 1) < nodes.length) speechAt = partner;
    }

    if (speechAt >= 0) {
      let j = nextPrinting(speechAt + 1);
      while (j < nodes.length && DIALOGUE_BLOCK_TYPES.has(nodes[j].typeName) && !opensOwnPage(nodes[j])) {
        oversizedSpeech ||= nodes[j].continuation === true;
        blockLines += nodes[j].spaceBefore + linesOf(nodes[j]);
        blockEnd = j;
        j = nextPrinting(j + 1);
      }
      // Nothing was said after all — there is no speech to split.
      if (blockEnd === speechAt) speechAt = -1;
    }

    /**
     * A speech of several paragraphs that is taller than a whole page even
     * with its name at the top of one. Moving it to the next page whole is
     * not enough: it has to turn again there, or the page holds more lines
     * than it has and the PDF draws the rest below the foot of the sheet. An
     * oversized single paragraph (`oversizedSpeech`) already gets this retry;
     * this is the same for a speech whose paragraphs are each short.
     */
    const tallSpeech = speechAt >= 0 && !oversizedSpeech && blockLines - node.spaceBefore > linesPerPage;

    // Force break: the template can require certain elements to start a new page
    // (e.g. sitcom sceneHeading, TV newAct), or the writer can flag a single
    // element manually via Format → Start On New Page.
    let before = i - 1;
    while (before >= 0 && isNonPrintingType(nodes[before].typeName)) before--;
    const forceBreak = lineCount > 0
      && !node.continuation && (node.startsNewPage || (hints.forceBreakBefore.has(node.elementId)
        && templateBreakApplies(node.elementId, nodes[before]?.elementId, hints.forceBreakBefore)));

    // Lines this page still has for script, once room is held back for the
    // footnotes it would then be carrying.
    //
    // The block's OWN notes are included before deciding whether it fits. That
    // is what stops this oscillating: if the block plus its notes will not fit,
    // the block moves to the next page and takes its notes with it, so the
    // reservation returns to exactly what it was before the block was
    // considered. Nothing is ever un-committed, so there is no cycle to enter
    // and no iteration to cap.
    const inTitleRegion = i < titleRegionLength;
    const notesFor = (from: number, to: number): string[] => {
      if (!plan || inTitleRegion) return EMPTY_IDS;
      if (!hasFragments) return plan.notesForNodes(from, to);
      return [...new Set(nodes.slice(from, to + 1).flatMap((n) =>
        n.noteIds ?? plan.notesForNodes(n.sourceIndex, n.sourceIndex),
      ))];
    };
    const capacityWith = (extra: readonly string[]): number => {
      if (!plan) return linesPerPage;
      const all = extra.length > 0 ? pageNotes.concat(extra) : pageNotes;
      return linesPerPage - plan.reserveLines(carryLines, all, linesPerPage);
    };

    /**
     * Close the page being filled: work out exactly what fits at its foot, and
     * hand whatever does not to the next one.
     */
    const closePage = (committed: string[]) => {
      if (!plan) return;
      const arriving = committed
        .map((id) => plan.entryById.get(id))
        .filter((e): e is NonNullable<typeof e> => !!e);
      const fill = packFootnotePage(pendingSlices, arriving, linesPerPage);
      footnotePages.push({
        pageNumber: pageNumber - 1,
        noteIds: committed,
        carryLines,
        slices: fill.slices,
      });
      pendingSlices = fill.pending;
      carryLines = fill.pending.reduce((n, q) => n + q.lines, 0);
    };

    // Ordinary dual dialogue remains indivisible. Only a block taller than a
    // complete sheet takes the row path; normal scripts keep their old breaks.
    if (node.typeName === 'dualDialogue' && textLines > linesPerPage) {
      const columns = pmDualColumns(doc.child(node.sourceIndex));
      const rows = dualRows(columns, plan?.refsByNode.get(node.sourceIndex), plan?.markerCells);
      const labels = resolveMoresContds(layout).dialogueBreakContd;
      const refs = plan?.refsByNode.get(node.sourceIndex) ?? [];
      const rowNotes = (from: number, to: number): string[] => {
        if (!plan || inTitleRegion) return EMPTY_IDS;
        return dualRefsInRows(refs, rows, from, to)
          .filter((ref) => plan.footnoteIds.has(ref.noteId))
          .map((ref) => ref.noteId);
      };
      let pendingSpace = lineCount > 0 ? node.spaceBefore : 0;
      const turn = (row: number) => {
        breaks.push({
          nodeIndex: i,
          offset: node.offset,
          nodeSize: node.nodeSize,
          ...(row > 0 ? { dualRow: row } : {}),
          pageNumber,
          linesOnPage: lineCount,
          isDialogueSplit: false,
          characterName: '',
          isTitlePage: false,
        });
        closePage(pageNotes);
        pageNotes = EMPTY_IDS;
        pendingSpace = 0;
        pageNumber++;
        lineCount = row > 0 && labels && dualContinuations(columns, rows, row).size > 0 ? 1 : 0;
      };
      if (forceBreak) turn(0);
      let from = 0;
      while (from < rows.length) {
        let to = fitDualRows(
          columns,
          rows,
          from,
          capacityWith(EMPTY_IDS) - lineCount - pendingSpace,
          labels,
          (end) => capacityWith(rowNotes(from, end)) - lineCount - pendingSpace,
        );
        if (to === from) {
          // Retry on a fresh page; even a pathological multi-line cue must
          // make progress rather than create an unbounded series of sheets.
          if (
            lineCount >
            (from > 0 && labels && dualContinuations(columns, rows, from).size > 0 ? 1 : 0)
          ) {
            turn(from);
            continue;
          }
          to = Math.min(
            rows.length,
            from +
              Math.max(
                1,
                Math.floor(capacityWith(rowNotes(from, from + 1)) - lineCount - (labels ? 1 : 0)),
              ),
          );
        }
        pageNotes = pageNotes.concat(rowNotes(from, to));
        lineCount += pendingSpace + to - from;
        pendingSpace = 0;
        if (to < rows.length) {
          if (labels && dualContinuations(columns, rows, to).size > 0) lineCount++;
          turn(to);
        }
        from = to;
      }
      i++;
      continue;
    }

    const blockNotes = notesFor(i, blockEnd);
    const capacity = capacityWith(blockNotes);

    // A Section or Note prints nothing, so it can no more open a page than
    // fill one. Letting it carry the break put it at the head of the page and
    // left the first element that does print with its space still above it —
    // a line the file does not have, and from there the page ended somewhere
    // else than on screen (issue #123).
    const printsNothing = isNonPrintingType(node.typeName);

    if (!printsNothing && (forceBreak || lineCount + blockLines > capacity) && (lineCount > 0 || oversizedSpeech || tallSpeech)) {

      // Try to split character+dialogue blocks. A forced break is never split —
      // the whole point is that the element opens a page of its own.
      if (!forceBreak && speechAt >= 0) {
        // Everything down to and including the character name: the speech
        // itself, and the scene heading above it when one introduces it. None
        // of it can be divided.
        let charLines = 0;
        for (let h = i; h <= speechAt; h++) {
          charLines += nodes[h].spaceBefore + linesOf(nodes[h]);
        }

        const MIN_DL = 2; // FD: at least 2 lines of dialogue on each side of split

        // The room left shrinks as each accepted line of dialogue brings its own
        // note down with it, so it is recomputed rather than fixed up front.
        // Each candidate is tested against the room remaining AFTER its own note
        // is accounted for, so an acceptance can never be invalidated by a later
        // one — the sequence only ever tightens.
        let fittedNotes = notesFor(i, speechAt);
        let remaining = capacityWith(fittedNotes) - lineCount;

        // Can we fit character + at least 2 lines of dialogue?
        if (remaining >= charLines + MIN_DL) {
          let fittedLines = charLines;
          let fittedDL = 0;
          /**
           * Every paragraph boundary the page could still afford, in the order
           * the page fills. The last one is the fullest page; the earlier ones
           * are what to fall back to when it leaves too little behind.
           */
          const candidates: { lastNode: number; lines: number; dl: number; notes: string[] }[] = [];
          for (let j = speechAt + 1; j <= blockEnd; j++) {
            const dn = nodes[j];
            // A Note between two paragraphs is not a place to turn the page:
            // it prints nothing, so the turn would land on a blank.
            if (isNonPrintingType(dn.typeName)) continue;
            const dnTotal = dn.spaceBefore + linesOf(dn);
            const dnNotes = notesFor(j, j);
            const candNotes = dnNotes.length > 0 ? fittedNotes.concat(dnNotes) : fittedNotes;
            const room = dnNotes.length > 0 ? capacityWith(candNotes) - lineCount : remaining;
            if (fittedLines + dnTotal + (oversizedSpeech ? contdLine : 0) <= room) {
              fittedLines += dnTotal;
              fittedDL += dn.printedLines;
              fittedNotes = candNotes;
              remaining = room;
              candidates.push({ lastNode: j, lines: fittedLines, dl: fittedDL, notes: fittedNotes });
            } else {
              break;
            }
          }

          /** Printed dialogue lines left in this speech after a split following `j`. */
          const linesAfter = (j: number): number => {
            let n = 0;
            for (let k = j + 1; k <= blockEnd; k++) n += nodes[k].printedLines;
            return n;
          };

          // Fullest page first, then back off a paragraph at a time. Filling the
          // page greedily and then testing the minimum ONCE meant a speech whose
          // last paragraph is a single line could not be split at all — the test
          // failed and the whole speech moved to the next page, even though an
          // earlier boundary satisfied it comfortably. Backing off keeps Final
          // Draft's two-lines-a-side rule rather than relaxing it.
          let chosen: typeof candidates[number] | null = null;
          for (let c = candidates.length - 1; c >= 0; c--) {
            const cand = candidates[c];
            if (cand.dl >= MIN_DL && linesAfter(cand.lastNode) >= MIN_DL) { chosen = cand; break; }
          }

          if (chosen) {
            lineCount += chosen.lines;
            const committed = chosen.notes;
            const splitIdx = chosen.lastNode + 1;
            const splitNode = splitIdx < nodes.length ? nodes[splitIdx] : nodes[blockEnd];
            const speaker = singleLine(nodes[speechAt].text);
            const splitBeside = contdBesideAt(speaker, splitNode.typeName);
            breaks.push({
              nodeIndex: Math.min(splitIdx, nodes.length - 1),
              offset: splitNode.offset,
              nodeSize: splitNode.nodeSize,
              pageNumber, linesOnPage: lineCount,
              isDialogueSplit: true,
              // One line by definition — this becomes the (MORE)/(CONT'D)
              // page-break label, which a newline would break. It is the
              // speaker's name, which is not `node` when a scene heading
              // introduced the speech.
              characterName: speaker,
              ...(splitBeside ? { contdBeside: splitBeside } : {}),
              isTitlePage: false,
            });
            if (plan) {
              // `pageNotes` is everything this page owed before the speech that
              // is being split; `committed` is only what the fitted half of that
              // speech brings with it. Closing on `committed` alone threw away
              // every note the rest of the page had already claimed, so a page
              // that ended in a (MORE) printed no footnotes at all.
              closePage(pageNotes.concat(committed));
              pageNotes = EMPTY_IDS;
            }
            pageNumber++;
            // The CONT'D line costs a line only when it is printed. Counting
            // it unconditionally left the continued page a line short of what
            // the PDF drew whenever the writer had turned the label off.
            lineCount = splitBeside ? 0 : contdLine;
            // What is left of the speech, page by page. A speech longer than
            // the sheet turns again — laying the whole remainder out in one
            // run let it run off the bottom of the page on screen while the
            // PDF, which does turn, put the rest somewhere else entirely.
            let pageFirst = splitIdx;
            for (let j = splitIdx; j <= blockEnd && j < nodes.length; j++) {
              const dn = nodes[j];
              const ownNotes = notesFor(j, j);
              const add = j === pageFirst ? linesOf(dn) : dn.spaceBefore + linesOf(dn);
              const moreLines = oversizedSpeech && j < blockEnd ? contdLine : 0;
              if (lineCount + add + moreLines > capacityWith(ownNotes) && j > pageFirst) {
                const turnBeside = contdBesideAt(speaker, dn.typeName);
                breaks.push({
                  nodeIndex: j,
                  offset: dn.offset,
                  nodeSize: dn.nodeSize,
                  pageNumber, linesOnPage: lineCount,
                  isDialogueSplit: true,
                  characterName: speaker,
                  ...(turnBeside ? { contdBeside: turnBeside } : {}),
                  isTitlePage: false,
                });
                if (plan) {
                  closePage(pageNotes);
                  pageNotes = ownNotes;
                }
                pageNumber++;
                // First on its page: no space above it, under the CONT'D — or
                // beside it, on the label's line.
                lineCount = (turnBeside ? 0 : contdLine) + linesOf(dn);
                pageFirst = j;
                continue;
              }
              lineCount += add;
              if (plan && ownNotes.length > 0) pageNotes = pageNotes.concat(ownNotes);
            }
            i = blockEnd + 1;
            continue;
          }
        }
      }

      // A tall speech that already opens its page and still found no place to
      // turn (no boundary leaves two lines on each side) is laid out where it
      // is: a break here would only put an empty page in front of it.
      if (tallSpeech && lineCount === 0 && !forceBreak) {
        lineCount += blockLines - node.spaceBefore;
        if (plan && blockNotes.length > 0) pageNotes = pageNotes.concat(blockNotes);
        i = blockEnd + 1;
        continue;
      }

      // Default: push entire block to next page. The block's notes go with it,
      // which is exactly why the page's reservation is unchanged by having
      // considered it.
      breaks.push({
        nodeIndex: i,
        offset: node.offset, nodeSize: node.nodeSize,
        pageNumber, linesOnPage: lineCount,
        isDialogueSplit: false, characterName: '', isTitlePage: false,
      });
      if (plan) {
        closePage(pageNotes);
        pageNotes = blockNotes;
      }
      pageNumber++;
      if ((oversizedSpeech || tallSpeech) && lineCount > 0) {
        // Retry the speech on the fresh sheet instead of swallowing all its
        // fragments into one overflowing block. Forced breaks are now satisfied.
        lineCount = 0;
        pageNotes = EMPTY_IDS;
        node.spaceBefore = 0;
        continue;
      }
      lineCount = blockLines - node.spaceBefore;
    } else {
      lineCount += blockLines;
      if (plan && blockNotes.length > 0) pageNotes = pageNotes.concat(blockNotes);
    }

    i = blockEnd + 1;
  }

  const mappedBreaks = !hasFragments ? breaks : breaks.map((brk) => {
    const node = nodes[brk.nodeIndex];
    return {
      ...brk,
      nodeIndex: node.sourceIndex,
      offset: node.offset,
      nodeSize: node.nodeSize,
      ...((node.contentOffset ?? 0) > 0 ? { contentOffset: node.contentOffset } : {}),
    };
  });
  if (!plan) return { pageCount: pageNumber - 1, breaks: mappedBreaks };

  // The last page has no break of its own to close it.
  {
    const arriving = pageNotes
      .map((id) => plan.entryById.get(id))
      .filter((e): e is NonNullable<typeof e> => !!e);
    const fill = packFootnotePage(pendingSlices, arriving, linesPerPage);
    footnotePages.push({
      pageNumber: pageNumber - 1, noteIds: pageNotes, carryLines, slices: fill.slices,
    });
    // Whatever is still unfinished has run out of script to continue on, so it
    // finishes on the sheets at the end — which exist, paginate and render —
    // rather than on pages invented here that nothing would draw.
    tailSlices = fill.pending;
  }

  // Sheets at the end carry the anchored notes when they are endnotes, and
  // always carry the general ones — a note attached to the file rather than to
  // a line has no page of its own to sit at the foot of.
  if (plan.endnoteEntries.length > 0 || tailSlices.length > 0) {
    const endnotePages = buildEndnotePages(plan.endnoteEntries, linesPerPage, tailSlices);
    return {
      pageCount: pageNumber - 1 + endnotePages.length,
      breaks: mappedBreaks,
      footnotePages,
      endnotePages,
    };
  }
  return { pageCount: pageNumber - 1, breaks: mappedBreaks, footnotePages };
}

// ── Scene start pages ───────────────────────────────────────────────────

/**
 * The script page each scene heading starts on, one per top-level heading in
 * document order — the page number, not its label: a caller with locked pages
 * reads the label off `pageLabels[page - 1]`.
 *
 * Read off the breaks the editor already drew, so it is the page the writer
 * sees. A break that falls inside a block (a split paragraph or a dual-dialogue
 * row) leaves that block's start on the page before; only a break at the
 * block's very top moves the block itself. Headings before the title-page break
 * are on the title page, which has no number, and report 1.
 */
export function sceneStartPages(doc: PmNode, breaks: readonly BreakInfo[]): number[] {
  return blockStartPages(doc, breaks).filter((_, index) => doc.child(index).type.name === 'sceneHeading');
}

/** The script page each top-level block starts on, as {@link sceneStartPages} reads it. */
export function blockStartPages(doc: PmNode, breaks: readonly BreakInfo[]): number[] {
  const starts: number[] = [];
  let b = 0;
  let page = 1;
  doc.forEach((_node, _offset, index) => {
    // Every break that opens a page at or before this block's top.
    while (b < breaks.length) {
      const brk = breaks[b];
      const atTop = !brk.contentOffset && brk.dualRow === undefined;
      if (brk.nodeIndex < index || (brk.nodeIndex === index && atTop)) {
        page = brk.pageNumber;
        b++;
      } else break;
    }
    starts.push(Math.max(1, page));
  });
  return starts;
}

// ── Scene length computation ────────────────────────────────────────────

/**
 * Compute the length of each scene in pages (decimal).
 * Returns an array of page lengths, one per scene heading in document order.
 */
export function computeSceneLengths(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints = EMPTY_HINTS,
): number[] {
  const { linesPerPage } = getPageMetrics(layout);
  const scale = fontScaleOf(layout);
  const lengths: number[] = [];
  let sceneLines = 0;
  let inScene = false;
  let nodeIdx = 0;
  // A speech beside its name shares the name's lines (utils/speechBeside).
  const beside = new Map(besidePlacements(doc, hints, scale).map((b) => [b.index, b.nameLines]));

  const targets = branchTargets(doc, activeTargetStyle());
  doc.forEach((node, offset, index) => {
    const typeName = node.type.name;
    const elementId = getElementId(node);
    const cpl = charsPerLineFor(hints, typeName, elementId, scale);
    // A Section or Note inside a scene adds nothing to its length, for the same
    // reason it adds nothing to the page: it is never printed.
    const nonPrinting = isNonPrintingType(typeName);
    // In 12pt lines, as the page is filled: an element's lines open up with
    // line spacing, so a scene grows with it — the same answer the page count
    // gives. Keyed by template element id, as computeBreaks keys them, so a
    // custom element gets its own spacing here too.
    const ownLines = nonPrinting
      ? 0
      : getTextLines(withFirstLineIndent(withTarget(node.textContent || '', targets.get(offset)), firstLineColumns(hints, elementId, scale)), cpl)
        * lineMultiplierFor(hints, typeName, elementId);
    const nameLines = beside.get(index);
    const textLines = nameLines === undefined ? ownLines : Math.max(nameLines, ownLines);
    const sb = nameLines !== undefined ? -nameLines
      : nodeIdx === 0 || nonPrinting ? 0 : (hints.spaceBefore[elementId] ?? 0);

    if (typeName === 'sceneHeading') {
      if (inScene) lengths.push(sceneLines / linesPerPage);
      sceneLines = sb + textLines;
      inScene = true;
    } else if (inScene) {
      sceneLines += sb + textLines;
    }
    nodeIdx++;
  });
  if (inScene) lengths.push(sceneLines / linesPerPage);
  return lengths;
}

// ── Page block computation for page preview ─────────────────────────────

export interface PageBlockInfo {
  typeName: string;
  /** Where the block starts on its page, in 12pt lines. */
  lineStart: number;
  /** How much of the page the block fills, in 12pt lines — its printed lines
   *  times `lineHeightMultiplier`. */
  lineCount: number;
  /** How far apart its lines are drawn, in 12pt lines (1 = standard). A
   *  thumbnail draws the block at `16px × lineHeightMultiplier` to match. */
  lineHeightMultiplier: number;
  docPos: number;
  text: string;
}

export interface PageContentInfo {
  pageNumber: number;
  blocks: PageBlockInfo[];
  linesPerPage: number;
}

/**
 * Compute content blocks per page for page-preview thumbnails.
 * Uses the same break algorithm as the pagination plugin for accuracy.
 */
export function computePageBlocks(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints = EMPTY_HINTS,
  plan: FootnotePlan | null = null,
): PageContentInfo[] {
  const { linesPerPage } = getPageMetrics(layout);
  const scale = fontScaleOf(layout);
  const { breaks } = computeBreaks(doc, layout, hints, plan);

  // Collect top-level nodes
  const nodes: { typeName: string; text: string; offset: number; lineMul: number; indent: number; cpl: number }[] = [];
  const targets = branchTargets(doc, activeTargetStyle());
  doc.forEach((node, offset) => {
    nodes.push({
      typeName: node.type.name,
      text: withTarget(node.textContent || '', targets.get(offset)),
      offset,
      lineMul: lineMultiplierFor(hints, node.type.name, getElementId(node)),
      indent: firstLineColumns(hints, getElementId(node), scale),
      cpl: charsPerLineFor(hints, node.type.name, getElementId(node), scale),
    });
  });
  // A speech beside its name starts on the name's line (utils/speechBeside).
  const beside = new Map(besidePlacements(doc, hints, scale).map((b) => [b.index, b.nameLines]));

  if (nodes.length === 0) return [];

  const starts = [
    { pageNumber: 1, nodeIndex: 0, contentOffset: 0, isDialogueSplit: false, dualRow: undefined as number | undefined, contdBeside: undefined as [number, number] | undefined },
    ...breaks.map((brk) => ({ ...brk, contentOffset: brk.contentOffset ?? 0 })),
  ];
  const grids = new Map<number, number[]>();
  for (const turn of breaks) {
    if (turn.contentOffset === undefined || grids.has(turn.nodeIndex)) continue;
    const node = nodes[turn.nodeIndex];
    const marked = withFirstLineIndent(plan ? plan.textWithMarkers(turn.nodeIndex, node.text) : node.text, node.indent);
    const lines = paragraphFragments(marked, node.cpl)
      .flatMap((part) => part.lines);
    grids.set(turn.nodeIndex, lines.map((line) =>
      originalTextOffset(plan, turn.nodeIndex, Math.max(0, line.from - node.indent))));
  }
  const pages: PageContentInfo[] = [];
  for (let page = 0; page < starts.length; page++) {
    const start = starts[page];
    const end = starts[page + 1];
    const blocks: PageBlockInfo[] = [];
    const columns = start.dualRow === undefined ? null : pmDualColumns(doc.child(start.nodeIndex));
    const continued = columns && dualContinuations(
      columns,
      dualRows(columns, plan?.refsByNode.get(start.nodeIndex), plan?.markerCells),
      start.dualRow!,
    ).size > 0;
    // A speech continued beside its CONT'D starts on the label's line (utils/speechBeside).
    let lineOnPage = ((start.isDialogueSplit && !start.contdBeside) || continued) && resolveMoresContds(layout).dialogueBreakContd ? 1 : 0;
    let firstPrinting = true;
    for (let index = start.nodeIndex; index < nodes.length; index++) {
      if (end && (index > end.nodeIndex || (index === end.nodeIndex && end.contentOffset === 0 && end.dualRow === undefined)))
        break;
      const node = nodes[index];
      const from = index === start.nodeIndex ? start.contentOffset : 0;
      const to = end && index === end.nodeIndex ? end.contentOffset : node.text.length;
      const dual = node.typeName === 'dualDialogue'
        ? dualRows(pmDualColumns(doc.child(index)), plan?.refsByNode.get(index), plan?.markerCells) : null;
      const rowFrom = index === start.nodeIndex ? start.dualRow ?? 0 : 0;
      const rowTo = end && index === end.nodeIndex ? end.dualRow ?? dual?.length ?? 0 : dual?.length ?? 0;
      const text = dual
        ? dual.slice(rowFrom, rowTo).map((row) => row.map((cell) => cell.text.trimEnd()).join(' | ')).join('\n')
        : node.text.slice(from, to);
      const displayed = text.endsWith('\n') && to < node.text.length ? text.slice(0, -1) : text;
      const nonPrinting = isNonPrintingType(node.typeName);
      const grid = grids.get(index);
      let lines = 0;
      if (dual) lines = rowTo - rowFrom;
      else if (!nonPrinting) {
        lines = grid
          ? grid.filter((offset) => offset >= from &&
              (offset < to || to === node.text.length && offset === to)).length
          : getTextLines(from === 0 ? withFirstLineIndent(displayed, node.indent) : displayed, node.cpl);
        lines *= node.lineMul;
      }
      const nameLines = from === 0 && !firstPrinting ? beside.get(index) : undefined;
      if (nameLines !== undefined) lines = Math.max(nameLines, lines);
      const sb = nameLines !== undefined ? -nameLines
        : firstPrinting || nonPrinting ? 0 : (hints.spaceBefore[node.typeName] ?? 0);
      if (!nonPrinting) firstPrinting = false;
      blocks.push({
        typeName: node.typeName,
        lineStart: lineOnPage + sb,
        lineCount: lines,
        lineHeightMultiplier: dual ? 1 : node.lineMul,
        docPos: dual?.[rowFrom]?.[0]
          ? dualCellPosition(doc.child(index), node.offset, dual[rowFrom][0])
          : from ? node.offset + 1 + from : node.offset,
        text,
      });
      lineOnPage += sb + lines;
    }
    if (blocks.length) pages.push({ pageNumber: start.pageNumber, blocks, linesPerPage });
  }

  return pages;
}

/** Editor-only line grid and page gaps. Stored speeches and collaboration steps stay intact. */
function dualDecorations(
  doc: PmNode,
  breaks: BreakInfo[],
  linesPerPage: number,
  sepHeightPx: number,
  layout: PageLayout,
  plan: FootnotePlan | null = null,
): Decoration[] {
  const decos: Decoration[] = [];
  const linePx = 16 * fontScaleOf(layout);
  const mc = resolveMoresContds(layout);
  const blocks = new Map<number, BreakInfo[]>();
  for (const brk of breaks) {
    if (brk.dualRow === undefined) continue;
    const group = blocks.get(brk.nodeIndex) ?? [];
    group.push(brk);
    blocks.set(brk.nodeIndex, group);
  }
  for (const [index, blockBreaks] of blocks) {
    const node = doc.child(index);
    const offset = blockBreaks[0].offset;
    const columns = pmDualColumns(node);
    const rows = dualRows(columns, plan?.refsByNode.get(index), plan?.markerCells);
    const turns = new Map(blockBreaks.map((b) => [b.dualRow!, b]));
    rows.forEach((row, r) =>
      row.forEach((cell) => {
        const pos = dualCellPosition(node, offset, cell);
        if (cell.from === 0) {
          const child = node.child(cell.column).child(cell.child);
          decos.push(Decoration.node(pos - 1, pos - 1 + child.nodeSize, { class: 'sp-dual-grid' }));
        }
        const brk = turns.get(r);
        const hardBreak =
          cell.from > 0 && columns[cell.column][cell.child].text[cell.from - 1] === '\n';
        if (!brk) {
          if (cell.from > 0 && !hardBreak)
            decos.push(Decoration.widget(pos, () => document.createElement('br'), { side: -1 }));
          return;
        }
        const speakers = dualContinuations(columns, rows, r);
        const hasLabels = mc.dialogueBreakContd && speakers.size > 0;
        const speaker = speakers.get(cell.column);
        decos.push(
          Decoration.widget(
            pos,
            () => {
              const el = document.createElement('span');
              el.className = 'sp-dual-page-break';
              el.dataset.dualRow = String(r);
              el.setAttribute('aria-hidden', 'true');
              el.contentEditable = 'false';
              const filler = Math.max(0, linesPerPage - brk.linesOnPage) * linePx;
              // MORE closes the old sheet; CONT'D opens the new one. A regular
              // line advance already exists at inline and paragraph boundaries.
              el.dataset.contd = String(hasLabels);
              el.style.setProperty('--dual-label-height', `${hasLabels ? 2 * linePx : 0}px`);
              el.style.setProperty(
                '--dual-cue-offset',
                `${dualChildBounds(cell.column, 'character')[0] - dualChildBounds(cell.column, cell.type)[0]}in`,
              );
              el.style.height = `${filler + sepHeightPx + (hasLabels ? 2 * linePx : 0)}px`;
              if (mc.dialogueBreakContd && speaker !== undefined) {
                const more = document.createElement('span');
                more.className = 'sp-dual-more';
                more.textContent = mc.moreText;
                more.style.top = '0';
                const contd = document.createElement('span');
                contd.className = 'sp-dual-contd';
                contd.textContent = `${speaker} ${mc.contdText}`;
                el.append(more, contd);
              }
              return el;
            },
            { side: -1 },
          ),
        );
      }),
    );
  }
  return decos;
}
