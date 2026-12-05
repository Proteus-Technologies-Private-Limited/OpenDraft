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
 * The details come from the project's properties and the title page, and the
 * writer can change them for this package.
 */
import JSZip from 'jszip';
import type { JSONContent } from '@tiptap/react';
import type { PageLayout } from '../stores/editorStore';
import type { ProjectProperties, SubmissionEntry } from '../services/api';
import type { PDFExportOptions } from './pdfExporter';
import { buildTitlePageBlocks, type TitlePageFields } from './titlePageBlocks';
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
  letter: boolean;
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

/**
 * The script with its title page as this submission needs it: without the
 * writer, or with the representative's contact in place of the writer's. A
 * title page made from the Title Page dialog is laid out again from its
 * fields; one designed by hand, or imported line by line, keeps its layout and
 * loses (or has replaced) only the lines that name the writer.
 */
export function submissionScript(
  doc: JSONContent,
  options: { anonymous: boolean; contact: string | null },
  layout: PageLayout,
): JSONContent {
  if (!options.anonymous && options.contact === null) return doc;
  const nodes = doc.content ?? [];
  const region = findTitlePageRegion(
    nodes.map((node) => titlePageNodeInfo(String(node.type ?? ''), jsonBlockText(node), node.attrs)),
  );
  if (region.length === 0) return doc;
  const page = nodes.slice(0, region.length);
  const body = nodes.slice(region.length);
  const titleNode = titleNodeOf({ content: page });
  const designed = page.some((node) => node.attrs?.tpCustom === true || node.type !== 'titlePage');

  if (titleNode && !designed) {
    const fields: TitlePageFields = { ...(titleNode.attrs as TitlePageFields) };
    if (options.anonymous) for (const key of WRITER_FIELDS) delete fields[key];
    else if (options.contact !== null) fields.tpContact = options.contact;
    return { ...doc, content: [...(buildTitlePageBlocks(fields, layout) as JSONContent[]), ...body] };
  }

  let replaced = false;
  const kept = page.flatMap((node): JSONContent[] => {
    const field = String(node.attrs?.field ?? '');
    if (!WRITER_LINES.has(field)) return [node];
    if (options.anonymous) return [];
    if (field !== 'contact') return [node];
    if (replaced) return [];
    replaced = true;
    return [{ ...node, content: generalLine(options.contact ?? '').content }];
  });
  return { ...doc, content: [...kept, ...body] };
}

/** The PDF options of a reading copy: the pages as a reader should see them. */
export function readingCopyOptions(
  base: Pick<PDFExportOptions, 'documentFont' | 'documentTitle'>,
  watermark: string | null,
): PDFExportOptions {
  return {
    ...base,
    sceneNumbersVisible: false,
    elementNumbersVisible: false,
    includeTitlePage: true,
    showRevisionMarks: false,
    colorRevisedPages: false,
    revisionColor: '',
    textColors: false,
    footnotes: null,
    pageLabels: null,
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
}

/**
 * The files' names: the script as "Title - Writer.pdf" (the title alone when
 * anonymous), and the package named for its recipient when it has one.
 */
export function packageFileNames(details: SubmissionDetails, choices: Pick<SubmissionChoices, 'anonymous' | 'recipient'>): PackageFileNames {
  // sanitizeExportFilename names an empty string "Untitled"; a missing writer
  // or recipient is simply left out.
  const part = (name: string) => (name.trim() ? sanitizeExportFilename(name) : '');
  const title = sanitizeExportFilename(details.title);
  const author = choices.anonymous ? '' : part(details.author);
  const recipient = part(choices.recipient);
  // i18n-ignore: file names are written to disk, in the form the other exports use
  return {
    zip: `${title} - Submission Package${recipient ? ` - ${recipient}` : ''}.zip`,
    script: `${title}${author ? ` - ${author}` : ''}.pdf`,
    onePager: `${title} - One-Page Summary.pdf`,
    letter: `${title} - Query Letter.txt`,
  };
}

/** The ZIP of what was chosen, from PDFs already rendered. */
export async function packageZip(files: { name: string; data: Uint8Array | string }[]): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of files) zip.file(file.name, file.data);
  return zip.generateAsync({ type: 'uint8array' });
}

/** The line the project's submission log gets for this package. */
export function submissionLogEntry(recipient: string, files: string[], date: Date, id: string): SubmissionEntry {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    id,
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    submitted_to: recipient.trim(),
    type: t('dialogs:submission.log.type'),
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
