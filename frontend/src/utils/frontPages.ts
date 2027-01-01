/**
 * The front pages of a production draft: the cast with their actors, a
 * musical's numbers and vocal ranges, the sets split into interiors and
 * exteriors, and the revision history. File → Export → PDF puts them between
 * the title page and page 1 (utils/frontPagesPdf).
 *
 * Everything is read from the script being exported and its Cast & Crew list,
 * so an export of some scenes lists the cast and sets of those scenes only.
 */
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile, RevisionHistoryEntry, TagItem } from '../stores/editorStore';
import { findRevisionColor, revisionRank } from '../editor/revisionColors';
import { revisionColorLabel } from '../editor/elementLabels';
import { t } from '../i18n';
import { characterKey } from './nodeText';
import { speakingCharacters } from './pageSelection';
import type { RevisedPage } from './pdfExporter';
import { collectMusicalNumbers, type MusicalNumber } from './musicalNumbers';
import type { ProductionContact } from './productionContacts';
import { coverSheetEntries, formatPageList } from './revisionCoverSheet';
import { collectReportScenes, knownCharacters, silentAppearances, type ReportScene } from './scriptReports';
import { parseHeading } from './scriptStatistics';
import type { TimingOptions } from './scriptTiming';
import { matchScenePrefixChain, type SmartTypeLists } from './smartTypeLists';
import { cueParts } from './stagePresence';

export interface FrontPageChoice {
  cast: boolean;
  songs: boolean;
  ranges: boolean;
  sets: boolean;
  revisions: boolean;
}

export interface FrontPageRow {
  text: string;
  /** Printed at the far edge of the line: the actor, a song's singers, or a revision's date. */
  value?: string;
  /** Join `text` to `value` with a line of dots. */
  leader?: boolean;
  bold?: boolean;
  /** Set in under the row above: a room of a set, the pages of a revision. */
  indent?: boolean;
  /** A song's number, in a column of its own before `text`. */
  number?: string;
  /** The page a song is on, in a column of its own after `value`. */
  page?: string;
  /** An act's heading, in the middle of the page above its songs. */
  center?: boolean;
}

export interface FrontPageColumn {
  heading?: string;
  rows: FrontPageRow[];
}

/** One list, on as many sheets as it needs, its columns side by side. */
export interface FrontPage {
  title: string;
  columns: FrontPageColumn[];
}

export interface FrontPageInput {
  doc: JSONContent;
  contacts: readonly ProductionContact[];
  characterProfiles: CharacterProfile[];
  tags: TagItem[];
  timing: TimingOptions;
  /** The writer's own scene heading words (Settings → SmartType). */
  headingWords: Pick<SmartTypeLists, 'scenePrefixes' | 'times'>;
  revisionHistory: readonly RevisionHistoryEntry[];
  /** The pages of this file that carry revisions, from its own layout. */
  revisedPages: RevisedPage[];
  /** The printed number of the page a top-level block starts on, from the same layout. */
  pageLabelOf?: (nodeIndex: number) => string;
  /** The interface language, for dates. */
  language?: string;
}

/** The chosen front pages, in the order they print. A list with nothing in it is left out. */
export function buildFrontPages(choice: FrontPageChoice, input: FrontPageInput): FrontPage[] {
  const scenes = choice.cast || choice.sets ? collectReportScenes(input.doc, input.timing) : [];
  const songs = choice.songs || choice.ranges ? collectMusicalNumbers(input.doc) : [];
  const pages = [
    ...(choice.cast ? [castPage(input, scenes)] : []),
    ...(choice.songs ? [songPage(input, songs)] : []),
    ...(choice.ranges ? [rangePage(input, songs)] : []),
    ...(choice.sets ? [setPage(input, scenes)] : []),
    ...(choice.revisions ? [revisionPage(input)] : []),
  ];
  return pages.filter((page) => page.columns.some((column) => column.rows.length > 0));
}

/** Speaking parts in the order they are first heard, then those in a scene without a line, in the order they are first seen. */
function castPage(input: FrontPageInput, scenes: ReportScene[]): FrontPage {
  const speaking = speakingCharacters(input.doc);
  const actors = new Map<string, string[]>();
  for (const contact of input.contacts) {
    const role = characterKey(contact.role);
    if (contact.department !== 'cast' || !role) continue;
    const names = actors.get(role) ?? [];
    const name = contact.name.trim();
    if (name && !names.includes(name)) names.push(name);
    actors.set(role, names);
  }
  const known = knownCharacters({
    doc: input.doc, characterProfiles: input.characterProfiles, tags: input.tags, tagCategories: [], timing: input.timing,
  }, scenes);
  for (const role of actors.keys()) known.add(role);
  const heard = new Set(speaking.map(characterKey));
  for (const name of [...known]) if (!name || heard.has(characterKey(name))) known.delete(name);
  const silent = [...silentAppearances(scenes, known, input.tags)]
    .sort((a, b) => a[1][0].index - b[1][0].index || a[0].localeCompare(b[0]))
    .map(([name]) => name);
  // MAYA, MAYA (ON RADIO) and MAYA (VO) are one part, under the name that comes first.
  const parts = new Map<string, string>();
  for (const name of [...speaking, ...silent]) {
    const key = characterKey(name);
    if (!parts.has(key)) parts.set(key, name);
  }
  return {
    title: t('tools:pdfExport.frontPages.cast'),
    columns: [{
      rows: [...parts].map(([key, name]) => {
        const actor = (actors.get(key) ?? []).join(' / ');
        return actor ? { text: name, value: actor, leader: true } : { text: name };
      }),
    }],
  };
}

/** A number the writer gave the song: "#3 TITLE", "3A. TITLE", "No. 3 TITLE", but not "99 RED BALLOONS". */
const SONG_NUMBER = /^(?:(?:#|no\.)\s*(\d+[a-z]?)[.:)]?|(\d+[a-z]?)[.:)])(?:\s+(?:[-\u2013\u2014]\s+)?|$)/i;

/** The parts who sing under these cues, once each: "MARY & TOM" is two when both speak or sing alone too. */
function singingParts(cues: readonly string[], alone: ReadonlySet<string>): string[] {
  return [...new Set(cues.map((cue) => characterKey(cue) || cue).flatMap((name) => {
    const parts = cueParts(name, alone);
    return parts.length ? parts : [name]; // ALL is worth printing beside a song
  }))];
}

const cueKeys = (doc: JSONContent) => new Set(speakingCharacters(doc).map(characterKey).filter(Boolean));

/** Every song under its act, with who sings it and the page it starts on, as the New Musicals Inc. guide sets them out. */
function songPage(input: FrontPageInput, songs: MusicalNumber[]): FrontPage {
  const alone = cueKeys(input.doc);
  const listed = songs.filter((song) => song.title || song.singers.length).map((song) => {
    const number = SONG_NUMBER.exec(song.title);
    return { ...song, own: (number?.[1] ?? number?.[2])?.toUpperCase(), name: number ? song.title.slice(number[0].length) : song.title };
  });
  const numbered = listed.some((song) => song.own);
  return {
    title: t('tools:pdfExport.frontPages.songs'),
    columns: [{
      rows: listed.flatMap((song, i): FrontPageRow[] => [
        ...(song.act && song.act !== listed[i - 1]?.act ? [{ text: song.act, center: true }] : []),
        {
          text: song.name,
          number: numbered ? song.own ?? '' : String(i + 1),
          value: singingParts(song.singers, alone).join(', '),
          leader: true,
          page: input.pageLabelOf?.(song.nodeIndex) ?? '',
        },
      ]),
    }],
  };
}

/** Everyone who sings, in the order they are first heard singing, then anyone else in the script with a range filled in. */
function rangePage(input: FrontPageInput, songs: MusicalNumber[]): FrontPage {
  const alone = cueKeys(input.doc);
  const ranges = new Map(input.characterProfiles.map((p) => [characterKey(p.name), p.vocalRange?.trim() ?? '']));
  const singers = songs.flatMap((song) => song.singers).flatMap((cue) => cueParts(characterKey(cue), alone));
  const names = new Set([...singers, ...[...alone].filter((name) => ranges.get(name))]);
  return {
    title: t('tools:pdfExport.frontPages.ranges'),
    columns: [{
      rows: [...names].map((name) => {
        const range = ranges.get(name);
        return range ? { text: name, value: range, leader: true } : { text: name };
      }),
    }],
  };
}

interface SetPlace {
  interior: boolean;
  exterior: boolean;
  /** The set, then the part of it: MAPLE HOUSE, KITCHEN. */
  set: string;
  part: string;
}

/** Where a heading is set, or null when it names no place. */
export function setPlace(heading: string, words: FrontPageInput['headingWords']): SetPlace | null {
  const line = heading.replace(/\s+[–—]\s+/g, ' - ');
  const parsed = parseHeading(line, words.scenePrefixes, words.times);
  // "KITCHEN - NIGHT - CONTINUOUS" has two times; neither is part of the set.
  let { location } = parsed;
  for (;;) {
    const again = parseHeading(`INT. ${location}`, [], words.times);
    if (!again.timeOfDay) break;
    location = again.location;
  }
  const [set, ...parts] = location.replace(/\s*(?:\([^)]*\)|\[[^\]]*\])\s*$/, '').split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
  // A heading still being written, "INT." alone, is read as a place called INT.
  if (!set || (!parsed.prefix && /^(?:INT|EXT|EST|I\/E|E\/I|INT\.?\/EXT|EXT\.?\/INT)$/.test(set))) return null;
  // "FLASHBACK INT. HOUSE" opens with the writer's own word; the INT. after it says where.
  const prefix = matchScenePrefixChain(line.trim(), words.scenePrefixes).find((p) => p.standard)?.prefix ?? parsed.prefix;
  const both = /^(I\/E|E\/I)/i.test(prefix);
  return {
    interior: both || /INT/i.test(prefix),
    exterior: both || /EXT|^EST/i.test(prefix),
    set,
    part: parts.join(' - '),
  };
}

/** The sets in the order the script comes to them, each with its rooms under it. */
function setPage(input: FrontPageInput, scenes: ReportScene[]): FrontPage {
  const interiors = new Map<string, Set<string>>();
  const exteriors = new Map<string, Set<string>>();
  const others = new Map<string, Set<string>>();
  const add = (list: Map<string, Set<string>>, { set, part }: SetPlace) => {
    const parts = list.get(set) ?? new Set<string>();
    if (part) parts.add(part);
    list.set(set, parts);
  };
  for (const scene of scenes) {
    if (input.doc.content?.[scene.nodeIndex]?.attrs?.omitted === true) continue;
    const place = setPlace(scene.heading, input.headingWords);
    if (!place) continue;
    if (place.interior) add(interiors, place);
    if (place.exterior) add(exteriors, place);
    if (!place.interior && !place.exterior) add(others, place);
  }
  const column = (heading: string, list: Map<string, Set<string>>): FrontPageColumn => ({
    heading,
    rows: [...list].flatMap(([set, parts]) => [{ text: set }, ...[...parts].map((part) => ({ text: part, indent: true }))]),
  });
  return {
    title: t('tools:pdfExport.frontPages.sets'),
    columns: [
      column(t('tools:pdfExport.frontPages.interiors'), interiors),
      column(t('tools:pdfExport.frontPages.exteriors'), exteriors),
      column(t('tools:pdfExport.frontPages.otherSets'), others),
    ].filter((c) => c.rows.length > 0),
  };
}

/** Every revision, oldest first, with the day it was started and the pages it is on. */
function revisionPage(input: FrontPageInput): FrontPage {
  const pages = new Map(coverSheetEntries(input.doc, input.revisedPages, { sceneNumbersVisible: false }).map((e) => [e.color, e.pages]));
  const dates = new Map<string, string>();
  for (const { color, date } of input.revisionHistory) {
    const name = findRevisionColor(color)?.name ?? color;
    const day = date ? new Date(date) : null;
    if (!dates.get(name)) dates.set(name, day && !Number.isNaN(day.getTime()) ? day.toLocaleDateString(input.language) : '');
  }
  const colors = [...new Set([...dates.keys(), ...pages.keys()])].sort((a, b) => revisionRank(a) - revisionRank(b));
  return {
    title: t('tools:pdfExport.frontPages.revisions'),
    columns: [{
      rows: colors.flatMap((color): FrontPageRow[] => {
        const on = pages.get(color) ?? [];
        return [
          { text: revisionColorLabel(color), value: dates.get(color) || undefined, bold: true },
          ...(on.length ? [{ text: t('tools:pdfExport.frontPages.pages', { pages: formatPageList(on) }), indent: true }] : []),
        ];
      }),
    }],
  };
}
