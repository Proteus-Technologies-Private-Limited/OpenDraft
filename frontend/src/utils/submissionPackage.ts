/**
 * File → Export → Submission Package…: what a query to an agent, a manager or
 * a contest usually needs, saved together in one ZIP.
 *
 * - The script as a reading copy: no scene numbers, notes, revision marks or
 *   text colours; optionally anonymous (no writer on the title page or in the
 *   file names, for blind reads), with the representative's contact on the
 *   title page, or with the recipient's name at the foot of every page.
 * - A one-page summary: logline, comparable titles, synopsis, the writer and
 *   how to reach them.
 * - A query letter as plain text, to paste into an email: the first email
 *   carries the letter, not attachments.
 *
 * A stage script goes to theatres and contests instead: its letter is a cover
 * letter, and the playwright's production resume goes with it
 * (utils/playSubmission). A novel can go out as its opening chapters rather than
 * whole, with a synopsis of its own (utils/novelSubmission).
 *
 * The details come from the project's properties and the title page, and the
 * writer can change them for this package.
 */
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import { resolveHeaderFooter, type HeaderFooterContent, type PageLayout } from '../stores/editorStore';
import type { ProjectProperties, SubmissionEntry } from '../services/api';
import type { PDFExportOptions } from './pdfExporter';
import { READING_COPY } from './readingCopy';
import { titlePageLines, type TitlePageFields } from './titlePageBlocks';
import { findTitlePageRegion, titlePageAttrsCarryData, titlePageNodeInfo } from './titlePageRegion';
import { jsonBlockText } from './nodeText';
import { blankLine, generalLine } from './storyExport';
import { sanitizeExportFilename } from './exportFilename';
import { t } from '../i18n';

export interface SubmissionDetails {
  title: string;
  author: string;
  genre: string;
  logline: string;
  comparables: string;
  synopsis: string;
  bio: string;
  /** The writer's own contact details. */
  contact: string;
  /** The agent's or manager's name and contact details. */
  representation: string;
}

export interface SubmissionChoices {
  script: boolean;
  onePager: boolean;
  /** A synopsis as a file of its own, for a novel. */
  synopsis: boolean;
  letter: boolean;
  /** The playwright's production resume, for a stage script. */
  resume: boolean;
  /** No writer anywhere: title page, summary or file names. */
  anonymous: boolean;
  /** The representative's contact details in place of the writer's on the title page. */
  repContact: boolean;
  /** The recipient's name at the foot of every script page. */
  watermark: boolean;
  recipient: string;
}

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** The node the title page keeps its fields on, if it has one. */
function titleNodeOf(doc: JSONContent): JSONContent | null {
  return (doc.content ?? []).find(
    (node) => node.type === 'titlePage' && node.attrs?.field === 'title' && titlePageAttrsCarryData(node.attrs),
  ) ?? null;
}

/** The agent and the manager, each with their contact details. */
export function representationOf(props: Partial<ProjectProperties> | null): string {
  if (!props) return '';
  return [
    [str(props.agent_name), str(props.agent_contact)],
    [str(props.manager_name), str(props.manager_contact)],
  ]
    .map((lines) => lines.filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}

/** What the project and the title page already say, the project first. */
export function submissionDetails(
  doc: JSONContent,
  props: Partial<ProjectProperties> | null,
  fallbackTitle: string,
  genres: string[] = [],
): SubmissionDetails {
  const page = (titleNodeOf(doc)?.attrs ?? {}) as TitlePageFields;
  return {
    title: str(page.tpTitle) || fallbackTitle,
    author: str(props?.author) || str(page.tpWrittenBy),
    genre: str(props?.genre) || genres.join(', '),
    logline: str(props?.logline),
    comparables: str(props?.comparables),
    synopsis: str(props?.synopsis),
    bio: str(props?.bio),
    contact: str(props?.contact) || str(page.tpContact),
    representation: representationOf(props),
  };
}

/** The writer's details that are kept on the project. */
export function projectFieldsOf(details: SubmissionDetails): Partial<ProjectProperties> {
  const { author, genre, logline, comparables, synopsis, bio, contact } = details;
  return { author, genre, logline, comparables, synopsis, bio, contact };
}

/** Title page fields that name the writer or say how to reach them. */
const WRITER_FIELDS = ['tpCredit', 'tpWrittenBy', 'tpContact', 'tpCopyright', 'tpWgaRegistration'] as const;
/** The same, by the `field` a title page line carries. */
const WRITER_LINES = new Set(['credit', 'author', 'contact', 'copyright', 'wga']);
/** Bottom-block lines a contact line goes after, and before. */
const ABOVE_CONTACT = new Set(['draft', 'draftDate']);
const BELOW_CONTACT = new Set(['copyright', 'wga', 'date']);

/** Lines a title page node takes: an image by its height, as the Title Page dialog lays it out. */
const lineCount = (node: JSONContent) => (node.type === 'screenplayImage'
  ? Math.max(1, Number(node.attrs?.heightLines) || 8)
  : jsonBlockText(node).split('\n').length);
const isBlank = (node: JSONContent) => node.type === 'titlePage' && !jsonBlockText(node).trim();
const fieldOf = (node: JSONContent) => String(node.attrs?.field ?? '');

function blankLines(count: number, custom: boolean): JSONContent[] {
  return Array.from({ length: Math.max(0, count) }, () => ({
    type: 'titlePage', attrs: { field: 'blank', ...(custom ? { tpCustom: true } : {}) }, content: [],
  }));
}

/** A title page line saying something else, in the writer's own formatting. */
function withText(node: JSONContent, text: string): JSONContent {
  const marks = node.content?.find((child) => child.type === 'text')?.marks;
  return {
    ...node,
    content: generalLine(text).content?.map((child) => (child.type === 'text' && marks ? { ...child, marks } : child)),
  };
}

/**
 * Move the block holding `at` by `delta` lines through the blank lines above
 * it, so a block that grew or shrank still ends where it did.
 */
function rebalance(nodes: JSONContent[], at: number, delta: number, custom: boolean): void {
  let start = at;
  while (start > 0 && !isBlank(nodes[start - 1])) start--;
  let gap = start;
  while (gap > 0 && isBlank(nodes[gap - 1])) gap--;
  if (delta > 0) {
    const take = Math.min(delta, start - gap - 1);
    if (take > 0) nodes.splice(start - take, take);
  } else if (delta < 0) {
    nodes.splice(start, 0, ...blankLines(-delta, custom));
  }
}

/**
 * What names the writer, to look for on a page, in lower case: their name and
 * each line of their contact details (a short one, like an initial, would
 * match too much and is left out).
 */
export function writerNames(details: Pick<SubmissionDetails, 'author' | 'contact'>): string[] {
  return [details.author, ...details.contact.split('\n')]
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name.length > 2);
}

const namesWriter = (text: string, names: readonly string[]) => {
  const lower = text.toLowerCase();
  return names.some((name) => lower.includes(name));
};

/**
 * The title page without the writer: the writer's own fields, and any other
 * line that names them — a note, a line typed on a designed page, a source
 * "based on" their own work — become blank lines, so the rest of the page
 * stays where it was. The source of the story is kept when it names someone
 * else.
 */
function anonymousPage(page: JSONContent[], titleNode: JSONContent | null, custom: boolean, names: readonly string[]): JSONContent[] {
  const basedOn = str(titleNode?.attrs?.tpBasedOn);
  return page.flatMap((node): JSONContent[] => {
    if (node === titleNode) {
      const attrs: Record<string, unknown> = { ...node.attrs };
      for (const key of WRITER_FIELDS) delete attrs[key];
      for (const [key, value] of Object.entries(attrs)) {
        if (key.startsWith('tp') && typeof value === 'string' && namesWriter(value, names)) delete attrs[key];
      }
      return [{ ...node, attrs }];
    }
    const text = jsonBlockText(node);
    if (WRITER_LINES.has(fieldOf(node))) {
      // The laid-out page prints the source in the writer's block, under the name.
      if (fieldOf(node) === 'author' && !node.attrs?.tpCustom && basedOn && text.includes(basedOn) && !namesWriter(basedOn, names)) {
        return [withText(node, basedOn), ...blankLines(lineCount(node) - basedOn.split('\n').length, custom)];
      }
      return blankLines(lineCount(node), custom);
    }
    return text.trim() && namesWriter(text, names) ? blankLines(lineCount(node), custom) : [node];
  });
}

/**
 * Lines of the script's title page that say something of their own, beyond
 * its title and draft: what a blind read should be checked for, since a name
 * the writer goes by elsewhere cannot be recognised.
 */
export function titlePageOwnLines(doc: JSONContent): number {
  const nodes = doc.content ?? [];
  const region = findTitlePageRegion(
    nodes.map((node) => titlePageNodeInfo(String(node.type ?? ''), jsonBlockText(node), node.attrs)),
  );
  return nodes.slice(0, region.length)
    .filter((node) => jsonBlockText(node).trim() && !['title', 'draft', 'draftDate'].includes(fieldOf(node)))
    .length;
}

/** The title page with `contact` as its contact block, added where it has none. */
function contactPage(page: JSONContent[], titleNode: JSONContent | null, contact: string, custom: boolean, layout: PageLayout): JSONContent[] {
  const lines = contact.split('\n').length;
  const out = page.map((node) => (node === titleNode ? { ...node, attrs: { ...node.attrs, tpContact: contact } } : node));
  if (out.some((node) => fieldOf(node) === 'contact')) {
    let oldLines = 0;
    const kept = out.flatMap((node): JSONContent[] => {
      if (fieldOf(node) !== 'contact') return [node];
      const first = oldLines === 0;
      oldLines += lineCount(node);
      return first ? [withText(node, contact)] : [];
    });
    const index = kept.findIndex((node) => fieldOf(node) === 'contact');
    rebalance(kept, index, lines - oldLines, custom);
    return kept;
  }
  const line: JSONContent = {
    type: 'titlePage',
    attrs: { field: 'contact', ...(custom ? { tpCustom: true } : {}) },
    content: generalLine(contact).content,
  };
  let after = -1;
  out.forEach((node, i) => { if (ABOVE_CONTACT.has(fieldOf(node))) after = i; });
  const before = out.findIndex((node) => BELOW_CONTACT.has(fieldOf(node)));
  const index = after >= 0 ? after + 1 : before;
  if (index >= 0) {
    out.splice(index, 0, line);
    rebalance(out, index, lines, custom);
    return out;
  }
  // No bottom block: the contact goes to the foot of the page, as laid out.
  while (out.length > 0 && isBlank(out[out.length - 1])) out.pop();
  const used = out.reduce((sum, node) => sum + lineCount(node), 0);
  return [...out, ...blankLines(Math.max(2, titlePageLines(layout).pageLines - used - lines), custom), line];
}

/**
 * The script with its title page as this submission needs it: without the
 * writer, or with the representative's contact in place of the writer's. Only
 * the lines that name the writer change, in place: the page keeps its layout,
 * its images and the writer's own formatting.
 */
export function submissionScript(
  doc: JSONContent,
  options: { anonymous: boolean; contact: string | null; writerNames?: readonly string[] },
  layout: PageLayout,
): JSONContent {
  if (!options.anonymous && options.contact === null) return doc;
  const nodes = doc.content ?? [];
  const region = findTitlePageRegion(
    nodes.map((node) => titlePageNodeInfo(String(node.type ?? ''), jsonBlockText(node), node.attrs)),
  );
  if (region.length === 0) return doc;
  const page = nodes.slice(0, region.length);
  const titleNode = titleNodeOf({ content: page });
  const custom = page.some((node) => node.attrs?.tpCustom === true);
  // The writer as the package's details give them, and as the title page itself does.
  const names = [
    ...(options.writerNames ?? []),
    ...writerNames({ author: str(titleNode?.attrs?.tpWrittenBy), contact: str(titleNode?.attrs?.tpContact) }),
  ];
  const changed = options.anonymous
    ? anonymousPage(page, titleNode, custom, names)
    : contactPage(page, titleNode, options.contact ?? '', custom, layout);
  return { ...doc, content: [...changed, ...nodes.slice(region.length)] };
}

const BAND_SLOTS = ['left', 'center', 'right'] as const;

/** The page layout with any header or footer text that names the writer left out. */
export function anonymousLayout(layout: PageLayout, details: Pick<SubmissionDetails, 'author' | 'contact'>): PageLayout {
  const names = writerNames(details);
  const clean = (band: HeaderFooterContent): HeaderFooterContent => ({
    ...band,
    ...Object.fromEntries(BAND_SLOTS
      .filter((slot) => names.some((name) => band[slot].toLowerCase().includes(name)))
      .map((slot) => [slot, ''])),
  });
  const { headerContent, footerContent } = resolveHeaderFooter(layout);
  return { ...layout, headerContent: clean(headerContent), footerContent: clean(footerContent) };
}

/**
 * The summary's page: the script's size and margins, without its header and
 * footer, which belong to the script — a running title, a draft line, or the
 * writer's name on a blind read.
 */
export function summaryLayout(layout: PageLayout): PageLayout {
  const empty: HeaderFooterContent = { left: '', center: '', right: '' };
  return { ...layout, headerContent: empty, footerContent: empty };
}

/** Whether a header or footer prints words of its own, beyond its fields ({page}, {title}…). */
export function layoutHasOwnText(layout: PageLayout): boolean {
  const { headerContent, footerContent } = resolveHeaderFooter(layout);
  return [headerContent, footerContent].some((band) =>
    BAND_SLOTS.some((slot) => /\p{L}/u.test(band[slot].replace(/\{\w+\}/g, ''))));
}

/**
 * The PDF options of the package's script: a reading copy, as Export Scripts
 * makes one (locked page numbers kept), always with its title page, since
 * that is where a blind read is made anonymous and the representative's
 * contact goes.
 */
export function readingCopyOptions(
  base: Pick<PDFExportOptions, 'documentFont' | 'documentTitle' | 'onFontProgress'>,
  watermark: string | null,
): PDFExportOptions {
  return {
    ...base,
    ...READING_COPY,
    includeTitlePage: true,
    watermark: watermark ? { text: watermark, style: 'footer' } : null,
  };
}

/** The one-page summary, as a document for the PDF exporter. */
export function onePagerDocument(details: SubmissionDetails, anonymous: boolean, pages: number): JSONContent {
  const content: JSONContent[] = [generalLine(details.title.toUpperCase(), ['bold'])];
  if (details.author && !anonymous) content.push(generalLine(t('dialogs:submission.summary.writtenBy', { author: details.author })));
  const length = t('dialogs:submission.pages', { count: pages });
  content.push(generalLine([details.genre, length].filter(Boolean).join(' · '), ['italic']));
  const section = (heading: string, text: string) => {
    if (!text) return;
    content.push(blankLine(), generalLine(heading.toUpperCase(), ['bold']), generalLine(text));
  };
  section(t('dialogs:submission.summary.logline'), details.logline);
  section(t('dialogs:submission.summary.comparables'), details.comparables);
  section(t('dialogs:submission.summary.synopsis'), details.synopsis);
  if (!anonymous) {
    section(t('dialogs:submission.summary.bio'), details.bio);
    section(t('dialogs:submission.summary.representation'), details.representation);
    section(t('dialogs:submission.summary.contact'), details.contact);
  }
  return { type: 'doc', content };
}

/** A query letter to start from: short, with the logline at its centre. */
export function queryLetter(details: SubmissionDetails, recipient: string, pages: number): string {
  const length = t('dialogs:submission.pages', { count: pages });
  const paragraphs = [
    recipient.trim()
      ? t('dialogs:submission.letterText.greeting', { name: recipient.trim() })
      : t('dialogs:submission.letterText.greetingBlank'),
    details.genre
      ? t('dialogs:submission.letterText.intro', { title: details.title, genre: details.genre, length })
      : t('dialogs:submission.letterText.introNoGenre', { title: details.title, length }),
    details.logline,
    details.comparables ? t('dialogs:submission.letterText.comparables', { comparables: details.comparables }) : '',
    details.bio,
    t('dialogs:submission.letterText.ask'),
    [t('dialogs:submission.letterText.closing'), details.author, details.representation || details.contact]
      .filter(Boolean)
      .join('\n'),
  ];
  return `${paragraphs.filter(Boolean).join('\n\n')}\n`;
}

/** Words in a letter, as an agent reading it would count them. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

export interface PackageFileNames {
  zip: string;
  script: string;
  onePager: string;
  letter: string;
  resume: string;
  synopsis: string;
}

export interface PackageKind {
  play?: boolean;
  /** A novel's files: their type, and what of the manuscript is sent ("First 3 Chapters"). */
  novel?: { extension: string; opening: string } | null;
}

/**
 * The files' names: the script as "Title - Writer.pdf" (the title alone when
 * anonymous), and the package named for its recipient when it has one. A play's
 * letter is a cover letter; the resume is the writer's, so it is named for them.
 */
export function packageFileNames(details: SubmissionDetails, choices: Pick<SubmissionChoices, 'anonymous' | 'recipient'>, { play = false, novel = null }: PackageKind = {}): PackageFileNames {
  // sanitizeExportFilename names an empty string "Untitled"; a missing writer
  // or recipient is simply left out.
  const part = (name: string) => (name.trim() ? sanitizeExportFilename(name) : '');
  const title = sanitizeExportFilename(details.title);
  const author = choices.anonymous ? '' : part(details.author);
  const recipient = part(choices.recipient);
  const named = `${title}${author ? ` - ${author}` : ''}`;
  // i18n-ignore: file names are written to disk, in the form the other exports use
  return {
    zip: `${title} - Submission Package${recipient ? ` - ${recipient}` : ''}.zip`,
    script: `${named}${novel?.opening ? ` - ${novel.opening}` : ''}.${novel?.extension ?? 'pdf'}`,
    onePager: `${title} - One-Page Summary.pdf`,
    letter: `${title} - ${play ? 'Cover' : 'Query'} Letter.txt`,
    resume: `${author || title} - Production Resume.pdf`,
    synopsis: `${named} - Synopsis.${novel?.extension ?? 'pdf'}`,
  };
}

/** The ZIP of what was chosen, from PDFs already rendered. */
export async function packageZip(files: { name: string; data: Uint8Array | string }[]): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, file.data);
  return zip.generateAsync({ type: 'uint8array' });
}

/** The line the project's submission log gets for this package. */
export function submissionLogEntry(recipient: string, files: string[], date: Date, id: string, play = false): SubmissionEntry {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    id,
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    submitted_to: recipient.trim(),
    type: play ? t('dialogs:submission.play.logType') : t('dialogs:submission.log.type'),
    status: t('dialogs:submission.log.status'),
    notes: t('dialogs:submission.log.notes', { files: files.join(', ') }),
  };
}

/**
 * The project's properties after this package: the writer's details kept, if
 * asked, and the package added to the submission log, if asked. Always the
 * whole set, since the server replaces the properties rather than merging.
 */
export function packageProjectProperties(
  current: ProjectProperties,
  details: SubmissionDetails,
  keepDetails: boolean,
  logEntry: SubmissionEntry | null,
): ProjectProperties {
  return {
    ...current,
    ...(keepDetails ? projectFieldsOf(details) : {}),
    submissions: logEntry ? [...(current.submissions ?? []), logEntry] : current.submissions ?? [],
  };
}
