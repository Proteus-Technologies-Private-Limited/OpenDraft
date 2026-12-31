/**
 * The prompt copy: the script's pages made a little smaller, with the cues,
 * standbys and moves of the prompt book (utils/promptBook) in a wide margin
 * beside them, each with a line to the word it goes on.
 *
 * Drawn on the finished pages, as sides are (utils/pdfTwoUp), so every page
 * breaks where the script's own does and keeps its number.
 */
import type { jsPDF } from 'jspdf';
import type { Placement } from './pdfExporter';
import { t } from '../i18n';
import { cueLabel, hasMarks, lineWords, marksOf, promptScript, type Mark, type PromptBook } from './promptBook';
import type { JSONContent } from '@tiptap/react';

/** A mark ready to draw. */
export interface MarginNote {
  /** The script's top-level block it is on, and the word of that block. */
  srcIndex: number;
  word: number;
  /** How many words the block has, to tell apart a number printed before them. */
  words: number;
  label: string;
  text: string;
  color: string;
  check: boolean;
}

const NOTES_ATTR = 'promptNotes';

/**
 * The script with each block's notes stamped on it. Done to the whole script
 * before scenes are picked out of it, so that places are found among all its
 * lines, and a cue of a scene that is left out is left out with it.
 */
export function withPromptNotes(doc: JSONContent, book: PromptBook | null): JSONContent {
  const notes = marginNotes(book, doc);
  return { ...doc, content: (doc.content ?? []).map((block, i) => ({ ...block, attrs: { ...block.attrs, [NOTES_ATTR]: notes.filter((n) => n.srcIndex === i) } })) };
}

/** The notes for these pages: those withPromptNotes stamped, or the book's own when this is the whole script. */
export function marginNotes(book: PromptBook | null | undefined, doc: JSONContent): MarginNote[] {
  if (!hasMarks(book)) return [];
  const stamped = (doc.content ?? []).map((block) => block.attrs?.[NOTES_ATTR] as MarginNote[] | undefined);
  if (stamped.some(Boolean)) return stamped.flatMap((notes, srcIndex) => (notes ?? []).map((note) => ({ ...note, srcIndex })));
  const script = promptScript(doc);
  const label = (m: Mark) => {
    if (m.kind === 'move') return '';
    const cue = cueLabel(book, m.cue!);
    return m.kind === 'standby' ? t('tools:promptBook.standbyFor', { cue }) : cue;
  };
  return marksOf(book, script).map((m) => ({
    srcIndex: script.lines[m.at.line].nodeIndex, word: m.at.word, words: lineWords(script.lines[m.at.line].text).length,
    label: label(m) + (m.at.check ? '?' : ''),
    text: m.kind === 'cue' ? m.cue!.text : m.move?.text ?? '',
    color: m.color, check: m.at.check,
  }));
}

/** Where a word was drawn, in points from the page's top left. */
export interface WordSpot { sheet: number; x: number; width: number; y: number }

/** Where a note's word is on the pages; the top of its block when the block did not say where its lines are. */
export function wordSpot(note: Pick<MarginNote, 'srcIndex' | 'word' | 'words'>, placements: readonly Placement[]): WordSpot | null {
  const mine = placements.filter((p) => p.srcIndex === note.srcIndex);
  const lines = mine.flatMap((p) => (p.lines ?? []).map((line) => ({ ...line, sheet: p.sheet, count: lineWords(line.text).length })));
  const extra = Math.max(0, lines.reduce((n, line) => n + line.count, 0) - note.words);
  let left = note.word + extra;
  for (const line of lines) {
    if (left >= line.count) { left -= line.count; continue; }
    const before = new RegExp(`^\\s*(?:\\S+\\s+){${left}}`).exec(line.text)?.[0].length ?? 0;
    const word = lineWords(line.text)[left];
    const cell = line.width / Math.max(1, line.text.length);
    return { sheet: line.sheet, x: line.x + before * cell, width: word.length * cell, y: line.y };
  }
  const first = mine[0];
  return first ? { sheet: first.sheet, x: 0, width: 0, y: first.top + 12 } : null;
}

/** How much of its size the script keeps. */
export const PROMPT_COPY_SCALE = 0.76;
const GAP = 14;
const EDGE = 20;
const SIZES = [9, 8, 7, 6];
const LEADING = 1.18;

export interface MarginText {
  measure: (text: string, bold: boolean, size: number) => number;
  draw: (text: string, x: number, y: number, bold: boolean, size: number) => void;
}

/** A note's words broken to the margin: its label leads the first line, in bold. */
function wrapNote(note: MarginNote, width: number, size: number, measure: MarginText['measure']): { indent: number; lines: string[] } {
  const indent = note.label ? measure(`${note.label} `, true, size) : 0;
  const lines = [''];
  for (const word of lineWords(note.text)) {
    const line = lines[lines.length - 1];
    const next = line ? `${line} ${word}` : word;
    const room = width - (lines.length === 1 ? indent : 0);
    if (measure(next, false, size) <= room || (!line && lines.length > 1)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return { indent, lines };
}

/** The tops of boxes of these heights, each as near as it can be to where it belongs without covering another. */
export function spreadDown(wanted: readonly number[], heights: readonly number[], top: number, bottom: number): number[] {
  const tops: number[] = [];
  let free = top;
  wanted.forEach((y, i) => { tops.push(Math.max(free, y)); free = tops[i] + heights[i]; });
  let limit = bottom;
  for (let i = tops.length - 1; i >= 0; i--) {
    tops[i] = Math.min(tops[i], limit - heights[i]);
    limit = tops[i];
  }
  return tops;
}

/** Shrink a finished page and write its notes beside it. `spots` are the page's own. */
export function drawPromptPage(
  pdf: jsPDF, sheet: number, notes: ReadonlyArray<{ note: MarginNote; spot: WordSpot }>,
  /** `textRight` is where the notes may start: the end of the script's lines, and of their revision marks. */
  page: { width: number; height: number; textRight: number }, text: MarginText, tag: (draw: () => void) => void,
): void {
  const pages = (pdf as unknown as { internal: { pages: string[][] } }).internal.pages;
  const inset = (page.height * (1 - PROMPT_COPY_SCALE)) / 2;
  pages[sheet].unshift('q', `${PROMPT_COPY_SCALE} 0 0 ${PROMPT_COPY_SCALE} 0 ${Math.round(inset * 1000) / 1000} cm`);
  pdf.setPage(sheet);
  pages[sheet].push('Q');

  const onPage = (x: number, y: number) => ({ x: x * PROMPT_COPY_SCALE, y: inset + y * PROMPT_COPY_SCALE });
  const left = page.textRight * PROMPT_COPY_SCALE + GAP;
  const width = page.width - EDGE - left;
  const [top, bottom] = [inset, page.height - inset];
  const lay = (size: number, withText: boolean) => notes.map(({ note }) => {
    const wrapped = wrapNote(withText || !note.label ? note : { ...note, text: '' }, width, size, text.measure);
    return { ...wrapped, height: wrapped.lines.length * size * LEADING + 3 };
  });
  const fits = (boxes: Array<{ height: number }>) => boxes.reduce((n, b) => n + b.height, 0) <= bottom - top;
  // A page with very many cues is set smaller, and at last without what they do: the cue sheet has that.
  let size = SIZES[0];
  let boxes = lay(size, true);
  for (const smaller of SIZES.slice(1)) {
    if (fits(boxes)) break;
    size = smaller;
    boxes = lay(size, true);
  }
  if (!fits(boxes)) boxes = lay(size, false);
  const words = notes.map(({ spot }) => onPage(spot.x, spot.y));
  const tops = spreadDown(words.map((w) => w.y - size), boxes.map((b) => b.height), top, bottom);

  notes.forEach(({ note, spot }, i) => {
    const under = words[i].y + 2;
    const labelY = tops[i] + size * 0.62;
    pdf.setDrawColor(note.color);
    pdf.setTextColor(note.color);
    if (spot.width > 0) {
      pdf.setLineWidth(1);
      pdf.line(words[i].x, under, words[i].x + spot.width * PROMPT_COPY_SCALE, under);
    }
    pdf.setLineWidth(0.35);
    pdf.line(words[i].x + spot.width * PROMPT_COPY_SCALE, under, left - GAP + 2, under);
    pdf.line(left - GAP + 2, under, left - 3, labelY);
    tag(() => boxes[i].lines.forEach((line, n) => {
      const y = tops[i] + size * 0.95 + n * size * LEADING;
      if (n === 0 && note.label) text.draw(note.label, left, y, true, size);
      if (line) text.draw(line, left + (n === 0 ? boxes[i].indent : 0), y, false, size);
    }));
  });
  pdf.setDrawColor(0, 0, 0);
  pdf.setTextColor(0, 0, 0);
}
