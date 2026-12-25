/**
 * Script Health's similar names check: characters a reader could mix up
 * because their names sound alike, are spelled almost the same, or start alike.
 *
 * Only characters with a cue are compared, by the part of the name that tells
 * them apart: a title (DR., DETECTIVE) and any word both names share are left
 * out, so DETECTIVE BYRNE and DETECTIVE HOLT are not alike, and neither are
 * SARAH and YOUNG SARAH or COP 1 and COP 2.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import { characterKey } from './nodeText';
import { fold, lettersApart, likeness, soundOf } from './nameLikeness';
import { takeCharacters } from './textSegmentation';

export type SimilarNamesCheck = 'namesSoundAlike' | 'namesLookAlike' | 'namesStartAlike';

export interface SimilarNamesInput {
  characters: readonly { name: string; pronunciation?: string }[];
}

export interface SimilarNames {
  check: SimilarNamesCheck;
  /** In the order they first speak. */
  names: string[];
  /** The first cue of the second name: where the two can first be mixed up. */
  position: number;
}

interface Character {
  name: string;
  position: number;
  /** Every word of the name, folded. */
  words: string[];
  /** How the name is said, from the character's profile; '' when not given. */
  say: string;
}

/** Titles, ranks and group cues: these are not what a reader tells a character by. */
const NOT_A_NAME = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'doctor', 'prof', 'professor', 'sir', 'the',
  'officer', 'detective', 'deputy', 'inspector', 'agent', 'captain', 'sergeant', 'sgt', 'lieutenant', 'lt', 'colonel', 'major', 'general',
  'all', 'both', 'everyone']);
const JOINED_CUE = /\s*[/&,+]\s*|\s+AND\s+/;
const START_LENGTH = 2;

/** `fold` splits Korean syllables into letters; put them back, and drop the Arabic article. Vowel signs stay. */
const letters = (word: string) => fold(word, true).normalize('NFC').replace(/^ال(?=..)/u, '');

function speakingCharacters(doc: PmNode, input: SimilarNamesInput): Character[] {
  const say = new Map(input.characters.map((profile) => [characterKey(profile.name), fold(profile.pronunciation ?? '')]));
  const found = new Map<string, Character>();
  doc.descendants((node, pos) => {
    if (node.type.name === 'titlePage') return false;
    if (node.type.name === 'character') {
      for (const part of characterKey(node.textContent).split(JOINED_CUE)) {
        const name = part.replace(/\s*#?\d+$/, '');
        if (name && !found.has(name)) {
          const words = name.split(/[\s-]+/).map(letters).filter((word) => word && !NOT_A_NAME.has(word));
          found.set(name, { name, position: pos + 1, words, say: say.get(name) ?? '' });
        }
      }
    }
    return !node.isTextblock;
  });
  return [...found.values()];
}

/** The first word of each name that the other does not have, or null when one name is the other plus a word. */
function tellingWords(a: Character, b: Character): [string, string] | null {
  const own = a.words.find((word) => !b.words.includes(word));
  const other = b.words.find((word) => !a.words.includes(word));
  return own && other && own.length > 1 && other.length > 1 ? [own, other] : null;
}

function soundAlike(a: string, b: string): boolean {
  const sound = soundOf(a);
  // Short names share their consonants easily (JOHN and JEAN, KATE and KIT), so they need more letters in common.
  const enough = Math.max(a.length, b.length) <= 4 ? 0.6 : 0.5;
  return !!sound && sound === soundOf(b) && likeness(a, b) >= enough;
}

function lookAlike(a: string, b: string): boolean {
  return (Math.min(a.length, b.length) >= 3 && lettersApart(a, b) === 1) || likeness(a, b) >= 0.75;
}

export function similarNames(doc: PmNode, input: SimilarNamesInput): SimilarNames[] {
  const characters = speakingCharacters(doc, input);
  const findings: SimilarNames[] = [];
  const starts = new Map<string, Set<Character>>();
  const reported = new Set<string>();
  const pairKey = (a: Character, b: Character) => JSON.stringify([a.name, b.name]);

  characters.forEach((a, index) => {
    for (const b of characters.slice(index + 1)) {
      const add = (check: SimilarNamesCheck) => {
        findings.push({ check, names: [a.name, b.name], position: b.position });
        reported.add(pairKey(a, b));
      };
      // ZOË and ZOE: one name written two ways.
      if (a.words.length && a.words.join('') === b.words.join('') && fold(a.name) === fold(b.name)) {
        add('namesLookAlike');
        continue;
      }
      const telling = tellingWords(a, b);
      if (!telling) continue;
      const [own, other] = telling;
      // A name with its own pronunciation is compared by that, not by its spelling.
      if (soundAlike(a.say || own, b.say || other)) add('namesSoundAlike');
      else if (lookAlike(own, other)) add('namesLookAlike');
      const start = takeCharacters(own, START_LENGTH);
      if (start === takeCharacters(other, START_LENGTH)) {
        const group = starts.get(start) ?? new Set();
        starts.set(start, group.add(a).add(b));
      }
    }
  });

  // One finding for each beginning, however many names share it, and none when its pairs are already listed.
  for (const group of starts.values()) {
    const members = [...group].sort((a, b) => a.position - b.position);
    const listed = members.every((a, index) => members.slice(index + 1).every((b) => reported.has(pairKey(a, b))));
    if (!listed) findings.push({ check: 'namesStartAlike', names: members.map(({ name }) => name), position: members[1].position });
  }
  return findings;
}
