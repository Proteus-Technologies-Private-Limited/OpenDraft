/**
 * Import notes from a marked-up PDF: the highlights, underlines, strike-outs
 * and comments a producer or reader left on a script PDF become Script Notes,
 * anchored to the same words in the open script.
 *
 * Three sources carry the same annotations:
 *   - the PDF itself, read with pdf.js (`readPdfMarkup`);
 *   - an XFDF file, the XML that Acrobat and most PDF readers export
 *     (`parseXfdf`);
 *   - an FDF file, the older PDF-syntax form of the same thing (`parseFdf`).
 *
 * A markup annotation records where it sits on the page, not which words it
 * covers, so the covered text is read back from the page's text under its
 * boxes. For an FDF or XFDF file that needs the PDF it was made on; without it
 * the annotations still come in, as general notes.
 *
 * Matching to the script is by text, never by page position: the script has
 * almost certainly been rewrapped, renumbered or reformatted since the PDF was
 * made. The writer reviews every match before anything is added.
 *
 * Free of React so the parsing and matching can be tested in node.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode, MarkType } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { useEditorStore, NOTE_COLORS, type NoteColor, type NoteInfo } from '../stores/editorStore';
import type { NoteReply } from './noteThreads';
import { sceneIdAtAnnotation } from './annotationSelection';
import { noteContextAt } from './addScriptNote';
import { uuid } from './uuid';
import { openPdfDocument } from './pdfImport';

// ── Types ───────────────────────────────────────────────────────────────────

/** [x1, y1, x2, y2] in PDF user space: origin bottom-left, y up. */
export type Box = [number, number, number, number];

export type MarkupKind = 'highlight' | 'underline' | 'strikeout' | 'squiggly' | 'note' | 'freetext' | 'other';

/** One annotation as it was stored, before replies are gathered. */
export interface RawAnnotation {
  id: string;
  /** 0-based page index. */
  page: number;
  kind: MarkupKind;
  author: string;
  /** ISO 8601, when the annotation carries a date that parses. */
  date?: string;
  comment: string;
  /** The boxes a text markup covers. Empty for comments and free text. */
  boxes: Box[];
  rect?: Box;
  /** The id of the annotation this one answers. */
  inReplyTo?: string;
  /** Text the source says is under the markup, when it records it. */
  markedText?: string;
}

/** A positioned run of page text, in the same space as `Box`. */
export interface TextRun {
  str: string;
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  /** Font size: roughly the height above the baseline. */
  height: number;
}

export interface MarkupReply {
  author: string;
  date?: string;
  comment: string;
}

/** A top-level annotation with its replies and the text it is about. */
export interface PdfMarkup {
  id: string;
  page: number;
  kind: MarkupKind;
  author: string;
  date?: string;
  comment: string;
  /** The words under a markup, or the line a comment was pinned to. */
  markedText: string;
  replies: MarkupReply[];
}

export interface MarkupMatch {
  markup: PdfMarkup;
  /** Where the marked text is in the script, or null when it was not found. */
  range: { from: number; to: number } | null;
  /** The script text at `range`. */
  scriptText: string;
}

const MARKUP_KINDS: Record<string, MarkupKind> = {
  highlight: 'highlight',
  underline: 'underline',
  strikeout: 'strikeout',
  squiggly: 'squiggly',
  text: 'note', // i18n-ignore: annotation kind id
  freetext: 'freetext',
};

/** Annotations that are not a reader's mark: form fields, links, popups. */
const IGNORED = new Set(['popup', 'link', 'widget', 'fileattachment', 'sound', 'movie', 'screen', 'printermark', 'trapnet', 'watermark', '3d', 'redact']);

function kindOf(subtype: string): MarkupKind | null {
  const key = subtype.toLowerCase();
  if (IGNORED.has(key)) return null;
  return MARKUP_KINDS[key] ?? 'other';
}

// ── Dates ───────────────────────────────────────────────────────────────────

/**
 * A PDF date (`D:20241201153000+05'30'`), or an ISO date as XFDF writers
 * sometimes use, as ISO 8601. Undefined when it does not parse.
 */
export function parsePdfDate(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?\s*([Zz+-])?\s*(\d{2})?'?(\d{2})?'?/.exec(s);
  if (m && (s.startsWith('D:') || /^\d{4}(\d{2}){0,5}(?:$|[Zz+\-\s])/.test(s)) && !/^\d{4}-/.test(s)) {
    const [, y, mo = '01', d = '01', h = '00', mi = '00', se = '00', sign, oh = '00', om = '00'] = m;
    const zone = !sign || sign === 'Z' || sign === 'z' ? 'Z' : `${sign}${oh}:${om}`;
    const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${se}${zone}`);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  const date = new Date(s);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

// ── Reading a PDF ───────────────────────────────────────────────────────────

interface PdfjsAnnotation {
  id?: string;
  subtype?: string;
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
  modificationDate?: string | null;
  creationDate?: string | null;
  quadPoints?: ArrayLike<number> | null;
  rect?: ArrayLike<number>;
  inReplyTo?: string | null;
}

function quadsToBoxes(quads: ArrayLike<number> | null | undefined): Box[] {
  const boxes: Box[] = [];
  if (!quads) return boxes;
  for (let i = 0; i + 7 < quads.length; i += 8) {
    const xs = [quads[i], quads[i + 2], quads[i + 4], quads[i + 6]];
    const ys = [quads[i + 1], quads[i + 3], quads[i + 5], quads[i + 7]];
    boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
  }
  return boxes;
}

function toBox(rect: ArrayLike<number> | null | undefined): Box | undefined {
  if (!rect || rect.length < 4) return undefined;
  const [a, b, c, d] = [Number(rect[0]), Number(rect[1]), Number(rect[2]), Number(rect[3])];
  if (![a, b, c, d].every(Number.isFinite)) return undefined;
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

/** Turn one pdf.js annotation into a RawAnnotation, or null to skip it. */
export function fromPdfjsAnnotation(a: PdfjsAnnotation, page: number): RawAnnotation | null {
  const kind = kindOf(a.subtype ?? '');
  if (!kind) return null;
  return {
    id: a.id ?? uuid(),
    page,
    kind,
    author: (a.titleObj?.str ?? '').trim(),
    date: parsePdfDate(a.modificationDate) ?? parsePdfDate(a.creationDate),
    comment: (a.contentsObj?.str ?? '').trim(),
    boxes: quadsToBoxes(a.quadPoints),
    rect: toBox(a.rect),
    inReplyTo: a.inReplyTo ?? undefined,
  };
}

/**
 * Every annotation in a PDF and the text of each page.
 *
 * Throws with a message for the writer when the file cannot be opened; see
 * `extractPdfPages`, whose loader this shares.
 */
export async function readPdfMarkup(data: ArrayBuffer): Promise<{ annotations: RawAnnotation[]; pages: TextRun[][] }> {
  const pdf = await openPdfDocument(data);
  try {
    const annotations: RawAnnotation[] = [];
    const pages: TextRun[][] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      for (const raw of (await page.getAnnotations({ intent: 'display' })) as PdfjsAnnotation[]) {
        const a = fromPdfjsAnnotation(raw, n - 1);
        if (a) annotations.push(a);
      }
      const content = await page.getTextContent();
      const runs: TextRun[] = [];
      for (const item of content.items as Array<{ str?: string; transform?: number[]; width?: number }>) {
        if (!item.str || !item.transform) continue;
        const [a, b, , d, x, y] = item.transform;
        runs.push({ str: item.str, x, y, width: item.width ?? 0, height: Math.abs(d) || Math.hypot(a, b) || 12 });
      }
      pages.push(runs);
      page.cleanup();
    }
    return { annotations, pages };
  } finally {
    await pdf.destroy();
  }
}

// ── Reading XFDF ────────────────────────────────────────────────────────────

function numbers(s: string | null | undefined): number[] {
  return (s ?? '').split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
}

/**
 * The annotations in an XFDF document. Throws when it is not XFDF.
 */
export function parseXfdf(xml: string): RawAnnotation[] {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, 'application/xml');
  } catch {
    throw new Error('not-xfdf');
  }
  if (doc.getElementsByTagName('parsererror').length > 0 || doc.documentElement?.localName !== 'xfdf') {
    throw new Error('not-xfdf');
  }
  const annots = doc.getElementsByTagName('annots')[0];
  if (!annots) return [];
  const out: RawAnnotation[] = [];
  const elements = (parent: Element) => Array.from(parent.childNodes).filter((n): n is Element => n.nodeType === 1);
  // A name shared by two annotations would share a checkbox in the dialog.
  const seen = new Set<string>();
  for (const el of elements(annots)) {
    const kind = kindOf(el.localName);
    if (!kind) continue;
    const contents = elements(el).find((c) => c.localName === 'contents');
    const rich = elements(el).find((c) => c.localName === 'contents-richtext');
    const comment = (contents?.textContent ?? rich?.textContent ?? '').trim();
    out.push({
      id: (() => {
        const name = el.getAttribute('name');
        const id = name && !seen.has(name) ? name : uuid();
        seen.add(id);
        return id;
      })(),
      page: Number(el.getAttribute('page') ?? 0) || 0,
      kind,
      author: (el.getAttribute('title') ?? '').trim(),
      date: parsePdfDate(el.getAttribute('date')) ?? parsePdfDate(el.getAttribute('creationdate')),
      comment,
      boxes: quadsToBoxes(numbers(el.getAttribute('coords'))),
      rect: toBox(numbers(el.getAttribute('rect'))),
      inReplyTo: el.getAttribute('inreplyto') || undefined,
    });
  }
  return out;
}

// ── Reading FDF ─────────────────────────────────────────────────────────────

/** Decode a PDF string's bytes: UTF-16 with a BOM, UTF-8 with one, else PDFDocEncoding (≈ Latin-1). */
function decodePdfStringBytes(bytes: number[]): string {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes.slice(3)));
  }
  // In chunks: spreading a very long comment into one call overflows the stack.
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.slice(i, i + 8192));
  return out;
}

/** Read a literal `( … )` or hex `< … >` string starting at `i`. */
function readPdfString(src: string, i: number): string {
  const bytes: number[] = [];
  if (src[i] === '<') {
    const end = src.indexOf('>', i);
    const hex = src.slice(i + 1, end < 0 ? undefined : end).replace(/\s+/g, '');
    for (let k = 0; k < hex.length; k += 2) bytes.push(parseInt(hex.slice(k, k + 2).padEnd(2, '0'), 16));
    return decodePdfStringBytes(bytes);
  }
  let depth = 0;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '\\') {
      const n = src[++k];
      const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12 };
      if (n in esc) bytes.push(esc[n]);
      else if (/[0-7]/.test(n)) {
        let oct = n;
        while (oct.length < 3 && /[0-7]/.test(src[k + 1])) oct += src[++k];
        bytes.push(parseInt(oct, 8) & 0xff);
      } else if (n === '\r' || n === '\n') {
        if (n === '\r' && src[k + 1] === '\n') k++;
      } else bytes.push(n.charCodeAt(0));
      continue;
    }
    if (c === '(') { if (depth++ === 0) continue; }
    if (c === ')') { if (--depth === 0) break; }
    bytes.push(c.charCodeAt(0) & 0xff);
  }
  return decodePdfStringBytes(bytes);
}

function fdfString(body: string, key: string): string | undefined {
  const m = new RegExp(`/${key}\\s*([(<])`).exec(body);
  if (!m || (m[1] === '<' && body[m.index + m[0].length] === '<')) return undefined;
  return readPdfString(body, m.index + m[0].length - 1);
}

function fdfArray(body: string, key: string): number[] {
  const m = new RegExp(`/${key}\\s*\\[([^\\]]*)\\]`).exec(body);
  return m ? numbers(m[1]) : [];
}

/**
 * The annotations in an FDF file. Throws when it is not FDF.
 *
 * FDF is PDF object syntax; Acrobat writes each annotation as its own
 * numbered object, which is the form read here.
 */
export function parseFdf(data: ArrayBuffer): RawAnnotation[] {
  // Latin-1 keeps one char per byte, so string bytes survive for decoding.
  const src = new TextDecoder('latin1').decode(new Uint8Array(data));
  if (!src.startsWith('%FDF')) throw new Error('not-fdf');
  const out: RawAnnotation[] = [];
  const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(src))) {
    const body = m[3];
    const subtype = /\/Subtype\s*\/(\w+)/.exec(body)?.[1];
    if (!subtype) continue;
    const kind = kindOf(subtype);
    if (!kind) continue;
    const irt = /\/IRT\s+(\d+)\s+(\d+)\s+R/.exec(body);
    out.push({
      id: `${m[1]}R`,
      page: Number(/\/Page\s+(\d+)/.exec(body)?.[1] ?? 0),
      kind,
      author: (fdfString(body, 'T') ?? '').trim(),
      date: parsePdfDate(fdfString(body, 'M')) ?? parsePdfDate(fdfString(body, 'CreationDate')),
      comment: (fdfString(body, 'Contents') ?? '').trim(),
      boxes: quadsToBoxes(fdfArray(body, 'QuadPoints')),
      rect: toBox(fdfArray(body, 'Rect')),
      inReplyTo: irt ? `${irt[1]}R` : undefined,
    });
  }
  return out;
}

// ── The text under an annotation ────────────────────────────────────────────

/** The part of a run that lies inside a box, by proportion of its width. */
function runSliceIn(run: TextRun, box: Box): string {
  const top = run.y + run.height * 0.8;
  const bottom = run.y - run.height * 0.2;
  const overlapY = Math.min(top, box[3]) - Math.max(bottom, box[1]);
  if (overlapY < (top - bottom) * 0.5) return '';
  if (run.width <= 0) return run.x >= box[0] && run.x <= box[2] ? run.str : '';
  const from = Math.max(0, (box[0] - run.x) / run.width);
  const to = Math.min(1, (box[2] - run.x) / run.width);
  if (to <= from) return '';
  const n = run.str.length;
  // Round toward whole characters: a box drawn to a glyph's edge covers it.
  return run.str.slice(Math.round(from * n), Math.round(to * n));
}

/** The words a markup's boxes cover, in reading order. */
export function textUnderBoxes(runs: TextRun[], boxes: Box[]): string {
  const parts: string[] = [];
  for (const box of boxes) {
    const line = runs
      .map((r) => ({ r, s: runSliceIn(r, box) }))
      .filter((p) => p.s.trim())
      .sort((a, b) => a.r.x - b.r.x)
      .map((p) => p.s)
      .join(' ');
    if (line.trim()) parts.push(line);
  }
  return collapse(parts.join(' '));
}

/** The line of text nearest a comment's pin. */
export function lineNearBox(runs: TextRun[], box: Box): string {
  const cy = (box[1] + box[3]) / 2;
  let best: TextRun | null = null;
  let bestDist = Infinity;
  for (const r of runs) {
    if (!r.str.trim()) continue;
    const mid = r.y + r.height * 0.3;
    const dist = Math.abs(mid - cy);
    if (dist < bestDist) { best = r; bestDist = dist; }
  }
  if (!best || bestDist > 36) return '';
  const baseline = best.y;
  const tolerance = Math.max(1.5, best.height * 0.3);
  return collapse(
    runs.filter((r) => Math.abs(r.y - baseline) <= tolerance).sort((a, b) => a.x - b.x).map((r) => r.str).join(' '),
  );
}

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Gather replies under the annotation they answer and read back the text each
 * one is about. `pages` is the PDF's text; null when there is no PDF (an FDF
 * or XFDF file on its own), and then only text the source recorded is used.
 */
export function buildMarkup(annotations: RawAnnotation[], pages: TextRun[][] | null): PdfMarkup[] {
  const byId = new Map(annotations.map((a) => [a.id, a]));
  const rootOf = (a: RawAnnotation): RawAnnotation => {
    const seen = new Set<string>();
    let cur = a;
    while (cur.inReplyTo && byId.has(cur.inReplyTo) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.inReplyTo)!;
    }
    return cur;
  };
  const roots = new Map<string, PdfMarkup>();
  const replies: RawAnnotation[] = [];
  for (const a of annotations) {
    if (a.inReplyTo && byId.has(a.inReplyTo)) { replies.push(a); continue; }
    const runs = pages?.[a.page] ?? [];
    let markedText = a.markedText ? collapse(a.markedText) : '';
    if (!markedText && runs.length) {
      if (a.boxes.length) markedText = textUnderBoxes(runs, a.boxes);
      else if (a.rect) markedText = lineNearBox(runs, a.rect);
    }
    if (!markedText && !a.comment) continue;
    roots.set(a.id, {
      id: a.id, page: a.page, kind: a.kind, author: a.author, date: a.date,
      comment: a.comment, markedText, replies: [],
    });
  }
  for (const r of replies) {
    const root = roots.get(rootOf(r).id);
    if (root && r.comment) root.replies.push({ author: r.author, date: r.date, comment: r.comment });
  }
  for (const root of roots.values()) {
    root.replies.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  }
  return [...roots.values()].sort((a, b) => a.page - b.page);
}

// ── Matching to the script ──────────────────────────────────────────────────

/** Fold the differences a PDF introduces: case, curly quotes, dashes, spacing. */
function foldChar(c: string): string {
  if (/[‘’‚′`]/.test(c)) return "'";
  if (/[“”„″]/.test(c)) return '"';
  if (/[‐-―−]/.test(c)) return '-';
  if (c === '…') return '.';
  return c.toLowerCase();
}

function fold(s: string): string {
  let out = '';
  for (const c of s) {
    const f = /\s/.test(c) ? ' ' : foldChar(c);
    if (f === ' ' && (out === '' || out.endsWith(' '))) continue;
    out += f;
  }
  return out.trimEnd();
}

interface ScriptIndex {
  text: string;
  /** Document position of each character of `text`; -1 for the space between blocks. */
  pos: number[];
}

/** The script's text, folded, with each character's position. */
export function indexScript(doc: PMNode): ScriptIndex {
  let text = '';
  const pos: number[] = [];
  // One position per UTF-16 unit appended: a folded character can be longer
  // than its source (Turkish İ lower-cases to two units, an emoji is two), and
  // every later note would land that much further off.
  const push = (folded: string, p: number, sourceLength = 1) => {
    if (folded === ' ' && (text === '' || text.endsWith(' '))) return;
    text += folded;
    for (let k = 0; k < folded.length; k++) pos.push(p < 0 ? p : p + Math.min(k, sourceLength - 1));
  };
  doc.descendants((node, nodePos) => {
    if (!node.isTextblock) return true;
    if (text && !text.endsWith(' ')) push(' ', -1);
    node.forEach((child, offset) => {
      const start = nodePos + 1 + offset;
      if (child.isText) {
        let i = 0;
        for (const c of child.text ?? '') {
          push(/\s/.test(c) ? ' ' : foldChar(c), start + i, c.length);
          i += c.length;
        }
      } else if (child.type.name === 'hardBreak') push(' ', -1);
    });
    return false;
  });
  return { text, pos };
}

/** Running headers, scene numbers and page furniture a highlight may sweep up. */
function trimFurniture(s: string): string {
  return s
    .replace(/^\s*\d+[A-Z]?\.?\s+/i, '')
    .replace(/\s+\d+[A-Z]?\.?\s*$/i, '')
    .replace(/\((?:more|cont'?d|continued)\)/gi, ' ')
    .replace(/\b(?:continued:?|cont'?d)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** Every place `needle` stands as whole words: "Ann" is not found inside "planned". */
function findAll(haystack: string, needle: string): number[] {
  const hits: number[] = [];
  if (!needle) return hits;
  const edgeStart = WORD_CHAR.test(needle[0]);
  const edgeEnd = WORD_CHAR.test(needle[needle.length - 1]);
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) {
    if (edgeStart && i > 0 && WORD_CHAR.test(haystack[i - 1])) continue;
    const after = i + needle.length;
    if (edgeEnd && after < haystack.length && WORD_CHAR.test(haystack[after])) continue;
    hits.push(i);
  }
  return hits;
}

/** The longest prefix tried for a long highlight, in words, so one can't stall the import. */
const MAX_PREFIX_WORDS = 60;

/**
 * Where in the script `marked` is. With several hits, the one nearest where
 * the page sits in the PDF wins: page 30 of 100 is looked for 30% in.
 * Tries the text as it is, then without page furniture, then shorter and
 * shorter prefixes down to three words, so a highlight that ran past a line
 * the writer has since changed still lands on what is left.
 */
export function locateText(
  index: ScriptIndex,
  marked: string,
  pageFraction: number,
): { start: number; end: number } | null {
  const tries = [fold(marked), fold(trimFurniture(marked))];
  const words = tries[1].split(' ').slice(0, MAX_PREFIX_WORDS + 1);
  for (let n = words.length - 1; n >= 3; n--) tries.push(words.slice(0, n).join(' '));
  for (const needle of tries) {
    if (needle.length < 2) continue;
    const hits = findAll(index.text, needle);
    if (!hits.length) continue;
    const target = pageFraction * index.text.length;
    const start = hits.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    return { start, end: start + needle.length };
  }
  return null;
}

/** Match every markup to the script. */
export function matchMarkup(doc: PMNode, markups: PdfMarkup[], pageCount: number): MarkupMatch[] {
  const index = indexScript(doc);
  return markups.map((markup) => {
    const hit = markup.markedText
      ? locateText(index, markup.markedText, pageCount > 1 ? markup.page / (pageCount - 1) : 0)
      : null;
    if (!hit) return { markup, range: null, scriptText: '' };
    let s = hit.start;
    let e = hit.end - 1;
    while (s < e && index.pos[s] < 0) s++;
    while (e > s && index.pos[e] < 0) e--;
    if (index.pos[s] < 0 || index.pos[e] < 0) return { markup, range: null, scriptText: '' };
    const range = { from: index.pos[s], to: index.pos[e] + 1 };
    return { markup, range, scriptText: doc.textBetween(range.from, range.to, ' ') };
  });
}

// ── Adding the notes ────────────────────────────────────────────────────────

/** The note colour for a kind of mark, so a strike-out reads differently from a highlight. */
function colorFor(kind: MarkupKind): { name: NoteColor; hex: string } {
  const want: Partial<Record<MarkupKind, NoteColor>> = { strikeout: 'Red', underline: 'Blue', squiggly: 'Purple', note: 'Green' };
  return NOTE_COLORS.find((c) => c.name === want[kind]) ?? NOTE_COLORS[0];
}

function toReplies(replies: MarkupReply[]): NoteReply[] {
  return replies.map((r) => ({ id: uuid(), author: r.author, content: r.comment, createdAt: r.date ?? new Date().toISOString() }));
}

/** Keep the date the reader wrote the note, not the date it was imported. */
export function stampNoteDate(list: 'notes' | 'generalNotes', id: string, createdAt: string): void {
  useEditorStore.setState((s) => ({
    [list]: (s[list] as Array<{ id: string }>).map((n) => (n.id === id ? { ...n, createdAt } : n)),
  }));
}

/**
 * Add a note on `range` of `doc`, marking it through `tr`. Marks only the text
 * that has no note yet, and returns null, adding nothing, when all of it does.
 */
export function anchorNote(
  tr: Transaction,
  doc: PMNode,
  range: { from: number; to: number },
  color: { hex: string },
  note: Omit<NoteInfo, 'id' | 'createdAt' | 'anchorText' | 'elementType' | 'contextLabel' | 'sceneId'>,
): string | null {
  const markType = doc.type.schema.marks.scriptNote;
  const free = unnotedRanges(tr.doc, range.from, range.to, markType);
  if (!free.length) return null;
  const { elementType, contextLabel } = noteContextAt(doc, range.from);
  const id = useEditorStore.getState().addNote({
    ...note,
    anchorText: doc.textBetween(range.from, range.to, ' ').slice(0, 120),
    elementType,
    contextLabel,
    sceneId: sceneIdAtAnnotation(doc, range.from),
  });
  for (const piece of free) tr.addMark(piece.from, piece.to, markType.create({ noteId: id, color: color.hex }));
  return id;
}

/**
 * Add the chosen matches as notes, in one transaction, so one undo takes the
 * highlights back out (the notes themselves stay in the Notes panel).
 * Text that already carries a note keeps it: the new note marks only the
 * rest of its range, and becomes a general note when nothing is left. A match with a range becomes a Script Note on that text; one
 * without becomes a general note, titled with `unanchoredTitle(markup)`.
 *
 * `bodyFor` supplies the note's text, so a highlight with no comment still
 * says what it was.
 */
export function addMarkupNotes(
  editor: Editor,
  matches: MarkupMatch[],
  bodyFor: (markup: PdfMarkup) => string,
  unanchoredTitle: (markup: PdfMarkup) => string,
): { anchored: number; general: number } {
  const store = useEditorStore.getState();
  const markType = editor.schema.marks.scriptNote;
  const { doc } = editor.state;
  const tr = editor.state.tr;
  let anchored = 0;
  let general = 0;
  for (const { markup, range } of matches) {
    const thread = {
      ...(markup.author ? { author: markup.author } : {}),
      ...(markup.replies.length ? { replies: toReplies(markup.replies) } : {}),
    };
    const color = colorFor(markup.kind);
    const id = range && markType
      ? anchorNote(tr, doc, range, color, { content: bodyFor(markup), color: color.name, ...thread })
      : null;
    if (id) {
      if (markup.date) stampNoteDate('notes', id, markup.date);
      anchored++;
    } else {
      const id = store.addGeneralNote({ title: unanchoredTitle(markup), content: bodyFor(markup), color: color.name, ...thread });
      if (markup.date) stampNoteDate('generalNotes', id, markup.date);
      general++;
    }
  }
  if (tr.docChanged) {
    editor.view.dispatch(tr);
    editor.emit('update', { editor, transaction: tr });
  }
  return { anchored, general };
}

/**
 * The parts of `from`–`to` with no note on them yet. A note mark replaces any
 * other note mark on the same text, so adding one over an existing note would
 * take that note's highlight away and leave it pointing at nothing.
 */
export function unnotedRanges(doc: PMNode, from: number, to: number, markType: MarkType): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    if (markType.isInSet(node.marks)) return false;
    const start = Math.max(from, pos);
    const end = Math.min(to, pos + node.nodeSize);
    if (end <= start) return false;
    const last = out[out.length - 1];
    if (last && last.to === start) last.to = end;
    else out.push({ from: start, to: end });
    return false;
  });
  return out;
}
