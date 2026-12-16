/**
 * The revision cover sheet — the memo that goes on top of each batch of
 * coloured pages, telling cast and crew which pages to swap in.
 *
 * For one revision colour it lists the pages that carry that colour (A-pages
 * such as 12A included), the scenes new in it (42A) and the scenes it OMITTED.
 * Pages come from the PDF layout itself (`RenderedPDF.revisedPages`), so the
 * numbers match the pages being handed out; scenes come from the document.
 */
import type { JSONContent } from '@tiptap/react';
import { findRevisionColor, revisionRank } from '../editor/revisionColors';
import { blockRevision } from './revisionExport';
import { REVISION_ATTR } from '../editor/revisionMarks';
import { jsonBlockText, shownSceneNumber } from './nodeText';
import type { RevisedPage } from './pdfExporter';

export interface CoverSheetScene {
  /** The scene's number as printed, or '' when scene numbers are hidden. */
  number: string;
  heading: string;
}

export interface CoverSheetEntry {
  /** The revision colour, as the sequence names it ("Double Blue"). */
  color: string;
  /** Printed page numbers carrying this revision, in page order. */
  pages: string[];
  newScenes: CoverSheetScene[];
  omittedScenes: CoverSheetScene[];
}

/** Elements that end a scene, as Omit Scene reads them (editor/omitScene). */
const SCENE_BOUNDARIES = new Set(['sceneHeading', 'newAct', 'endOfAct', 'section', 'showEpisode']);

/** A scene number with letters in it: one inserted while numbers were locked (42A, A1). */
const INSERTED_NUMBER = /^\d+[A-Z]+$|^[A-Z]+\d+$/i;

const canonical = (color: string): string => findRevisionColor(color)?.name ?? color;

/**
 * Every revision the script carries, oldest round first, with its pages and
 * scenes. Only colours that appear on a page or in a scene are listed.
 */
export function coverSheetEntries(
  doc: JSONContent,
  pages: RevisedPage[],
  opts: { sceneNumbersVisible: boolean },
): CoverSheetEntry[] {
  const entries = new Map<string, CoverSheetEntry>();
  const entry = (color: string): CoverSheetEntry => {
    const name = canonical(color);
    let e = entries.get(name);
    if (!e) {
      e = { color: name, pages: [], newScenes: [], omittedScenes: [] };
      entries.set(name, e);
    }
    return e;
  };

  for (const page of pages) {
    for (const color of page.colors) {
      const e = entry(color);
      if (!e.pages.includes(page.label)) e.pages.push(page.label);
    }
  }

  const content = doc.content ?? [];
  let sceneIndex = -1;
  content.forEach((node, i) => {
    if (node.type !== 'sceneHeading') return;
    sceneIndex++;
    const scene: CoverSheetScene = {
      number: opts.sceneNumbersVisible ? shownSceneNumber(node.attrs, sceneIndex) : '',
      heading: jsonBlockText(node).trim(),
    };
    if (node.attrs?.omitted === true) {
      // Omitting rewrites the heading in the colour it is omitted in.
      const color = blockRevision(node);
      if (color) entry(color).omittedScenes.push(scene);
      return;
    }
    const rawNumber = node.attrs?.sceneNumber != null ? String(node.attrs.sceneNumber).trim() : '';
    const color = INSERTED_NUMBER.test(rawNumber)
      // An inserted number (42A) belongs to the round that inserted the
      // heading: the oldest one on it, whatever was retyped since.
      ? earliestRevision(runColors(node))
      : wholeSceneColor(content, i);
    if (color) entry(color).newScenes.push(scene);
  });

  return [...entries.values()].sort((a, b) => revisionRank(a.color) - revisionRank(b.color));
}

/** The revision of every text run in `node` (null for an unrevised run). */
function runColors(node: JSONContent, out: Array<string | null> = []): Array<string | null> {
  if (node.type === 'text') {
    if (node.text) {
      const mark = node.marks?.find((m) => m.type === 'textStyle' && m.attrs?.[REVISION_ATTR]);
      out.push(mark ? canonical(String(mark.attrs![REVISION_ATTR])) : null);
    }
    return out;
  }
  for (const child of node.content ?? []) runColors(child, out);
  return out;
}

function earliestRevision(colors: Array<string | null>): string | null {
  let best: string | null = null;
  for (const c of colors) if (c && (best === null || revisionRank(c) < revisionRank(best))) best = c;
  return best;
}

/** The colour a scene was written in when every text run of it, heading
 *  included, carries that one revision; null otherwise. */
function wholeSceneColor(content: JSONContent[], headingIndex: number): string | null {
  const colors = runColors(content[headingIndex]);
  for (let j = headingIndex + 1; j < content.length && !SCENE_BOUNDARIES.has(content[j].type ?? ''); j++) {
    runColors(content[j], colors);
  }
  const first = colors[0];
  return first && colors.every((c) => c === first) ? first : null;
}

/**
 * Page numbers as a cover sheet prints them: runs of plain numbers become
 * ranges, and anything else (12A, 13-14) stands on its own — "3, 5-7, 7A, 9".
 */
export function formatPageList(labels: string[]): string {
  const parts: string[] = [];
  let runStart: number | null = null;
  let runEnd: number | null = null;
  const flush = () => {
    if (runStart === null) return;
    parts.push(runStart === runEnd ? String(runStart) : `${runStart}-${runEnd}`);
    runStart = runEnd = null;
  };
  for (const label of labels) {
    const n = /^\d+$/.test(label) ? Number(label) : null;
    if (n !== null && runEnd !== null && n === runEnd + 1) {
      runEnd = n;
    } else {
      flush();
      if (n !== null) { runStart = n; runEnd = n; } else parts.push(label);
    }
  }
  flush();
  return parts.join(', ');
}

/** What the cover sheet's words are, in the interface language. */
export interface CoverSheetText {
  heading: (color: string) => string;
  date: (date: string) => string;
  pages: string;
  newScenes: string;
  omittedScenes: string;
  none: string;
  notes: string;
  colorLabel: (color: string) => string;
}

export interface CoverSheetDetails {
  title: string;
  /** The date each revision went out, by colour; absent prints none. */
  dates: Record<string, string>;
  /** The writer's own note, printed under the lists. */
  notes: string;
  pageWidthPt: number;
  pageHeightPt: number;
}

interface Line { text: string; size: number; bold?: boolean; gap?: number; band?: string | null }

/** What one entry's sheet says, top to bottom. */
function sheetLines(entry: CoverSheetEntry, details: CoverSheetDetails, text: CoverSheetText): Line[] {
  const out: Line[] = [
    { text: details.title, size: 20, bold: true, gap: 6 },
    { text: text.heading(text.colorLabel(entry.color)), size: 16, bold: true, gap: 2 },
  ];
  const date = details.dates[entry.color];
  if (date) out.push({ text: text.date(date), size: 11 });
  // A band in the revision's paper colour; the name above carries the meaning,
  // so the memo reads the same printed in black and white.
  const paper = findRevisionColor(entry.color);
  out.push({ text: '', size: 0, band: paper && paper.base !== 'white' ? paper.paper : null });
  out.push({ text: `${text.pages} (${entry.pages.length})`, size: 12, bold: true, gap: 0 });
  out.push({ text: entry.pages.length ? formatPageList(entry.pages) : text.none, size: 12, gap: 10 });
  const scenes = (title: string, list: CoverSheetScene[]) => {
    out.push({ text: title, size: 12, bold: true, gap: 0 });
    if (list.length === 0) out.push({ text: text.none, size: 12, gap: 10 });
    list.forEach((sc, i) => out.push({
      text: sc.number ? `${sc.number}  ${sc.heading}` : sc.heading, size: 12, gap: i === list.length - 1 ? 10 : 0,
    }));
  };
  scenes(text.newScenes, entry.newScenes);
  scenes(text.omittedScenes, entry.omittedScenes);
  if (details.notes.trim()) {
    out.push({ text: text.notes, size: 12, bold: true, gap: 0 });
    for (const para of details.notes.trim().split(/\n/)) out.push({ text: para, size: 12, gap: 0 });
  }
  return out;
}

/** One cover sheet per entry, as a PDF, in the faces its text needs. */
export async function coverSheetPdf(entries: CoverSheetEntry[], details: CoverSheetDetails, text: CoverSheetText): Promise<Uint8Array> {
  const { default: jsPDF } = await import('jspdf');
  const { embedUnicodeFonts, requiredUnicodeFaces } = await import('./pdfUnicodeFont');
  const { pdfTextKit } = await import('./pdfTextKit');
  const { pageWidthPt: w, pageHeightPt: h } = details;
  const orientation = w > h ? 'landscape' as const : 'portrait' as const;
  const pdf = new jsPDF({ unit: 'pt', format: [w, h], orientation });
  const margin = 72;
  const width = w - margin * 2;

  const sheets = entries.map((e) => sheetLines(e, details, text));
  const drawn = sheets.flat().filter((l) => l.text).map((l) => ({ text: l.text, bold: !!l.bold, sans: true }));
  const fonts = await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), 0);
  const { write, wrap } = await pdfTextKit(pdf, fonts);

  sheets.forEach((sheet, index) => {
    if (index > 0) pdf.addPage([w, h], orientation);
    let y = margin;
    for (const line of sheet) {
      if (line.band !== undefined) {
        pdf.setDrawColor('#999999');
        if (line.band) {
          pdf.setFillColor(line.band);
          pdf.rect(margin, y, width, 10, 'FD');
        } else {
          pdf.line(margin, y + 5, margin + width, y + 5);
        }
        y += 18;
        continue;
      }
      const style = line.bold ? 'bold' : 'normal';
      pdf.setFontSize(line.size);
      for (const part of wrap(line.text, width, style)) {
        if (y + line.size > h - margin) {
          pdf.addPage([w, h], orientation);
          y = margin;
        }
        write(part, margin, y + line.size, style);
        y += line.size * 1.3;
      }
      y += line.gap ?? 4;
    }
  });

  return new Uint8Array(pdf.output('arraybuffer'));
}
