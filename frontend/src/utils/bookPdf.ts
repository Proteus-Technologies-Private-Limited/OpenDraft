/**
 * The book as a print-ready PDF at a trade trim size.
 *
 * Laid out the way a printed novel is: half title, title page, copyright page
 * on its back, dedication, contents, then every part and chapter starting on a
 * right-hand page, set in Times, justified, with a wider margin on the spine
 * side. Running heads carry the author on the left page and the title on the
 * right; chapter openings and blank pages carry none, and blank pages no folio.
 * Body pages are numbered from 1, and the file always has an even page count.
 * A large print edition sets everything, folios included, at 16 point or more
 * and leaves its lines ragged.
 *
 * Layout is worked out first, as a list of drawing operations per page, so
 * the contents can quote the page every chapter landed on before anything is
 * drawn.
 */
import type { jsPDF } from 'jspdf';
import {
  ORNAMENT_TEXT, opensSection,
  type Book, type BookBlock, type BookLabels, type BookLayout, type BookMatter, type BookSection,
} from './bookModel';
import type { Run } from './nodeText';
import { hasRtl } from './bidi';
import { bookSerifCovers, embedBookSerif, embedUnicodeFonts, requiredUnicodeFaces, type StyledText } from './pdfUnicodeFont';
import { kdpGutter } from './printCheck';
import { addBookmarks, setDocumentInfo, type PdfBookmark } from './pdfDocumentInfo';

export interface TrimSize {
  id: string;
  width: number;
  height: number;
  /** One of the sizes most novels are printed at. */
  common?: boolean;
  /** The size's own name, the same in every language. */
  name?: string;
}

/**
 * Upright trade sizes in inches, the common ones first. IngramSpark lists all
 * of them. KDP lists all but 4.25 × 7 and A5 for its US shop, and 8.25 × 11
 * only in hardcover.
 */
export const TRIM_SIZES: readonly TrimSize[] = [
  { id: '5x8', width: 5, height: 8, common: true },
  { id: '5.25x8', width: 5.25, height: 8, common: true },
  { id: '5.5x8.5', width: 5.5, height: 8.5, common: true },
  { id: '6x9', width: 6, height: 9, common: true },
  { id: '4.25x7', width: 4.25, height: 7 },
  { id: '5.06x7.81', width: 5.06, height: 7.81 },
  { id: '5.83x8.27', width: 5.83, height: 8.27, name: 'A5' },
  { id: '6.14x9.21', width: 6.14, height: 9.21 },
  { id: '6.69x9.61', width: 6.69, height: 9.61 },
  { id: '7x10', width: 7, height: 10 },
  { id: '7.44x9.69', width: 7.44, height: 9.69 },
  { id: '7.5x9.25', width: 7.5, height: 9.25 },
  { id: '8x10', width: 8, height: 10 },
  { id: '8.25x11', width: 8.25, height: 11 },
  { id: '8.27x11.69', width: 8.27, height: 11.69, name: 'A4' },
  { id: '8.5x11', width: 8.5, height: 11 },
];

export interface BookPdfOptions {
  trim: TrimSize;
  layout: BookLayout;
  matter: BookMatter;
  labels: BookLabels;
  /** Start every chapter on a right-hand page, as most printed novels do. */
  rectoChapters: boolean;
  /** A large print edition: nothing under 16 point, lines ragged rather than justified. */
  largePrint?: boolean;
  language: string | null;
  /** Told how many pages the finished book has. */
  onPageCount?: (pages: number) => void;
}

/** The longest paperback KDP prints; some paper and sizes stop sooner. */
export const KDP_MAX_PAGES = 828;
/** The shortest. */
export const KDP_MIN_PAGES = 24;

const PT = 72;
const FAMILY = 'Times New Roman';

/** The smallest type sold as large print. */
export const LARGE_PRINT_BOOK_PT = 16;
/** The longest line, in ems, that still reads comfortably: some 80 characters. */
const MAX_MEASURE_EMS = 34;

/** Spine margin in inches: enough for any book of up to 700 pages, or for the longest KDP prints in large print, which soon passes that. */
const startingGutter = (largePrint = false) => (largePrint ? 0.875 : 0.75);

/** Type sizes and margins in points, for a trim size. */
function bookMetrics(trim: TrimSize, largePrint = false, spine = startingGutter(largePrint)) {
  const pageW = trim.width * PT;
  const pageH = trim.height * PT;
  const size = largePrint ? LARGE_PRINT_BOOK_PT
    : trim.width < 5 ? 10 : trim.width < 6 ? 11 : trim.width < 7 ? 11.5 : 12;
  const gutter = spine * PT;
  // A wide page gets wider margins instead of lines too long to follow.
  const spare = Math.max(0, pageW - gutter - 0.55 * PT - MAX_MEASURE_EMS * size) / 2;
  const inside = gutter + spare;
  const outside = 0.55 * PT + spare;
  // Large print's bigger running heads and folios need deeper margins to sit in.
  const edge = (largePrint ? 1 : 0.75) * PT;
  return {
    pageW, pageH, size, inside, outside,
    textW: pageW - inside - outside,
    top: edge,
    bottom: pageH - edge,
    copyrightSize: largePrint ? size : size * 0.8,
    head: largePrint ? { size, y: 0.5 * PT + size } : { size: 8, y: 0.6 * PT },
    folio: largePrint ? { size, y: pageH - 0.55 * PT } : { size: 9, y: pageH - 0.52 * PT },
  };
}

type Op =
  | { t: 'text'; x: number; y: number; text: string; size: number; bold: boolean; italic: boolean; underline: boolean }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number };

export interface BookPage {
  ops: Op[];
  /** Front matter carries no running head and no folio. */
  front: boolean;
  /** A chapter or part opening: folio, but no running head. */
  opening: boolean;
}

export interface BookPdfLayout {
  pages: BookPage[];
  /** The spine margin the pages were set with, in inches. */
  gutter: number;
  /** The first body page, counted from 0. */
  bodyStart: number;
  /** Physical page each titled section opens on, counted from 0. */
  sectionPages: Array<{ title: string; kind: BookSection['kind']; page: number }>;
}

/** Measures text as it will be drawn, at a size and style. */
export type Measure = (text: string, size: number, bold: boolean, italic: boolean) => number;

interface Segment { text: string; bold: boolean; italic: boolean; underline: boolean }
type Word = Segment[];
interface Line { words: Word[]; hard: boolean }

/** The paragraph's runs as words, each a list of styled pieces, with a forced line end after a hard break. */
function words(runs: Run[]): Array<Word | 'break'> {
  const out: Array<Word | 'break'> = [];
  let word: Word = [];
  const flush = () => { if (word.length) out.push(word); word = []; };
  for (const run of runs) {
    if (run.isBreak) { flush(); out.push('break'); continue; }
    const style = { bold: run.bold, italic: run.italic, underline: run.underline };
    run.text.split(/(\s+)/).forEach((piece) => {
      if (!piece) return;
      if (/^\s+$/.test(piece)) flush();
      else word.push({ text: piece, ...style });
    });
  }
  flush();
  return out;
}

/** Whether a paragraph reads right to left: its first strong letter is Hebrew or Arabic. */
export function isRtlParagraph(runs: Run[]): boolean {
  for (const run of runs) {
    for (const ch of run.text) {
      if (hasRtl(ch)) return true;
      if (/\p{L}/u.test(ch)) return false;
    }
  }
  return false;
}

/** The book laid out, with the wider spine margin the longest books need once their length is known. */
export function layoutBook(book: Book, opts: BookPdfOptions, measure: Measure): BookPdfLayout {
  const gutter = startingGutter(opts.largePrint);
  const laid = layoutWithGutter(book, opts, measure, gutter);
  const needed = kdpGutter(laid.pages.length);
  return needed > gutter ? layoutWithGutter(book, opts, measure, needed) : laid;
}

function layoutWithGutter(book: Book, opts: BookPdfOptions, measure: Measure, gutter: number): BookPdfLayout {
  const { trim, layout, matter, labels } = opts;
  const { pageH, size, inside, outside, textW, top, bottom, copyrightSize } = bookMetrics(trim, opts.largePrint, gutter);
  const leading = Math.round(size * 1.36 * 10) / 10;
  const indent = size * 1.5;
  const spaceW = measure(' ', size, false, false);

  const pages: BookPage[] = [];
  let page!: BookPage;
  let y = top;
  /** Left edge of the text block: the spine is on the left of a right-hand (even-indexed) page. */
  const left = () => ((pages.length - 1) % 2 === 0 ? inside : outside);
  const newPage = (kind: Partial<BookPage> = {}) => {
    page = { ops: [], front: false, opening: false, ...kind };
    pages.push(page);
    y = top;
  };
  /** Next right-hand page, with a blank left-hand one before it when needed. */
  const newRecto = (kind: Partial<BookPage> = {}) => {
    if (pages.length % 2 === 1) newPage({ front: kind.front ?? false });
    newPage(kind);
  };
  const wordW = (w: Word, sz = size) => w.reduce((n, s) => n + measure(s.text, sz, s.bold, s.italic), 0);
  const text = (x: number, at: number, s: string, sz: number, bold = false, italic = false, underline = false) => {
    page.ops.push({ t: 'text', x, y: at, text: s, size: sz, bold, italic, underline });
  };
  const centred = (s: string, at: number, sz: number, bold = false, italic = false) =>
    text(left() + (textW - measure(s, sz, bold, italic)) / 2, at, s, sz, bold, italic);
  /** Plain text wrapped to the text block, for headings and front matter. */
  const wrap = (s: string, sz: number, bold = false, italic = false, width = textW): string[] => {
    const out: string[] = [];
    for (const para of s.split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${w}` : w;
        if (!line || measure(next, sz, bold, italic) <= width) line = next;
        else { out.push(line); line = w; }
      }
      if (line) out.push(line);
    }
    return out;
  };

  /** A heading's size, brought down where its longest word would run off a narrow page. */
  const headingSize = (s: string, sz: number, bold = false) => {
    const widest = Math.max(0, ...s.split(/\s+/).map((w) => measure(w, sz, bold, false)));
    return widest > textW ? (sz * textW) / widest : sz;
  };

  /** Lines of a paragraph: greedy, a too-long word broken where it overflows. `narrow(i)` is how much line i loses at its start. */
  const breakLines = (items: Array<Word | 'break'>, narrow: (i: number) => number): Line[] => {
    const lines: Line[] = [];
    let cur: Word[] = [];
    let width = 0;
    const room = () => textW - narrow(lines.length);
    const end = (hard: boolean) => { lines.push({ words: cur, hard }); cur = []; width = 0; };
    for (const item of items) {
      if (item === 'break') { end(true); continue; }
      let w = item;
      let ww = wordW(w);
      if (cur.length && width + spaceW + ww > room()) end(false);
      while (ww > room() && w.length) {
        // One piece at a time, then one character, until what is left fits.
        const head: Segment[] = [];
        let used = 0;
        const rest = w.map((s) => ({ ...s }));
        while (rest.length) {
          const s = rest[0];
          let n = 0;
          while (n < s.text.length && used + measure(s.text.slice(0, n + 1), size, s.bold, s.italic) <= room()) n++;
          if (n === s.text.length) { head.push(s); used += measure(s.text, size, s.bold, s.italic); rest.shift(); continue; }
          if (n === 0 && !head.length) n = 1;
          if (n) head.push({ ...s, text: s.text.slice(0, n) });
          s.text = s.text.slice(n);
          break;
        }
        cur = [head];
        end(false);
        w = rest.filter((s) => s.text);
        ww = wordW(w);
      }
      if (!w.length) continue;
      width += (cur.length ? spaceW : 0) + ww;
      cur.push(w);
    }
    if (cur.length || !lines.length) end(true);
    else lines[lines.length - 1].hard = true;
    return lines;
  };

  /** A right-to-left line is set from the right edge, its words (and a word's styled pieces) leftwards. */
  const drawLine = (line: Line, x: number, at: number, width: number, rtl = false) => {
    const natural = line.words.reduce((n, w) => n + wordW(w), 0);
    const gaps = line.words.length - 1;
    const gap = !opts.largePrint && !line.hard && gaps > 0 ? (width - natural) / gaps : spaceW;
    if (rtl) {
      let cx = x + width;
      for (const w of line.words) {
        for (const s of w) {
          cx -= measure(s.text, size, s.bold, s.italic);
          text(cx, at, s.text, size, s.bold, s.italic, s.underline);
        }
        cx -= gap;
      }
      return;
    }
    let cx = x;
    for (const w of line.words) {
      for (const s of w) {
        text(cx, at, s.text, size, s.bold, s.italic, s.underline);
        cx += measure(s.text, size, s.bold, s.italic);
      }
      cx += gap;
    }
  };

  /** `inset` narrows the paragraph by that much on both sides and leaves its lines ragged: a text message. */
  const paragraph = (runs: Run[], first: boolean, dropCap: boolean, inset = 0) => {
    const items = words(runs);
    const rtl = isRtlParagraph(runs);
    let cap: { text: string; size: number; width: number } | null = null;
    // A drop cap is a left-to-right convention; a right-to-left paragraph opens without one.
    if (dropCap && !rtl) {
      const firstWord = items.find((i): i is Word => i !== 'break');
      const seg = firstWord?.[0];
      // An opening quotation mark goes down with the letter it opens.
      const match = seg?.text.match(/^[\p{Pi}\p{Ps}"'“‘]*[\p{L}\p{N}]/u);
      // A one-letter first word ("I", "A") is all cap, and the line goes on from the next word.
      if (firstWord && seg && match) {
        const capSize = (2 * leading + 0.66 * size) / 0.66;
        cap = { text: match[0], size: capSize, width: measure(match[0], capSize, false, false) + size * 0.3 };
        seg.text = seg.text.slice(match[0].length);
        if (!seg.text) firstWord.shift();
        if (!firstWord.length) items.splice(items.indexOf(firstWord), 1);
      }
    }
    const capLines = cap ? 3 : 0;
    const lines = breakLines(items, (i) => 2 * inset + (i < capLines ? cap!.width : i === 0 && !first ? indent : 0));
    if (inset) for (const line of lines) line.hard = true;
    let i = 0;
    while (i < lines.length) {
      const fit = Math.floor((bottom - y) / leading + 1e-6);
      const remaining = lines.length - i;
      let take = Math.min(fit, remaining);
      // Neither a paragraph's first line alone at the foot of a page nor its last alone at the top of the next.
      if (remaining >= 2 && take === 1 && y > top) take = 0;
      else if (take < remaining && remaining - take === 1) take = take > 2 || y <= top ? take - 1 : 0;
      if (cap && i === 0 && take < Math.min(3, remaining) && y > top) take = 0;
      if (take <= 0) { newPage(); continue; }
      for (let n = 0; n < take; n++, i++) {
        const at = y + size;
        const shift = i < capLines ? cap!.width : i === 0 && !first ? indent : 0;
        drawLine(lines[i], left() + inset + (rtl ? 0 : shift), at, textW - 2 * inset - shift, rtl);
        if (i === 0 && cap) text(left(), y + size + 2 * leading, cap.text, cap.size);
        y += leading;
      }
    }
    // A drop cap deeper than its paragraph still keeps the next one clear of it.
    if (cap && lines.length < 3) y += (3 - lines.length) * leading;
  };

  const sceneBreak = () => {
    if (bottom - y < leading * 4) { newPage(); }
    const cx = left() + textW / 2;
    const at = y + leading + size;
    const ornament = layout.ornament;
    if (ornament === 'rule') {
      page.ops.push({ t: 'line', x1: cx - 0.5 * PT, y1: at - size * 0.3, x2: cx + 0.5 * PT, y2: at - size * 0.3 });
    } else if (ornament === 'asterism') {
      const half = measure('*', size, false, false) / 2;
      text(cx - half * 2.4, at - size * 0.25, '*', size);
      text(cx + half * 0.4, at - size * 0.25, '*', size);
      text(cx - half, at + size * 0.25, '*', size);
    } else if (ORNAMENT_TEXT[ornament]) {
      centred(ORNAMENT_TEXT[ornament], at, size);
    }
    y += leading * 3;
  };

  const heading = (title: string) => {
    const sink = top + 1.6 * PT;
    if (layout.chapterStyle === 'modern') {
      const sz = headingSize(title, size * 1.9, true);
      const lines = wrap(title, sz, true);
      lines.forEach((l, n) => text(left(), sink + n * sz * 1.2, l, sz, true));
      const ruleY = sink + (lines.length - 1) * sz * 1.2 + sz * 0.5;
      page.ops.push({ t: 'line', x1: left(), y1: ruleY, x2: left() + textW, y2: ruleY });
      y = ruleY + leading * 2;
    } else {
      const sz = headingSize(title, size * 1.5);
      const lines = wrap(title, sz);
      lines.forEach((l, n) => centred(l, sink + n * sz * 1.25, sz));
      y = sink + (lines.length - 1) * sz * 1.25 + leading * 3;
    }
  };

  const blocks = (list: BookBlock[], dropCaps: boolean) => {
    let firstParagraph = true;
    list.forEach((b, i) => {
      if (b.kind === 'sceneBreak') sceneBreak();
      else if (b.kind === 'message') paragraph(b.runs.map((r) => ({ ...r, italic: true })), true, false, indent * 1.5);
      else if (b.kind === 'closing') {
        if (bottom - y < leading * 3) newPage();
        y += leading * 2;
        centred(b.text.toLocaleUpperCase(), y + size, size);
        y += leading;
      } else {
        paragraph(b.runs, opensSection(list, i), dropCaps && firstParagraph);
        firstParagraph = false;
      }
    });
  };

  // ── Front matter ─────────────────────────────────────────────
  newPage({ front: true });
  const halfTitleSize = headingSize(book.title, size * 1.3);
  wrap(book.title, halfTitleSize).forEach((l, n) => centred(l, pageH / 3 + n * size * 1.6, halfTitleSize));
  newPage({ front: true });
  newPage({ front: true });
  const titleSize = headingSize(book.title, size * 2.2);
  const titleLines = wrap(book.title, titleSize);
  titleLines.forEach((l, n) => centred(l, pageH * 0.3 + n * titleSize * 1.2, titleSize));
  wrap(book.author, size * 1.3)
    .forEach((l, n) => centred(l, pageH * 0.3 + titleLines.length * titleSize * 1.2 + leading * 2 + n * size * 1.6, size * 1.3));
  newPage({ front: true });
  if (matter.copyright.trim()) {
    const sz = copyrightSize;
    const lines = wrap(matter.copyright, sz);
    lines.forEach((l, n) => text(left(), bottom - (lines.length - 1 - n) * sz * 1.45, l, sz));
  }
  if (matter.dedication.trim()) {
    newPage({ front: true });
    wrap(matter.dedication, size, false, true, textW * 0.8)
      .forEach((l, n) => centred(l, pageH / 3 + n * leading, size, false, true));
    newPage({ front: true });
  }

  const about: BookSection | null = matter.aboutAuthor.trim()
    ? {
      kind: 'chapter',
      title: labels.aboutAuthor,
      blocks: matter.aboutAuthor.split('\n').map((l) => l.trim()).filter(Boolean)
        .map((l) => ({ kind: 'paragraph', runs: [{ text: l, bold: false, italic: false, underline: false, strike: false, isBreak: false }] })),
    }
    : null;
  const sections = about ? [...book.sections, about] : book.sections;
  // A book with no titled chapters has nothing for a contents page to list.
  const listed = book.sections.some((s) => s.title) ? sections.filter((s) => s.title) : [];

  // The contents' length is known before the body is laid out, so the body's page numbers are too.
  const entryLeading = leading * 1.25;
  const entryLabel = (s: Pick<BookSection, 'kind' | 'title'>) => (s.kind === 'part' ? s.title.toLocaleUpperCase() : s.title);
  /** Large print has room for few letters to a line, so there a long name wraps; otherwise it is cut to one line. */
  const entryLines = (s: Pick<BookSection, 'kind' | 'title'>, folio = '0000') => {
    const avail = textW - measure(opts.largePrint ? '0000' : folio, size, false, false) - size;
    if (opts.largePrint) return wrap(entryLabel(s), size, false, false, avail);
    let shown = entryLabel(s);
    while (shown.length > 1 && measure(shown, size, false, false) > avail) shown = `${shown.slice(0, -2)}…`;
    return [shown];
  };
  let contentsStart = -1;
  let contentsY = top;
  if (layout.contents && listed.length) {
    newRecto({ front: true });
    contentsStart = pages.length - 1;
    heading(labels.contents);
    contentsY = y;
    let cy = y;
    for (const s of listed) {
      const depth = entryLines(s).length * entryLeading;
      if (cy + depth > bottom && cy > top) { newPage({ front: true }); cy = top; }
      cy += depth;
    }
  }

  // ── Body ─────────────────────────────────────────────────────
  const sectionPages: BookPdfLayout['sectionPages'] = [];
  let bodyStart = -1;
  let afterPart = false;
  sections.forEach((section) => {
    if (section.kind === 'part') {
      newRecto({ opening: true });
      if (bodyStart < 0) bodyStart = pages.length - 1;
      sectionPages.push({ title: section.title, kind: 'part', page: pages.length - 1 });
      const partTitle = section.title.toLocaleUpperCase();
      const partSize = headingSize(partTitle, size * 1.6);
      wrap(partTitle, partSize).forEach((l, n) => centred(l, pageH / 3 + n * size * 2, partSize));
      afterPart = true;
      if (section.blocks.length) { newPage(); blocks(section.blocks, false); }
      return;
    }
    if (opts.rectoChapters || afterPart || bodyStart < 0) newRecto({ opening: !!section.title });
    else newPage({ opening: !!section.title });
    afterPart = false;
    if (bodyStart < 0) bodyStart = pages.length - 1;
    if (section.title) {
      sectionPages.push({ title: section.title, kind: 'chapter', page: pages.length - 1 });
      heading(section.title);
    }
    blocks(section.blocks, layout.dropCaps && section !== about);
  });
  if (bodyStart < 0) { newRecto(); bodyStart = pages.length - 1; }
  if (pages.length % 2 === 1) newPage();

  // ── Contents, now the pages are known ────────────────────────
  if (contentsStart >= 0) {
    let at = contentsStart;
    page = pages[at];
    let cy = contentsY;
    const pageLeft = (p: number) => (p % 2 === 0 ? inside : outside);
    for (const entry of sectionPages) {
      const folio = String(entry.page - bodyStart + 1);
      const lines = entryLines(entry, folio);
      if (cy + lines.length * entryLeading > bottom && cy > top) { at += 1; page = pages[at]; cy = top; }
      const x = pageLeft(at);
      for (const l of lines) {
        text(x, cy + size, l, size);
        cy += entryLeading;
      }
      // The page number closes the entry's last line.
      text(x + textW - measure(folio, size, false, false), cy - entryLeading + size, folio, size);
    }
  }

  return { pages, gutter, bodyStart, sectionPages };
}

/** Running heads and folios: the furniture of every body page with text on it, half an inch or more from the trim. */
export function pageFurniture(layout: BookPdfLayout, book: Book, trim: TrimSize, largePrint = false): Array<Op[]> {
  const { pageW, head, folio } = bookMetrics(trim, largePrint);
  return layout.pages.map((p, i) => {
    if (p.front || i < layout.bodyStart || !p.ops.length) return [];
    const ops: Op[] = [];
    const number = String(i - layout.bodyStart + 1);
    ops.push({ t: 'text', x: pageW / 2, y: folio.y, text: number, size: folio.size, bold: false, italic: false, underline: false });
    if (!p.opening) {
      const name = i % 2 === 1 ? book.author || book.title : book.title;
      // Capitals are harder to read with low vision, so large print leaves the name as written.
      ops.push({ t: 'text', x: pageW / 2, y: head.y, text: largePrint ? name : name.toLocaleUpperCase(), size: head.size, bold: false, italic: false, underline: false });
    }
    return ops;
  });
}

/** The text, cut short with an ellipsis until it fits. */
function shorten(text: string, fits: (s: string) => boolean): string {
  const chars = [...text];
  let shown = text;
  while (chars.length > 1 && !fits(shown)) {
    chars.pop();
    shown = `${chars.join('').trimEnd()}…`;
  }
  return shown;
}

/** Every string the book draws, with its style, so the fonts it needs are embedded. */
function drawnText(book: Book, matter: BookMatter, labels: BookLabels): StyledText[] {
  const out: StyledText[] = [
    { text: book.title }, { text: book.title.toLocaleUpperCase() }, { text: book.author.toLocaleUpperCase() },
    { text: book.author }, { text: matter.copyright }, { text: matter.dedication, italic: true },
    { text: matter.aboutAuthor }, { text: labels.contents }, { text: labels.contents, bold: true },
    { text: labels.aboutAuthor }, { text: labels.aboutAuthor, bold: true }, { text: '0123456789*•…' },
  ];
  for (const s of book.sections) {
    out.push({ text: s.title }, { text: s.title, bold: true }, { text: s.title.toLocaleUpperCase() });
    for (const b of s.blocks) {
      if (b.kind === 'paragraph') b.runs.forEach((r) => out.push({ text: r.text, bold: r.bold, italic: r.italic }));
      else if (b.kind === 'message') b.runs.forEach((r) => out.push({ text: r.text, bold: r.bold, italic: true }));
      else if (b.kind === 'closing') out.push({ text: b.text.toLocaleUpperCase() });
    }
  }
  return out;
}

/** The book face could not be loaded. */
export class BookFontError extends Error {
  constructor() { super('book font unavailable'); this.name = 'BookFontError'; }
}

export async function bookToPdf(book: Book, opts: BookPdfOptions): Promise<Uint8Array> {
  const { default: JsPDF } = await import('jspdf');
  const pdf: jsPDF = new JsPDF({ unit: 'pt', format: [opts.trim.width * PT, opts.trim.height * PT], orientation: 'portrait', putOnlyUsedFonts: true });
  // Print-on-demand refuses unembedded fonts, so without the book face there is no print-ready PDF to give.
  const serif = await embedBookSerif(pdf);
  if (!serif) throw new BookFontError();
  // Only what the book serif cannot write needs a fallback face: Polish or Turkish stays in the serif.
  const drawn = drawnText(book, opts.matter, opts.labels).map((item) => ({
    ...item, text: [...item.text].filter((ch) => !bookSerifCovers(ch.codePointAt(0)!)).join(''),
  }));
  const fonts = await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), 0);
  const { freeFlowText } = await import('./pdfExporter');
  const out = freeFlowText(pdf, fonts, FAMILY, { id: serif, covers: bookSerifCovers });
  const measure: Measure = (text, size, bold, italic) => {
    pdf.setFontSize(size);
    return out.measure(text, bold, italic);
  };

  const result = layoutBook(book, opts, measure);
  opts.onPageCount?.(result.pages.length);
  const furniture = pageFurniture(result, book, opts.trim, opts.largePrint);
  const { textW } = bookMetrics(opts.trim, opts.largePrint, result.gutter);
  pdf.setLineWidth(0.5);
  result.pages.forEach((p, i) => {
    if (i > 0) pdf.addPage();
    for (const op of p.ops) drawOp(pdf, op, out, measure);
    for (const op of furniture[i]) {
      // Furniture is centred on the page; its x is the centre.
      if (op.t !== 'text') continue;
      const shown = shorten(op.text, (s) => measure(s, op.size, false, false) <= textW);
      drawOp(pdf, { ...op, text: shown, x: op.x - measure(shown, op.size, false, false) / 2 }, out, measure);
    }
  });

  const bookmarks: PdfBookmark[] = [];
  let part: PdfBookmark | null = null;
  for (const s of result.sectionPages) {
    const mark: PdfBookmark = { title: s.title, sheet: s.page + 1, lastSheet: s.page + 1, children: [] };
    if (s.kind === 'part') { part = mark; bookmarks.push(mark); } else if (part) part.children.push(mark); else bookmarks.push(mark);
  }
  addBookmarks(pdf, bookmarks);
  setDocumentInfo(pdf, { title: book.title, author: book.author, language: opts.language, encrypted: false });
  return new Uint8Array(pdf.output('arraybuffer'));
}

function drawOp(pdf: jsPDF, op: Op, out: { draw: (l: string, x: number, y: number, b?: boolean, i?: boolean) => void }, measure: Measure) {
  if (op.t === 'line') { pdf.line(op.x1, op.y1, op.x2, op.y2); return; }
  pdf.setFontSize(op.size);
  out.draw(op.text, op.x, op.y, op.bold, op.italic);
  if (op.underline) {
    const w = measure(op.text, op.size, op.bold, op.italic);
    pdf.line(op.x, op.y + op.size * 0.12, op.x + w, op.y + op.size * 0.12);
  }
}

