/**
 * File → Export → Podcast Chapters and Transcript: what a podcast host asks for
 * beside the audio of an episode written in an audio format.
 *
 * Each scene is a chapter (each act, in a script with no scenes). Chapters are
 * written as timestamps for the episode description, which Apple Podcasts,
 * Spotify and YouTube read, and as the Podcasting 2.0 JSON file an RSS feed
 * links to. The transcript is WebVTT, SubRip or a web page.
 *
 * Until the episode is recorded, every time is the runtime estimate
 * (utils/scriptTiming). The writer then types where chapters really start and
 * how long the finished audio is; everything between two known points is
 * stretched or squeezed to fit, the transcript with it. What was typed is kept
 * in the script.
 */
import type { JSONContent } from '@tiptap/core';
import { t } from '../i18n';
import { describeHeading } from './audioDescription';
import { textDirection } from './bookModel';
import { escapeXml } from './epubExporter';
import { jsonBlockText } from './nodeText';
import { titleCase } from './scriptReports';
import { elementTimeline, type TimingOptions } from './scriptTiming';
import { formatSubtitles, scriptSpeeches, speechCues, type Speech } from './subtitles';

/** The script's document-data key for what the writer typed. */
export const PODCAST_KEY = 'opendraft.podcast';

/** Apple Podcasts and Spotify show chapters from a description only when it lists this many. */
export const MIN_CHAPTERS = 3;
/** Spotify wants chapters to start at least this far apart. */
export const MIN_CHAPTER_SECONDS = 30;

// ── Chapters ────────────────────────────────────────────────────────

/** A place a chapter can start, as the script has it. */
export interface ChapterStart {
  /** The heading's own words; '' for what plays before the first one. */
  heading: string;
  /** The first words under it, which tell two scenes apart when they are renumbered. */
  opening: string;
  /** Seconds into the script on the runtime estimate. */
  estimate: number;
  title: string;
}

export interface EpisodeOutline {
  chapters: ChapterStart[];
  /** The whole script on the runtime estimate, in seconds. */
  total: number;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const OPENING_LENGTH = 80;

/** Text that names the show or an act rather than being heard. */
const NOT_HEARD = new Set(['showEpisode', 'castList', 'newAct', 'endOfAct']);

/** "SCENE 3: THE LIGHTHOUSE" as a listener should read it: "The Lighthouse". */
export function chapterTitle(heading: string): string {
  const text = oneLine(heading);
  const named = text.replace(/^SCENE\s+[\dA-Z]{1,4}\s*[.:–—-]\s*(?=\S)/i, '');
  return /\p{Ll}/u.test(named) ? named : describeHeading(named).replace(/\.$/, '');
}

/** Where chapters can start. The first is always the start of the script. */
export function episodeOutline(doc: JSONContent, opts?: TimingOptions): EpisodeOutline {
  const blocks = elementTimeline(doc, opts).map((timing) => {
    const node = (doc.content ?? [])[timing.index];
    return { type: node.type ?? '', text: oneLine(jsonBlockText(node)), start: timing.startSeconds, end: timing.startSeconds + timing.seconds };
  });
  const divider = blocks.some((b) => b.type === 'sceneHeading') ? 'sceneHeading' : 'newAct';
  const chapters: ChapterStart[] = [];
  for (const block of blocks) {
    if (block.type === divider) {
      chapters.push({
        heading: block.text, opening: '', title: chapterTitle(block.text), estimate: chapters.length ? block.start : 0,
      });
      continue;
    }
    if (NOT_HEARD.has(block.type)) continue;
    if (!chapters.length) chapters.push({ heading: '', opening: '', title: t('dialogs:podcast.opening'), estimate: 0 });
    const chapter = chapters[chapters.length - 1];
    if (chapter.opening.length < OPENING_LENGTH) chapter.opening = oneLine(`${chapter.opening} ${block.text}`).slice(0, OPENING_LENGTH);
  }
  return { chapters, total: blocks.length ? blocks[blocks.length - 1].end : 0 };
}

// ── What the writer typed ───────────────────────────────────────────

export interface ChapterEdit {
  title?: string;
  /** Where the chapter starts in the finished audio, as typed. */
  time?: string;
  /** Joined to the chapter before it. */
  skip?: boolean;
}

export interface PodcastSettings {
  /** Where the script starts in the finished audio, after any advert or theme. */
  start: string;
  /** How long the finished audio is; '' while it is not known. */
  length: string;
  /** One for each chapter of the outline. */
  edits: ChapterEdit[];
}

type SavedChapter = ChapterEdit & Pick<ChapterStart, 'heading' | 'opening'>;
export interface SavedPodcast { start?: string; length?: string; chapters?: SavedChapter[] }

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const edited = (e: ChapterEdit) => e.title !== undefined || e.time !== undefined || !!e.skip;

/**
 * The kept settings against the script as it is now. A chapter is known again
 * by its heading and first words, then by its first words (a scene that was
 * renumbered), then by its heading (its first lines were rewritten).
 */
export function readPodcastSettings(raw: unknown, chapters: ChapterStart[]): PodcastSettings {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const waiting = (Array.isArray(saved.chapters) ? saved.chapters : [])
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object');
  const edits: (ChapterEdit | undefined)[] = chapters.map(() => undefined);
  const same: ((c: Record<string, unknown>, now: ChapterStart) => boolean)[] = [
    (c, now) => c.heading === now.heading && c.opening === now.opening,
    (c, now) => !!now.opening && c.opening === now.opening,
    (c, now) => c.heading === now.heading,
  ];
  for (const matches of same) {
    chapters.forEach((now, i) => {
      if (edits[i]) return;
      const at = waiting.findIndex((c) => matches(c, now));
      if (at < 0) return;
      const [c] = waiting.splice(at, 1);
      edits[i] = {
        ...(typeof c.title === 'string' ? { title: c.title } : {}),
        ...(typeof c.time === 'string' ? { time: c.time } : {}),
        ...(c.skip === true ? { skip: true } : {}),
      };
    });
  }
  return { start: str(saved.start), length: str(saved.length), edits: edits.map((e) => e ?? {}) };
}

/**
 * What to keep in the script, or undefined when nothing was typed. Once one
 * chapter was edited all are kept, so that an edit cannot move to a new scene
 * that has taken the old one's number.
 */
export function savedPodcast({ start, length, edits }: PodcastSettings, chapters: ChapterStart[]): SavedPodcast | undefined {
  const saved: SavedPodcast = {
    ...(start.trim() ? { start: start.trim() } : {}),
    ...(length.trim() ? { length: length.trim() } : {}),
    ...(edits.some(edited)
      ? { chapters: chapters.map(({ heading, opening }, i) => ({ heading, opening, ...edits[i] })) }
      : {}),
  };
  return Object.keys(saved).length ? saved : undefined;
}

// ── Times ───────────────────────────────────────────────────────────

/** "4:05" or "1:02:30" in seconds, or null when it is neither. */
export function parseClock(text: string): number | null {
  const m = text.trim().match(/^(?:(\d{1,2}):)?(\d{1,3}):(\d{2}(?:\.\d{1,3})?)$/);
  if (!m) return null;
  const [hours, minutes, seconds] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3])];
  if (seconds >= 60 || (m[1] !== undefined && minutes > 59)) return null;
  return (hours * 60 + minutes) * 60 + seconds;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Seconds as "4:05" or "1:02:30". */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${m}:${pad(total % 60)}`;
}

/** "00:04:05": the form Apple Podcasts and Spotify both name for a description. */
const formatTimestamp = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
};

/** Why a typed time cannot be used: it is not a time, or it is not after the one before it. */
export type TimeProblem = 'format' | 'order';

export interface EpisodeTiming {
  /** The finished audio's time for a time on the estimate. */
  at: (estimate: number) => number;
  problems: { start?: TimeProblem; length?: TimeProblem; chapters: (TimeProblem | undefined)[] };
  ok: boolean;
}

/** The estimate fitted to the times typed. */
export function episodeTiming({ chapters, total }: EpisodeOutline, { start, length, edits }: PodcastSettings): EpisodeTiming {
  const problems: EpisodeTiming['problems'] = { chapters: chapters.map(() => undefined) };
  const known: { estimate: number; actual: number }[] = [];
  const add = (estimate: number, typed: string): TimeProblem | undefined => {
    const actual = parseClock(typed);
    if (actual === null) return 'format';
    const last = known[known.length - 1];
    if (last && actual <= last.actual) return 'order';
    known.push({ estimate, actual });
    return undefined;
  };
  problems.start = add(0, start.trim() || '0:00');
  if (problems.start) known.push({ estimate: 0, actual: 0 });
  chapters.forEach((c, i) => {
    const typed = edits[i]?.time?.trim();
    // The first chapter starts with the audio, wherever the script does.
    if (i > 0 && typed) problems.chapters[i] = add(c.estimate, typed);
  });
  if (length.trim()) problems.length = add(total, length);

  const at = (estimate: number) => {
    let i = known.length - 1;
    while (i > 0 && known[i].estimate > estimate) i--;
    const from = known[i];
    const to = known[i + 1];
    // Past the last known time the script is taken to run as estimated.
    const pace = to ? (to.actual - from.actual) / (to.estimate - from.estimate) : 1;
    return from.actual + (estimate - from.estimate) * pace;
  };
  return { at, problems, ok: !problems.start && !problems.length && problems.chapters.every((p) => !p) };
}

export interface Chapter { start: number; title: string }

/** The chapters as they are published: those left out join the one before, and the first starts at zero. */
export function episodeChapters(outline: EpisodeOutline, settings: PodcastSettings, at: EpisodeTiming['at']): Chapter[] {
  return outline.chapters.flatMap((c, i) => {
    const edit = settings.edits[i] ?? {};
    if (i > 0 && edit.skip) return [];
    return [{ start: i ? at(c.estimate) : 0, title: oneLine(edit.title ?? '') || c.title }];
  });
}

/** What would keep an app from showing the chapters. */
export function chapterWarnings(chapters: Chapter[]): ('few' | 'close')[] {
  return [
    ...(chapters.length < MIN_CHAPTERS ? ['few' as const] : []),
    ...(chapters.some((c, i) => i > 0 && Math.round(c.start) - Math.round(chapters[i - 1].start) < MIN_CHAPTER_SECONDS) ? ['close' as const] : []),
  ];
}

// ── Files ───────────────────────────────────────────────────────────

export const chaptersText = (chapters: Chapter[]): string =>
  chapters.map((c) => `${formatTimestamp(c.start)} ${c.title}`).join('\n');

/** The Podcasting 2.0 chapters file (`<podcast:chapters>`), version 1.2.0. */
export const chaptersJson = (chapters: Chapter[], title: string): string => `${JSON.stringify({
  version: '1.2.0',
  title,
  chapters: chapters.map((c) => ({ startTime: Math.round(c.start), title: c.title })),
}, null, 2)}\n`;

export type TranscriptFormat = 'vtt' | 'srt' | 'html';

/** The speeches at the finished audio's times, their speakers named as readers expect. */
export function transcriptSpeeches(doc: JSONContent, at: EpisodeTiming['at'], sounds: boolean, opts?: TimingOptions): Speech[] {
  return scriptSpeeches(doc, opts, { sdh: sounds }).map((s) => {
    const start = at(s.start);
    return { ...s, speaker: titleCase(s.speaker), start, seconds: at(s.start + s.seconds) - start };
  });
}

export function transcriptFile(
  speeches: Speech[], format: TranscriptFormat, page: { title: string; chapters: Chapter[]; language: string | null },
): string {
  // WebVTT has a place for the speaker; SubRip only has the words.
  if (format !== 'html') return formatSubtitles(speechCues(speeches, format === 'srt'), format);
  const { title, chapters, language } = page;
  const body: string[] = [];
  let next = 0;
  for (const s of speeches) {
    // Two chapters can open before the next words: a scene with nothing said in it.
    for (; next < chapters.length && chapters[next].start <= s.start + 0.001; next++) body.push(`<h2>${escapeXml(chapters[next].title)}</h2>`);
    if (s.speaker) body.push(`<cite>${escapeXml(s.speaker)}:</cite>`);
    body.push(`<time>${formatClock(s.start)}</time>`, `<p>${escapeXml(s.text)}</p>`);
  }
  const direction = textDirection(speeches.map((s) => s.text).join('\n'));
  return `<!DOCTYPE html>
<html${language ? ` lang="${escapeXml(language)}"` : ''} dir="${direction}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(title)}</title>
</head>
<body>
<h1>${escapeXml(title)}</h1>
${body.join('\n')}
</body>
</html>
`;
}
