/**
 * Shorten Script: the lines a script can lose without a word of it changing,
 * and the lines it could lose with a word or two trimmed.
 *
 * Two kinds of finding, both measured with the pagination engine's own line
 * breaking (charsPerLine + getTextLines), so a line counted as saved here is a
 * line the page count loses:
 *
 *   - `spaces`: two spaces between words where one would do. Closing them up
 *     changes no wording, and where it pulls the paragraph a line shorter it
 *     is offered as a fix. Leading spaces, runs of three or more, and lyrics
 *     and transitions are the writer's own layout and are left alone.
 *   - `shortLine`: a paragraph whose last line holds only a few characters —
 *     "the door." on a line of its own. Trimming that many characters saves the
 *     line; which ones is the writer's call, so these are shown, not fixed.
 *
 * Margins are never touched: they are what the format prescribes.
 */
import { Fragment, type Node as PmNode } from '@tiptap/pm/model';
import type { PageLayout } from '../stores/editorStore';
import { charsPerLine, computeBreaks, type TemplateHints } from '../editor/pagination';
import { fontScaleOf } from './fontScale';
import { getTextLines, textLineOffsets } from './wrapText';
import { spliceMarkers, type FootnotePlan } from './footnotes';

/** Paragraphs that wrap on the page and can be shortened. */
const SHORTENABLE = new Set([
  'action', 'dialogue', 'parenthetical', 'sceneHeading', 'general', 'transition', 'shot', 'lyrics',
]);

/** Where spacing is prose, not layout, so a doubled space is a slip. */
const SPACES_CLOSE_UP = new Set(['action', 'dialogue', 'parenthetical', 'general']);

/**
 * A word, its space, and exactly one more before the next word. Group 1 is
 * kept; group 2 is what comes out. A longer run is spacing the writer chose.
 * (No lookbehind: Safari 15 cannot parse one, and that would stop the app
 * loading there.)
 */
export const EXTRA_SPACES = /(\S )( )(?=\S)/g;

export const DEFAULT_SHORT_LINE_CHARS = 10;

export interface ShortenFinding {
  kind: 'spaces' | 'shortLine';
  /** Index of the paragraph among the document's children. */
  index: number;
  /** Document position of the paragraph's start. */
  pos: number;
  typeName: string;
  /** The scene heading the paragraph is under, if any. */
  scene: string | null;
  /** `spaces`: how many spaces come out. */
  spaces: number;
  /** `shortLine`: the text on the last line, and how many characters it holds.
   *  `spaces`: the paragraph's text, for showing where the spaces are. */
  lastLine: string;
  chars: number;
}

export interface ShortenResult {
  findings: ShortenFinding[];
  pagesNow: number;
  /** With every extra space closed up. */
  pagesWithoutSpaces: number;
  /** With every extra space closed up and every short last line trimmed away. */
  pagesWithAll: number;
}

export function closeUpSpaces(text: string): string {
  return text.replace(EXTRA_SPACES, '$1');
}

/** Offsets of the spaces that come out, in order. */
function extraSpaceOffsets(text: string): number[] {
  return [...text.matchAll(EXTRA_SPACES)].map((m) => m.index! + m[1].length);
}

/** Where an offset in `text` lands once the spaces at `removed` are gone. */
function afterRemoving(offset: number, removed: readonly number[]): number {
  let n = 0;
  while (n < removed.length && removed[n] < offset) n++;
  return offset - n;
}

function withoutLastLine(text: string, lastStart: number): string {
  return text.slice(0, lastStart).replace(/\s+$/, '');
}

export function findShortenings(
  doc: PmNode,
  layout: PageLayout,
  hints: TemplateHints,
  options: { maxChars?: number; plan?: FootnotePlan | null } = {},
): ShortenResult {
  const maxChars = options.maxChars ?? DEFAULT_SHORT_LINE_CHARS;
  const plan = options.plan ?? null;
  const scale = fontScaleOf(layout);
  const findings: ShortenFinding[] = [];
  const spacesFixed = new Map<number, string>();
  const allFixed = new Map<number, string>();
  let scene: string | null = null;

  doc.forEach((node, pos, index) => {
    const typeName = node.type.name;
    const text = node.textContent;
    if (typeName === 'sceneHeading') scene = text.trim() || null;
    if (!SHORTENABLE.has(typeName) || !text.trim()) return;
    const cpl = charsPerLine(typeName, scale);
    // Measured as pagination measures it: with the room its footnote markers
    // take, read back to offsets in the paragraph's own text.
    const markers = plan && plan.markerCells > 0 ? plan.refsByNode.get(index)?.map((r) => r.charOffset) ?? [] : [];
    const marked = (t: string, at: readonly number[]) => spliceMarkers(t, at, plan?.markerCells ?? 0);
    const { text: measured, source } = marked(text, markers);
    const lines = getTextLines(measured, cpl);

    const removed = SPACES_CLOSE_UP.has(typeName) ? extraSpaceOffsets(text) : [];
    if (removed.length > 0) {
      const closed = closeUpSpaces(text);
      const closedMarkers = markers.map((o) => afterRemoving(o, removed));
      if (getTextLines(marked(closed, closedMarkers).text, cpl) < lines) {
        findings.push({ kind: 'spaces', index, pos, typeName, scene, spaces: removed.length, lastLine: text, chars: 0 });
        spacesFixed.set(index, closed);
        allFixed.set(index, closed);
        return;
      }
    }

    if (lines < 2) return;
    const starts = textLineOffsets(measured, cpl);
    const measuredStart = starts[starts.length - 1];
    const lastStart = source[measuredStart];
    const lastLine = text.slice(lastStart).trim();
    const chars = [...lastLine].length;
    // A line ending in a hard break is the writer's own layout, not a wrap.
    if (chars === 0 || chars > maxChars || measured[measuredStart - 1] === '\n') return;
    findings.push({ kind: 'shortLine', index, pos, typeName, scene, spaces: 0, lastLine, chars });
    allFixed.set(index, withoutLastLine(text, lastStart));
  });

  const pagesOf = (replaced: Map<number, string>) => {
    if (replaced.size === 0) return pagesNow;
    const children: PmNode[] = [];
    doc.forEach((node, _pos, index) => {
      const next = replaced.get(index);
      children.push(next === undefined ? node : node.copy(next ? Fragment.from(node.type.schema.text(next)) : Fragment.empty));
    });
    return computeBreaks(doc.copy(Fragment.fromArray(children)), layout, hints, plan).pageCount;
  };
  const pagesNow = computeBreaks(doc, layout, hints, plan).pageCount;
  const pagesWithoutSpaces = pagesOf(spacesFixed);
  const pagesWithAll = allFixed.size === spacesFixed.size ? pagesWithoutSpaces : pagesOf(allFixed);
  return { findings, pagesNow, pagesWithoutSpaces, pagesWithAll };
}

/**
 * The positions of the extra spaces in one paragraph, last first, so they can
 * be deleted in order without remapping. Spaces are found across text nodes,
 * so a run split by a change of style is closed up too.
 */
function extraSpacePositions(node: PmNode, pos: number): number[] {
  const chars: string[] = [];
  const positions: number[] = [];
  node.forEach((child, offset) => {
    const start = pos + 1 + offset;
    if (child.isText) {
      for (let i = 0; i < child.text!.length; i++) {
        chars.push(child.text![i]);
        positions.push(start + i);
      }
    } else {
      // A hard break or other inline leaf: never a space, and a word boundary.
      chars.push('\n');
      positions.push(-1);
    }
  });
  const text = chars.join('');
  const out: number[] = [];
  for (const m of text.matchAll(EXTRA_SPACES)) {
    const start = m.index! + m[1].length;
    for (let i = 0; i < m[2].length; i++) out.push(positions[start + i]);
  }
  return out.filter((p) => p >= 0).sort((a, b) => b - a);
}

/**
 * Close up the extra spaces in the given paragraphs, in one undoable step.
 * Returns the number of spaces removed.
 */
export function closeUpSpacesIn(
  doc: PmNode,
  indexes: readonly number[],
  remove: (from: number, to: number) => void,
): number {
  const wanted = new Set(indexes);
  const all: number[] = [];
  doc.forEach((node, pos, index) => {
    if (wanted.has(index)) all.push(...extraSpacePositions(node, pos));
  });
  all.sort((a, b) => b - a);
  for (const p of all) remove(p, p + 1);
  return all.length;
}
