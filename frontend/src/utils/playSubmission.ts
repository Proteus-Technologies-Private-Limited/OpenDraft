/**
 * What a play goes out with, for the Submission Package of a stage script: a
 * cover letter in place of the query letter, and the playwright's production
 * resume. A theatre, a contest or a festival asks for these rather than for a
 * query to an agent.
 *
 * The resume is the playwright's, not one script's, so it is kept once on
 * this device and used for every play.
 */
import type { JSONContent } from '@tiptap/react';
import type { SubmissionDetails } from './submissionPackage';
import { jsonBlockText } from './nodeText';
import { cueName } from './scriptStatistics';
import { blankLine, generalLine } from './storyExport';
import { uuid } from './uuid';
import { t } from '../i18n';

/** The resume's sections, in the order it prints them. */
export const RESUME_SECTIONS = ['fullLength', 'short', 'award', 'publication', 'education', 'other'] as const;
export type ResumeSection = (typeof RESUME_SECTIONS)[number];

export const RESUME_KINDS = ['production', 'workshop', 'reading'] as const;
export type ResumeKind = (typeof RESUME_KINDS)[number];

export interface ResumeEntry {
  id: string;
  section: ResumeSection;
  /** The play, award, publication, degree or class. */
  title: string;
  /** What was done with a play; the other sections do not print it. */
  kind: ResumeKind;
  /** The theatre, festival, publisher or school. */
  where: string;
  /** As typed: a year, or years. */
  year: string;
}

const STORAGE_KEY = 'opendraft:productionResume';

export const isPlaySection = (section: ResumeSection) => section === 'fullLength' || section === 'short';

export function newResumeEntry(section: ResumeSection = 'fullLength', title = ''): ResumeEntry {
  return { id: uuid(), section, title, kind: 'production', where: '', year: '' };
}

/** Stored entries, with anything that is not one left out. */
export function normalizeResume(raw: unknown): ResumeEntry[] {
  if (!Array.isArray(raw)) return [];
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return raw.filter((item) => item && typeof item === 'object').map((item) => ({
    id: text(item.id) || uuid(),
    section: RESUME_SECTIONS.includes(item.section) ? item.section : 'other',
    title: text(item.title),
    kind: RESUME_KINDS.includes(item.kind) ? item.kind : 'production',
    where: text(item.where),
    year: text(item.year),
  }));
}

export function loadResume(): ResumeEntry[] {
  try {
    return normalizeResume(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveResume(entries: ResumeEntry[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); } catch { /* storage full or blocked */ }
}

/** The entries that have something to print: one without a title is still being filled in. */
export const printedEntries = (entries: readonly ResumeEntry[]) => entries.filter((entry) => entry.title.trim());

/** The last year named, so "2023–2025" sorts as 2025; an entry with none goes last. */
const yearOf = (entry: ResumeEntry) => Number(entry.year.match(/\d{4}/g)?.pop() ?? 0);
const newestFirst = (entries: readonly ResumeEntry[]) => [...entries].sort((a, b) => yearOf(b) - yearOf(a));
const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const joined = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(', ');
const creditLine = (entry: ResumeEntry) => joined([t(`dialogs:submission.play.kind.${entry.kind}`), entry.where, entry.year]);

/** The resume as a document for the PDF exporter: a play's productions together under its title, newest first. */
export function resumeDocument(entries: readonly ResumeEntry[], details: SubmissionDetails): JSONContent {
  const content: JSONContent[] = [];
  if (details.author) content.push(generalLine(details.author.toUpperCase(), ['bold']));
  content.push(generalLine(t('dialogs:submission.play.resumeTitle'), ['italic']));
  for (const block of [details.contact, details.representation]) {
    if (block) content.push(blankLine(), generalLine(block));
  }
  for (const section of RESUME_SECTIONS) {
    const own = newestFirst(printedEntries(entries).filter((entry) => entry.section === section));
    if (own.length === 0) continue;
    content.push(blankLine(), generalLine(t(`dialogs:submission.play.section.${section}`).toUpperCase(), ['bold']));
    if (!isPlaySection(section)) {
      for (const entry of own) content.push(generalLine(joined([entry.title, entry.where, entry.year])));
      continue;
    }
    const plays = own.filter((entry, i) => own.findIndex((other) => sameTitle(other.title, entry.title)) === i);
    for (const play of plays) {
      content.push(generalLine(play.title.trim(), ['italic']));
      for (const entry of own) {
        // A play listed with no theatre and no year has not been staged yet.
        if (sameTitle(entry.title, play.title) && (entry.where.trim() || entry.year.trim())) {
          content.push(generalLine(`\u2022 ${creditLine(entry)}`));
        }
      }
    }
  }
  return { type: 'doc', content };
}

/** One play's productions, workshops and readings, on one line for its cover letter. */
export function productionHistory(entries: readonly ResumeEntry[], title: string): string {
  return newestFirst(entries)
    .filter((entry) => isPlaySection(entry.section) && sameTitle(entry.title, title) && (entry.where.trim() || entry.year.trim()))
    .map(creditLine)
    .join('; ');
}

/** How many different names have a cue, wherever it is: a play may have no scene headings. */
export function speakingCharacters(doc: JSONContent): number {
  const names = new Set<string>();
  const visit = (node: JSONContent) => {
    if (node.type === 'character') {
      const name = cueName(jsonBlockText(node));
      if (name) names.add(name);
    }
    node.content?.forEach(visit);
  };
  visit(doc);
  return names.size;
}

/** A running time as a letter gives it: to five minutes, or to the minute for a short play. */
export function letterMinutes(seconds: number): number {
  const minutes = seconds / 60;
  return minutes < 15 ? Math.round(minutes) : Math.round(minutes / 5) * 5;
}

export interface CoverLetterFacts {
  recipient: string;
  /** Estimated running time; 0 leaves it out. */
  minutes: number;
  /** Speaking characters; 0 leaves them out. */
  characters: number;
  /** See {@link productionHistory}. */
  history: string;
  scriptIncluded: boolean;
  resumeIncluded: boolean;
}

/** A cover letter to start from: the play, what staging it takes, where it has been and who wrote it. */
export function coverLetter(details: SubmissionDetails, facts: CoverLetterFacts): string {
  const recipient = facts.recipient.trim();
  const paragraphs = [
    recipient
      ? t('dialogs:submission.letterText.greeting', { name: recipient })
      : t('dialogs:submission.letterText.greetingBlank'),
    details.genre
      ? t('dialogs:submission.play.letterText.introGenre', { title: details.title, genre: details.genre })
      : t('dialogs:submission.play.letterText.intro', { title: details.title }),
    details.logline,
    [
      facts.minutes > 0 ? t('dialogs:submission.play.letterText.runningTime', { minutes: facts.minutes }) : '',
      facts.characters > 0 ? t('dialogs:submission.play.letterText.characters', { number: facts.characters }) : '',
      facts.history ? t('dialogs:submission.play.letterText.history', { history: facts.history }) : '',
    ].filter(Boolean).join('\n'),
    details.bio,
    [
      facts.scriptIncluded ? t('dialogs:submission.play.letterText.scriptIncluded') : t('dialogs:submission.letterText.ask'),
      facts.resumeIncluded ? t('dialogs:submission.play.letterText.resumeIncluded') : '',
      t('dialogs:submission.play.letterText.thanks'),
    ].filter(Boolean).join(' '),
    [t('dialogs:submission.letterText.closing'), details.author, details.representation || details.contact]
      .filter(Boolean)
      .join('\n'),
  ];
  return `${paragraphs.filter(Boolean).join('\n\n')}\n`;
}
