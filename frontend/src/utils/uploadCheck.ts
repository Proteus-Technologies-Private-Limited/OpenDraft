/**
 * File → Export → Submissions and Pitch → Check Before Upload: the open script
 * against the rules a site or contest publishes, before it is uploaded.
 *
 * `checkUpload` is pure and works on the pages the editor and the PDF both use.
 * Another site is another entry in `UPLOAD_SITES`, taken from its own guide.
 *
 * Sources: The Black List's "Screenplay Formatting Guide" (August 2024) and
 * "Episodic Script Formatting Guide" (February 2026). They ask for "standard
 * screenplay margins" without measurements, so the ranges here are ours; the
 * bottom one lets through Final Draft's own page, which leaves 0.86 in.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { computeBreaks, computePageBlocks, type TemplateHints } from '../editor/pagination';
import type { PageLayout } from '../stores/editorStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { COURIER_FONTS } from './fonts';
import type { FootnotePlan } from './footnotes';
import { BASE_FONT_PT, scriptFontSize } from './fontScale';
import { lineMultiplierFor } from './lineSpacing';
import { startPages } from './lockedPages';
import { isNonPrintingType } from './nonPrinting';

export const UPLOAD_KINDS = ['feature', 'oneHour', 'halfHour', 'multiCam'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

export interface UploadGuide {
  url: string;
  /** Year and month of the guide the rules were taken from. */
  date: string;
}

export interface UploadSite {
  name: string;
  pages: Record<UploadKind, { min: number; max: number }>;
  /** The longest a tag at the end of an episode should run. */
  maxTagPages: number;
  guides: { feature: UploadGuide; tv: UploadGuide };
}

export const UPLOAD_SITES = {
  blackList: {
    name: 'The Black List', // i18n-ignore: brand name
    pages: {
      feature: { min: 65, max: 160 },
      oneHour: { min: 45, max: 75 },
      halfHour: { min: 20, max: 45 },
      multiCam: { min: 35, max: 65 },
    },
    maxTagPages: 3,
    guides: {
      feature: { url: 'https://d1dlq8f5fkueth.cloudfront.net/resources/script-standards-v3.pdf', date: '2024-08' },
      tv: { url: 'https://d1dlq8f5fkueth.cloudfront.net/resources/tv-standards-v4.pdf', date: '2026-02' },
    },
  },
} satisfies Record<string, UploadSite>;

export type UploadFindingId =
  | 'format' | 'pages' | 'titlePage'
  | 'font' | 'fontRuns' | 'fontSize' | 'fontOk' | 'titleFont'
  | 'margins' | 'paper' | 'marginsOk'
  | 'dialogueSpacing' | 'dialogueSpacingOk' | 'lineSpacing'
  | 'tag' | 'tagOk' | 'laterEpisode';

export interface UploadFinding {
  id: UploadFindingId;
  /** `fix`: against the site's rules. `advice`: worth a look before uploading. */
  level: 'fix' | 'advice' | 'ok';
  /** Script pages it is on, counted from 1. Empty when it is about the whole script. */
  pages: number[];
  /** Numbers and names for the message, in inches where they are lengths. */
  values: Record<string, number | string>;
}

export interface UploadScript {
  doc: PmNode;
  title: string;
  layout: PageLayout;
  hints: TemplateHints;
  /** Printed footnotes and endnotes, which take room on the page. */
  footnotes: FootnotePlan | null;
  /** The font the script is set in. */
  font: string;
  template: FormattingTemplate;
  /** Whether exports carry the title page. */
  titlePage: boolean;
}

/** The right edge of a line of action in the PDF, in inches from the left of the sheet. */
const TEXT_RIGHT_EDGE = 7.5;
const NARROWEST_SIDE = 0.75;
const NARROWEST_TOP_BOTTOM = 0.85;
const WIDEST_TOP_BOTTOM = 1.3;
const LETTER = { width: 8.5, height: 11 };

const TAG = /^\s*(?:the\s+)?(?:end\s+|closing\s+)?tag\b/i;
const SEASON_EPISODE = /\bS(\d{1,2})\s*E(\d{1,3})\b/i;
const EPISODE_NUMBER = /\b(?:episode|ep\.?)\s*(?:#|no\.?|number)?\s*(\d{1,4})\b/i;

/** What the script would be uploaded as, from its format. */
export function guessUploadKind(template: FormattingTemplate): UploadKind {
  if (template.scriptTypeGroup !== 'TV') return 'feature';
  if (lineMultiplierFor(template, 'dialogue') >= 2) return 'multiCam';
  return (template.lengthTarget?.maxPages ?? 0) > 45 ? 'oneHour' : 'halfHour';
}

/** A plain film or TV page: other script types, and speeches set beside the name, follow other rules. */
function isScreenplayFormat(template: FormattingTemplate): boolean {
  return (!template.scriptTypeGroup || template.scriptTypeGroup === 'TV') && !template.rules.character?.speechBeside;
}

const isCourier = (font: string) => {
  const first = font.split(',')[0].replace(/["']/g, '').trim().toLowerCase();
  return COURIER_FONTS.some((name) => name.toLowerCase() === first);
};

/** Fonts other than Courier set on the text itself, and the pages they are on (0 is the title page). */
function otherFonts(doc: PmNode, pageOf: readonly number[]): Map<string, Set<number>> {
  const found = new Map<string, Set<number>>();
  doc.forEach((block, _offset, index) => {
    if (isNonPrintingType(block.type.name)) return;
    block.descendants((node) => {
      if (!node.isText || !node.text?.trim()) return;
      const font: unknown = node.marks.find((mark) => mark.type.name === 'textStyle')?.attrs.fontFamily;
      if (typeof font !== 'string' || !font || isCourier(font)) return;
      const pages = found.get(font) ?? new Set<number>();
      pages.add(pageOf[index]);
      found.set(font, pages);
    });
  });
  return found;
}

/** The tags in the script: the page each starts on and how many pages it runs. */
function tagLengths(script: UploadScript): { page: number; length: number }[] {
  const { doc } = script;
  const spans: { from: number; to: number }[] = [];
  let open = false;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'newAct') return;
    if (open) spans[spans.length - 1].to = offset;
    open = TAG.test(node.textContent);
    if (open) spans.push({ from: offset, to: doc.content.size });
  });
  if (!spans.length) return [];
  const pages = computePageBlocks(doc, script.layout, script.hints, script.footnotes);
  return spans.flatMap(({ from, to }) => {
    const on = pages.flatMap((page, sheet) => page.blocks
      .filter((block) => block.docPos >= from && block.docPos < to)
      .map((block) => ({ sheet, page, block })));
    if (!on.length) return [];
    const first = on[0];
    const last = on[on.length - 1];
    const lines = (last.sheet - first.sheet) * first.page.linesPerPage
      + last.block.lineStart + last.block.lineCount - first.block.lineStart;
    return [{ page: first.page.pageNumber, length: lines / first.page.linesPerPage }];
  });
}

/** Where the script calls itself an episode after the first, or null. */
export function laterEpisode(texts: readonly string[]): string | null {
  for (const text of texts) {
    const both = SEASON_EPISODE.exec(text);
    if (both) {
      if (Number(both[1]) > 1 || Number(both[2]) > 1) return both[0];
      continue;
    }
    const single = EPISODE_NUMBER.exec(text);
    // 101 (and 100) is how a first season numbers its pilot.
    if (single && ![0, 1, 100, 101].includes(Number(single[1]))) return single[0];
  }
  return null;
}

export function checkUpload(script: UploadScript, site: UploadSite, kind: UploadKind): UploadFinding[] {
  const { doc, layout, template } = script;
  const findings: UploadFinding[] = [];
  const add = (level: UploadFinding['level'], id: UploadFindingId, values: UploadFinding['values'] = {}, pages: number[] = []) =>
    findings.push({ id, level, pages, values });

  if (!isScreenplayFormat(template)) add('fix', 'format');

  const { pageCount, breaks } = computeBreaks(doc, layout, script.hints, script.footnotes);
  const { min, max } = site.pages[kind];
  add(pageCount < min || pageCount > max ? 'fix' : 'ok', 'pages', { total: pageCount, min, max });
  const hasTitlePage = breaks.some((brk) => brk.isTitlePage);
  if (script.titlePage && hasTitlePage && pageCount === max) add('advice', 'titlePage', { total: pageCount + 1 });

  const fonts = otherFonts(doc, startPages(doc.childCount, breaks));
  const inScript = [...fonts].filter(([, pages]) => [...pages].some((page) => page > 0));
  const inTitle = script.titlePage ? [...fonts].filter(([, pages]) => pages.has(0)) : [];
  const size = scriptFontSize(layout);
  if (!isCourier(script.font)) add('fix', 'font', { font: script.font });
  if (size !== BASE_FONT_PT) add('fix', 'fontSize', { size });
  if (inScript.length) {
    const pages = new Set(inScript.flatMap(([, on]) => [...on].filter((page) => page > 0)));
    add('fix', 'fontRuns', { fonts: inScript.map(([font]) => font).join(', ') }, [...pages].sort((a, b) => a - b));
  }
  if (inTitle.length) add('advice', 'titleFont', { fonts: inTitle.map(([font]) => font).join(', ') });
  if (!findings.some(({ id }) => id === 'font' || id === 'fontSize' || id === 'fontRuns')) add('ok', 'fontOk');

  // The PDF sets the script from 1.5 to 7.5 in whatever Page Setup's side
  // margins say, so only the sheet's width can bring its edge too close.
  const top = layout.topMargin / 72;
  const bottom = layout.bottomMargin / 72;
  const letter = Math.abs(layout.pageWidth - LETTER.width) < 0.02 && Math.abs(layout.pageHeight - LETTER.height) < 0.02;
  if (Math.min(top, bottom) < NARROWEST_TOP_BOTTOM) add('fix', 'margins', { top, bottom });
  else if (Math.max(top, bottom) > WIDEST_TOP_BOTTOM) add('advice', 'margins', { top, bottom });
  if (!letter) {
    add(layout.pageWidth - TEXT_RIGHT_EDGE < NARROWEST_SIDE ? 'fix' : 'advice', 'paper',
      { width: layout.pageWidth, height: layout.pageHeight });
  }
  if (!findings.some(({ id }) => id === 'margins' || id === 'paper')) add('ok', 'marginsOk');

  const dialogueLines = lineMultiplierFor(template, 'dialogue');
  if (kind === 'multiCam') {
    if (dialogueLines >= 2) add('ok', 'dialogueSpacingOk');
    else add('fix', 'dialogueSpacing');
  }
  if (lineMultiplierFor(template, 'action') > 1 || (kind !== 'multiCam' && dialogueLines > 1)) add('advice', 'lineSpacing');

  if (kind !== 'feature') {
    const tags = tagLengths(script);
    const long = tags.filter(({ length }) => length > site.maxTagPages);
    for (const { page, length } of long) {
      // Rounded up, so a tag just over the limit is not shown as at it.
      add('advice', 'tag', { length: Math.ceil(length * 10) / 10, max: site.maxTagPages }, [page]);
    }
    if (tags.length && !long.length) add('ok', 'tagOk', { max: site.maxTagPages });

    const names = [script.title];
    doc.forEach((node) => {
      if (node.type.name === 'titlePage' || node.type.name === 'showEpisode') names.push(node.textContent);
    });
    const text = laterEpisode(names);
    if (text) add('advice', 'laterEpisode', { text });
  }
  return findings;
}
