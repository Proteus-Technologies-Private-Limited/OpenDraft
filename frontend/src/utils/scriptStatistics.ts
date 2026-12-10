/**
 * Script Statistics — pure computation functions that analyze TipTap document JSON.
 * No React, no side-effects — just data in, stats out.
 */
import type { JSONContent } from '@tiptap/react';
import { jsonBlockText, shownSceneNumber, singleLine } from './nodeText';
import type { CharacterProfile } from '../stores/editorStore';
import { isNonPrintingType } from './nonPrinting';
import { t } from '../i18n';
import { matchScenePrefixChain } from './smartTypeLists';

// ── Scene heading parsing (matching SceneNavigator patterns) ──────────

const TIME_WORDS = 'DAY|NIGHT|DAWN|DUSK|MORNING|AFTERNOON|EVENING|SUNSET|SUNRISE|LATER|CONTINUOUS|SAME TIME|MOMENTS LATER|SAME|MAGIC HOUR|MIDNIGHT';
// `\b` keeps a prefix from matching the tail of a word: without it "FOREST
// CLEARING" read as EST. + "CLEARING", and "PRINT SHOP" as INT. + "SHOP".
const PREFIX_RE = /\b(INT\.?\/?EXT\.?|EXT\.?\/?INT\.?|INT\.?|EXT\.?|I\/E\.?|E\/I\.?|EST\.?)\s+/i;

export function parseHeading(raw: string, scenePrefixes: readonly string[] = [], sceneTimes: readonly string[] = []): { prefix: string; location: string; timeOfDay: string } {
  let rest = raw.trim();
  let prefix = '';
  let timeOfDay = '';

  // With a configured vocabulary, intros may precede further prefixes.
  // Callers without custom lists keep the existing free-form prefix search.
  const chain = scenePrefixes.length ? matchScenePrefixChain(rest, scenePrefixes) : [];
  const prefixMatch = chain.length ? null : rest.match(PREFIX_RE);
  if (chain.length) {
    prefix = chain[0].prefix.toUpperCase();
    rest = rest.slice(chain[chain.length - 1].to);
  } else if (prefixMatch && prefixMatch.index !== undefined) {
    const p = prefixMatch[1].toUpperCase();
    if (p.includes('/')) prefix = 'INT./EXT.';
    else if (p.startsWith('INT')) prefix = 'INT.';
    else if (p.startsWith('EXT')) prefix = 'EXT.';
    else prefix = p;
    rest = rest.slice(prefixMatch.index + prefixMatch[0].length);
  }

  // A time may be followed by notes in brackets — "NIGHT (1973)", "DAY
  // [FLASHBACK]" — which belong to neither the time nor the location.
  const trailing = String.raw`(?:\s*(?:\([^)]*\)|\[[^\]]*\]))*`;
  // Saved times are literal text, even if they contain regexp punctuation.
  const customTimes = sceneTimes.map((time) => time.trim()).filter(Boolean)
    .map((time) => time.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const timeWords = customTimes.length ? `${TIME_WORDS}|${customTimes.join('|')}` : TIME_WORDS;
  const dashTime = rest.match(new RegExp(`\\s+-\\s+(${timeWords})\\.?${trailing}\\s*$`, 'i'));
  if (dashTime) {
    timeOfDay = dashTime[1].toUpperCase();
    rest = rest.slice(0, -dashTime[0].length);
  } else {
    const dotTime = rest.match(new RegExp(`\\.\\s*(${timeWords})\\.?${trailing}\\s*$`, 'i'));
    if (dotTime) {
      timeOfDay = dotTime[1].toUpperCase();
      rest = rest.slice(0, -dotTime[0].length);
    }
  }

  const location = rest.replace(/^[\s.]+|[\s.]+$/g, '').toUpperCase();
  return { prefix, location, timeOfDay };
}

// ── Helpers ──────────────────────────────────────────────────────────

// Hard breaks count as newlines so words either side stay separate — a
// glued "endbegin" would understate every word count below.
const getTextContent = jsonBlockText;

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// ── Types ────────────────────────────────────────────────────────────

export interface OverviewStats {
  totalPages: number;
  totalScenes: number;
  totalWords: number;
  totalDialogueLines: number;
  totalCharacters: number;
  averageSceneLength: number; // in pages
  estimatedRuntime: number; // in minutes
}

export interface CharacterDialogueStats {
  name: string;
  color: string;
  gender: string;
  role: string;
  lineCount: number;
  wordCount: number;
  dialoguePercentage: number;
  sceneCount: number;
}

export interface GenderStats {
  gender: string;
  characters: number;
  lineCount: number;
  wordCount: number;
  dialoguePercentage: number;
}

export interface SceneBreakdownStats {
  intCount: number;
  extCount: number;
  intExtCount: number;
  dayCount: number;
  nightCount: number;
  otherTimeCount: number;
  sceneLengthBuckets: { label: string; count: number }[];
  locationFrequency: { location: string; count: number }[];
}

export interface PacingDataPoint {
  sceneIndex: number;
  /** The scene's number as the editor shows it. */
  number: string;
  heading: string;
  dialogueWords: number;
  actionWords: number;
  pageLength: number;
}

export interface CharacterPresenceEntry {
  name: string;
  color: string;
  scenes: boolean[]; // true if character appears in scene at that index
  /** Speeches in each scene, by scene index. */
  speeches: number[];
  /** Words spoken in each scene, by scene index. */
  words: number[];
  /** Index of the first and last scene the character speaks in. */
  first: number;
  last: number;
  /**
   * The longest run of scenes between the first and the last without a line
   * from the character — where they drop out of the story — or null.
   */
  longestAbsence: { from: number; length: number } | null;
}

/** Who shares scenes with whom, for a chosen set of characters. Every grid is indexed [i][j] by `names`. */
export interface CharacterInteractions {
  names: string[];
  /** Scenes both characters speak in; on the diagonal, the character's own scenes. */
  shared: number[][];
  /** Times one speaks straight after the other in the same scene. */
  exchanges: number[][];
  /** Index of the first scene the two speak in together, or -1. */
  firstTogether: number[][];
}

/** How the presence map lists its characters. */
export type PresenceOrder = 'scenes' | 'first' | 'last' | 'dialogue' | 'name';

// ── Computation functions ────────────────────────────────────────────

/**
 * Walk the document and extract per-scene data in one pass.
 */
interface SceneData {
  /** The scene's number as the editor shows it. */
  number: string;
  heading: string;
  prefix: string;
  location: string;
  timeOfDay: string;
  dialogueByCharacter: Map<string, { lines: number; words: number }>;
  /** Every cue in the scene, in order: who speaks after whom. */
  speakers: string[];
  actionWords: number;
  totalWords: number;
}

/** A character cue without the extensions that do not change who is talking —
 *  a comic script's balloon types (OFF), (WHISPER), (THOUGHT) among them. */
export function cueName(text: string): string {
  return text.trim().toUpperCase()
    .replace(/\s*\((?:V\.O\.|O\.S\.|O\.C\.|CONT['’]?D|CONT\.?|CONTINUED|PRE-LAP|FILTERED|ON PHONE|INTO PHONE|SUBTITLED|OFF|WHISPER|THOUGHT|ELECTRONIC|BURST)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Top-level blocks, with a dual dialogue's speeches in its place: the left column, then the right. */
function* scriptBlocks(content: JSONContent[]): Generator<JSONContent> {
  for (const node of content) {
    if (node.type === 'dualDialogue') {
      for (const column of node.content ?? []) yield* column.content ?? [];
    } else {
      yield node;
    }
  }
}

function extractSceneData(doc: JSONContent): SceneData[] {
  const scenes: SceneData[] = [];
  let current: SceneData | null = null;
  let lastCharacter = '';
  // A cue counts once its speech does: a cue left with no dialogue under it
  // is not that character speaking.
  let cueSpoke = true;

  if (!doc.content) return scenes;

  for (const node of scriptBlocks(doc.content)) {
    const type = node.type || '';
    if (type === 'titlePage') continue;
    // Outline and annotation, not script — counting a Section's words in the
    // scene's word count would inflate a statistic meant to describe the page.
    if (isNonPrintingType(type)) continue;

    const text = getTextContent(node);
    const words = countWords(text);

    if (type === 'sceneHeading') {
      if (current) scenes.push(current);
      // A heading is one line by definition. Collapse any hard break so the
      // prefix / location / time-of-day split isn't thrown by a newline, and
      // so the heading reads correctly wherever it's displayed.
      const headingText = singleLine(text);
      const parsed = parseHeading(headingText);
      current = {
        number: shownSceneNumber(node.attrs, scenes.length),
        heading: headingText,
        prefix: parsed.prefix,
        location: parsed.location,
        timeOfDay: parsed.timeOfDay,
        dialogueByCharacter: new Map(),
        speakers: [],
        actionWords: 0,
        totalWords: 0,
      };
      current.totalWords += words;
      lastCharacter = '';
    } else if (current) {
      current.totalWords += words;
      if (type === 'character') {
        lastCharacter = cueName(text);
        cueSpoke = false;
      } else if (type === 'dialogue' && lastCharacter && text.trim()) {
        let entry = current.dialogueByCharacter.get(lastCharacter);
        if (!entry) {
          entry = { lines: 0, words: 0 };
          current.dialogueByCharacter.set(lastCharacter, entry);
        }
        if (!cueSpoke) {
          current.speakers.push(lastCharacter);
          cueSpoke = true;
        }
        entry.lines++;
        entry.words += words;
      } else if (type === 'parenthetical') {
        // parentheticals don't count as dialogue words
      } else if (type === 'action' || type === 'general') {
        current.actionWords += words;
      }
    }
  }
  if (current) scenes.push(current);
  return scenes;
}

export function computeOverviewStats(doc: JSONContent, pageCount: number): OverviewStats {
  const scenes = extractSceneData(doc);
  let totalWords = 0;
  let totalDialogueLines = 0;
  const allCharacters = new Set<string>();

  for (const scene of scenes) {
    totalWords += scene.totalWords;
    for (const [name, data] of scene.dialogueByCharacter) {
      totalDialogueLines += data.lines;
      allCharacters.add(name);
    }
  }

  const totalPages = pageCount || Math.max(1, Math.ceil(totalWords / 250));
  return {
    totalPages,
    totalScenes: scenes.length,
    totalWords,
    totalDialogueLines,
    totalCharacters: allCharacters.size,
    averageSceneLength: scenes.length > 0 ? totalPages / scenes.length : 0,
    estimatedRuntime: totalPages, // 1 page ≈ 1 minute
  };
}

export function computeCharacterDialogue(
  doc: JSONContent,
  characterProfiles: CharacterProfile[],
): CharacterDialogueStats[] {
  const scenes = extractSceneData(doc);
  const characterMap = new Map<string, { lines: number; words: number; sceneSet: Set<number> }>();

  scenes.forEach((scene, sceneIdx) => {
    for (const [name, data] of scene.dialogueByCharacter) {
      let entry = characterMap.get(name);
      if (!entry) {
        entry = { lines: 0, words: 0, sceneSet: new Set() };
        characterMap.set(name, entry);
      }
      entry.lines += data.lines;
      entry.words += data.words;
      entry.sceneSet.add(sceneIdx);
    }
  });

  let totalDialogueWords = 0;
  for (const entry of characterMap.values()) totalDialogueWords += entry.words;

  const profileMap = new Map<string, CharacterProfile>();
  for (const p of characterProfiles) profileMap.set(p.name.toUpperCase(), p);

  const stats: CharacterDialogueStats[] = [];
  for (const [name, data] of characterMap) {
    const profile = profileMap.get(name);
    stats.push({
      name,
      color: profile?.color || '#666',
      gender: profile?.gender || '',
      role: profile?.role || '',
      lineCount: data.lines,
      wordCount: data.words,
      dialoguePercentage: totalDialogueWords > 0 ? (data.words / totalDialogueWords) * 100 : 0,
      sceneCount: data.sceneSet.size,
    });
  }

  stats.sort((a, b) => b.wordCount - a.wordCount);
  return stats;
}

export function computeGenderBreakdown(
  characterStats: CharacterDialogueStats[],
): GenderStats[] {
  const genderMap = new Map<string, { characters: number; lines: number; words: number }>();
  let totalWords = 0;

  for (const c of characterStats) {
    const gender = c.gender || 'Unassigned';
    let entry = genderMap.get(gender);
    if (!entry) {
      entry = { characters: 0, lines: 0, words: 0 };
      genderMap.set(gender, entry);
    }
    entry.characters++;
    entry.lines += c.lineCount;
    entry.words += c.wordCount;
    totalWords += c.wordCount;
  }

  const stats: GenderStats[] = [];
  for (const [gender, data] of genderMap) {
    stats.push({
      gender,
      characters: data.characters,
      lineCount: data.lines,
      wordCount: data.words,
      dialoguePercentage: totalWords > 0 ? (data.words / totalWords) * 100 : 0,
    });
  }

  stats.sort((a, b) => b.wordCount - a.wordCount);
  return stats;
}

export function computeSceneBreakdown(doc: JSONContent): SceneBreakdownStats {
  const scenes = extractSceneData(doc);
  let intCount = 0;
  let extCount = 0;
  let intExtCount = 0;
  let dayCount = 0;
  let nightCount = 0;
  let otherTimeCount = 0;
  const locationCounts = new Map<string, number>();

  for (const scene of scenes) {
    if (scene.prefix === 'INT./EXT.') intExtCount++;
    else if (scene.prefix === 'INT.') intCount++;
    else if (scene.prefix === 'EXT.') extCount++;

    if (scene.timeOfDay === 'DAY' || scene.timeOfDay === 'MORNING' || scene.timeOfDay === 'AFTERNOON') dayCount++;
    else if (scene.timeOfDay === 'NIGHT' || scene.timeOfDay === 'EVENING') nightCount++;
    else otherTimeCount++;

    if (scene.location) {
      locationCounts.set(scene.location, (locationCounts.get(scene.location) || 0) + 1);
    }
  }

  // Scene length distribution (we approximate from word count since we don't have page layout here)
  // ~250 words per page
  const sceneLengthBuckets = [
    { label: t('messages:stats.bucket.under1'), count: 0 },
    { label: t('messages:stats.bucket.p1to2'), count: 0 },
    { label: t('messages:stats.bucket.p2to3'), count: 0 },
    { label: t('messages:stats.bucket.p3to5'), count: 0 },
    { label: t('messages:stats.bucket.p5plus'), count: 0 },
  ];
  for (const scene of scenes) {
    const pages = scene.totalWords / 250;
    if (pages < 1) sceneLengthBuckets[0].count++;
    else if (pages < 2) sceneLengthBuckets[1].count++;
    else if (pages < 3) sceneLengthBuckets[2].count++;
    else if (pages < 5) sceneLengthBuckets[3].count++;
    else sceneLengthBuckets[4].count++;
  }

  const locationFrequency = Array.from(locationCounts.entries())
    .map(([location, count]) => ({ location, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  return { intCount, extCount, intExtCount, dayCount, nightCount, otherTimeCount, sceneLengthBuckets, locationFrequency };
}

export function computePacingData(doc: JSONContent): PacingDataPoint[] {
  const scenes = extractSceneData(doc);
  return scenes.map((scene, i) => {
    let dialogueWords = 0;
    for (const data of scene.dialogueByCharacter.values()) dialogueWords += data.words;
    return {
      sceneIndex: i,
      number: scene.number,
      heading: scene.heading,
      dialogueWords,
      actionWords: scene.actionWords,
      pageLength: scene.totalWords / 250,
    };
  });
}

export function computeCharacterPresence(
  doc: JSONContent,
  characterProfiles: CharacterProfile[],
): CharacterPresenceEntry[] {
  const scenes = extractSceneData(doc);
  const colors = new Map(characterProfiles.map((p) => [p.name.toUpperCase(), p.color]));
  const names: string[] = [];
  for (const scene of scenes) for (const name of scene.dialogueByCharacter.keys()) if (!names.includes(name)) names.push(name);

  const entries = names.map((name): CharacterPresenceEntry => {
    const lines = scenes.map((scene) => scene.dialogueByCharacter.get(name));
    const present = lines.map(Boolean);
    const first = present.indexOf(true);
    const last = present.lastIndexOf(true);
    let longestAbsence: CharacterPresenceEntry['longestAbsence'] = null;
    let run = 0;
    for (let i = first + 1; i < last; i++) {
      run = present[i] ? 0 : run + 1;
      if (run > (longestAbsence?.length ?? 0)) longestAbsence = { from: i - run + 1, length: run };
    }
    return {
      name,
      color: colors.get(name) || '#666',
      scenes: present,
      speeches: lines.map((l) => l?.lines ?? 0),
      words: lines.map((l) => l?.words ?? 0),
      first,
      last,
      longestAbsence,
    };
  });
  return sortPresence(entries, 'scenes');
}

export function computeCharacterInteractions(doc: JSONContent, names: string[]): CharacterInteractions {
  const scenes = extractSceneData(doc);
  const index = new Map(names.map((name, i) => [name, i]));
  const grid = (fill: number) => names.map(() => names.map(() => fill));
  const shared = grid(0);
  const exchanges = grid(0);
  const firstTogether = grid(-1);
  scenes.forEach((scene, sceneIndex) => {
    const present = [...scene.dialogueByCharacter.keys()].flatMap((name) => (index.has(name) ? [index.get(name)!] : []));
    for (const a of present) {
      for (const b of present) {
        shared[a][b]++;
        if (firstTogether[a][b] < 0) firstTogether[a][b] = sceneIndex;
      }
    }
    for (let k = 1; k < scene.speakers.length; k++) {
      const a = index.get(scene.speakers[k - 1]);
      const b = index.get(scene.speakers[k]);
      if (a === undefined || b === undefined || a === b) continue;
      exchanges[a][b]++;
      exchanges[b][a]++;
    }
  });
  return { names, shared, exchanges, firstTogether };
}

const total = (values: number[]) => values.reduce((a, b) => a + b, 0);
const sceneCount = (e: CharacterPresenceEntry) => e.scenes.filter(Boolean).length;

/**
 * The presence map's characters in `order`; ties go to more scenes, then the earlier first scene.
 * Ties after that keep the order `entries` came in (the sort is stable): first appearance, as the map
 * always listed them, since computeCharacterPresence builds entries in the order characters first speak.
 */
export function sortPresence(entries: CharacterPresenceEntry[], order: PresenceOrder): CharacterPresenceEntry[] {
  const key: Record<PresenceOrder, (a: CharacterPresenceEntry, b: CharacterPresenceEntry) => number> = {
    scenes: (a, b) => sceneCount(b) - sceneCount(a),
    first: (a, b) => a.first - b.first,
    last: (a, b) => b.last - a.last,
    dialogue: (a, b) => total(b.words) - total(a.words),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return [...entries].sort((a, b) => key[order](a, b) || sceneCount(b) - sceneCount(a) || a.first - b.first);
}
