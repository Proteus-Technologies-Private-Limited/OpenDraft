/**
 * Tools → Analytics → Check Before Upload: the open script
 * against the rules a site or contest publishes, before it is uploaded.
 *
 * `checkUpload` is pure and works on the pages the editor and the PDF both use.
 * Another site is another entry in `UPLOAD_SITES`, taken from its own guide.
 *
 * Sources: The Black List's "Screenplay Formatting Guide" (August 2024) and
 * "Episodic Script Formatting Guide" (February 2026). They ask for "standard
 * screenplay margins" without measurements, so the ranges here are ours; the
 * bottom one lets through Final Draft's own page, which leaves 0.86 in.
 *
 * The contests: the 2026-2027 Nicholl Fellowships rules, and the rules of the
 * 2027 PAGE Awards and the 2027 Austin Film Festival. Some of their page
 * counts are limits and some are only recommended, which `PageRange` keeps
 * apart. PAGE's rules ask for shorts under 30 pages.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { computeBreaks, computePageBlocks, type TemplateHints } from '../editor/pagination';
import { resolveHeaderFooter, type PageLayout } from '../stores/editorStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { COURIER_FONTS } from './fonts';
import type { FootnotePlan } from './footnotes';
import { BASE_FONT_PT, scriptFontSize } from './fontScale';
import { lineMultiplierFor } from './lineSpacing';
import { startPages } from './lockedPages';
import { isNonPrintingType } from './nonPrinting';
import { anonymousLayout } from './submissionPackage';
import { blindWriter } from './blindCopy';
import { bandNamesWriter, isContactLine, nameFinder, namesInStory, writersIn, type Writer } from './writerNames';

export const UPLOAD_KINDS = ['feature', 'short', 'oneHour', 'halfHour', 'multiCam'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

/** What only the writer can answer, listed under the findings. */
export type UploadQuestion =
  | 'pilot' | 'rights' | 'original' | 'english' | 'anonymous' | 'titleOnly' | 'ai' | 'noAi' | 'pdf' | 'unlocked' | 'under5Mb';

export interface UploadGuide {
  url: string;
  /** Year and month of the guide the rules were taken from. */
  date?: string;
  /** For a contest, the year the rules are for. */
  edition?: string;
}

export interface PageRange {
  min: number;
  max: number;
  /** Only a recommended length: a script outside it is still accepted. */
  recommended?: true;
}

export interface UploadSite {
  name: string;
  /** The kinds of script it takes. */
  pages: Partial<Record<UploadKind, PageRange>> & { feature: PageRange };
  /** The most pages it accepts of any script, where the ranges are only recommended. */
  mostPages?: number;
  /** The page its readers may stop at. */
  readTo?: number;
  /** The rules say that the title page is not counted. */
  titlePageNotCounted?: true;
  /** The longest a tag at the end of an episode should run. */
  maxTagPages?: number;
  /** Television has to be a pilot, not an episode of an existing show. */
  pilotsOnly?: true;
  /** Scripts are judged without the writer's name. */
  anonymous?: true;
  /** Page numbers belong at the top right: a rule (`fix`) or a recommendation. */
  pageNumbers?: 'fix' | 'advice';
  /** How firmly it asks for double-spaced dialogue in a multi-camera script. */
  multiCamSpacing: 'fix' | 'advice';
  questions: readonly UploadQuestion[];
  guides: { feature: UploadGuide; tv: UploadGuide };
}

const oneGuide = (guide: UploadGuide) => ({ feature: guide, tv: guide });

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
    pilotsOnly: true,
    multiCamSpacing: 'fix',
    questions: ['pilot', 'rights', 'pdf'],
    guides: {
      feature: { url: 'https://d1dlq8f5fkueth.cloudfront.net/resources/script-standards-v3.pdf', date: '2024-08' },
      tv: { url: 'https://d1dlq8f5fkueth.cloudfront.net/resources/tv-standards-v4.pdf', date: '2026-02' },
    },
  },
  nicholl: {
    name: 'The Nicholl Fellowship', // i18n-ignore: brand name
    pages: { feature: { min: 80, max: 125 } },
    anonymous: true,
    multiCamSpacing: 'advice',
    questions: ['original', 'english', 'anonymous', 'ai'],
    guides: oneGuide({
      url: 'https://www.oscars.org/sites/oscars/files/2026-06/2026-2027%20Nicholl%20Rules%20Terms%20and%20Conditions%20(1).pdf?VersionId=nR0FBxECCDhQqRHFQbe08v4dccpBtxwf',
      edition: '2026–2027',
    }),
  },
  page: {
    name: 'PAGE Awards', // i18n-ignore: brand name
    pages: {
      feature: { min: 80, max: 120, recommended: true },
      short: { min: 1, max: 29, recommended: true },
      oneHour: { min: 30, max: 75, recommended: true },
      halfHour: { min: 30, max: 75, recommended: true },
      multiCam: { min: 30, max: 75, recommended: true },
    },
    mostPages: 135,
    titlePageNotCounted: true,
    pilotsOnly: true,
    anonymous: true,
    pageNumbers: 'advice',
    multiCamSpacing: 'advice',
    questions: ['pilot', 'original', 'english', 'anonymous', 'titleOnly', 'ai', 'unlocked'],
    guides: oneGuide({ url: 'https://pageawards.com/the-contest/the-rules/', edition: '2027' }),
  },
  austin: {
    name: 'The Austin Film Festival', // i18n-ignore: brand name
    pages: {
      feature: { min: 90, max: 120, recommended: true },
      short: { min: 5, max: 40 },
      oneHour: { min: 45, max: 70, recommended: true },
      halfHour: { min: 22, max: 40, recommended: true },
      multiCam: { min: 52, max: 58, recommended: true },
    },
    readTo: 140,
    anonymous: true,
    pageNumbers: 'fix',
    multiCamSpacing: 'advice',
    questions: ['rights', 'english', 'anonymous', 'titleOnly', 'noAi', 'under5Mb'],
    guides: oneGuide({
      url: 'https://austinfilmfestival.com/wp-content/uploads/2026/12/SPLAY-COMPETITION-RULES.pdf',
      edition: '2027',
    }),
  },
} satisfies Record<string, UploadSite>;

export type UploadSiteId = keyof typeof UPLOAD_SITES;
export const UPLOAD_SITE_IDS = Object.keys(UPLOAD_SITES) as UploadSiteId[];

/** `kind` where the site takes it, or a feature, which they all take. */
export function kindFor(site: UploadSite, kind: UploadKind): UploadKind {
  return site.pages[kind] ? kind : 'feature';
}

const isEpisodic = (kind: UploadKind) => kind !== 'feature' && kind !== 'short';

export function guideFor(site: UploadSite, kind: UploadKind): UploadGuide {
  return isEpisodic(kind) ? site.guides.tv : site.guides.feature;
}

export function questionsFor(site: UploadSite, kind: UploadKind): readonly UploadQuestion[] {
  return site.questions.filter((question) => question !== 'pilot' || isEpisodic(kind));
}

export type UploadFindingId =
  | 'format' | 'featureOnly' | 'pages' | 'pagesAbout' | 'pagesUnder' | 'tooLong' | 'readTo' | 'titlePage'
  | 'writerTitlePage' | 'writerHeader' | 'writerScript' | 'pageNumbers'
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
  /** The writer as the project has them, once it has been read. */
  writer?: Writer;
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

/** A copyright line, up to whoever it names: "© 2026 ", "Copyright (c) 2025-2026 by ". */
const COPYRIGHT = /^\s*(?:(?:©|\(c\)|copyright)[\s:]*)+(?:[\d\s,\-–]|by\s)*/i;
const RIGHTS_RESERVED = /all rights reserved\.?/i;

/** A full name in a writing system that puts no space in it. */
const UNSPACED_NAME = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

const linesOf = (text: unknown) => String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
/** The text of a block, with a line break where one cell or column ends. */
const textOf = (block: PmNode) => block.textBetween(0, block.content.size, '\n');

/**
 * The writer as the project and the title page have them, and whether the
 * title page names them. The page keeps the credit, the writer and the source
 * in one block, so what the title page's own fields say is not the writer is
 * left out of it.
 */
function titlePageWriter(script: UploadScript): { writer: Writer; named: boolean } {
  const page: { field: string; lines: string[] }[] = [];
  const notWriter = new Set<string>();
  let named = false;
  script.doc.forEach((node) => {
    if (node.type.name !== 'titlePage') return;
    const { field, tpGenre, tpCredit, tpBasedOn, tpWrittenBy, tpContact } = node.attrs;
    page.push({ field, lines: linesOf(textOf(node)) });
    for (const line of [tpGenre, tpCredit, tpBasedOn].flatMap(linesOf)) notWriter.add(line);
    if (writersIn(String(tpWrittenBy ?? '')).length || linesOf(tpContact).length) named = true;
  });
  const credited = page.filter(({ field }) => field === 'author')
    .flatMap(({ lines }) => lines.filter((line) => !notWriter.has(line) && writersIn(line).length > 0));
  const project = script.writer ?? { author: '', contact: '' };
  const writer = blindWriter(script.doc.toJSON(), { author: [project.author, ...credited].join('\n'), contact: project.contact });

  const names = nameFinder(namesInStory(writer));
  const owner = (line: string) => COPYRIGHT.test(line)
    && /\p{L}/u.test(line.replace(COPYRIGHT, '').replace(RIGHTS_RESERVED, ''));
  named ||= credited.length > 0 || page.some(({ field, lines }) => (field === 'contact' && lines.length > 0)
    || lines.some((line) => names(line) || owner(line) || (field !== 'title' && isContactLine(line, writer))));
  return { writer, named };
}

/** Where the script names its writer: scripts judged without names must not. */
function writerFindings(script: UploadScript, pageOf: readonly number[]): Pick<UploadFinding, 'id' | 'pages'>[] {
  const { doc, layout } = script;
  const found: Pick<UploadFinding, 'id' | 'pages'>[] = [];
  const { writer, named } = titlePageWriter(script);
  if (script.titlePage && named) found.push({ id: 'writerTitlePage', pages: [] });

  // What a blind copy would take out of the header and footer.
  const bands = (of: PageLayout) => {
    const { headerContent, footerContent } = resolveHeaderFooter(of);
    return [headerContent, footerContent].flatMap(({ left, center, right }) => [left, center, right]);
  };
  const blind = bands(anonymousLayout(layout, writer));
  if (bands(layout).some((text, slot) => bandNamesWriter(text, blind[slot]))) found.push({ id: 'writerHeader', pages: [] });

  // A writer known by one name, such as Prince, is left out here: a character may well share it.
  const single = new Set(writersIn(writer.author).filter((name) => !name.includes(' ') && !UNSPACED_NAME.test(name)));
  const inStory = nameFinder(namesInStory(writer).filter((name) => !single.has(name)));
  const pages = new Set<number>();
  doc.forEach((block, _offset, index) => {
    if (block.type.name === 'titlePage' || isNonPrintingType(block.type.name)) return;
    if (inStory(textOf(block))) pages.add(pageOf[index]);
  });
  if (pages.size) found.push({ id: 'writerScript', pages: [...pages].sort((a, b) => a - b) });
  return found;
}

export function checkUpload(script: UploadScript, site: UploadSite, asked: UploadKind): UploadFinding[] {
  const { doc, layout, template } = script;
  const kind = kindFor(site, asked);
  const findings: UploadFinding[] = [];
  const add = (level: UploadFinding['level'], id: UploadFindingId, values: UploadFinding['values'] = {}, pages: number[] = []) =>
    findings.push({ id, level, pages, values });

  const television = template.scriptTypeGroup === 'TV';
  const takesTelevision = UPLOAD_KINDS.some((k) => isEpisodic(k) && site.pages[k]);
  if (!takesTelevision && (television || !isScreenplayFormat(template))) add('fix', 'featureOnly');
  else if (!isScreenplayFormat(template)) add('fix', 'format');

  const { pageCount, breaks } = computeBreaks(doc, layout, script.hints, script.footnotes);
  const { min, max, recommended } = site.pages[kind] ?? site.pages.feature;
  const inRange = pageCount >= min && pageCount <= max;
  if (site.mostPages && pageCount > site.mostPages) add('fix', 'tooLong', { total: pageCount, max: site.mostPages });
  else if (!recommended) add(inRange ? 'ok' : 'fix', 'pages', { total: pageCount, min, max });
  else if (min === 1) add(inRange ? 'ok' : 'advice', 'pagesUnder', { total: pageCount, limit: max + 1 });
  else add(inRange ? 'ok' : 'advice', 'pagesAbout', { total: pageCount, min, max });
  if (site.readTo && pageCount > site.readTo) add('advice', 'readTo', { page: site.readTo });
  const hasTitlePage = breaks.some((brk) => brk.isTitlePage);
  const limit = site.mostPages ?? (recommended ? undefined : max);
  if (script.titlePage && hasTitlePage && !site.titlePageNotCounted && pageCount === limit) {
    add('advice', 'titlePage', { total: pageCount + 1 });
  }

  const pageOf = startPages(doc.childCount, breaks);
  if (site.anonymous) {
    for (const { id, pages } of writerFindings(script, pageOf)) add('fix', id, {}, pages);
  }
  const numbered = resolveHeaderFooter(layout).headerContent.right;
  if (site.pageNumbers && !/\{(?:act-scene-)?page\}/.test(numbered)) add(site.pageNumbers, 'pageNumbers');

  const fonts = otherFonts(doc, pageOf);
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
    else add(site.multiCamSpacing, 'dialogueSpacing');
  }
  if (lineMultiplierFor(template, 'action') > 1 || (kind !== 'multiCam' && dialogueLines > 1)) add('advice', 'lineSpacing');

  if (isEpisodic(kind) && site.maxTagPages) {
    const most = site.maxTagPages;
    const tags = tagLengths(script);
    const long = tags.filter(({ length }) => length > most);
    for (const { page, length } of long) {
      // Rounded up, so a tag just over the limit is not shown as at it.
      add('advice', 'tag', { length: Math.ceil(length * 10) / 10, max: most }, [page]);
    }
    if (tags.length && !long.length) add('ok', 'tagOk', { max: most });
  }

  if (isEpisodic(kind) && site.pilotsOnly) {
    const names = [script.title];
    doc.forEach((node) => {
      if (node.type.name === 'titlePage' || node.type.name === 'showEpisode') names.push(node.textContent);
    });
    const text = laterEpisode(names);
    if (text) add('advice', 'laterEpisode', { text });
  }
  return findings;
}
