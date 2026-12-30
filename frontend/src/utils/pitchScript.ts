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
import { CHARACTERS_PER_PAGE } from './pitchChoices';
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
  // Named for what they say, so that two writers' drafts agree on which part is which.
  const parts: { id: string; slide: string; text: string }[] = [];
  const add = (id: string, slide: string, ...said: string[]) => {
    parts.push({ id, slide, text: said.map((s) => s.trim()).filter(Boolean).join('\n') });
  };
  const seriesPage = (key: (typeof SERIES_FIELDS)[number]) => {
    if (series?.[key].trim()) add(key, text.series[key], series[key]);
  };
  add('cover', text.cover, text.opening(details.title.trim()));
  if (details.logline.trim() || details.synopsis.trim()) add('story', text.story, details.logline, details.synopsis);
  seriesPage('world');
  seriesPage('tone');
  // The page prints for a genre or a length alone, so it still needs its cue.
  if (details.genre.trim() || length || details.comparables.trim()) add('glance', text.glance, details.comparables);
  characters.forEach((c, i) => add(`character:${c.name}`, i % CHARACTERS_PER_PAGE ? '' : text.characters, c.name, c.castingLine ? text.castingLine(c.castingLine) : '', c.description));
  seriesPage('seasonOne');
  seriesPage('laterSeasons');
  if ([details.bio, details.contact, details.representation].some((v) => v.trim())) add('writer', text.writer, details.bio);
  const turns = parts.map((part) => ({ speaker: '', ...part }));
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

/** Whether two pitches say the same, however each was put together. */
export const samePitchScript = (a: PitchScript, b: PitchScript) => JSON.stringify(readPitchScript(a)) === JSON.stringify(readPitchScript(b));

/** `from`'s items missing in `list`, each put after the one it follows in `from`. */
function insertMissing<T extends { id: string }>(list: readonly T[], from: readonly T[]): T[] {
  const out = [...list];
  from.forEach((item, i) => {
    if (out.some((o) => o.id === item.id)) return;
    const after = from.slice(0, i).reverse().find((o) => out.some((other) => other.id === o.id));
    out.splice(after ? out.findIndex((o) => o.id === after.id) + 1 : 0, 0, item);
  });
  return out;
}

/** Two versions of a list that both started from `base`. What is written in the `words` fields is never lost to a removal. */
function mergeItems<T extends { id: string }>(base: readonly T[], mine: readonly T[], theirs: readonly T[], words: readonly (keyof T)[]): T[] {
  const find = (items: readonly T[], id: string) => items.find((item) => item.id === id);
  const merged = (id: string): T | null => {
    const [was, m, o] = [find(base, id), find(mine, id), find(theirs, id)];
    if (m && o) {
      const changed = Object.entries(m).filter(([key, value]) => !was || was[key as keyof T] !== value);
      return { ...o, ...Object.fromEntries(changed) };
    }
    const left = m ?? o;
    // Only one has it: the other never had it, or took it out.
    return left && (!was || words.some((key) => left[key] !== was[key])) ? left : null;
  };
  const order = (items: readonly T[], other: readonly T[]) => items.filter((item) => find(other, item.id)).map((item) => item.id).join('\n');
  const moved = order(mine, base) !== order(base, mine);
  const all = moved ? insertMissing(mine, theirs) : insertMissing(theirs, mine);
  return all.map((item) => merged(item.id)).filter((item): item is T => !!item);
}

/**
 * This writer's changes since `base` put into the version another writer kept
 * meanwhile, by part and by speaker. Where both changed the same field, this
 * writer's stands.
 */
export function mergePitchScripts(base: PitchScript, mine: PitchScript, theirs: PitchScript): PitchScript {
  const people = mergeItems(base.speakers, mine.speakers, theirs.speakers, ['name']);
  // Each took out the speaker the other one left.
  const speakers = people.length ? people : theirs.speakers;
  return {
    speakers,
    turns: mergeItems(base.turns, mine.turns, theirs.turns, ['slide', 'text'])
      .map((turn) => (speakers.some((s) => s.id === turn.speaker) ? turn : { ...turn, speaker: speakers[0].id })),
    pace: mine.pace === base.pace ? theirs.pace : mine.pace,
    minutes: mine.minutes === base.minutes ? theirs.minutes : mine.minutes,
  };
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
