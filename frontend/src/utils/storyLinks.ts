/**
 * Story links: the characters, locations and Story Bible entries named in the
 * script's text (View → Highlights → Story Links).
 *
 * This finds the names; editor/extensions/StoryLinks underlines them and
 * components/StoryLinks shows what each one is. Nothing is written into the
 * document: a name is a link because the story knows it, so a new profile or
 * a renamed entry is picked up everywhere at once.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { CharacterProfile } from '../stores/editorStore';
import type { LocationEntry } from '../services/api';
import { locationNamed, normalizeLocationName } from './locationData';
import { characterKey, shownSceneNumber, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import type { BibleEntry } from './storyBible';

/** One thing a name stands for. A name can stand for several: a place with a profile and a Story Bible entry. */
export type StoryRef =
  | { kind: 'character'; name: string; profile: CharacterProfile | null }
  | { kind: 'location'; name: string; record: LocationEntry | null }
  | { kind: 'bible'; entry: BibleEntry };

export interface StoryElement {
  /** The name as the index looks it up; the same for every way of writing it. */
  key: string;
  name: string;
  refs: StoryRef[];
}

export interface StoryNameMatch {
  /** Offsets into the text searched. */
  from: number;
  to: number;
  element: StoryElement;
}

interface NameEntry {
  words: string[];
  gaps: string[];
  /** Matched only where it is written with a capital. */
  capital: boolean;
  element: StoryElement;
}

/** The names to look for, by their first word, longest name first. */
export type StoryNameIndex = ReadonlyMap<string, readonly NameEntry[]>;

export const NO_STORY_NAMES: StoryNameIndex = new Map();

// Marks belong to their word, so an Indic vowel sign or a combining accent never ends one early.
const WORD_RE = /[\p{L}\p{M}\p{N}]+/gu;

// Upper case rather than lower: names are stored upper-cased, and both the
// dotted and the dotless Turkish i come back from it the way they went in.
const fold = (s: string) => s.toUpperCase();
const foldGap = (s: string) => s.replace(/[‘’]/g, "'").replace(/\s+/g, ' ');

interface Words { words: string[]; starts: number[]; ends: number[]; }

function wordsOf(text: string): Words {
  const out: Words = { words: [], starts: [], ends: [] };
  WORD_RE.lastIndex = 0;
  for (let m = WORD_RE.exec(text); m; m = WORD_RE.exec(text)) {
    out.words.push(m[0]);
    out.starts.push(m.index);
    out.ends.push(m.index + m[0].length);
  }
  return out;
}

const gapsOf = (text: string, w: Words) => w.words.slice(1).map((_, i) => foldGap(text.slice(w.ends[i], w.starts[i + 1])));

const startsLowerCase = (word: string) => {
  const first = String.fromCodePoint(word.codePointAt(0)!);
  return first !== first.toUpperCase();
};

export interface StoryNames {
  profiles: readonly CharacterProfile[];
  /** Characters who speak in the script, whether or not they have a profile. */
  speaking: readonly string[];
  locations: readonly LocationEntry[];
  /** Locations named in the script's scene headings, whether or not they have a profile. */
  headingLocations: readonly string[];
  bible: readonly BibleEntry[];
}

/**
 * Every name to link.
 *
 * A character or place called by one word is linked only where that word has
 * a capital, so WILL is found in "Will waits" but not in "he will wait", and
 * HOUSE is not found in every house. Longer names, and Story Bible entries —
 * which are often plain things, "the silver key" — are found in any case.
 */
export function buildStoryNames(source: StoryNames): StoryNameIndex {
  const elements = new Map<string, StoryElement>();
  const index = new Map<string, NameEntry[]>();
  const add = (written: string, ref: StoryRef, name: string) => {
    const text = singleLine(written);
    const w = wordsOf(text);
    // One letter is not a name to look for: "A" and "I" are words.
    if (!w.words.length || w.words.join('').length < 2 || !/\p{L}/u.test(text)) return;
    const words = w.words.map(fold);
    const gaps = gapsOf(text, w);
    const key = words.map((word, i) => (i ? gaps[i - 1] : '') + word).join('');
    let element = elements.get(key);
    if (!element) {
      element = { key, name, refs: [] };
      elements.set(key, element);
    }
    element.refs.push(ref);
    const capital = ref.kind !== 'bible' && words.length === 1;
    const list = index.get(words[0]) ?? [];
    const known = list.find((e) => e.element === element);
    if (known) known.capital = known.capital && capital;
    else list.push({ words, gaps, capital, element });
    index.set(words[0], list);
  };

  const characters = new Map<string, CharacterProfile | null>();
  for (const profile of source.profiles) {
    const name = characterKey(profile.name);
    if (name && !characters.has(name)) characters.set(name, profile);
  }
  for (const raw of source.speaking) {
    const name = characterKey(raw);
    if (name && !characters.has(name)) characters.set(name, null);
  }
  for (const [name, profile] of characters) add(name, { kind: 'character', name, profile }, name);

  const places = new Set<string>();
  const addPlace = (written: string, record: LocationEntry | null) => {
    const name = normalizeLocationName(written);
    if (!name || places.has(name)) return;
    places.add(name);
    add(name, { kind: 'location', name: record?.name ?? name, record }, record?.name ?? name);
  };
  for (const record of source.locations) addPlace(record.name, record);
  for (const record of source.locations) for (const alias of record.aliases) addPlace(alias, record);
  for (const name of source.headingLocations) addPlace(name, locationNamed(source.locations, name));

  for (const entry of source.bible) add(entry.name, { kind: 'bible', entry }, entry.name);

  for (const list of index.values()) list.sort((a, b) => b.words.length - a.words.length);
  return index;
}

/** The names in `text`, left to right; where two overlap, the longer one from the left. */
export function findStoryNames(text: string, index: StoryNameIndex): StoryNameMatch[] {
  if (!index.size || !text) return [];
  const out: StoryNameMatch[] = [];
  const w = wordsOf(text);
  for (let i = 0; i < w.words.length; i++) {
    const candidates = index.get(fold(w.words[i]));
    if (!candidates) continue;
    const hit = candidates.find((c) => {
      if (i + c.words.length > w.words.length) return false;
      if (c.capital && startsLowerCase(w.words[i])) return false;
      for (let k = 1; k < c.words.length; k++) {
        if (fold(w.words[i + k]) !== c.words[k]) return false;
        if (foldGap(text.slice(w.ends[i + k - 1], w.starts[i + k])) !== c.gaps[k - 1]) return false;
      }
      return true;
    });
    if (!hit) continue;
    const last = i + hit.words.length - 1;
    out.push({ from: w.starts[i], to: w.ends[last], element: hit.element });
    i = last;
  }
  return out;
}

/** A block's text with one character for everything in it that is not text, so offsets are positions. */
export function blockTextForNames(block: PMNode): string {
  return block.textBetween(0, block.content.size, '\n', '\n');
}

/** The name at a document position, with where it starts and ends in the document. */
export function storyNameAt(doc: PMNode, pos: number, index: StoryNameIndex): StoryNameMatch | null {
  if (!index.size || pos < 0 || pos > doc.content.size) return null;
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;
  const start = $pos.start();
  const hit = findStoryNames(blockTextForNames($pos.parent), index)
    .find((m) => start + m.from <= pos && pos <= start + m.to);
  return hit ? { from: start + hit.from, to: start + hit.to, element: hit.element } : null;
}

export interface StoryNameScene {
  /** The scene's place among the scene headings, from 0. */
  index: number;
  number: string;
  heading: string;
  /** Document position of the first time the scene names it. */
  pos: number;
}

/** The scenes whose heading or lines name the element: every way of writing it the index has. */
export function scenesNamingElement(doc: PMNode, element: StoryElement, index: StoryNameIndex): StoryNameScene[] {
  const wanted = keysOf(element, index);
  const out: StoryNameScene[] = [];
  let scene: StoryNameScene | null = null;
  let count = 0;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return !isNonPrintingType(node.type.name);
    if (node.type.name === 'sceneHeading') {
      scene = { index: count, number: shownSceneNumber(node.attrs, count), heading: singleLine(node.textContent), pos: -1 };
      count++;
    }
    if (!scene || scene.pos >= 0 || isNonPrintingType(node.type.name)) return false;
    const hit = findStoryNames(blockTextForNames(node), index).find((m) => wanted.has(m.element.key));
    if (hit) {
      scene.pos = pos + 1 + hit.from;
      out.push(scene);
    }
    return false;
  });
  return out;
}

/** The element's key, and those of a location's other names. */
function keysOf(element: StoryElement, index: StoryNameIndex): Set<string> {
  const keys = new Set([element.key]);
  const records = new Set(element.refs.flatMap((r) => (r.kind === 'location' && r.record ? [r.record.id] : [])));
  if (records.size) {
    for (const list of index.values()) {
      for (const { element: other } of list) {
        if (other.refs.some((r) => r.kind === 'location' && r.record && records.has(r.record.id))) keys.add(other.key);
      }
    }
  }
  return keys;
}

/** A profile's rich text as plain text, a line for each paragraph. */
export function richTextToPlain(html: string): string {
  if (!html) return '';
  const spaced = html.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, '$&\n');
  const body = new DOMParser().parseFromString(spaced, 'text/html').body;
  return (body.textContent ?? '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim();
}

/** The same for two indexes that find the same names, whatever else changed about what they stand for. */
export function storyNamesSignature(index: StoryNameIndex): string {
  return [...index.values()].flat().map((e) => `${e.capital ? '^' : ''}${e.element.key}`).sort().join('\n');
}

/** The element a key stands for now, or null when the story no longer has it. */
export function storyElementByKey(index: StoryNameIndex, key: string): StoryElement | null {
  for (const list of index.values()) {
    const found = list.find((e) => e.element.key === key);
    if (found) return found.element;
  }
  return null;
}
