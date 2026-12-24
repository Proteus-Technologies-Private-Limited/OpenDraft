/**
 * File → Export → Book → Serial Chapters: a Manuscript-format book, one chapter
 * at a time, for sites that publish fiction in instalments.
 *
 * Neither Substack nor Royal Road imports a book: a chapter is pasted into the
 * site's own editor. So a chapter is written as the plain HTML those editors
 * keep (paragraphs, bold, italic, a text scene break) and nothing they drop.
 *
 * What was posted where, the next release date and the author's notes are kept
 * in the script's document data, so they travel with it.
 */
import { pluginRegistry } from '../plugins/registry';
import { bookDirection, runsText, type Book, type BookBlock } from './bookModel';
import { escapeXml as esc } from './epubExporter';
import type { Run } from './nodeText';
import { sha256Hex } from './sha256';
import { countWords, dayKey } from './writingGoals';

export type SerialSite = 'substack' | 'royalroad';
export const SERIAL_SITES: readonly SerialSite[] = ['substack', 'royalroad'];

export interface SerialChapter {
  /** 1-based place in the book. */
  number: number;
  title: string;
  /** The part this chapter opens, or empty. */
  part: string;
  blocks: BookBlock[];
  words: number;
  characters: number;
  rtl: boolean;
  /** Changes when the chapter's title or text does. */
  fingerprint: string;
}

export interface PostedChapter { title: string; fingerprint: string }

export interface SerialSchedule {
  /** Day (YYYY-MM-DD) the first chapter not posted yet comes out, or empty. */
  next: string;
  everyDays: number;
  posted: PostedChapter[];
}

export interface SerialNotes { before: string; after: string }

export interface SerialSettings {
  site: SerialSite;
  notes: SerialNotes;
  schedules: Record<SerialSite, SerialSchedule>;
}

export type PostedState = 'no' | 'yes' | 'changed';

/** The script's document-data key, namespaced like core's others. */
export const SERIAL_KEY = 'opendraft.serial';
export const MAX_DAYS_BETWEEN = 365;
const DEFAULT_DAYS_BETWEEN = 7;

/** Royal Road's own figures: https://www.royalroad.com/support/knowledgebase/83 */
export const ROYAL_ROAD_MIN_CHARACTERS = 500;
export const ROYAL_ROAD_MAX_WORDS = 10_000;

const SCENE_BREAK = '* * *';

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export const daysBetween = (value: unknown): number => {
  const days = Math.round(Number(value));
  return days >= 1 ? Math.min(days, MAX_DAYS_BETWEEN) : DEFAULT_DAYS_BETWEEN;
};

function normalizeSchedule(value: unknown): SerialSchedule {
  const saved = isObject(value) ? value : {};
  return {
    next: parseDay(text(saved.next)) ? text(saved.next) : '',
    everyDays: daysBetween(saved.everyDays),
    posted: (Array.isArray(saved.posted) ? saved.posted : []).filter(isObject)
      .map((p) => ({ title: text(p.title), fingerprint: text(p.fingerprint) })),
  };
}

/** Whatever the script holds (another version, a collaborator) as settings that are safe to use. */
export function normalizeSerialSettings(value: unknown): SerialSettings {
  const saved = isObject(value) ? value : {};
  const notes = isObject(saved.notes) ? saved.notes : {};
  const schedules = isObject(saved.schedules) ? saved.schedules : {};
  return {
    site: SERIAL_SITES.find((s) => s === saved.site) ?? 'substack',
    notes: { before: text(notes.before), after: text(notes.after) },
    schedules: { substack: normalizeSchedule(schedules.substack), royalroad: normalizeSchedule(schedules.royalroad) },
  };
}

export const readSerialSettings = (): SerialSettings => normalizeSerialSettings(pluginRegistry.getDocumentData(SERIAL_KEY));

const blockText = (b: BookBlock) => (b.kind === 'paragraph' ? runsText(b.runs) : b.kind === 'closing' ? b.text : SCENE_BREAK);

/** The chapters there is something to post of. Prose before the first heading takes the book's title. */
export function serialChapters(book: Book): SerialChapter[] {
  const chapters: SerialChapter[] = [];
  const rtl = bookDirection(book) === 'rtl';
  let part = '';
  for (const section of book.sections) {
    if (section.kind === 'part') { part = section.title; continue; }
    if (!section.blocks.length) continue;
    const prose = section.blocks.filter((b) => b.kind !== 'sceneBreak').map(blockText).join('\n');
    const title = section.title || book.title;
    const chapter = {
      number: chapters.length + 1, title, part, blocks: section.blocks,
      words: countWords(prose), characters: prose.length, rtl,
    };
    chapters.push({ ...chapter, fingerprint: sha256Hex(`${title}\n${chapterHtml(chapter, 'royalroad')}`).slice(0, 16) });
    part = '';
  }
  return chapters;
}

/** Substack has no underline; a manuscript underlines what is to be set in italics. */
function runsHtml(runs: Run[], site: SerialSite): string {
  return runs.map((run) => {
    if (run.isBreak) return '<br>';
    let html = esc(run.text);
    if (run.strike) html = `<s>${html}</s>`;
    if (run.underline && site !== 'substack') html = `<u>${html}</u>`;
    if (run.italic || (run.underline && site === 'substack')) html = `<em>${html}</em>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    return html;
  }).join('');
}

const noteLines = (note: string) => note.split('\n').map((l) => l.trim()).filter(Boolean);

/** An author's note as paragraphs, for a site with a field of its own for it. */
export const noteHtml = (note: string) => noteLines(note).map((l) => `<p>${esc(l)}</p>`).join('\n');

/**
 * A chapter's text as HTML, without its title, which every site asks for in a
 * field of its own. `notes` puts the author's notes in the text, in italics
 * beyond a divider, for a site that has nowhere else for them.
 */
export function chapterHtml(
  chapter: Pick<SerialChapter, 'part' | 'blocks' | 'rtl'>, site: SerialSite, notes?: SerialNotes,
): string {
  const dir = chapter.rtl ? ' dir="rtl"' : '';
  const centred = `<p${dir} style="text-align: center">`;
  const note = (value: string) => noteLines(value).map((l) => `<p${dir}><em>${esc(l)}</em></p>`);
  const before = note(notes?.before ?? '');
  const after = note(notes?.after ?? '');
  return [
    ...(before.length ? [...before, '<hr>'] : []),
    ...(chapter.part ? [`<h2${dir}>${esc(chapter.part)}</h2>`] : []),
    ...chapter.blocks.map((b) => {
      if (b.kind === 'sceneBreak') return `${centred}${SCENE_BREAK}</p>`;
      if (b.kind === 'closing') return `${centred}${esc(b.text)}</p>`;
      return `<p${dir}>${runsHtml(b.runs, site)}</p>`;
    }),
    ...(after.length ? ['<hr>', ...after] : []),
  ].join('\n');
}

/** The same as plain text, for an editor that takes no formatting. */
export function chapterText(chapter: Pick<SerialChapter, 'part' | 'blocks'>, notes?: SerialNotes): string {
  const before = noteLines(notes?.before ?? '');
  const after = noteLines(notes?.after ?? '');
  return [
    ...(before.length ? [...before, '---'] : []),
    ...(chapter.part ? [chapter.part] : []),
    ...chapter.blocks.map(blockText),
    ...(after.length ? ['---', ...after] : []),
  ].join('\n\n');
}

export const lengthProblem = (chapter: SerialChapter, site: SerialSite): 'short' | 'long' | null => {
  if (site !== 'royalroad') return null;
  if (chapter.characters < ROYAL_ROAD_MIN_CHARACTERS) return 'short';
  return chapter.words > ROYAL_ROAD_MAX_WORDS ? 'long' : null;
};

/**
 * Which posted record belongs to each chapter. An untouched chapter is found by
 * its text, wherever it moved; a renamed or rewritten one by whichever stayed.
 */
function matchPosted(chapters: SerialChapter[], posted: PostedChapter[]): Array<number | undefined> {
  const found: Array<number | undefined> = chapters.map(() => undefined);
  const used = new Set<number>();
  const pass = (same: (c: SerialChapter, p: PostedChapter) => boolean) => chapters.forEach((c, i) => {
    if (found[i] !== undefined) return;
    const at = posted.findIndex((p, j) => !used.has(j) && same(c, p));
    if (at >= 0) { found[i] = at; used.add(at); }
  });
  pass((c, p) => p.fingerprint === c.fingerprint);
  pass((c, p) => p.title === c.title);
  return found;
}

export function postedStates(chapters: SerialChapter[], posted: PostedChapter[]): PostedState[] {
  return matchPosted(chapters, posted).map((at, i) => {
    if (at === undefined) return 'no';
    return posted[at].fingerprint === chapters[i].fingerprint ? 'yes' : 'changed';
  });
}

function parseDay(day: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dayKey(date) === day ? date : null;
}

function addDays(day: string, days: number): string {
  const date = parseDay(day);
  if (!date) return '';
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** The day each chapter comes out: the unposted ones in order from the next release, the rest none. */
export function releaseDates(states: PostedState[], schedule: SerialSchedule): Array<Date | null> {
  let waiting = 0;
  return states.map((s) => (s === 'no' ? parseDay(addDays(schedule.next, schedule.everyDays * waiting++)) : null));
}

/**
 * Mark a chapter posted, or not. Posting the chapter that was next moves the
 * next release on by one interval, and taking that back moves it back, so the
 * chapters still to come keep their dates.
 */
export function withPosted(
  chapters: SerialChapter[], schedule: SerialSchedule, index: number, on: boolean,
): SerialSchedule {
  const at = matchPosted(chapters, schedule.posted)[index];
  if (on === (at !== undefined)) return schedule;
  const chapter = chapters[index];
  const posted = on
    ? [...schedule.posted, { title: chapter.title, fingerprint: chapter.fingerprint }]
    : schedule.posted.filter((_, j) => j !== at);
  const withoutIt = on ? schedule.posted : posted;
  const wasNext = postedStates(chapters, withoutIt).indexOf('no') === index;
  return { ...schedule, posted, next: wasNext ? addDays(schedule.next, on ? schedule.everyDays : -schedule.everyDays) : schedule.next };
}

/** Record that the site now has the chapter as it stands. */
export function withPostedUpdate(chapters: SerialChapter[], schedule: SerialSchedule, index: number): SerialSchedule {
  const at = matchPosted(chapters, schedule.posted)[index];
  const { title, fingerprint } = chapters[index];
  return { ...schedule, posted: schedule.posted.map((p, j) => (j === at ? { title, fingerprint } : p)) };
}
