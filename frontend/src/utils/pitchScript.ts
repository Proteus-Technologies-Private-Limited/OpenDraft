/**
 * File → Export → Pitch to Read Aloud…: what to say over the slides of the
 * Pitch Document (utils/pitchDocument), who says it, when the slide changes
 * and how long it takes.
 *
 * It is drafted from the pitch's own text, page by page in the order the
 * document prints them. Once the writer changes it, it is kept in the script's
 * document data. The file is the same report script coverage prints, in larger
 * type (utils/scriptCoverageExport).
 */
import type { PitchContent } from './pitchDocument';
import { SERIES_FIELDS, type SeriesPitch } from './seriesPitch';
import type { CoverageList, CoverageReport } from './scriptCoverage';
import { formatClock } from './podcastExport';
import { countWords } from './writingGoals';

/** The script's document-data key for its pitch to read aloud. */
export const PITCH_SCRIPT_KEY = 'opendraft.pitchScript';

export interface PitchSpeaker { id: string; name: string }

/** One person speaking, until the next one does or the slide changes. */
export interface PitchTurn {
  id: string;
  /** The slide to change to first; empty when the one before stays up. */
  slide: string;
  /** A speaker's id. */
  speaker: string;
  text: string;
}

export interface PitchScript {
  /** Never empty. */
  speakers: PitchSpeaker[];
  turns: PitchTurn[];
  /** Words a minute. */
  pace: number;
  /** The minutes the pitch may take, when there is a limit. */
  minutes: number | null;
}

/** An unhurried speaking pace; the writer sets their own. */
export const DEFAULT_PACE = 140;
export const PACE_RANGE = [60, 240] as const;
/** The type size in points: large enough to read from a lectern. */
export const READING_SIZE = 14;

/** "Ann Lee & Bo Cruz" as two people. A comma before Jr. or Sr. is part of a name. */
export function splitWriters(author: string): string[] {
  return author.split(/\s*(?:[&/]|,(?!\s*[js]r\b)|\sand\s)\s*/i).map((name) => name.trim()).filter(Boolean);
}

/** An id none of `items` has: "t4". */
export function nextId(prefix: string, items: readonly { id: string }[]): string {
  const used = items.map((item) => Number(item.id.slice(prefix.length))).filter(Number.isFinite);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

/** The turns given to each speaker in rotation. */
export const takeTurns = (turns: readonly PitchTurn[], speakers: readonly PitchSpeaker[]): PitchTurn[] =>
  turns.map((turn, i) => ({ ...turn, speaker: speakers[i % speakers.length].id }));

export interface PitchDraftText {
  /** The first words said: "This is Night Watch." */
  opening: (title: string) => string;
  cover: string;
  story: string;
  glance: string;
  characters: string;
  castingLine: (who: string) => string;
  series: SeriesPitch;
  writer: string;
}

/** A first version from the pitch itself: a slide for each page the Pitch Document prints, saying what is on it. */
export function draftPitchScript({ details, length, characters, series }: PitchContent, text: PitchDraftText): PitchScript {
  const names = splitWriters(details.author);
  const speakers = (names.length ? names : ['']).map((name, i) => ({ id: `s${i + 1}`, name }));
  const parts: { slide: string; text: string }[] = [];
  const add = (slide: string, ...said: string[]) => {
    parts.push({ slide, text: said.map((s) => s.trim()).filter(Boolean).join('\n') });
  };
  const seriesPage = (key: (typeof SERIES_FIELDS)[number]) => {
    if (series?.[key].trim()) add(text.series[key], series[key]);
  };
  add(text.cover, text.opening(details.title.trim()));
  if (details.logline.trim() || details.synopsis.trim()) add(text.story, details.logline, details.synopsis);
  seriesPage('world');
  seriesPage('tone');
  // The page prints for a genre or a length alone, so it still needs its cue.
  if (details.genre.trim() || length || details.comparables.trim()) add(text.glance, details.comparables);
  characters.forEach((c, i) => add(i ? '' : text.characters, c.name, c.castingLine ? text.castingLine(c.castingLine) : '', c.description));
  seriesPage('seasonOne');
  seriesPage('laterSeasons');
  if ([details.bio, details.contact, details.representation].some((v) => v.trim())) add(text.writer, details.bio);
  const turns = parts.map((part, i) => ({ id: `t${i + 1}`, speaker: '', ...part }));
  return { speakers, turns: takeTurns(turns, speakers), pace: DEFAULT_PACE, minutes: null };
}

const paceIn = (value: unknown) =>
  (typeof value === 'number' && value >= PACE_RANGE[0] && value <= PACE_RANGE[1] ? value : DEFAULT_PACE);

/** Whatever the script holds under PITCH_SCRIPT_KEY, with anything unreadable left out; null when it has none. */
export function readPitchScript(raw: unknown): PitchScript | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const list = (items: unknown) => (Array.isArray(items) ? items : [])
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
  const words = (v: unknown) => (typeof v === 'string' ? v : '');
  /** Each with an id of its own, as the form tells them apart by it. */
  const unique = <T extends { id: string }>(items: T[]) => items.filter((item, i) => item.id && items.findIndex((o) => o.id === item.id) === i);
  const speakers = unique(list(value.speakers).map((s) => ({ id: words(s.id), name: words(s.name) })));
  if (!speakers.length) return null;
  const turns = unique(list(value.turns).map((turn) => ({
    id: words(turn.id), slide: words(turn.slide), text: words(turn.text),
    speaker: speakers.some((s) => s.id === turn.speaker) ? words(turn.speaker) : speakers[0].id,
  })));
  return {
    speakers, turns, pace: paceIn(value.pace),
    minutes: typeof value.minutes === 'number' && value.minutes > 0 ? value.minutes : null,
  };
}

/** Without a speaker, whose turns go to the first of the others. The last speaker stays. */
export function withoutSpeaker(script: PitchScript, id: string): PitchScript {
  const speakers = script.speakers.filter((s) => s.id !== id);
  if (!speakers.length) return script;
  return { ...script, speakers, turns: script.turns.map((turn) => (turn.speaker === id ? { ...turn, speaker: speakers[0].id } : turn)) };
}

export interface PitchTiming {
  /** Seconds in, and seconds long, for each turn. */
  turns: { start: number; seconds: number }[];
  total: number;
  /** Seconds each speaker talks, by id. */
  speakers: Record<string, number>;
}

/** The words said aloud: what stands in [square brackets] is a note to the speaker. */
const spokenWords = (text: string) => countWords(text.replace(/\[[^\]]*\]/g, ' '));

export function pitchTiming(script: PitchScript): PitchTiming {
  let total = 0;
  const speakers = Object.fromEntries(script.speakers.map((s) => [s.id, 0]));
  const turns = script.turns.map((turn) => {
    const start = total;
    const seconds = (spokenWords(turn.text) / script.pace) * 60;
    total += seconds;
    speakers[turn.speaker] += seconds;
    return { start, seconds };
  });
  return { turns, total, speakers };
}

export interface PitchScriptLabels {
  heading: string;
  title: string;
  length: string;
  lengthValue: (time: string, pace: number) => string;
  speakers: string;
  /** What to call a speaker without a name. */
  speaker: (number: number) => string;
  slide: (name: string) => string;
}

export const speakerName = (script: PitchScript, id: string, unnamed: (number: number) => string): string => {
  const i = script.speakers.findIndex((s) => s.id === id);
  return script.speakers[i]?.name.trim() || unnamed(i + 1);
};

/** The pages to read from: a heading at each change of slide, and each turn under who says it and when. */
export function pitchScriptReport(
  script: PitchScript, about: { title: string; author: string }, labels: PitchScriptLabels,
): CoverageReport {
  const timing = pitchTiming(script);
  const several = script.speakers.length > 1;
  const name = (id: string) => speakerName(script, id, labels.speaker);
  const lists: CoverageList[] = [];
  script.turns.forEach((turn, i) => {
    const slide = turn.slide.trim();
    const said = turn.text.trim();
    if (!slide && !said) return;
    if (slide || !lists.length) lists.push({ heading: slide ? labels.slide(slide) : '', list: [] });
    if (!said) return;
    const at = formatClock(timing.turns[i].start);
    lists[lists.length - 1].list.push({ name: several ? `${name(turn.speaker)} · ${at}` : at, about: said });
  });
  return {
    heading: labels.heading,
    title: about.title.trim(),
    reader: about.author.trim(),
    facts: [
      { label: labels.title, value: about.title.trim() },
      { label: labels.length, value: labels.lengthValue(formatClock(timing.total), script.pace) },
      { label: labels.speakers, value: several ? script.speakers.map((s) => `${name(s.id)} ${formatClock(timing.speakers[s.id])}`).join(' · ') : '' },
    ].filter((fact) => fact.value),
    verdicts: [],
    grid: null,
    texts: { logline: null, synopsis: null, comments: null },
    characters: null,
    lists,
  };
}
