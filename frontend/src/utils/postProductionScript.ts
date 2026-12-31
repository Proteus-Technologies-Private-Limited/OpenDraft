/**
 * File → Export → Post-Production Script…
 *
 * What a broadcaster asks for with a finished episode: a Word document with a
 * front page that says which programme it is, then a grid with the time on
 * the left, who speaks and what is on screen in the middle, and the words and
 * sounds on the right. The layout is the one ITV's Access Services ask for
 * ("ITV Access Services scripts"):
 *  - the production ID, series and episode on the front page and at the top of
 *    every page, and the production ID as the file's name;
 *  - timecodes and speakers in columns of their own, never beside the words;
 *  - speakers in capitals and production details in bold, sounds in brackets,
 *    and all the dialogue in one weight, whatever the script marks in bold.
 *
 * It is the dialogue list (utils/dialogueList) with its sounds and headings.
 * Times are the runtime estimate until the writer types what is known of the
 * finished cut: how long it runs, and where a scene really starts. Everything
 * between two known times is stretched to fit, as in the podcast export
 * (utils/podcastExport), and the front page says they are to be checked.
 */
import type { JSONContent } from '@tiptap/react';
import i18n from 'i18next';
import { t } from '../i18n';
import { extractAvBodies, hasAvContent } from './avDocument';
import { hasRtl } from './bidi';
import { HEADING, dialogueEvents, type DialogueEvent } from './dialogueList';
import { runFont } from './docxScriptFonts';
import { languageName } from './languageNames';
import {
  episodeOutline, episodeTiming, parseClock as parseLength, readPodcastSettings, savedPodcast,
  type EpisodeOutline, type EpisodeTiming, type PodcastSettings,
} from './podcastExport';
import type { TimingOptions } from './scriptTiming';
import { FRAME_RATES, formatFrames, parseTimecode } from './timecode';

export interface PostProductionOptions {
  title: string;
  /** "Series 10, Episode 1". */
  episode: string;
  productionId: string;
  company: string;
  /** The script's own language, when it is known. */
  language: string | null;
  /** The programme's time for a time on the estimate. */
  at: EpisodeTiming['at'];
  /** The whole script on the estimate, in seconds. */
  total: number;
  headings: boolean;
}

export interface PostProductionRow {
  /** '' when the line cannot be timed. */
  time: string;
  /** Who speaks, or what the picture shows: never the words said. */
  detail: string;
  words: string;
  /** The production's own words, not a speaker: a heading, text on screen, the programme's start and end. */
  bold?: boolean;
}

// A grid timed to the second needs no frame rate: any whole one counts seconds as the clock does.
const CLOCK = FRAME_RATES.find((r) => r.id === '25')!;

/** Seconds as hours:minutes:seconds. */
export const formatClock = (seconds: number): string => formatFrames(Math.floor(seconds + 1e-6) * CLOCK.nominal, CLOCK).slice(0, 8);

/** The seconds in "10:00:00", or null when it is not a time. */
export function parseClock(text: string): number | null {
  const frames = parseTimecode(`${text.trim()}:00`, CLOCK);
  return frames === null ? null : frames / CLOCK.nominal;
}

// ── The finished episode ─────────────────────────────────────────────────────

/** The script without its omitted scenes, whose headings only keep their numbers: they are not in the programme and take no time in it. */
const withoutOmitted = (doc: JSONContent): JSONContent => (
  { ...doc, content: (doc.content ?? []).filter((node) => node.attrs?.omitted !== true) });

/** Whether there are scene headings or act breaks to list. An AV script is listed by its rows alone. */
export const hasHeadings = (doc: JSONContent): boolean => !hasAvContent(doc)
  && (withoutOmitted(doc).content ?? []).some((node) => HEADING.has(node.type ?? ''));

// ── What the writer typed ───────────────────────────────────────────────────

/** The script's document-data key for what the writer typed. */
export const POST_SCRIPT_KEY = 'opendraft.postScript';
/** Where most broadcasters start a programme's clock. */
export const DEFAULT_START = '10:00:00';

export const POST_SCRIPT_FIELDS = ['programme', 'episode', 'productionId', 'company'] as const;
export type PostScriptField = (typeof POST_SCRIPT_FIELDS)[number];

/** What names the programme, with the clock: its start, the running time, and the times scenes really start at. */
export interface PostScriptSettings {
  fields: Record<PostScriptField, string>;
  clock: PodcastSettings;
}

/** The scenes whose start can be typed, and the script's length, on the estimate. An AV script has its rows' times instead. */
export function postProductionOutline(doc: JSONContent, timing?: TimingOptions): EpisodeOutline {
  const bodies = extractAvBodies(doc);
  return bodies.length > 0
    ? { chapters: [], total: bodies.reduce((sum, body) => sum + body.totalSeconds, 0) }
    : episodeOutline(withoutOmitted(doc), timing);
}

export function readPostScriptSettings(raw: unknown, outline: EpisodeOutline, title: string): PostScriptSettings {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (key: PostScriptField) => (typeof saved[key] === 'string' ? saved[key] as string : '');
  const clock = readPodcastSettings(raw, outline.chapters);
  return {
    fields: { programme: text('programme') || title, episode: text('episode'), productionId: text('productionId'), company: text('company') },
    clock: { ...clock, start: clock.start || DEFAULT_START },
  };
}

/** What to keep in the script, or undefined when nothing was typed. */
export function savedPostScript({ fields, clock }: PostScriptSettings, outline: EpisodeOutline, title: string): object | undefined {
  const typed = POST_SCRIPT_FIELDS
    .map((key) => [key, fields[key].trim()] as const)
    .filter(([key, value]) => value && !(key === 'programme' && value === title));
  const saved = {
    ...Object.fromEntries(typed),
    ...savedPodcast({ ...clock, start: clock.start.trim() === DEFAULT_START ? '' : clock.start }, outline.chapters),
  };
  return Object.keys(saved).length ? saved : undefined;
}

/** The estimate fitted to the times typed, on the programme's own clock. */
export function postProductionTiming(outline: EpisodeOutline, clock: PodcastSettings): EpisodeTiming {
  const start = parseClock(clock.start);
  const length = parseLength(clock.length);
  // The running time is counted from the start; the scenes' times are already the clock's.
  const end = clock.length.trim() && start !== null && length ? formatClock(start + length) : clock.length;
  const timing = episodeTiming(outline, { ...clock, length: end });
  // "10:00" would pass for ten minutes.
  return start === null ? { ...timing, problems: { ...timing.problems, start: 'format' }, ok: false } : timing;
}

// ── The grid ────────────────────────────────────────────────────────────────

/** The lines as they play. Dual dialogue is listed a column at a time, so its two speakers are put in order of time. */
export function postProductionEvents(doc: JSONContent, timing: TimingOptions | undefined, headings: boolean): DialogueEvent[] {
  const events = dialogueEvents(withoutOmitted(doc), timing, { sounds: true, headings });
  // An AV script's rows are in the order they were written, and some have no time.
  return hasAvContent(doc) ? events : events.sort((a, b) => a.start! - b.start!);
}

/** "MAYA (V.O., IN SPANISH)": the speaker, and how the line is heard. */
function speakerDetail(event: DialogueEvent, scriptLanguage: string | null): string {
  const heard = [...event.heard, ...(event.language && event.language !== scriptLanguage
    ? [t('dialogs:dubbing.inLanguage', { language: languageName(event.language) })] : [])];
  return [event.speaker, heard.length ? `(${heard.join(', ').toLocaleUpperCase(i18n.language)})` : ''].filter(Boolean).join(' ');
}

export function postProductionRows(doc: JSONContent, timing: TimingOptions | undefined, options: PostProductionOptions): PostProductionRow[] {
  const at = (seconds: number | null) => (seconds === null ? '' : formatClock(options.at(seconds)));
  const rows = postProductionEvents(doc, timing, options.headings).map((event): PostProductionRow => {
    const time = at(event.start);
    if (event.kind === 'heading') return { time, detail: event.text, words: '', bold: true };
    if (event.kind === 'sound') return { time, detail: '', words: `(${event.text.slice(1, -1)})` };
    if (event.onScreenText) return { time, detail: `${t('dialogs:dubbing.onScreenText')}: ${event.text}`, words: '', bold: true };
    return { time, detail: speakerDetail(event, options.language), words: event.text };
  });
  return [
    { time: at(0), detail: t('dialogs:postScript.starts'), words: '', bold: true },
    ...rows,
    { time: at(options.total), detail: t('dialogs:postScript.ends'), words: '', bold: true },
  ];
}

export interface PostProductionPage {
  /** The page, in inches: the script's own size. */
  width: number;
  height: number;
  /** The app's own words read right to left, so the grid does too. */
  rtl: boolean;
}

/** Twips to an inch, the unit Word measures a page in. */
const TWIPS = 1440;
const FONT = 'Arial';
const SHADE = 'E7E6E6';

export async function postProductionDocx(
  doc: JSONContent, timing: TimingOptions | undefined, options: PostProductionOptions, page: PostProductionPage,
): Promise<Blob> {
  const {
    AlignmentType, Document, Header, HeadingLevel, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TabStopType, TextRun, WidthType,
  } = await import('docx');
  const { docxRunLanguage } = await import('./docxExporter');
  const { rtl } = page;
  const width = Math.round((page.width - 2) * TWIPS);
  const reads = (text: string) => hasRtl(/\p{L}/u.exec(text)?.[0] ?? '');
  type Style = { bold?: boolean; size?: number; color?: string };
  const run = (text: string, style: Style = {}) => new TextRun({ text, font: runFont(text, FONT), rightToLeft: reads(text), size: 20, ...style });
  const centred = (text: string, style: Style & { after?: number; before?: number; heading?: boolean } = {}) => {
    const { after = 80, before = 0, heading, ...face } = style;
    return new Paragraph({
      alignment: AlignmentType.CENTER, bidirectional: reads(text), spacing: { before, after },
      ...(heading ? { heading: HeadingLevel.HEADING_1 } : {}), children: [run(text, face)],
    });
  };
  const cell = (text: string, w: number, style: Style & { fill?: string; centre?: boolean } = {}) => {
    const { fill, centre, ...face } = style;
    // A cell reads the way its words do; an empty one, the way the grid does.
    const right = text && /\p{L}/u.test(text) ? reads(text) : rtl;
    return new TableCell({
      width: { size: w, type: WidthType.DXA },
      margins: { top: 60, bottom: 100, left: 100, right: 100 },
      ...(fill ? { shading: { fill } } : {}),
      children: [new Paragraph({ bidirectional: right, alignment: centre ? AlignmentType.CENTER : undefined, children: text ? [run(text, face)] : [] })],
    });
  };
  const table = (widths: number[], rows: InstanceType<typeof TableRow>[]) => new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    alignment: AlignmentType.CENTER, visuallyRightToLeft: rtl, rows,
  });

  const facts = [
    [t('dialogs:postScript.productionId'), options.productionId],
    [t('toolbar:layout.items.statusRuntime.label'), formatClock(options.at(options.total) - options.at(0))],
    [t('dialogs:dubbing.start'), formatClock(options.at(0))],
  ].filter(([, value]) => value);
  const factWidths = [Math.round(width * 0.32), Math.round(width * 0.4)];
  const front = [
    centred(options.title, { bold: true, size: 44, color: '000000', before: 2600, after: 120, heading: true }),
    ...(options.episode ? [centred(options.episode, { bold: true, size: 28 })] : []),
    ...(options.company ? [centred(options.company, { size: 24, color: '595959', before: 160 })] : []),
    centred(t('dialogs:postScript.title'), { bold: true, size: 28, before: 700, after: 200 }),
    table(factWidths, facts.map(([label, value]) => new TableRow({
      cantSplit: true, children: [cell(label, factWidths[0], { bold: true, fill: SHADE }), cell(value, factWidths[1])],
    }))),
    centred(t('dialogs:postScript.check'), { size: 18, before: 300 }),
  ];

  const timeW = 1200;
  const detailW = Math.round((width - timeW) * 0.36);
  const widths = [timeW, detailW, width - timeW - detailW];
  const heads = [t('messages:reports.schedule.columns.time'), t('dialogs:postScript.details'), t('dialogs:coverage.area.dialogue')];
  const grid = table(widths, [
    new TableRow({
      tableHeader: true, cantSplit: true,
      children: heads.map((text, i) => cell(text, widths[i], { bold: true, centre: true, fill: SHADE })),
    }),
    ...postProductionRows(doc, timing, options).map((row) => new TableRow({
      cantSplit: true,
      children: [cell(row.time, widths[0], { bold: true, centre: true, fill: SHADE }), cell(row.detail, widths[1], { bold: row.bold }), cell(row.words, widths[2])],
    })),
  ]);

  const programme = [options.title, options.episode, options.productionId].filter(Boolean).join(' – ');
  const header = new Header({ children: [new Paragraph({
    bidirectional: rtl, spacing: { after: 160 }, tabStops: [{ type: rtl ? TabStopType.LEFT : TabStopType.RIGHT, position: width }],
    children: [
      run(programme, { size: 16, color: '595959' }),
      new TextRun({ children: ['\t', PageNumber.CURRENT], font: FONT, size: 16, color: '595959' }),
    ],
  })] });

  return Packer.toBlob(new Document({
    title: [options.title, options.episode].filter(Boolean).join(' - '),
    creator: options.company,
    styles: { default: { document: { run: { font: FONT, ...(options.language ? { language: docxRunLanguage(options.language) } : {}) } } } },
    sections: [{ properties: pageProperties(page), headers: { default: header }, children: front },
      { properties: pageProperties(page), headers: { default: header }, children: [grid] }],
  }));
}

const pageProperties = (page: PostProductionPage) => ({ page: {
  size: { width: Math.round(page.width * TWIPS), height: Math.round(page.height * TWIPS) },
  margin: { top: TWIPS, right: TWIPS, bottom: TWIPS, left: TWIPS },
} });

/** Ask where to save the script and write it. The file's name, or null when the writer cancelled. */
export async function savePostProductionScript(
  doc: JSONContent, timing: TimingOptions | undefined, options: PostProductionOptions, page: PostProductionPage,
): Promise<string | null> {
  const blob = await postProductionDocx(doc, timing, options, page);
  const { sanitizeExportFilename } = await import('./exportFilename');
  const { saveFile } = await import('./fileOps');
  // A broadcaster files it by its production ID.
  const base = options.productionId || [options.title, options.episode, t('dialogs:postScript.title')].filter(Boolean).join(' - ');
  // A path separator in an ID ("10/0580/0001") becomes a dash, so the parts stay apart.
  const name = `${sanitizeExportFilename(base.replace(/[\\/]/g, '-'))}.docx`;
  return await saveFile(new Uint8Array(await blob.arrayBuffer()), name, [{ name: 'Microsoft Word', extensions: ['docx'] }]) ? name : null; // i18n-ignore: format name
}
