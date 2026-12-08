/**
 * What a PDF viewer shows beside the pages of an exported script: bookmarks
 * for its acts and scenes, and the file's title, author and language.
 *
 * Bookmarks let a reader jump to a scene from the viewer's sidebar, which
 * opens with them showing. The title is what a viewer, a reader app or a
 * search index names the file by (instead of its file name), and the language
 * is what a screen reader speaks it in.
 */
import type { JSONContent } from '@tiptap/react';
import type { jsPDF } from 'jspdf';
import { jsonBlockText, singleLine } from './nodeText';

export interface PdfBookmark {
  title: string;
  /** The sheet the element starts on, counting the title page's. */
  sheet: number;
  /** Bookmarks under an act are its scenes. */
  children: PdfBookmark[];
}

/**
 * A scene heading as its bookmark reads: "12. INT. HARBOUR - DAY" when the
 * PDF prints scene numbers, the heading alone when it does not — or when the
 * heading already opens with it ("SCENE 1" in a radio play, "1. KITCHEN").
 */
function sceneTitle(node: JSONContent, numbers: boolean): string {
  const heading = singleLine(jsonBlockText(node)).trim();
  const raw = node.attrs?.sceneNumber;
  const number = numbers && (typeof raw === 'string' || typeof raw === 'number') ? String(raw).trim() : '';
  if (!number) return heading;
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "1. KITCHEN", or a word and the number ("SCENE 1"); a number further in ("INT. ROOM 1") is part of the place.
  const says = new RegExp(`^(?:\\S+\\s+)?${escaped}(?:[.:\\s]|$)`, 'u');
  return says.test(heading) ? heading : `${number}. ${heading}`;
}

/**
 * The script's acts and scenes as bookmarks, each on the sheet the exporter
 * started it on (`firstSheet`, by index into `content`), numbered when the
 * PDF prints scene numbers (`numbers`). Scenes after an act
 * heading are its children; scenes before any act, or in a script without
 * acts, are at the top. Headings with no text, and anything that was not
 * drawn, are left out.
 */
export function scriptBookmarks(content: JSONContent[], firstSheet: ReadonlyMap<number, number>, numbers: boolean): PdfBookmark[] {
  const top: PdfBookmark[] = [];
  let act: PdfBookmark | null = null;
  content.forEach((node, i) => {
    const sheet = firstSheet.get(i);
    if (sheet === undefined) return;
    if (node.type === 'newAct') {
      const title = singleLine(jsonBlockText(node)).trim();
      if (!title) return;
      act = { title, sheet, children: [] };
      top.push(act);
    } else if (node.type === 'sceneHeading') {
      if (!singleLine(jsonBlockText(node)).trim()) return;
      const title = sceneTitle(node, numbers);
      (act ? act.children : top).push({ title, sheet, children: [] });
    }
  });
  return top;
}

/**
 * Bookmarks moved to the pages they end up on once some sheets are left out
 * (`keep`, for sides and revised pages) and the rest perhaps put several to
 * a sheet (`perSheet`: two up, or index cards in a grid). A bookmark whose sheet is left out goes; an act that loses every
 * scene and its own sheet goes too.
 */
export function placeBookmarks(bookmarks: PdfBookmark[], keep: ReadonlySet<number> | null, perSheet: number): PdfBookmark[] {
  const kept = keep ? [...keep].sort((a, b) => a - b) : null;
  const pageOf = (sheet: number): number | null => {
    const index = kept ? kept.indexOf(sheet) + 1 : sheet;
    if (index < 1) return null;
    return Math.ceil(index / Math.max(1, perSheet));
  };
  const place = (list: PdfBookmark[]): PdfBookmark[] => list.flatMap((b) => {
    const children = place(b.children);
    const page = pageOf(b.sheet) ?? children[0]?.sheet ?? null;
    return page === null ? [] : [{ ...b, sheet: page, children }];
  });
  return place(bookmarks);
}

/**
 * A string for a PDF's own text (a bookmark's title): as it is when it is
 * plain ASCII, otherwise UTF-16 with a byte-order mark, as the PDF spec asks
 * for text outside PDFDocEncoding — a Hindi or Arabic heading included.
 */
export function pdfTextString(text: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\u0000-\u007f]*$/.test(text)) return text;
  let out = 'þÿ';
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    out += String.fromCharCode(unit >> 8, unit & 0xff);
  }
  return out;
}

interface OutlineNode { id: number; title?: string }
interface JsPdfOutline {
  root: { children: unknown[] };
  add: (parent: unknown, title: string, options: { pageNumber: number }) => unknown;
  makeString: (value: string) => string;
  objStart: (node: OutlineNode) => void;
}
interface JsPdfInternals {
  pdfEscape: (value: string) => string;
  encryption?: { encryptor: (objectId: number, generation: number) => (data: string) => string } | null;
}

/**
 * Add `bookmarks` to `pdf` as its outline, and open the file with them
 * showing. jsPDF writes a bookmark's title as it is given, neither encoded
 * for text beyond Latin-1 nor encrypted with a password-protected file's
 * other strings, so both are done here, per bookmark.
 */
export function addBookmarks(pdf: jsPDF, bookmarks: PdfBookmark[]): void {
  if (bookmarks.length === 0) return;
  const outline = (pdf as unknown as { outline: JsPdfOutline }).outline;
  const internal = pdf.internal as unknown as JsPdfInternals;
  let objectId = 0;
  const objStart = outline.objStart.bind(outline);
  outline.objStart = (node) => {
    objectId = node.id;
    objStart(node);
  };
  outline.makeString = (value) => {
    const text = pdfTextString(value);
    const encrypt = internal.encryption ? internal.encryption.encryptor(objectId, 0) : (data: string) => data;
    return `(${internal.pdfEscape(encrypt(text))})`;
  };
  const add = (parent: unknown, list: PdfBookmark[]) => {
    for (const b of list) add(outline.add(parent, b.title, { pageNumber: b.sheet }), b.children);
  };
  add(null, bookmarks);
  pdf.setDisplayMode(undefined as unknown as number, undefined as unknown as 'continuous', 'UseOutlines');
}

/** The author on the title page: the structured "Written by", or an older title page's author line. */
export function titlePageAuthor(content: JSONContent[]): string {
  const pages = content.filter((n) => n.type === 'titlePage');
  const structured = pages.find((n) => n.attrs?.field === 'title' && typeof n.attrs?.tpWrittenBy === 'string' && n.attrs.tpWrittenBy.trim());
  if (structured) return singleLine(String(structured.attrs!.tpWrittenBy)).trim();
  const legacy = pages.find((n) => n.attrs?.field === 'author');
  return legacy ? singleLine(jsonBlockText(legacy)).trim() : '';
}

/** The writing systems the app's languages are written in, and the languages that alone use one. */
const WRITING_SYSTEMS: Array<{ test: RegExp; only?: string; shared?: string[] }> = [
  { test: /\p{Script=Bengali}/u, only: 'bn' },
  { test: /\p{Script=Gujarati}/u, only: 'gu' },
  { test: /\p{Script=Gurmukhi}/u, only: 'pa' },
  { test: /\p{Script=Tamil}/u, only: 'ta' },
  { test: /\p{Script=Telugu}/u, only: 'te' },
  { test: /\p{Script=Kannada}/u, only: 'kn' },
  { test: /\p{Script=Malayalam}/u, only: 'ml' },
  { test: /\p{Script=Oriya}/u, only: 'or' },
  { test: /\p{Script=Devanagari}/u, shared: ['hi', 'mr'] },
  { test: /\p{Script=Arabic}/u, shared: ['ar', 'fa', 'ur'] },
  { test: /\p{Script=Cyrillic}/u, shared: ['ru'] },
  { test: /\p{Script=Latin}/u, shared: ['en', 'es', 'fr', 'pt', 'tr'] },
];

/**
 * The language to declare for a script whose text is `text`, written in the
 * app's language `uiLanguage`. The writing system most of its letters are in
 * decides: a system only one of the app's languages uses (Tamil, say) names
 * that language; one several share (Latin, Arabic, Devanagari, Cyrillic)
 * names the app's language when it is one of them, and nothing otherwise —
 * a wrong language reads worse than none.
 */
export function scriptLanguage(text: string, uiLanguage: string): string | null {
  const counts = WRITING_SYSTEMS.map(() => 0);
  for (const ch of text) {
    const i = WRITING_SYSTEMS.findIndex((w) => w.test.test(ch));
    if (i >= 0) counts[i]++;
  }
  const best = counts.indexOf(Math.max(...counts));
  if (counts[best] === 0) return null;
  const system = WRITING_SYSTEMS[best];
  if (system.only) return system.only;
  const ui = uiLanguage.split('-')[0].toLowerCase();
  return system.shared!.includes(ui) ? ui : null;
}

/**
 * The file's title, author and language, and its viewer told to show the
 * title rather than the file name. The language is left off a
 * password-protected file: jsPDF writes it unencrypted, which a reader would
 * then decrypt into nonsense.
 */
export function setDocumentInfo(pdf: jsPDF, info: { title: string; author: string; language: string | null; encrypted: boolean }): void {
  // jsPDF writes these as it writes a bookmark's title, so they are encoded the same way.
  pdf.setDocumentProperties({
    title: pdfTextString(info.title),
    ...(info.author ? { author: pdfTextString(info.author) } : {}),
    creator: 'OpenDraft',
  });
  pdf.viewerPreferences({ DisplayDocTitle: true });
  if (info.language && !info.encrypted) pdf.setLanguage(info.language as Parameters<jsPDF['setLanguage']>[0]);
}
