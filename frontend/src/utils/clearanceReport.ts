/**
 * Clearance List, for Tools → Analytics → Reports: the names, businesses,
 * products, places and music a clearance researcher has to check before a
 * script is shot, in the order their reports run — the cast, what is said,
 * what is seen, the locations, the music — each with its scenes, its pages and
 * the line it comes from.
 *
 * It only finds what to check. Nothing here says a name is clear, and what was
 * left out as having no name (WAITER, KITCHEN) is named under the table.
 * It is read on the device from capitals, quotation marks, number formats and
 * word lists (utils/clearanceWords): a word written as a name in the middle of
 * a sentence is one; at the start of a sentence, where every word has a
 * capital, it needs more to go by.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import {
  characterMatcher, collectReportScenes, knownCharacters, plainText, sceneAtNode, silentAppearances, startsSentence,
  type ReportInput, type ReportPart, type ReportScene,
} from './scriptReports';
import { CONTAINERS } from './elementReports';
import { SONG_TITLE_ID } from '../stores/templates/musicalTemplate';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { cueName } from './scriptStatistics';
import { formatList } from '../i18n/format';
import { t } from '../i18n';
import {
  BRANDS, BUSINESS_WORDS, EVERYDAY_TRADEMARKS, GENERIC_PARTS, GENERIC_PLACES, MUSIC_SENTENCE, NOT_NAMES, ORGANIZATIONS, PERSON_TITLES,
  PLACE_WORDS, SENTENCE_STARTERS, SIGN_SENTENCE, TITLE_PLAYS,
} from './clearanceWords';

const SECTIONS = ['characters', 'dialogue', 'description', 'locations', 'music'] as const;
type Section = (typeof SECTIONS)[number];
type Kind = 'brand' | 'business' | 'place' | 'person' | 'phone' | 'address' | 'web' | 'plate' | 'flight' | 'quoted' | 'song' | 'lyrics' | 'cue';

const sectionLabel = (section: Section) => t(`messages:reports.clearance.sections.${section}`);

/** Something to check, found in one place of the script. */
interface Mention {
  section: Section;
  name: string;
  kind?: Kind;
  /** Index of the top-level node it is in. */
  at: number;
  /** The line it comes from. */
  line: string;
}

interface Item {
  section: Section;
  name: string;
  kind?: Kind;
  scenes: Set<string>;
  pages: Set<string>;
  line: string;
  notes: string;
  /** Index of the first top-level node it is in, or -1. */
  first: number;
}

/** A piece of the script's text, and whether it is said or shown. */
interface Passage {
  text: string;
  spoken: boolean;
  lyrics: boolean;
  at: number;
}

/** Elements that label, join or lay out the script. */
const SKIPPED = new Set(['titlePage', 'sceneHeading', 'character', 'transition', 'newAct', 'endOfAct', 'castList', 'showEpisode']);

const isSongTitle = (node: JSONContent) => node.type === 'customElement' && node.attrs?.customTypeId === SONG_TITLE_ID;

function passagesOf(doc: JSONContent): Passage[] {
  const out: Passage[] = [];
  (doc.content ?? []).forEach((top, at) => {
    const visit = (node: JSONContent, audio: boolean) => {
      const type = node.type ?? '';
      if (SKIPPED.has(type) || isNonPrintingType(type) || isSongTitle(node)) return;
      if (CONTAINERS.has(type)) {
        for (const child of node.content ?? []) visit(child, audio || node.attrs?.side === 'audio');
        return;
      }
      const text = jsonBlockText(node);
      if (text.trim()) out.push({ text, spoken: type === 'dialogue' || type === 'lyrics' || (audio && type === 'avPara'), lyrics: type === 'lyrics', at });
    };
    visit(top, false);
  });
  return out;
}

/** The top-level nodes each cue is in. */
function cuePlaces(doc: JSONContent): Map<string, number[]> {
  const out = new Map<string, number[]>();
  (doc.content ?? []).forEach((top, at) => {
    const visit = (node: JSONContent) => {
      if (node.type === 'character') {
        const cue = cueName(jsonBlockText(node));
        out.set(cue, [...(out.get(cue) ?? []), at]);
      } else if (CONTAINERS.has(node.type ?? '')) node.content?.forEach(visit);
    };
    visit(top);
  });
  return out;
}

/** Whether most of the text is in a writing system without capitals, whatever Latin words it holds. */
function mostlyWithoutCapitals(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.filter((letter) => /\p{Lo}/u.test(letter)).length > letters.length / 2;
}

const plain = (text: string) => text.toLowerCase().replace(/’/g, "'");
const withoutPossessive = (word: string) => word.replace(/['’]s$/i, '').replace(/(s)['’]$/i, '$1');

// ── Known names ─────────────────────────────────────────────────────────────

interface Known { name: string; kind: Kind; doubtful: boolean }

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
/** As {@link WORD}, with "U.S." and "&" as words of their own. */
const NAME_WORD = new RegExp(`(?:\\p{Lu}\\.){2,}|${WORD.source}|&`, 'gu');
/** A name as the script's own text is split into words. */
const keyOf = (name: string) => (plain(name).match(WORD) ?? []).join(' ');

const KNOWN = new Map<string, Known>([[BRANDS, 'brand'], [ORGANIZATIONS, 'business']].flatMap(([names, kind]) => (names as string[]).map((entry): [string, Known] => {
  const name = entry.replace(/\*$/, '');
  return [keyOf(name), { name, kind: kind as Kind, doubtful: name !== entry }];
})));
const TRADEMARKS = new RegExp(`(^|[^\\p{L}\\p{N}-])(${EVERYDAY_TRADEMARKS.join('|')})(?![\\p{L}\\p{N}-])`, 'giu');

// ── Words with capitals ─────────────────────────────────────────────────────

interface Word {
  text: string;
  start: number;
  end: number;
  /** Starts with a capital. */
  capital: boolean;
  /** All capitals, as descriptions stress a word. */
  caps: boolean;
  opensSentence: boolean;
}

/** Small words a name can have inside it: "Bank of America". */
const JOINERS = new Set(['of', 'the', '&', 'de', 'del', 'la', 'du', 'van', 'von', 'der', 'da', 'al', 'bin']);
/** After "and", still the same name: "Horizon Savings and Loan", "Talbot's Five and Dime". */
const AFTER_AND = new Set(['loan', 'dime', 'breakfast', 'son', 'sons', 'daughter', 'daughters', 'co', 'company', 'associates', 'wesson']);
const ABBREVIATED = /^(?:mr|mrs|ms|mx|dr|st|prof|rev|capt|lt|sgt|det|gov|gen|jr|sr|\p{L})$/iu;

function wordsOf(text: string): Word[] {
  return [...text.matchAll(NAME_WORD)].map((m) => {
    // "Skynyrd-loving" holds one name, and it is Skynyrd.
    const word = /^(\p{Lu}[^-]*)-\p{Ll}/u.exec(m[0])?.[1] ?? m[0];
    const letters = word.replace(/['’]s$/, '').replace(/[^\p{L}]/gu, '');
    return {
      text: word, start: m.index, end: m.index + word.length,
      capital: /^\p{Lu}/u.test(word),
      caps: letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase(),
      // Only what stands just before a word says whether a sentence starts with it.
      opensSentence: startsSentence(text.slice(Math.max(0, m.index - 24), m.index)),
    };
  });
}

/**
 * Runs of words written as one name. A description stresses words with
 * capitals, so there "Edward KNOCKS" is a name and a sound.
 */
function namesIn(text: string, stressed: boolean): Word[][] {
  const words = wordsOf(text);
  const runs: Word[][] = [];
  for (let i = 0; i < words.length; i++) {
    if (!words[i].capital) continue;
    const run = [words[i]];
    let next = i + 1;
    while (next < words.length) {
      const joined = (a: Word, b: Word) => {
        const gap = text.slice(a.end, b.start);
        return /^[^\S\n]+$/.test(gap) || (/^\.[^\S\n]*$/.test(gap) && ABBREVIATED.test(a.text) && !NOT_NAMES.has(plain(a.text)));
      };
      const last = run[run.length - 1];
      const splits = (w: Word) => stressed && w.capital && w.caps !== last.caps && /\p{L}{2}/u.test(w.text) && !ABBREVIATED.test(last.text)
        && !(run.length === 1 && last.caps && last.text.length <= 3);
      if (!joined(last, words[next]) || splits(words[next])) break;
      if (words[next].capital || /^\p{N}+$/u.test(words[next].text)) { run.push(words[next++]); continue; }
      let end = next;
      while (end < words.length && end - next < 2 && JOINERS.has(plain(words[end].text)) && joined(words[end - 1], words[end])) end++;
      if (end === next || end >= words.length || !words[end].capital || !joined(words[end - 1], words[end]) || splits(words[end])) {
        if (plain(words[next].text) !== 'and' || !words[next + 1] || !AFTER_AND.has(plain(words[next + 1].text)) || !words[next + 1].capital) break;
        end = next + 1;
      }
      run.push(...words.slice(next, end + 1));
      next = end + 1;
    }
    i = next - 1;
    runs.push(run);
  }
  return runs;
}

// ── Numbers, addresses and what is in quotation marks ───────────────────────

const STREETS = 'Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Place|Pl|Way|Highway|Hwy|Terrace|Square';
const PATTERNS: ReadonlyArray<[Kind, RegExp]> = [
  ['web', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?:https?:\/\/|www\.)[^\s"”),]*[^\s"”),.!?]|\b[\w-]+\.(?:com|org|net|edu|gov|tv|io|co\.uk)\b(?:\/[^\s"”),.!?]+)?/giu],
  ['web', /(?:^|(?<gap>[\s("“]))@[A-Za-z]\w{2,}/gu],
  ['address', new RegExp(`\\b\\d{1,5}(?:[^\\S\\n]+(?:\\p{Lu}[\\p{L}'’.]*|\\d{1,3}(?:st|nd|rd|th))){1,4}?[^\\S\\n]+(?:${STREETS})(?![\\p{L}\\p{N}])`, 'gu')],
  ['phone', /(?:\+?\d{1,3}[ .-])?(?:\(\d{3}\)[ ]?|\b\d{3}[ .-])\d{3}[ .-]\d{4}\b|\b\d{3}-\d{4}\b|\+\d{1,3}(?:[ .-]\d{2,5}){2,4}\b|\bKL ?5-?\d{4}\b/gu],
  ['flight', /\b(?:\p{Lu}\p{L}+[^\S\n]+)?[Ff]light[^\S\n]+(?:number[^\S\n]+)?\d{1,4}\b/gu],
];
/** "…license plate reads 7ABC123": the letters and digits after the word. */
const PLATE = /\b(?:licen[cs]e|number|vanity)?[^\S\n]*plates?\b[^.\n]{0,24}?["“]?\b(?=[A-Z0-9 -]*\d)([A-Z0-9]{2,4}[ -]?[A-Z0-9]{2,5})\b/giu;
const QUOTED = /["“]([^"“”\n]{2,80})["”]/gu;
const LINE_MAX = 160;

/** The sentence around a position, cut to a readable length around it. */
export function lineAt(text: string, start: number, end: number): string {
  let from = 0;
  for (const m of text.slice(0, start).matchAll(/[.!?…]["”’)]*\s+|\n/gu)) {
    const after = m.index + m[0].length;
    if (startsSentence(text.slice(0, after))) from = after;
  }
  const rest = /[.!?…]["”’)]*(?=\s|$)|\n/u.exec(text.slice(end));
  const to = rest ? end + rest.index + rest[0].length : text.length;
  const tidy = (part: string) => part.replace(/\s+/g, ' ').trim();
  if (to - from <= LINE_MAX) return tidy(text.slice(from, to));
  const left = Math.max(from, start - LINE_MAX / 2);
  const right = Math.min(to, Math.max(end, left + LINE_MAX));
  // Cut at a word, not through one.
  const cut = text.slice(left, right);
  return `${left > from ? '…' : ''}${tidy(right < to ? (left > from ? cut.replace(/^\S*\s/, '') : cut).replace(/\s\S*$/, '') : left > from ? cut.replace(/^\S*\s/, '') : cut)}${right < to ? '…' : ''}`;
}

/** Words in quotation marks written as a title is, and not as speech. */
function titleLike(quoted: string): boolean {
  if (/[.!?…,;:–—-]$/u.test(quoted)) return false;
  const words = quoted.split(/\s+/);
  return words.length <= 8 && /^[\p{Lu}\p{N}]/u.test(quoted)
    && words.every((w) => /^[^\p{L}]*(?:\p{Lu}|\p{N})/u.test(w) || w.length <= 4 || !/\p{L}/u.test(w));
}

// ── Characters ──────────────────────────────────────────────────────────────

/** How a description introduces someone who may never speak: "MARGARET HOLLIS (60s)", "DEV PATEL, 40,". */
const AGE = "(?:(?:early|mid|late)[ -]+)?(?:\\d{1,3}(?:['’]?s)?(?![\\p{L}\\p{N}])|teens?|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)";
const NAME_IN_CAPS = "\\p{Lu}[\\p{Lu}\\p{M}'’.-]+(?:[^\\S\\n]+[\"“]?\\p{Lu}[\\p{Lu}\\p{M}'’.-]*[\"”]?){0,4}";
export const INTRODUCED = new RegExp(`(^|[^\\p{L}\\p{N}])(${NAME_IN_CAPS})[^\\S\\n]*(?:\\([^)\\n]{0,40}?${AGE}[^)\\n]*\\)|,[^\\S\\n]*${AGE})`, 'gu');

/** Before a name, the same character at another age: "YOUNG EDWARD". */
const AGES = new Set(['young', 'younger', 'old', 'older', 'teen', 'teenage', 'adult', 'little', 'baby', 'elderly']);

/** A cue's name without what is in brackets after it, and each name of a cue two share: "EDWARD AND WILL". */
export function characterNamesInCue(cue: string, all: ReadonlySet<string>): string[] {
  return cue.replace(/\s*\([^)]*\)?\s*$/, '').split(/\s+(?:AND|&)\s+|\s*\/\s*/).map((name) => {
    const [first, ...rest] = name.trim().split(/\s+/);
    return AGES.has(plain(first)) && all.has(rest.join(' ')) ? rest.join(' ') : name.trim();
  }).filter(Boolean);
}

const isGeneric = (name: string, words: ReadonlySet<string>, names?: ReadonlySet<string>) =>
  (plain(name).match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [])
    .every((w) => words.has(w) || (words === GENERIC_PARTS && /'s$/.test(w)) || words.has(withoutPossessive(w)) || /^\d/.test(w) || !!names?.has(withoutPossessive(w)));

/** What the script holds to check, and what was left out for having no name. */
interface Found {
  mentions: Mention[];
  unnamedParts: string[];
  unnamedPlaces: string[];
  /** Whether names were looked for in the text: not where the language does not mark them with a capital. */
  names: boolean;
}

function findClearances(input: ReportInput, scenes: ReportScene[]): Found {
  const mentions: Mention[] = [];
  const english = !input.language || /^en\b/i.test(input.language);
  const passages = passagesOf(input.doc);
  const wholeText = passages.map((p) => p.text).join('\n');
  // German gives every noun a capital, and many writing systems have none.
  const names = !/^de\b/i.test(input.language ?? '') && !mostlyWithoutCapitals(wholeText);
  // An omitted scene keeps its number and its details, but nothing in it is shot.
  const omitted = (scene: ReportScene) => input.doc.content?.[scene.nodeIndex]?.attrs?.omitted === true;
  const played = scenes.filter((scene) => !omitted(scene) || scene.dialogue.size > 0);

  // The cast: everyone the script knows, and anyone a description introduces by name and age.
  const cues = knownCharacters(input, played);
  for (const { text, spoken } of passages) {
    if (!spoken) for (const m of text.matchAll(INTRODUCED)) cues.add(cueName(m[2]));
  }
  // Every way the script writes a character, by their name.
  const writtenAs = new Map<string, string[]>();
  for (const cue of cues) for (const name of characterNamesInCue(cue, cues)) writtenAs.set(name, [...(writtenAs.get(name) ?? []), cue]);
  const cast = [...writtenAs.keys()];
  const unnamedParts = english ? cast.filter((name) => isGeneric(name, GENERIC_PARTS)) : [];
  const parts = cast.filter((name) => !unnamedParts.includes(name));
  const castWords = new Set(parts.flatMap((name) => (plain(name).match(WORD) ?? []).map(withoutPossessive))
    .filter((w) => w.length > 1 && !GENERIC_PARTS.has(w) && !PERSON_TITLES.has(w) && !JOINERS.has(w)));
  const cuesAt = cuePlaces(input.doc);
  const silent = silentAppearances(played, cues, input.tags);
  for (const name of parts) {
    const matches = characterMatcher(name);
    const intro = passages.find((p) => !p.spoken && matches(p.text));
    const line = intro ? introLine(intro.text, name) : '';
    const inScenes = played.filter((s) => writtenAs.get(name)!.some((cue) => s.dialogue.has(cue) || silent.get(cue)?.includes(s)));
    if (!inScenes.length) mentions.push({ section: 'characters', name, at: intro?.at ?? -1, line });
    // Where in each scene: their cues, and the description that names them; its heading when only its details list them.
    const places = [...writtenAs.get(name)!.flatMap((cue) => cuesAt.get(cue) ?? []), ...passages.filter((p) => !p.spoken && matches(p.text)).map((p) => p.at)].sort((a, b) => a - b);
    for (const scene of inScenes) {
      const inside = places.filter((at) => sceneAtNode(scenes, at) === scene);
      for (const at of inside.length ? inside : [scene.nodeIndex]) mentions.push({ section: 'characters', name, at, line });
    }
  }

  // Words the script also writes small are words, wherever a sentence starts with one.
  const small = new Set<string>();
  const midSentence = new Set<string>();
  for (const w of wordsOf(wholeText)) {
    if (/^\p{Ll}/u.test(w.text)) small.add(plain(w.text));
    else if (w.capital && !w.caps && !w.opensSentence) midSentence.add(plain(withoutPossessive(w.text)));
  }

  for (const passage of passages) {
    const section: Section = passage.spoken ? 'dialogue' : 'description';
    let { text } = passage;
    const add = (name: string, kind: Kind | undefined, start: number, end: number, where: Section = section) =>
      mentions.push({ section: where, name: name.replace(/\s+/g, ' ').trim(), kind, at: passage.at, line: lineAt(passage.text, start, end) });
    // What is found is blanked, so an address is not read again as a name.
    const take = (start: number, end: number) => { text = text.slice(0, start) + '\uFFFC'.repeat(end - start) + text.slice(end); };

    for (const [kind, pattern] of PATTERNS) {
      for (const m of [...text.matchAll(pattern)]) {
        const start = m.index + (m.groups?.gap?.length ?? 0);
        const end = m.index + m[0].length;
        add(text.slice(start, end), kind, start, end);
        take(start, end);
      }
    }
    for (const m of [...text.matchAll(PLATE)]) {
      // The pattern ignores case for its words; the plate itself is in capitals.
      if (m[1] !== m[1].toUpperCase()) continue;
      const end = m.index + m[0].length;
      add(m[1], 'plate', end - m[1].length, end);
      take(end - m[1].length, end);
    }
    for (const m of [...text.matchAll(QUOTED)]) {
      // Dialogue keeps its comma inside the marks: "Let It Be," she says.
      const quoted = passage.spoken || SIGN_SENTENCE.test(passage.text) ? m[1].replace(/[.,]$/, '') : m[1];
      const end = m.index + m[0].length;
      const line = lineAt(passage.text, m.index, end);
      const around = line.replace(m[0], ' ');
      const music = titleLike(quoted) && (MUSIC_SENTENCE.test(around) || (!passage.spoken && TITLE_PLAYS.test(around)));
      if (!music && !titleLike(quoted) && !(!passage.spoken && SIGN_SENTENCE.test(around))) continue;
      if (withoutPossessive(quoted).length < 2 || isGeneric(quoted, castWords)) continue;
      add(quoted, music ? 'song' : 'quoted', m.index, end, music ? 'music' : section);
      take(m.index, end);
    }
    for (const m of [...text.matchAll(TRADEMARKS)]) {
      const start = m.index + m[1].length;
      add(m[2], 'brand', start, start + m[2].length);
      take(start, start + m[2].length);
    }
    if (names) for (const run of namesIn(text, !passage.spoken)) readName(run);

    function readName(whole: Word[]) {
      const nameOf = (run: Word[]) => text.slice(run[0].start, run[run.length - 1].end);
      const lookUp = (run: Word[]) => {
        const words = run.map((w) => plain(w.text));
        const bare = [...words.slice(0, -1), withoutPossessive(words[words.length - 1])];
        const known = KNOWN.get(words.join(' ')) ?? KNOWN.get(bare.join(' '));
        return known && !(known.doubtful && (run[0].caps || (run.length === 1 && run[0].opensSentence))) ? known : undefined;
      };
      // A known name inside the run, the longest first, stands on its own: "Sarah's Honda", "Two Budweisers".
      for (let length = whole.length; length > 0; length--) {
        for (let i = 0; i + length <= whole.length; i++) {
          const inside = whole.slice(i, i + length);
          const known = lookUp(inside);
          // A name that is also a word needs the run to begin with it: "Ford pickup", not "Harrison Ford".
          if (!known || (known.doubtful && i > 0 && !/['’]s$/.test(whole[i - 1].text) && !SENTENCE_STARTERS.has(plain(whole[i - 1].text)))) continue;
          const last = plain(withoutPossessive(whole[whole.length - 1].text));
          if (known.doubtful && length < whole.length && (BUSINESS_WORDS.has(last) || PLACE_WORDS.has(last))) continue;
          add(known.name, known.kind, inside[0].start, inside[length - 1].end);
          if (i > 0) readName(whole.slice(0, i));
          if (i + length < whole.length) readName(whole.slice(i + length));
          return;
        }
      }

      let run = whole;
      const isCastWord = (w: Word) => castWords.has(plain(withoutPossessive(w.text)));
      const ending = () => plain(withoutPossessive(run[run.length - 1].text));
      const named = () => run.length > 1 && (BUSINESS_WORDS.has(ending()) || PLACE_WORDS.has(ending()));
      // The capital of a sentence's first word is the sentence's, unless the word is only ever a name.
      const first = plain(run[0].text);
      if (run[0].opensSentence && !run[0].caps && !isCastWord(run[0]) && !midSentence.has(withoutPossessive(first))
        && ((english && (SENTENCE_STARTERS.has(first) || /.{3}ing$/.test(first))) || run.length === 1 || (small.has(first) && !named()))) run = run.slice(1);
      // "American Airlines" keeps the word that "American" alone is not checked for.
      const drop = (w: Word) => (!named() && NOT_NAMES.has(plain(withoutPossessive(w.text)).replace(/\./g, ''))) || JOINERS.has(plain(w.text)) || (english && SENTENCE_STARTERS.has(plain(w.text)));
      while (run.length && drop(run[0])) run = run.slice(1);
      while (run.length && drop(run[run.length - 1])) run = run.slice(0, -1);
      if (!run.length) return;

      const caps = run.every((w) => w.caps || !/\p{L}/u.test(w.text));
      // A line of capitals is stress, unless it ends as a business does: "JOE'S DINER".
      if (caps && !(run.length > 1 && BUSINESS_WORDS.has(ending()) && !isGeneric(nameOf(run), new Set([...GENERIC_PLACES, ...GENERIC_PARTS])))) return;

      // "The Cashier", "the Old Woman", "the River": a part or a thing the script itself calls so.
      if (english && isGeneric(nameOf(run), GENERIC_PARTS)) return;
      if (run.length === 1 && (small.has(ending()) || (english && (GENERIC_PLACES.has(ending()) || /.{7}ly$/.test(ending()))))) return;

      if (english && run.length > 1 && AGES.has(plain(run[0].text)) && isCastWord(run[1])) { readName(run.slice(1)); return; }

      const titled = run.length > 1 && PERSON_TITLES.has(plain(run[0].text));
      if (run.length === 1 && (PERSON_TITLES.has(ending()) || run[0].text.length < 2)) return;
      if ((titled ? run.slice(1) : run).every((w) => isCastWord(w) || PERSON_TITLES.has(plain(w.text)) || /^\p{N}+$/u.test(w.text))) return;
      // "Sarah's Honda" is Sarah and a Honda; "Sarah's Diner" is a diner.
      const owner = run.findIndex((w) => /['’]s$/.test(w.text));
      if (owner >= 0 && owner < run.length - 1 && isCastWord(run[owner]) && !named()) { readName(run.slice(owner + 1)); return; }

      const start = run[0].start;
      const end = run[run.length - 1].end;
      const name = /['’]s$|s['’]$/.test(nameOf(run)) ? withoutPossessive(nameOf(run)) : nameOf(run);
      const after = /(?:^|[^\p{L}])in[^\S\n]+$/iu.test(text.slice(0, start));
      const kind: Kind | undefined = titled ? 'person'
        : run.length > 1 && BUSINESS_WORDS.has(ending()) ? 'business'
          // "Jenny Hill" is Jenny.
          : run.length > 1 && PLACE_WORDS.has(ending()) && !(isCastWord(run[0]) && !/['’]s$/.test(run[0].text)) ? 'place'
            : english && after ? 'place' : undefined;
      // A character by more of their name than their cue has: the full name is what is checked.
      if (!kind && run.length > 1 && run.length < 4 && run.some(isCastWord)) {
        add(name.toUpperCase(), undefined, start, end, 'characters');
        return;
      }
      const music = !passage.spoken && !kind && english && MUSIC_SENTENCE.test(lineAt(text, start, end));
      add(name, kind, start, end, music ? 'music' : section);
    }
  }

  // The sets, each part of a heading that names one.
  const placeKey = (part: string) => keyOf(part).replace(/^the /, '');
  const unnamedPlaces = new Set<string>();
  const known = new Set([...castWords, ...GENERIC_PARTS]);
  const alsoSmall = new Set([...known, ...small]);
  // A word the script also writes small names nothing, except in what may be the name of a business: "BLUE MOON BAR".
  const ordinary = (part: string) => (BUSINESS_WORDS.has(keyOf(part).split(' ').pop()!) ? known : alsoSmall);
  for (const scene of scenes) {
    if (omitted(scene)) continue;
    const set = scene.location || scene.heading;
    const named = english ? set.split(/\s+[-–—/]+\s+/).filter((part) => KNOWN.has(placeKey(part)) || !isGeneric(part, GENERIC_PLACES, ordinary(part))) : [set];
    if (!named.length) unnamedPlaces.add(set.split(/\s+[-–—/]+\s+/)[0]);
    for (const part of named) {
      const key = placeKey(part);
      const words = key.split(' ');
      const last = words[words.length - 1];
      const kind = KNOWN.get(key)?.kind ?? (words.length < 2 ? undefined : BUSINESS_WORDS.has(last) ? 'business' : PLACE_WORDS.has(last) ? 'place' : undefined);
      mentions.push({ section: 'locations', name: part, kind, at: scene.nodeIndex, line: scene.heading });
    }
  }

  mentions.push(...musicOf(input, passages));
  return { mentions, unnamedParts, unnamedPlaces: [...unnamedPlaces], names };
}

/** The sentence that first names someone, which is where a script says who they are. */
function introLine(text: string, name: string): string {
  const at = plain(text).indexOf(plain(name));
  return at < 0 ? '' : lineAt(text, at, at + name.length);
}

/** Songs, lyrics and what the writer tagged as Music. */
function musicOf(input: ReportInput, passages: Passage[]): Mention[] {
  const out: Mention[] = [];
  (input.doc.content ?? []).forEach((node, at) => {
    const name = isSongTitle(node) ? jsonBlockText(node).replace(/\s+/g, ' ').trim() : '';
    if (name) out.push({ section: 'music', name, kind: 'song', at, line: '' });
  });
  // Lyrics of a musical's own songs go with the song.
  if (!out.length) {
    let last = -2;
    for (const { text, lyrics, at } of passages) {
      if (!lyrics) continue;
      if (at > last + 1) out.push({ section: 'music', name: text.split('\n')[0].trim(), kind: 'lyrics', at, line: lineAt(text, 0, 0) });
      last = at;
    }
  }
  for (const tag of input.tags) {
    const name = (tag.name || tag.text || '').trim();
    if (tag.categoryId !== 'music' || !name) continue;
    let found = false;
    (input.doc.content ?? []).forEach((node, at) => {
      if (!hasTag(node, tag.id)) return;
      found = true;
      out.push({ section: 'music', name, kind: 'cue', at, line: jsonBlockText(node).replace(/\s+/g, ' ').trim().slice(0, LINE_MAX) });
    });
    if (!found) out.push({ section: 'music', name, kind: 'cue', at: -1, line: '' });
  }
  return out;
}

function hasTag(node: JSONContent, id: string): boolean {
  return !!node.marks?.some((m) => m.type === 'productionTag' && m.attrs?.tagId === id) || !!node.content?.some((child) => hasTag(child, id));
}

// ── The table ───────────────────────────────────────────────────────────────

function itemsOf(input: ReportInput): { items: Item[]; found: Found } {
  const scenes = collectReportScenes(input.doc, input.timing);
  const found = findClearances(input, scenes);
  const tagNotes = new Map<string, string>();
  for (const tag of input.tags) {
    const notes = plainText(tag.notes ?? '');
    if (notes) tagNotes.set(plain((tag.name || tag.text || '').trim()), notes);
  }
  const profiles = new Map(input.characterProfiles.map((p) => [cueName(p.name), plainText(p.description)]));
  const items = new Map<string, Item>();
  for (const m of found.mentions) {
    const key = `${m.section}\u0000${plain(m.name).replace(/^(?:the|an?) /, '')}`;
    let item = items.get(key);
    if (!item) {
      const described = m.section === 'characters' ? profiles.get(m.name) : '';
      items.set(key, item = {
        section: m.section, name: m.name, kind: m.kind, scenes: new Set(), pages: new Set(), line: m.line, first: m.at,
        notes: [described, tagNotes.get(plain(m.name))].filter(Boolean).join('; '),
      });
    }
    item.kind ??= m.kind;
    item.line ||= m.line;
    if (m.at < 0) continue;
    item.first = item.first < 0 ? m.at : Math.min(item.first, m.at);
    const scene = sceneAtNode(scenes, m.at);
    if (scene) item.scenes.add(scene.number);
    const page = input.pages?.[m.at];
    if (page) item.pages.add(page);
  }
  const sorted = [...items.values()].sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.name.localeCompare(b.name));
  return { items: sorted, found };
}

/** The songs and cues the script names, in its order, each with the scenes it is in and their place among the script's. */
export function musicInScript(input: ReportInput): Array<{ name: string; scenes: Array<{ number: string; index: number }> }> {
  const { items } = itemsOf(input);
  const order = collectReportScenes(input.doc, input.timing).map((scene) => scene.number);
  return items.filter((item) => item.section === 'music').sort((a, b) => a.first - b.first)
    .map(({ name, scenes }) => ({ name, scenes: [...scenes].map((number) => ({ number, index: order.indexOf(number) })).sort((a, b) => a.index - b.index) }));
}

/** The sections with something in them. */
export function clearanceParts(input: ReportInput): ReportPart[] {
  const { items } = itemsOf(input);
  return SECTIONS.filter((id) => items.some((item) => item.section === id)).map((id) => ({ id, label: sectionLabel(id) }));
}

export function clearanceReport(input: ReportInput): ReportTable {
  const { items, found } = itemsOf(input);
  const listed = items.filter((item) => !input.part || item.section === input.part);
  const one = SECTIONS.find((id) => id === input.part);
  const paged = !!input.pages;
  const show = (section: Section) => !one || one === section;
  return {
    title: [t('messages:reports.clearance.label'), one && sectionLabel(one)].filter(Boolean).join(' · '),
    summary: [
      ...SECTIONS.flatMap((id) => {
        const n = listed.filter((item) => item.section === id).length;
        return n ? [`${sectionLabel(id)}: ${n}`] : [];
      }),
      t('messages:reports.clearance.toCheck'),
    ].join(' · '),
    columns: [
      ...(one ? [] : [t('messages:reports.clearance.columns.section')]),
      t('messages:reports.breakdown.columns.item'), t('messages:reports.clearance.columns.kind'), t('messages:reports.breakdown.columns.sceneNumbers'),
      ...(paged ? [t('messages:reports.schedule.columns.pages')] : []),
      t('messages:reports.clearance.columns.line'), t('messages:reports.breakdown.columns.notes'),
    ],
    rows: listed.map((item) => [
      ...(one ? [] : [sectionLabel(item.section)]),
      item.name, item.kind ? t(`messages:reports.clearance.kinds.${item.kind}`) : '', [...item.scenes].join(', '),
      ...(paged ? [[...item.pages].join(', ')] : []),
      item.line, item.notes,
    ]),
    notes: [
      t('messages:reports.clearance.about'),
      ...(show('characters') && found.unnamedParts.length ? [t('messages:reports.clearance.unnamedParts', { names: formatList(found.unnamedParts) })] : []),
      ...(show('locations') && found.unnamedPlaces.length ? [t('messages:reports.clearance.unnamedPlaces', { names: formatList(found.unnamedPlaces) })] : []),
      ...(!found.names && (show('dialogue') || show('description')) ? [t('messages:reports.clearance.noNames')] : []),
    ],
  };
}
