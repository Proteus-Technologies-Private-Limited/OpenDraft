/**
 * The names a script uses, and putting them back into a transcript that heard
 * them wrong ("Shavon" → "Siobhan"). Every recogniser guesses at names it has
 * never seen, so this runs on the final transcript of all of them.
 *
 * It only touches words that can be a misheard name: ones no dictionary knows,
 * and ones written with a capital in the middle of a sentence. Ordinary words
 * are left alone, so WILL never takes the verb "will".
 */
import type { JSONContent } from '@tiptap/react';
import { cueName } from '../../../utils/scriptStatistics';
import { jsonBlockText } from '../../../utils/nodeText';
import { parseLocationFromHeading } from '../../../utils/locationData';

export interface ScriptName {
  /** As the script writes it in prose: "Siobhan", "Blackwater Quay". */
  name: string;
  /** How it sounds, from the character's or location's profile ("shiv-AWN"). */
  say?: string;
}

export interface NameSource {
  doc: JSONContent;
  characters?: readonly { name: string; pronunciation?: string }[];
  locations?: readonly { name: string; aliases?: string[]; pronunciation?: string }[];
}

export interface NameChange { heard: string; name: string }

/** True for a word the dictionary knows, exactly as cased. */
export type IsWord = (word: string) => boolean;

const PROSE = new Set(['action', 'dialogue', 'general', 'parenthetical', 'shot']);
const POSSESSIVE = /['’]s$/i;
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu;

/** Every character and place the script names, most used first, characters before places. */
export function collectNames(source: NameSource, isWord: IsWord): ScriptName[] {
  const cues = new Map<string, number>();
  const places = new Map<string, number>();
  const prose: string[] = [];
  const count = (map: Map<string, number>, name: string, by = 1) => {
    if (/\p{L}{2}/u.test(name)) map.set(name, (map.get(name) ?? 0) + by);
  };
  const say = new Map<string, string>();
  const visit = (node: JSONContent) => {
    if (node.type === 'character') {
      cueName(jsonBlockText(node)).split(/\s*[/&,]\s*|\s+AND\s+/).forEach((name) => count(cues, name.replace(/\s*#?\d+$/, '')));
    } else if (node.type === 'sceneHeading') {
      placeParts(parseLocationFromHeading(jsonBlockText(node))).forEach((name) => count(places, name));
    } else if (node.type && PROSE.has(node.type)) prose.push(jsonBlockText(node));
    else (node.content ?? []).forEach(visit);
  };
  visit(source.doc);
  for (const profile of source.characters ?? []) {
    const name = cueName(profile.name);
    count(cues, name, 0);
    if (profile.pronunciation?.trim()) say.set(name, profile.pronunciation.trim());
  }
  for (const place of source.locations ?? []) {
    for (const name of [place.name, ...(place.aliases ?? [])].map((n) => n.trim().toUpperCase())) {
      placeParts(name).forEach((part) => count(places, part, 0));
      if (place.pronunciation?.trim()) say.set(name, place.pronunciation.trim());
    }
  }
  const text = prose.join('\n');
  const ranked = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const plain = (name: string) => words(name).every((word) => isWord(word.toLowerCase()));
  // A place made only of ordinary words (KITCHEN, LIVING ROOM) needs no help.
  const names = [...ranked(cues), ...ranked(places).filter((name) => !cues.has(name) && (say.has(name) || !plain(name)))];
  return names.map((name) => ({ name: asWritten(name, text), ...(say.has(name) ? { say: say.get(name) } : {}) }));
}

/** "BLACKWATER QUAY - BACK ROOM" names two places. */
function placeParts(name: string): string[] {
  return name.split(/\s+[-–—]\s+|\s*[/,]\s*/).filter(Boolean);
}

/** The spelling used in the prose ("McCoy"), else each word with a capital. */
function asWritten(name: string, prose: string): string {
  const pattern = words(name).map((word) => word.replace(/['’]/g, "['’]")).join('[^\\p{L}\\p{N}\\n]+');
  for (const match of prose.matchAll(new RegExp(`(?:^|[^\\p{L}\\p{N}])(${pattern})(?![\\p{L}\\p{N}])`, 'giu'))) {
    const found = match[1];
    if (found !== found.toUpperCase() && words(found).every((word) => /^[\p{Lu}\p{Lo}\p{N}]/u.test(word))) return found;
  }
  return name.toLowerCase()
    .replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/(^|\P{L})(\p{L}['’])(\p{L})(?=\p{L})/gu, (_, before: string, start: string, letter: string) => before + start + letter.toUpperCase());
}

function words(text: string): string[] {
  return text.match(WORD) ?? [];
}

/** Letters only, without case or accents. */
function fold(text: string): string {
  return text.normalize('NFD').toLowerCase().replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Roughly how folded text sounds: its consonants, and the vowel it ends on. Empty outside the Latin alphabet. */
function soundOf(folded: string): string {
  if (!/^[a-z]+$/.test(folded)) return '';
  const body = folded
    .replace(/^(?:kn|gn|pn)/, 'n').replace(/^wr/, 'r').replace(/^x/, 's').replace(/^gh/, 'g')
    .replace(/ph/g, 'f').replace(/gh/g, '').replace(/chr/g, 'kr').replace(/sch|sh|tch|ch/g, 'X').replace(/th/g, 't')
    .replace(/dg/g, 'j').replace(/c(?=[eiy])/g, 's').replace(/ck|c|qu|q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/g(?=[eiy])/g, 'j');
  const ending = body.length < 3 ? '' : /ah?$/.test(body) ? 'A' : /(?:[iy]|ie|ee|ey)$/.test(body) ? 'I' : /ow?$/.test(body) ? 'O' : '';
  const consonants = (/^[aeiouy]/.test(body) ? 'V' : '')
    + body.replace(/(?!^)h/g, '').replace(/w(?![aeiouy])/g, '').replace(/[aeiouy]+/g, '');
  return consonants.replace(/(.)\1+/g, '$1') + ending;
}

/** 1 for the same letters, 0 for nothing in common. */
function likeness(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  if (!longest) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return 1 - row[b.length] / longest;
}

interface Entry { name: string; parts: string[]; folded: string; sound: string; say: string; saySound: string }
interface Token { from: number; to: number; text: string; folded: string; ordinary: boolean; known: boolean; capital: boolean; named: boolean }

function entryFor({ name, say }: ScriptName): Entry {
  const parts = words(name).map((word) => fold(word.replace(POSSESSIVE, '')));
  const folded = parts.join('');
  const spoken = fold(say ?? '');
  return { name, parts, folded, sound: soundOf(folded), say: spoken, saySound: soundOf(spoken) };
}

function entriesFor(names: readonly ScriptName[], isWord: IsWord): Entry[] {
  const entries = new Map<string, Entry>();
  for (const item of names) {
    const entry = entryFor(item);
    if (entry.folded.length > 1 && !entries.has(entry.folded)) entries.set(entry.folded, entry);
  }
  // "Detective Byrne" is also just "Byrne".
  for (const item of names) {
    const parts = words(item.name);
    if (parts.length < 2) continue;
    for (const part of parts.map((word) => word.replace(POSSESSIVE, ''))) {
      const entry = entryFor({ name: part });
      if (entry.folded.length > 2 && !isWord(part.toLowerCase()) && !entries.has(entry.folded)) entries.set(entry.folded, entry);
    }
  }
  return [...entries.values()];
}

function tokensOf(text: string, isWord: IsWord): Token[] {
  return [...text.matchAll(WORD)].map((match) => {
    const whole = match[0].replace(POSSESSIVE, '');
    const before = text.slice(0, match.index).trimEnd();
    const startsSentence = !before || /[.!?…:"“”]$/.test(before);
    return {
      from: match.index, to: match.index + whole.length, text: whole, folded: fold(whole),
      ordinary: isWord(whole.toLowerCase()),
      known: isWord(whole) || isWord(whole.toLowerCase()),
      capital: /^\p{Lu}/u.test(whole) && !startsSentence,
      named: false,
    };
  });
}

/** How well some heard words fit a name, or 0 when they should be left alone. */
function fit(heard: readonly Token[], entry: Entry): number {
  // At least one word must be a possible misheard name.
  if (!heard.some((token) => token.capital || !token.ordinary)) return 0;
  // "Dan at the bar" is not DANA: an ordinary word is never swallowed into a name with fewer or more words.
  if (heard.length !== entry.parts.length && heard.some((token) => token.ordinary && !token.capital)) return 0;
  const joined = heard.map((token) => token.folded).join('');
  const sound = soundOf(joined);
  const alike = likeness(joined, entry.folded);
  const same = !!sound && sound === entry.sound;
  const spoken = entry.say ? likeness(joined, entry.say) : 0;
  const sameSpoken = !!sound && sound === entry.saySound;
  const best = Math.max(alike, spoken);
  if (heard.length === 1 && entry.parts.length === 1) {
    // A real word or a real name: only one that sounds the same, like Mark and Marc.
    if (heard[0].known) return (same && alike >= 0.7) || (sameSpoken && spoken >= 0.7) ? best : 0;
    const close = sound.length < 3 ? 0.7 : 0.5;
    return (same && alike >= close) || (sameSpoken && spoken >= close) || (joined.length > 4 && best >= 0.8) ? best : 0;
  }
  if (spoken >= 0.8) return best;
  if (heard.length === entry.parts.length) {
    // Word by word, so "Blackwater Bay" is not taken for "Blackwater Quay".
    return heard.every((token, i) => {
      const part = entry.parts[i];
      if (token.folded === part) return true;
      const near = likeness(token.folded, part);
      const heardSound = soundOf(token.folded);
      return (near >= 0.67 && (token.capital || !token.ordinary)) || (near >= 0.5 && !!heardSound && heardSound === soundOf(part));
    }) ? best : 0;
  }
  return alike >= 0.8 || (same && alike >= 0.7) ? best : 0;
}

/** The transcript with misheard names spelled as the script spells them, and what was changed. */
export function correctNames(text: string, names: readonly ScriptName[], isWord: IsWord): { text: string; changes: NameChange[] } {
  const entries = entriesFor(names, isWord);
  const tokens = tokensOf(text, isWord);
  const found: { at: number; count: number; entry: Entry; score: number }[] = [];
  const together = (at: number, count: number) => tokens.slice(at + 1, at + count)
    .every((token, i) => /^(?:['’]s)?[\s-]+$/i.test(text.slice(tokens[at + i].to, token.from)));

  // Names already heard right come first, so SARAH in the script is never turned into its SARA.
  for (const entry of entries) {
    const count = entry.parts.length;
    for (let at = 0; at + count <= tokens.length; at++) {
      const heard = tokens.slice(at, at + count);
      if (!heard.every((token, i) => token.folded === entry.parts[i]) || !together(at, count)) continue;
      if (heard.some((token) => token.capital || !token.ordinary)) found.push({ at, count, entry, score: 1 + count });
      heard.forEach((token) => { token.named = true; });
    }
  }
  for (const entry of entries) {
    for (let count = Math.max(1, entry.parts.length - 1); count <= entry.parts.length + 1; count++) {
      for (let at = 0; at + count <= tokens.length; at++) {
        const heard = tokens.slice(at, at + count);
        if (heard.some((token) => token.named && (entry.parts.length === 1 || !entry.parts.includes(token.folded)))) continue;
        if (!together(at, count)) continue;
        const score = fit(heard, entry);
        // A longer name beats the single word of it that was heard right.
        if (score) found.push({ at, count, entry, score: score + (entry.parts.length > 1 ? entry.parts.length : 0) });
      }
    }
  }

  const taken = new Set<number>();
  const chosen = found.sort((a, b) => b.score - a.score || b.count - a.count).filter(({ at, count }) => {
    const span = Array.from({ length: count }, (_, i) => at + i);
    if (span.some((i) => taken.has(i))) return false;
    span.forEach((i) => taken.add(i));
    return true;
  }).sort((a, b) => a.at - b.at);

  let out = '';
  let last = 0;
  const changes: NameChange[] = [];
  for (const { at, count, entry } of chosen) {
    const { from } = tokens[at];
    const { to } = tokens[at + count - 1];
    const heard = text.slice(from, to);
    const caps = heard.length > 1 && heard === heard.toUpperCase() && heard !== heard.toLowerCase();
    // The transcript keeps its own 's.
    const written = POSSESSIVE.test(text.slice(from, to + 2)) ? entry.name.replace(POSSESSIVE, '') : entry.name;
    const name = caps ? written.toUpperCase() : written;
    if (heard !== name) changes.push({ heard, name });
    out += text.slice(last, from) + name;
    last = to;
  }
  return { text: out + text.slice(last), changes };
}
