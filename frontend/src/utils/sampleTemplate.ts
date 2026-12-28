/**
 * Template from a sample script: Format → Formatting Template → From a Sample
 * Script. A writer working on a spec of an existing show picks one of its
 * scripts, and this reads how that script is laid out — its teaser, acts and
 * tag, how scenes are numbered, what starts a new page, the page header — into
 * a template of the writer's own.
 *
 * Only the layout is taken. The outline has placeholder scenes; apart from act
 * names and the header, which the writer sees and can edit first, no line of
 * the sample goes into the template. The file is read, never opened: nothing
 * in the editor or its stores changes.
 *
 * `findSampleLayout` and `sampleTemplate` are pure and tested on plain JSON;
 * `readSample` is the part that reads files.
 */
import type { JSONContent } from '@tiptap/react';
import type { FormattingElementRule, FormattingTemplate, StarterNode } from '../stores/formattingTypes';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import {
  DEFAULT_FOOTER_CONTENT, DEFAULT_HEADER_CONTENT, DEFAULT_PAGE_LAYOUT,
  type HeaderFooterContent, type PageLayout,
} from '../stores/editorStore';
import { isSystemTemplateId, templateForSavedContent } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { HALF_HOUR_SINGLE_CAM_ID } from '../stores/templates/halfHourSingleCamTemplate';
import { MULTICAM_SITCOM_ID } from '../stores/templates/multicamSitcomTemplate';
import { ONE_HOUR_DRAMA_ID } from '../stores/templates/oneHourDramaTemplate';
import { extensionOf, importedSceneLetters, parseScreenplayImport } from './importScreenplay';
import { fdxElementStyles, type FDXElementStyle } from './fdxParser';
import { parseOdraft } from './odraftFormat';
import type { PdfPageText } from './pdfImport';
import { computeSceneTiming, DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { defaultActName } from './scriptStructure';

/** An act of the sample: its name, the line that closes it, and how many scenes it holds. */
export interface SampleAct {
  name: string;
  /** Empty when nothing closes it. */
  end: string;
  scenes: number;
}

export type SampleSceneNumbering = 'none' | 'numbers' | 'letters';

export interface SampleLayout {
  /** The script's title, or the file's name. */
  title: string;
  acts: SampleAct[];
  /** Scenes come before the first named act, as an untitled cold open. */
  opensUntitled: boolean;
  scenes: number;
  /** Counted in a PDF, estimated in other files. */
  pages: number;
  pagesEstimated: boolean;
  sceneNumbering: SampleSceneNumbering;
  /** Null: the file does not say, so the chosen layout decides. */
  actsBreak: boolean | null;
  scenesBreak: boolean | null;
  /** Null: the file has none to read. */
  header: HeaderFooterContent | null;
  footer: HeaderFooterContent | null;
  headerStartPage?: number;
  footerStartPage?: number;
  /** Page size in inches, when the file says and it is not US Letter. */
  pageSize: { pageWidth: number; pageHeight: number } | null;
  /** How the file itself styles its elements. */
  styles: Record<string, Partial<FormattingElementRule>>;
  lineSpacing?: number;
  lineHeightMultiplier?: Record<string, number>;
  /** The format the file carries whole (Fade In, .odraft …), or null. */
  own: FormattingTemplate | null;
  /** The built-in layout the sample is closest to. */
  suggestedBase: string;
}

/** What a file says about its layout beside its text. */
export interface SampleSource {
  doc: JSONContent;
  title: string;
  pageLayout?: Partial<PageLayout> | null;
  own?: FormattingTemplate | null;
  /** A PDF's printed pages. */
  pdf?: { pages: PdfPageText[]; layout: Array<{ page: number } | null> };
  /** An .fdx's element settings. */
  fdxStyles?: Record<string, FDXElementStyle>;
  lineSpacing?: number;
  lineHeightMultiplier?: Record<string, number>;
}

const NUMBER = '(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|[IVX]+|\\d{1,2})';
const ACT_NAME = `(?:ACT\\s+${NUMBER}|TEASER|COLD\\s+OPEN(?:ING)?|PROLOGUE|EPILOGUE|TAG|CODA)`;
const ACT_RE = new RegExp(`^["“]?(${ACT_NAME})["”]?[.:]?(?:[\\s,:/–—-]*SCENE\\s+[A-Z0-9]{1,5})?$`, 'i');
const END_RE = new RegExp(`^END\\s+(?:OF\\s+)?(?:THE\\s+)?(?:${ACT_NAME}|SHOW|EPISODE)[.:]?$`, 'i');
const LETTERED_SCENE_RE = /^(?:.*[\s,:/–—-])?SCENE\s+[A-Z]{1,2}$/;
const CONTD_RE = /\s*\(CONT(?:['’]?D|INUED|\.)?\)\s*$/i;
const MAX_ACT_NAME = 60;

const textOf = (node: JSONContent): string =>
  typeof node.text === 'string' ? node.text : (node.content ?? []).map(textOf).join('');
const isCapitals = (text: string) => /\p{L}/u.test(text) && text === text.toUpperCase();
const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

interface FoundAct extends SampleAct { node: number }

/**
 * The acts, in order. A file with elements says which lines they are; in the
 * rest (a PDF, plain text) they are known by what they say, in capitals. A list
 * of acts in front of the script — a set list, a rundown — names acts that
 * hold no scene, and gives way to the real ones.
 */
function findActs(nodes: JSONContent[]): { acts: FoundAct[]; opensUntitled: boolean } {
  const acts: FoundAct[] = [];
  let leading = 0;
  nodes.forEach((node, index) => {
    const typed = node.type === 'newAct' || node.type === 'endOfAct' ? node.type : null;
    const raw = textOf(node).replace(/\s+/g, ' ').trim();
    const text = raw.replace(CONTD_RE, '');
    const last = acts[acts.length - 1];
    if (node.type === 'sceneHeading' && !ACT_RE.test(text)) {
      if (!raw) return;
      if (last) last.scenes++;
      else leading++;
      return;
    }
    if (['titlePage', 'dialogue', 'parenthetical', 'note'].includes(node.type ?? '')) return;
    const outline = node.type === 'section';
    if (typed === 'endOfAct' || (!typed && isCapitals(text) && END_RE.test(text))) {
      const name = text || String(node.attrs?.actName ?? '');
      if (last && !last.end) last.end = name.slice(0, MAX_ACT_NAME);
      return;
    }
    const match = ACT_RE.exec(text);
    if (typed !== 'newAct' && !(match && (outline || isCapitals(text)))) return;
    const numbered = acts.length + 1;
    const name = (match ? match[1] : text || String(node.attrs?.customName || node.attrs?.actName || '')
      || defaultActName(numbered)).slice(0, MAX_ACT_NAME);
    // "ACT ONE, SCENE B" and "ACT ONE (CONT'D)" carry on the act under way.
    if (last && !last.end && last.name.toUpperCase() === name.toUpperCase()) return;
    acts.push({ name, end: '', scenes: 0, node: index });
  });
  const real = acts.filter((act, i) => act.scenes > 0
    || !acts.some((other, j) => j !== i && other.name.toUpperCase() === act.name.toUpperCase() && (other.scenes > 0 || j > i)));
  return { acts: real, opensUntitled: real.length > 0 && leading > 0 };
}

/** Whether most of these lines are the first on their page. The script's own first line is not asked. */
function startPages(indexes: number[], layout: Array<{ page: number } | null>): boolean | null {
  let known = 0;
  let first = 0;
  for (const index of indexes) {
    const page = layout[index]?.page;
    let before = index - 1;
    while (before >= 0 && !layout[before]) before--;
    if (!page || before < 0) continue;
    known++;
    if (layout[before]!.page < page) first++;
  }
  return known === 0 ? null : share(first, known) >= 0.75;
}

const EMPTY_BAND: HeaderFooterContent = { left: '', center: '', right: '' };
const DATE_RE = /\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\.?\s+\d{1,2},?\s+\d{4})\b/gi;

/** The sample's title and dates as fields, so the header says the writer's own. */
function withFields(band: HeaderFooterContent, title: string): HeaderFooterContent {
  const name = title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const replace = (text: string) => {
    const dated = text.replace(DATE_RE, '{date}');
    return name.length >= 3 ? dated.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${name}(?=$|[^\\p{L}\\p{N}])`, 'giu'), '$1{title}') : dated;
  };
  return { left: replace(band.left), center: replace(band.center), right: replace(band.right) };
}

/** The running header or footer of a PDF: what most pages print in the band, with the number that counts up as {page}. */
function printedBand(pages: PdfPageText[], first: number, band: 'header' | 'footer'): { content: HeaderFooterContent; startPage: number } | null {
  const slots = ['left', 'center', 'right'] as const;
  const body = pages.slice(first).map((page) => {
    const texts = { ...EMPTY_BAND };
    for (const line of page.lines) {
      if (band === 'header' ? line.y >= 0.85 * 72 : line.y <= page.height - 0.6 * 72) continue;
      if (/^\(?\s*(?:MORE|CONTINUED)\s*\)?\s*:?/i.test(line.segments.map((s) => s.text).join(' '))) continue;
      for (const s of line.segments) {
        const middle = (s.x + s.xEnd) / 2 / page.width;
        const slot = Math.abs(middle - 0.5) < 0.1 ? 'center' : middle < 0.5 ? 'left' : 'right';
        texts[slot] = texts[slot] ? `${texts[slot]} ${s.text}` : s.text;
      }
    }
    // Dates first, so a day is never taken for a page number.
    for (const slot of slots) texts[slot] = texts[slot].replace(DATE_RE, '{date}');
    return texts;
  });

  // The page number is the one that keeps the same distance from the sheet's place in the file.
  const offsets = new Map<number, number>();
  body.forEach((texts, i) => {
    const seen = new Set(slots.flatMap((slot) => (texts[slot].match(/\b\d{1,4}\b/g) ?? []).map((n) => Number(n) - i)));
    for (const offset of seen) offsets.set(offset, (offsets.get(offset) ?? 0) + 1);
  });
  const [offset, times] = [...offsets].sort((a, b) => b[1] - a[1])[0] ?? [1, 0];
  const counted = times >= 2 && share(times, body.length) >= 0.4;

  const content = { ...EMPTY_BAND };
  let startPage = 0;
  for (const slot of slots) {
    const votes = new Map<string, { times: number; first: number }>();
    body.forEach((texts, i) => {
      const text = counted ? texts[slot].replace(/\b\d{1,4}\b/g, (n) => (Number(n) === i + offset ? '{page}' : n)) : texts[slot];
      if (!text) return;
      const vote = votes.get(text) ?? { times: 0, first: i };
      votes.set(text, { ...vote, times: vote.times + 1 });
    });
    const [text, best] = [...votes].sort((a, b) => b[1].times - a[1].times)[0] ?? ['', null];
    if (!best || best.times < 2 || share(best.times, body.length) < 0.4) continue;
    content[slot] = text;
    const printed = best.first + (counted ? offset : 1);
    startPage = startPage ? Math.min(startPage, printed) : printed;
  }
  return startPage ? { content, startPage: Math.max(1, startPage) } : null;
}

/** Whether a PDF's speeches are double-spaced: the gap between lines that share the dialogue indent. */
function dialogueIsDoubleSpaced(pages: PdfPageText[]): boolean {
  let double = 0;
  let single = 0;
  for (const page of pages) {
    page.lines.forEach((line, i) => {
      const above = page.lines[i - 1];
      if (!above || line.segments.length !== 1 || above.segments.length !== 1) return;
      const x = line.segments[0].x;
      const text = line.segments[0].text;
      if (Math.abs(x - above.segments[0].x) > 2 || x < 2.2 * 72 || x > 3.2 * 72 || isCapitals(text)) return;
      const lines = (line.y - above.y) / line.fontSize;
      if (lines < 1.5) single++;
      else if (lines < 2.6) double++;
    });
  }
  return double >= 5 && double > single * 2;
}

/** Bold and underline on nearly every line of an element, put there by hand rather than by its settings. */
function stylesFromMarks(nodes: JSONContent[]): Record<string, Partial<FormattingElementRule>> {
  const out: Record<string, Partial<FormattingElementRule>> = {};
  for (const type of ['sceneHeading', 'action', 'newAct', 'endOfAct', 'character']) {
    const lines = nodes.filter((n) => n.type === type && textOf(n).trim());
    for (const mark of ['bold', 'underline'] as const) {
      const marked = lines.filter((n) => (n.content ?? []).every((c) => !c.text?.trim() || c.marks?.some((m) => m.type === mark)));
      if (lines.length >= 2 && share(marked.length, lines.length) >= 0.8) out[type] = { ...out[type], [mark]: true };
    }
  }
  return out;
}

/** The layout of a sample script. */
export function findSampleLayout(source: SampleSource): SampleLayout {
  const nodes = source.doc.content ?? [];
  const { acts, opensUntitled } = findActs(nodes);
  const headings = nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.type === 'sceneHeading' && textOf(n).trim());

  const numbered = headings.filter(({ n }) => String(n.attrs?.sceneNumber ?? '').trim()).length;
  const letteredLines = nodes.filter((n) => LETTERED_SCENE_RE.test(textOf(n).trim())).length;
  const sceneNumbering: SampleSceneNumbering = letteredLines >= 2 || (numbered > 0 && importedSceneLetters(source.doc)) ? 'letters'
    : share(numbered, headings.length) >= 0.5 ? 'numbers' : 'none';

  const { own = null, pdf, fdxStyles } = source;
  const layout = source.pageLayout;
  let pages = 0;
  let header: HeaderFooterContent | null = layout?.headerContent ?? null;
  let footer: HeaderFooterContent | null = layout?.footerContent ?? null;
  let headerStartPage = layout?.headerStartPage;
  let footerStartPage = layout?.footerStartPage;
  let pageSize = layout?.pageWidth && layout.pageHeight ? { pageWidth: layout.pageWidth, pageHeight: layout.pageHeight } : null;
  let actsBreak: boolean | null = own ? !!own.forceBreakBefore?.includes('newAct') : null;
  let scenesBreak: boolean | null = own ? !!own.forceBreakBefore?.includes('sceneHeading') : null;
  let lineHeightMultiplier = source.lineHeightMultiplier;

  if (pdf) {
    const firstPage = Math.max(0, (pdf.layout.find((l) => l)?.page ?? 1) - 1);
    pages = pdf.pages.length - firstPage;
    const top = printedBand(pdf.pages, firstPage, 'header');
    const foot = printedBand(pdf.pages, firstPage, 'footer');
    if (top) { header = top.content; headerStartPage = top.startPage; }
    if (foot) { footer = foot.content; footerStartPage = foot.startPage; }
    // A page number at the foot means there is none at the top.
    if (!header && footer) header = { ...EMPTY_BAND };
    const sheet = pdf.pages[firstPage];
    if (sheet) pageSize = { pageWidth: Math.round(sheet.width / 0.72) / 100, pageHeight: Math.round(sheet.height / 0.72) / 100 };
    actsBreak = startPages(acts.map((a) => a.node), pdf.layout);
    scenesBreak = headings.length > 2 ? startPages(headings.map(({ i }) => i), pdf.layout) : null;
    if (dialogueIsDoubleSpaced(pdf.pages)) lineHeightMultiplier = { ...lineHeightMultiplier, dialogue: 2 };
  } else {
    const breaks = (type: string, indexes: number[]) => {
      if (fdxStyles?.[type]?.startsNewPage) return true;
      const flagged = indexes.filter((i) => nodes[i].attrs?.startsNewPage === true).length;
      // The first one opens the script, so it need not say it starts a page.
      return flagged > 0 && flagged >= (indexes.length - 1) * 0.75;
    };
    if (fdxStyles) {
      actsBreak = acts.length ? breaks('newAct', acts.map((a) => a.node)) : null;
      scenesBreak = headings.length ? breaks('sceneHeading', headings.map(({ i }) => i)) : null;
    }
    const { totalSeconds } = computeSceneTiming(source.doc, DEFAULT_TIMING_OPTIONS);
    pages = Math.max(1, Math.round(totalSeconds / 60));
  }
  const letter = !pageSize || (Math.abs(pageSize.pageWidth - DEFAULT_PAGE_LAYOUT.pageWidth) < 0.05
    && Math.abs(pageSize.pageHeight - DEFAULT_PAGE_LAYOUT.pageHeight) < 0.05);

  const styles = stylesFromMarks(nodes);
  for (const [id, printed] of Object.entries(fdxStyles ?? {})) {
    const style: Partial<typeof printed> = { ...printed };
    delete style.startsNewPage;
    styles[id] = { ...style, ...styles[id] };
  }

  const action = nodes.filter((n) => n.type === 'action' && !n.attrs?.textAlign && textOf(n).trim().split(/\s+/).length >= 4);
  const multicam = sceneNumbering === 'letters' || scenesBreak === true || (lineHeightMultiplier?.dialogue ?? 1) >= 1.5
    || (action.length >= 5 && share(action.filter((n) => isCapitals(textOf(n))).length, action.length) > 0.7);
  // A short hour still has four acts or more; a half-hour has two or three.
  const mainActs = acts.filter((a) => /^act\b/i.test(a.name)).length;
  const suggestedBase = own && isSystemTemplateId(own.id) ? own.id
    : multicam ? MULTICAM_SITCOM_ID
      : pages <= (mainActs >= 4 ? 36 : 45) ? HALF_HOUR_SINGLE_CAM_ID
        : acts.length || pages <= 80 ? ONE_HOUR_DRAMA_ID : INDUSTRY_STANDARD_ID;

  return {
    title: source.title,
    acts: acts.map(({ name, end, scenes }) => ({ name, end, scenes })),
    opensUntitled,
    scenes: headings.length,
    pages,
    pagesEstimated: !pdf,
    sceneNumbering,
    actsBreak, scenesBreak,
    header: header && withFields(header, source.title),
    footer: footer && withFields(footer, source.title),
    headerStartPage, footerStartPage,
    pageSize: letter ? null : pageSize,
    styles,
    ...(source.lineSpacing ? { lineSpacing: source.lineSpacing } : {}),
    ...(lineHeightMultiplier ? { lineHeightMultiplier } : {}),
    own: own && !isSystemTemplateId(own.id) ? own : null,
    suggestedBase,
  };
}

/** What the writer settled in the dialog. */
export interface SampleChoices {
  name: string;
  description: string;
  /** The layout the template starts from: a built-in format, or the sample's own. */
  base: FormattingTemplate;
  acts: Array<Pick<SampleAct, 'name' | 'end'>>;
  actsBreak: boolean;
  scenesBreak: boolean;
  sceneNumbering: SampleSceneNumbering;
  header: HeaderFooterContent;
  footer: HeaderFooterContent;
}

const line = (type: string, text: string): StarterNode => ({ type, content: [{ type: 'text', text }] });
const sameBand = (a: HeaderFooterContent, b: HeaderFooterContent) => a.left === b.left && a.center === b.center && a.right === b.right;

/** The template, ready for the store's createTemplate. */
export function sampleTemplate(sample: SampleLayout, choices: SampleChoices): Partial<FormattingTemplate> {
  const { base, acts, sceneNumbering } = choices;
  const rules = structuredClone(base.rules);
  for (const [id, style] of Object.entries(sample.styles)) {
    if (rules[id]) rules[id] = { ...rules[id], ...style };
  }
  // The outline needs these two whatever the base offers.
  if (acts.length) {
    if (rules.newAct) rules.newAct.enabled = true;
    if (rules.endOfAct && acts.some((a) => a.end)) rules.endOfAct.enabled = true;
  }

  // i18n-ignore-start: script text in the industry's own form, as the built-in outlines have it
  const scene = line('sceneHeading', 'INT. LOCATION - DAY');
  // i18n-ignore-end
  const starterDocument: StarterNode[] = !acts.length || sample.opensUntitled ? [scene] : [];
  for (const act of acts) {
    starterDocument.push(line('newAct', act.name), scene);
    if (act.end) starterDocument.push(line('endOfAct', act.end));
  }

  const breaks = (base.forceBreakBefore ?? []).filter((id) => id !== 'newAct' && id !== 'sceneHeading');
  if (choices.actsBreak) breaks.push('newAct');
  if (choices.scenesBreak) breaks.push('sceneHeading');

  const pageLayout: Partial<PageLayout> = { ...base.pageLayout, ...sample.pageSize };
  // Both breaks are settled above; the format's own switch would bring them back.
  delete pageLayout.pageBreaksBefore;
  if (!sameBand(choices.header, DEFAULT_HEADER_CONTENT) || base.pageLayout?.headerContent) {
    pageLayout.headerContent = choices.header;
    if (sample.headerStartPage) pageLayout.headerStartPage = sample.headerStartPage;
  }
  if (!sameBand(choices.footer, DEFAULT_FOOTER_CONTENT) || base.pageLayout?.footerContent) {
    pageLayout.footerContent = choices.footer;
    if (sample.footerStartPage) pageLayout.footerStartPage = sample.footerStartPage;
  }

  const lineHeightMultiplier = { ...base.lineHeightMultiplier, ...sample.lineHeightMultiplier };
  return {
    ...base,
    name: choices.name,
    description: choices.description,
    category: 'user',
    rules,
    starterDocument,
    forceBreakBefore: breaks,
    pageLayout: Object.keys(pageLayout).length ? pageLayout : undefined,
    lineHeightMultiplier: Object.keys(lineHeightMultiplier).length ? lineHeightMultiplier : undefined,
    lineSpacing: sample.lineSpacing ?? base.lineSpacing,
    sceneLetters: sceneNumbering === 'letters',
    sceneNumbers: sceneNumbering !== 'none',
    scriptTypeTagline: undefined,
  };
}

const titlePageTitle = (doc: JSONContent): string => {
  const page = (doc.content ?? []).find((n) => n.type === 'titlePage' && (n.attrs?.tpTitle || n.attrs?.field === 'title'));
  return page ? String(page.attrs?.tpTitle || textOf(page)).split('\n')[0].trim() : '';
};

/** Read a file any import accepts. Throws, with a message for the writer, when it cannot be read. */
export async function readSample(filename: string, data: string | ArrayBuffer): Promise<SampleLayout> {
  const ext = extensionOf(filename);
  const fileTitle = filename.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

  if (ext === 'pdf' && typeof data !== 'string') {
    // Not through the import preview: that is for getting every line right, and only the layout is kept.
    const { extractPdfPages, screenplayFromPdfPages } = await import('./pdfImport');
    const pages = await extractPdfPages(data);
    const parsed = screenplayFromPdfPages(pages);
    return findSampleLayout({
      doc: parsed.doc, title: parsed.title || fileTitle, pdf: { pages, layout: parsed.layout ?? [] },
    });
  }

  if (ext === 'odraft' && typeof data === 'string') {
    // Straight from the file: an import would also put its pictures into storage.
    const { content, meta } = parseOdraft(data);
    return findSampleLayout({
      doc: content as JSONContent, title: meta.title || fileTitle,
      pageLayout: content._pageLayout as Partial<PageLayout> | undefined,
      own: templateForSavedContent(content) ?? INDUSTRY_STANDARD_TEMPLATE,
    });
  }

  const imported = await parseScreenplayImport(filename, data, { hydrateStores: false, review: false });
  const saved = imported.metadata ?? {};
  const format = templateForSavedContent(saved);
  const source: SampleSource = {
    doc: imported.doc,
    title: imported.title || titlePageTitle(imported.doc) || fileTitle,
    pageLayout: saved._pageLayout as Partial<PageLayout> | undefined,
  };
  // An .fdx names its elements' styles but not a whole format; what the import
  // calls its format is Film Screenplay with the file's line spacing.
  if (ext === 'fdx' && typeof data === 'string') {
    return findSampleLayout({
      ...source, fdxStyles: fdxElementStyles(data),
      lineSpacing: format?.lineSpacing, lineHeightMultiplier: format?.lineHeightMultiplier,
    });
  }
  return findSampleLayout({ ...source, own: format });
}
