/**
 * What a PDF viewer shows beside the pages of an exported script: bookmarks
 * for its acts and scenes, and the file's title, author and language.
 *
 * Bookmarks let a reader jump to a scene from the viewer's sidebar, when
 * they open it. The title is what a viewer, a reader app or a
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
  /** The last sheet a scene runs onto, before the next heading; an act's own. */
  lastSheet: number;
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
  // "1. KITCHEN", or a word and the number ("SCENE 1"). A number after "INT." or "I/E"
  // ("INT. 5 PENNY LANE"), or further in ("INT. ROOM 1"), is part of the place.
  const says = new RegExp(`^(?:[\\p{L}\\p{M}]+\\s+)?${escaped}(?:[.:\\s]|$)`, 'u');
  return says.test(heading) ? heading : `${number}. ${heading}`;
}

/**
 * The script's acts and scenes as bookmarks, each on the sheet the exporter
 * started it on (`firstSheet`, by index into `content`) and running to the
 * last sheet any block of it is on (`lastSheet`), numbered when the
 * PDF prints scene numbers (`numbers`). Scenes after an act
 * heading are its children; scenes before any act, or in a script without
 * acts, are at the top. Headings with no text, and anything that was not
 * drawn, are left out, and so is a scene struck through (`struck`, as sides
 * cross out the scenes around the ones chosen). An act struck through is
 * kept only to hold scenes that are not.
 */
export function scriptBookmarks(
  content: JSONContent[], firstSheet: ReadonlyMap<number, number>, lastSheet: ReadonlyMap<number, number>, numbers: boolean,
  struck: (index: number) => boolean = () => false,
): PdfBookmark[] {
  const top: PdfBookmark[] = [];
  let act: PdfBookmark | null = null;
  let actShown = false;
  let scene: PdfBookmark | null = null;
  content.forEach((node, i) => {
    const sheet = firstSheet.get(i);
    if (sheet === undefined) return;
    if (node.type === 'newAct' || node.type === 'sceneHeading') scene = null;
    if (node.type === 'newAct') {
      const title = singleLine(jsonBlockText(node)).trim();
      if (!title) return;
      act = { title, sheet, lastSheet: lastSheet.get(i) ?? sheet, children: [] };
      actShown = !struck(i);
      if (actShown) top.push(act);
    } else if (node.type === 'sceneHeading') {
      if (!singleLine(jsonBlockText(node)).trim() || struck(i)) return;
      scene = { title: sceneTitle(node, numbers), sheet, lastSheet: lastSheet.get(i) ?? sheet, children: [] };
      if (act && !actShown) {
        // A struck act heading's bookmark opens where its first scene that is not struck does.
        Object.assign(act, { sheet: scene.sheet, lastSheet: scene.lastSheet });
        top.push(act);
        actShown = true;
      }
      (act ? act.children : top).push(scene);
    } else if (scene) {
      scene.lastSheet = Math.max(scene.lastSheet, lastSheet.get(i) ?? sheet);
    }
  });
  return top;
}

/**
 * Bookmarks moved to the pages they end up on once some sheets are left out
 * (`keep`, for sides and revised pages) and the rest perhaps put several to
 * a sheet (`perSheet`: two up, or index cards in a grid). A scene whose first
 * sheet is left out opens on the first of its sheets that is kept; one with
 * none of its sheets kept goes, and so does an act left with no scene and no
 * sheet of its own.
 */
export function placeBookmarks(bookmarks: PdfBookmark[], keep: ReadonlySet<number> | null, perSheet: number): PdfBookmark[] {
  const kept = keep ? [...keep].sort((a, b) => a - b) : null;
  const pageOf = (b: PdfBookmark): number | null => {
    const index = kept ? kept.findIndex((sheet) => sheet >= b.sheet && sheet <= b.lastSheet) + 1 : b.sheet;
    if (index < 1) return null;
    return Math.ceil(index / Math.max(1, perSheet));
  };
  const place = (list: PdfBookmark[]): PdfBookmark[] => list.flatMap((b) => {
    const children = place(b.children);
    const page = pageOf(b) ?? children[0]?.sheet ?? null;
    return page === null ? [] : [{ ...b, sheet: page, lastSheet: page, children }];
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
 * Add `bookmarks` to `pdf` as its outline. jsPDF writes a bookmark's title as it is given, neither encoded
 * for text beyond Latin-1 nor encrypted with a password-protected file's
 * other strings, so both are done here, per bookmark.
 */
export function addBookmarks(pdf: jsPDF, bookmarks: PdfBookmark[]): void {
  if (bookmarks.length === 0) return;
  const outline = (pdf as unknown as { outline: JsPdfOutline }).outline;
  // This reaches into jsPDF beyond its public API, so a version that changes
  // it costs the bookmarks, never the PDF.
  try {
    addOutline(pdf, outline, bookmarks);
  } catch (err) {
    console.warn('[pdf] could not add bookmarks', err);
    if (Array.isArray(outline?.root?.children)) outline.root.children = [];
  }
}

function addOutline(pdf: jsPDF, outline: JsPdfOutline, bookmarks: PdfBookmark[]): void {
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
}

/** The author on the title page: the structured "Written by", or an older title page's author line. */
export function titlePageAuthor(content: JSONContent[]): string {
  const pages = content.filter((n) => n.type === 'titlePage');
  const structured = pages.find((n) => n.attrs?.field === 'title' && typeof n.attrs?.tpWrittenBy === 'string' && n.attrs.tpWrittenBy.trim());
  if (structured) return singleLine(String(structured.attrs!.tpWrittenBy)).trim();
  const legacy = pages.find((n) => n.attrs?.field === 'author');
  return legacy ? singleLine(jsonBlockText(legacy)).trim() : '';
}

/**
 * The writing systems the app's languages are written in. A system only one
 * of them uses names it; one several share tells them apart by the short
 * words every text is full of. Neighbours the app has no language for (in
 * UNDECLARED) are counted too, so an Italian script is not taken for
 * Portuguese: one of them winning leaves the language off. Their words must
 * be ones the app's languages do not use every day ("il" and "du" are
 * French, "die" English, "das" Portuguese, "да" Russian), or they would take
 * a script's language away from it.
 */
const WRITING_SYSTEMS: Array<{ test: RegExp; only?: string; words?: Record<string, string[]> }> = [
  { test: /\p{Script=Bengali}/u, only: 'bn' },
  { test: /\p{Script=Gujarati}/u, only: 'gu' },
  { test: /\p{Script=Gurmukhi}/u, only: 'pa' },
  { test: /\p{Script=Tamil}/u, only: 'ta' },
  { test: /\p{Script=Telugu}/u, only: 'te' },
  { test: /\p{Script=Kannada}/u, only: 'kn' },
  { test: /\p{Script=Malayalam}/u, only: 'ml' },
  { test: /\p{Script=Oriya}/u, only: 'or' },
  { test: /\p{Script=Devanagari}/u, words: {
    hi: ['है', 'हैं', 'के', 'में', 'की', 'और', 'नहीं', 'से', 'को', 'था', 'क्या', 'यह'],
    mr: ['आहे', 'आहेत', 'आणि', 'नाही', 'मी', 'तू', 'काय', 'हे', 'ते', 'होता', 'मला', 'पण'],
  } },
  { test: /\p{Script=Arabic}/u, words: {
    ar: ['في', 'من', 'على', 'أن', 'إلى', 'هذا', 'لا', 'ما', 'هل', 'كان', 'التي', 'الذي'],
    fa: ['در', 'به', 'از', 'که', 'این', 'است', 'را', 'با', 'آن', 'من', 'نه', 'چه'],
    ur: ['کے', 'میں', 'ہے', 'کی', 'اور', 'نہیں', 'کا', 'سے', 'کو', 'ہیں', 'تھا', 'کیا'],
  } },
  { test: /\p{Script=Cyrillic}/u, words: {
    ru: ['и', 'не', 'что', 'в', 'на', 'я', 'это', 'он', 'ты', 'как', 'мы', 'вы'],
    uk: ['і', 'що', 'це', 'він', 'ти', 'як', 'ми', 'ви', 'але', 'є', 'мене', 'цей'],
    bg: ['се', 'е', 'това', 'какво', 'съм', 'си', 'ще', 'са', 'във', 'който', 'беше', 'нещо'],
  } },
  { test: /\p{Script=Latin}/u, words: {
    en: ['the', 'and', 'you', 'to', 'of', 'is', 'it', 'what', 'that', 'in', 'with', 'are'],
    es: ['el', 'la', 'que', 'de', 'y', 'los', 'en', 'es', 'no', 'por', 'qué', 'una'],
    fr: ['le', 'la', 'les', 'et', 'est', 'je', 'vous', 'que', 'pas', 'une', 'des', 'qui'],
    pt: ['o', 'que', 'não', 'de', 'e', 'um', 'uma', 'você', 'do', 'da', 'os', 'é'],
    tr: ['ve', 'bir', 'bu', 'ne', 'için', 'ben', 'sen', 'mi', 'değil', 'çok', 'var', 'gibi'],
    it: ['gli', 'della', 'anche', 'niente', 'molto', 'è', 'per', 'sono', 'questo', 'perché', 'ancora'],
    de: ['der', 'und', 'ist', 'nicht', 'auch', 'noch', 'ich', 'ein', 'sie', 'mit', 'auf', 'wir'],
    nl: ['het', 'een', 'ik', 'niet', 'dat', 'wat', 'zijn', 'maar', 'hij', 'ook', 'nog'],
  } },
];

/** Languages counted only to tell them from the app's own, never declared. */
const UNDECLARED = new Set(['uk', 'bg', 'it', 'de', 'nl']);

/** How much of something there must be, against the next, to name it rather than guess. */
const clearly = (counts: number[], total: number): number => {
  const order = counts.map((n, i) => [n, i]).sort((a, b) => b[0] - a[0]);
  const [[first, i], [second] = [0]] = order;
  return first > 0 && first >= total * 0.6 && first >= second * 2 ? i : -1;
};

/**
 * The language to declare for a script whose text is `text`, or null when it
 * is not clear or not one of the app's: a wrong language reads worse than none.
 */
export function scriptLanguage(text: string): string | null {
  const language = textLanguage(text);
  return language && UNDECLARED.has(language) ? null : language;
}

/**
 * The language `text` is written in, the app's neighbours (UNDECLARED)
 * included, or null when it is not clear. Most of its letters must be in one
 * of the app's writing systems; where several languages share that system,
 * its common words must clearly be one language's.
 */
export function textLanguage(text: string): string | null {
  const letters = WRITING_SYSTEMS.map(() => 0);
  let total = 0;
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    total++;
    const i = WRITING_SYSTEMS.findIndex((w) => w.test.test(ch));
    if (i >= 0) letters[i]++;
  }
  const best = clearly(letters, total);
  if (best < 0) return null;
  const system = WRITING_SYSTEMS[best];
  if (system.only) return system.only;
  const languages = Object.entries(system.words!);
  // A word more than one of the languages uses ("que", "de", "la") says nothing.
  const all = languages.flatMap(([, list]) => list);
  const lists = languages.map(([, list]) => new Set(list.filter((w) => all.indexOf(w) === all.lastIndexOf(w))));
  const counts = languages.map(() => 0);
  for (const word of text.toLowerCase().split(/[^\p{L}\p{M}]+/u)) {
    lists.forEach((list, i) => { if (list.has(word)) counts[i]++; });
  }
  const found = counts.reduce((a, b) => a + b, 0);
  const language = found >= 5 ? clearly(counts, 0) : -1;
  return language < 0 ? null : languages[language][0];
}

/**
 * The file's title, author and language, and its viewer told to show the
 * title rather than the file name. The language is left off a
 * password-protected file: jsPDF writes it unencrypted, which a reader would
 * then decrypt into nonsense.
 */
export function setDocumentInfo(pdf: jsPDF, info: { title: string; author: string; language: string | null; encrypted: boolean }): void {
  // jsPDF writes these as it writes a bookmark's title, so they are encoded the same way.
  try {
    pdf.setDocumentProperties({
      title: pdfTextString(info.title),
      ...(info.author ? { author: pdfTextString(info.author) } : {}),
      creator: 'OpenDraft',
    });
    pdf.viewerPreferences({ DisplayDocTitle: true });
    if (info.language && !info.encrypted) pdf.setLanguage(info.language as Parameters<jsPDF['setLanguage']>[0]);
  } catch (err) {
    console.warn('[pdf] could not set the document information', err);
  }
}
