/**
 * Who is on stage in a play, and from where to where.
 *
 * It goes by how plays are written: an entrance or an exit is a stage
 * direction, so someone who speaks with no entrance before it was there when
 * the scene began, and someone with no exit is there until it ends. Entrances
 * and exits are read from English directions ("MARY enters.", "Exit TOM",
 * "Exeunt all but MARY", a speech's "(exiting)"); in other languages everyone
 * in a scene counts as there for all of it. A doubt is always settled as
 * "on stage": a chart that keeps someone on too long costs an actor nothing,
 * and one that lets them go too early promises a doubling that cannot be done.
 */
import type { JSONContent } from '@tiptap/react';
import { singleLine, jsonBlockLines, jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { cueName } from './scriptStatistics';
import { characterMatcher, titleCase, type ReportInput } from './scriptReports';
import { CONTAINERS } from './elementReports';
import { SONG_TITLE_ID } from '../stores/templates/musicalTemplate';
import { readSceneDetails, SCENE_DETAILS_ATTR, type SceneDetails } from './sceneDetails';

/** A stretch of the script, by the top-level nodes it starts and ends in (both included). */
export interface Stretch {
  from: number;
  to: number;
}

export interface StageScene {
  /** Position among the play's scenes, from 0. */
  index: number;
  /** Which act it is in, from 1; 0 before the first. */
  act: number;
  actTitle: string;
  title: string;
  from: number;
  to: number;
  details: SceneDetails | null;
}

export interface StagePart {
  name: string;
  /** On stage, in script order, each inside one scene. */
  on: Stretch[];
  /** Their speeches on stage. */
  speaks: Stretch[];
  /** Their speeches from off stage. */
  heard: Stretch[];
}

export interface StagePlay {
  scenes: StageScene[];
  /** Everyone who is on stage or heard, by where they first are. */
  parts: StagePart[];
  /** Parts the cast list gives to one actor: "THE DOCTOR / THE GHOST". */
  castTogether: string[][];
  /** Names in the cast list that are never on stage or heard. */
  missing: string[];
  /** Whether entrances and exits were read. */
  readsDirections: boolean;
}

// ── Names ───────────────────────────────────────────────────────────────────

/** Cues for whoever is there, not a part of their own. */
const EVERYONE_CUES = new Set(['ALL', 'BOTH', 'EVERYONE', 'EVERYBODY', 'OMNES', 'TOGETHER', 'OTHERS', 'ALL OTHERS', 'TOUS', 'TOUTES', 'TODOS', 'TODAS', 'TUTTI', 'ALLE']);
const FROM_OFF = /\b(?:off(?:[\s-]?stage)?|voice[\s-]?over|recorded)\b|\b[VO]\.\s?[OSC]\.|^\W*(?:VO|OS|OC)\W*$/i;
/** A parenthetical that only says the line comes from off stage: "(off)", "(calling from offstage)". */
const SPOKEN_OFF = /^\W*(?:(?:\p{L}+\s+)?from\s+)?(?:off(?:[\s-]?stage)?|O\.\s?S\.|V\.\s?O\.|voice[\s-]?over)\W*$/iu;

const withoutThe = (name: string) => name.replace(/^THE\s+/, '');

/** A cue as the chart names it, without "(singing)" or "(offstage)", and whether it comes from off stage. */
function readCue(text: string): { name: string; off: boolean } {
  const line = singleLine(text);
  const off = (line.match(/\([^)]*\)/g) ?? []).some((note) => FROM_OFF.test(note));
  return { name: cueName(line.replace(/\([^)]*\)/g, ' ')).replace(/[:.]$/, ''), off };
}

const SHARED_CUE = /\s*(?:\/|&|\+|,|\bAND\b)\s*/;

/** The parts of a cue several people say at once ("MARY AND TOM"), when each is a part on its own. */
function cueParts(name: string, alone: ReadonlySet<string>): string[] {
  if (!name || EVERYONE_CUES.has(name)) return [];
  const split = name.split(SHARED_CUE).filter(Boolean);
  return split.length > 1 && split.every((part) => alone.has(part)) ? split : [name];
}

const ABBREVIATION = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|Prof|Rev|Capt|Lt|Sgt|Col|Gen|Det|Insp|\p{L})$/iu;

/** Text cut into sentences; the full stop of "MRS. SMITH" does not end one. */
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const m of text.matchAll(/[.;!?]\s+|\n/g)) {
    if (m[0][0] === '.' && ABBREVIATION.test(text.slice(from, m.index))) continue;
    out.push(text.slice(from, m.index + m[0].length));
    from = m.index + m[0].length;
  }
  return [...out, text.slice(from)].filter((sentence) => sentence.trim());
}

/** The names a cast list line gives: two or more ("THE DOCTOR / THE GHOST") are played by one actor. */
function readCastLine(line: string): string[] {
  const name = (sentencesOf(singleLine(line))[0] ?? '').split(/[,:;(\t\u2013\u2014]|\s-\s/)[0].replace(/\.\s*$/, '').trim();
  return name.length <= 60 ? name.split('/').map((part) => cueName(part)).filter(Boolean) : [];
}

/** Finds the part a name means: itself, itself without THE, or the one cue whose words it holds ("MARY JONES" is MARY). */
function nameResolver(cues: ReadonlySet<string>): (name: string) => string {
  const byPlain = new Map([...cues].map((cue) => [withoutThe(cue), cue]));
  return (name) => {
    const same = cues.has(name) ? name : byPlain.get(withoutThe(name));
    if (same) return same;
    const words = new Set(name.split(' '));
    const inside = [...cues].filter((cue) => withoutThe(cue).split(' ').every((word) => words.has(word)));
    return inside.length === 1 ? inside[0] : name;
  };
}

interface Found { name: string; start: number; end: number }
type Finder = (text: string) => Found[];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every part named in a direction, longest names first so SOLDIER is not found in SOLDIER 1. "MARY's coat" does not name MARY. */
function nameFinder(names: Iterable<string>): Finder {
  const matchers = [...names].sort((a, b) => b.length - a.length).map((name) => {
    const plain = withoutThe(name);
    const forms = [...new Set([plain, titleCase(plain)])].map(escapeRegExp).join('|');
    return { name, named: characterMatcher(plain), at: new RegExp(`(^|[^\\p{L}\\p{N}])(${forms})(?![\\p{L}\\p{N}])(['’]s)?`, 'gu') };
  });
  return (text) => {
    const found: Found[] = [];
    let rest = text;
    for (const { name, named, at } of matchers) {
      if (!named(rest)) continue;
      for (const m of [...rest.matchAll(at)]) {
        const start = m.index + m[1].length;
        const end = m.index + m[0].length;
        if (!m[3]) found.push({ name, start, end });
        rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end);
      }
    }
    return found.sort((a, b) => a.start - b.start);
  };
}

// ── Directions ──────────────────────────────────────────────────────────────

const MOVES = 'comes?|coming|goes|going|walks?|walking|runs?|running|rush(?:es|ing)?|storms?|storming|strides?|hurr(?:y|ies|ying)|staggers?|staggering|stumbles?|stumbling|creeps?|creeping|wanders?|wandering|marches|dash(?:es|ing)?|slips?|bursts?|bursting|steps?|fl(?:y|ies|ying)|sneaks?|climbs?|crawls?|drifts?|limps?|dances?|tiptoes?|trudges?';
const ENDS = '(?=\\s*(?:[,.;:!?)\\]]|$)|\\s+(?:with|from|through|by|at|and|to|carrying|wearing|as|after|followed|left|right|upstage|downstage)\\b)';
const VERB = new RegExp([
  '\\b(?<enter>(?:re-?)?enter(?:s|ing)?',
  `(?:${MOVES})\\s+(?:back\\s+)?(?:in|on(?:[\\s-]?stage)?|into the room)${ENDS}`,
  `(?:returns?|returning|arrives?|arriving|appears?|appearing)(?:${ENDS}|(?=\\s+(?:in|on)\\b)))`,
].join('|') + '|' + [
  '\\b(?<exit>exeunt|exit(?:s|ed|ing)?',
  `(?:${MOVES})\\s+(?:back\\s+)?(?:out|off(?:[\\s-]?stage)?|away)${ENDS}`,
  `(?:leaves?|leaving|disappears?|vanish(?:es)?)(?:${ENDS}|(?=\\s+(?:the (?:room|house|stage|shop|office|bar|kitchen)|him|her|them|together|quickly|slowly)\\b)))`,
].join('|'), 'giu');
/** Before a verb: it is a noun ("the exit"), or it does not happen ("starts to exit", "never leaves"). */
const NOT_A_MOVE = /\b(?:the|an?|his|her|their|to|not|never|almost|nearly|cannot|can['’]t|won['’]t|doesn['’]t|don['’]t|emergency|fire)\s+$/i;
const EVERYONE = /\b(?:all|everyone|everybody|omnes|both|they|others)\b/i;
const PAIR = /\b(?:both|they)\b/i;
const ALL_OF_THEM = /\b(?:all|everyone|everybody|omnes|others)\b/i;
/** Straight after the verb: "Exit all", "exits, followed by the others". */
const EVERYONE_AFTER = /^\s*(?:all|omnes|both|everyone|everybody)\b|^\s*,?\s*(?:with|followed by)\s+(?:all|everyone|(?:all\s+)?the\s+others)\b/i;
const EXCEPT = /\b(?:but|except(?: for)?|save(?: for)?)\b/i;
const PRONOUN = /\b(?:he|she|they)\b/i;
/** Between two names that do the same thing. */
const JOINED = /^\s*(?:,|and|&|,\s*and|with|,?\s*followed by|,?\s*then|\/)?\s*(?:the|a|an)?\s*$/i;
/** After an entrance or exit, the names that go along. */
const ALONG = /^\s*,?\s*(?:together\s+|along\s+)?(?:with|followed by|accompanied by|supported by)\s+(?:the\s+|an?\s+)?$/i;

export interface Moves {
  enter: Set<string>;
  exit: Set<string>;
  /** Everyone goes but these; absent when nobody said so. */
  allBut?: Set<string>;
  /** It was "they" or "both" who go, which is everyone only when two are there. */
  pair?: boolean;
  named: Set<string>;
}

/**
 * The entrances and exits in a direction. `speaker` is who an "(exiting)"
 * in a speech is about; `last` is who "She exits." is about.
 */
export function readMoves(text: string, find: Finder, speaker = '', last = ''): Moves {
  const moves: Moves = { enter: new Set(), exit: new Set(), named: new Set() };
  let about = last;
  for (const sentence of sentencesOf(text)) {
    const names = find(sentence);
    for (const { name } of names) moves.named.add(name);
    // The names in a run that belong together, reading on from the first.
    const runFrom = (list: Found[]) => {
      let n = list.length ? 1 : 0;
      while (n && n < list.length && JOINED.test(sentence.slice(list[n - 1].end, list[n].start))) n++;
      return list.slice(0, n);
    };
    const runTo = (list: Found[]) => {
      let i = list.length - 1;
      while (i > 0 && JOINED.test(sentence.slice(list[i - 1].end, list[i].start))) i--;
      return list.slice(Math.max(0, i));
    };
    const verbs = [...sentence.matchAll(VERB)].filter((m) => !NOT_A_MOVE.test(sentence.slice(0, m.index)));
    let taken = 0;
    verbs.forEach((verb, v) => {
      const end = verb.index + verb[0].length;
      const next = verbs[v + 1]?.index ?? sentence.length;
      const leaving = !!verb.groups?.exit;
      const target = leaving ? moves.exit : moves.enter;
      const before = names.filter((n) => n.start >= taken && n.end <= verb.index);
      const after = names.filter((n) => n.start >= end && n.end <= next);
      const lead = sentence.slice(taken, verb.index);
      taken = end;

      const rest = sentence.slice(end, next);
      const everyone = before.length
        ? EXCEPT.test(lead) && EVERYONE.test(lead)
        : EVERYONE.test(lead) || EVERYONE_AFTER.test(rest) || /^exeunt$/i.test(verb[0]);
      if (leaving && everyone) {
        const kept = EXCEPT.exec(sentence);
        // "Exeunt MARY and TOM" names who goes.
        const going = kept || EVERYONE.test(lead) || EVERYONE_AFTER.test(rest) ? [] : runFrom(after);
        if (going.length) for (const n of going) target.add(n.name);
        else {
          moves.allBut = new Set(kept ? names.filter((n) => n.start > kept.index).map((n) => n.name) : []);
          moves.pair = PAIR.test(lead + rest) && !ALL_OF_THEM.test(lead + rest);
        }
        return;
      }
      let who: Found[] = [];
      if (before.length) {
        const own = runTo(before);
        const next = /^[\s,]*(?:\p{L}+ly|then|both|now|also)?[\s,]*$/iu.test(sentence.slice(own[own.length - 1].end, verb.index));
        // "MARY kisses TOM and exits" is MARY; "TOM watches MARY exit" is MARY.
        who = next || !/(?:s|ing)\b/i.test(verb[0]) ? own : runFrom(before);
      } else if (!PRONOUN.test(lead)) {
        // "Enter MARY and TOM", "Exit, with the tray, MARY".
        const first = runFrom(after);
        if (first.length && /^(?:re-?)?(?:enter|exit)s?$/i.test(verb[0])) {
          who = first;
          taken = first[first.length - 1].end;
        }
      }
      if (!who.length) {
        const someone = speaker || about;
        if (someone) target.add(someone);
      }
      for (const n of who) target.add(n.name);
      const along = after.filter((n) => !who.includes(n));
      if (along.length && ALONG.test(rest.slice(0, along[0].start - end))) {
        for (const n of runFrom(along)) target.add(n.name);
      }
    });
    if (names.length) about = names[0].name;
  }
  return moves;
}

// ── The play ────────────────────────────────────────────────────────────────

/** Lines that lay the script out or say where it is set, not who is there. */
const NOT_DIRECTIONS = new Set(['titlePage', 'castList', 'transition', 'showEpisode', 'screenplayImage']);
const NOT_DIRECTIONS_CUSTOM = new Set(['frontMatterHeading', 'placeAndTime', 'setting', SONG_TITLE_ID]);
const SPOKEN = new Set(['dialogue', 'lyrics']);

/** A speech or a direction, in the top-level nodes it runs over. */
interface Moment {
  at: number;
  to: number;
  cue?: { names: string[]; off: boolean };
  /** Directions: the whole of a stage direction, or what a speech has in brackets. */
  text: string;
}

interface Happening { kind: 'enter' | 'exit' | 'speak' | 'heard' | 'named'; at: number }

const inBrackets = (text: string) => (text.match(/\([^)]*\)|\[[^\]]*\]/g) ?? []).join('\n');

export function readStagePlay(input: Pick<ReportInput, 'doc' | 'characterProfiles' | 'tags' | 'language'>): StagePlay {
  const nodes = input.doc.content ?? [];
  const readsDirections = !input.language || /^en\b/i.test(input.language);

  // Every cue first: a name in a direction can come before its first line.
  const cues: string[] = [];
  const castLines: string[][] = [];
  const collect = (node: JSONContent) => {
    if (node.type === 'character') cues.push(readCue(jsonBlockText(node)).name);
    else if (node.type === 'castList') castLines.push(...jsonBlockLines(node).map(readCastLine).filter((names) => names.length));
    else if (CONTAINERS.has(node.type ?? '')) node.content?.forEach(collect);
  };
  nodes.forEach(collect);
  const alone = new Set([...cues, ...castLines.flat(), ...input.characterProfiles.map((p) => cueName(p.name))].filter(Boolean));
  const spoken = new Set(cues.flatMap((name) => cueParts(name, alone)));
  const resolve = nameResolver(spoken);
  const known = new Set([
    ...spoken, ...castLines.flat().map(resolve), ...input.characterProfiles.map((p) => resolve(cueName(p.name))),
  ].filter(Boolean));
  const find = nameFinder(known);
  const castTags = new Map(input.tags.filter((tag) => tag.categoryId === 'cast').map((tag) => [tag.id, resolve(cueName(tag.name || tag.text || ''))]));

  const parts = new Map<string, StagePart>();
  const partOf = (name: string) => {
    let part = parts.get(name);
    if (!part) parts.set(name, part = { name, on: [], speaks: [], heard: [] });
    return part;
  };

  const scenes: StageScene[] = [];
  let act = 0;
  let actTitle = '';
  let scene: StageScene | null = null;
  let moments: Moment[] = [];
  // Who is speaking, for a speech that goes on after a direction.
  let speech: Moment | null = null;
  let tagged = new Set<string>();
  let omitted = false;

  const close = () => {
    // Lines above the first scene are a scene only when someone speaks in them.
    if (scene && (scene.details || moments.some((m) => m.cue))) {
      scene.index = scenes.length;
      scenes.push(scene);
      placeScene(scene, moments, tagged, { find, readsDirections, resolve, partOf });
    }
    scene = null;
    speech = null;
    moments = [];
    tagged = new Set();
  };
  const open = (at: number, title: string, details: SceneDetails | null) => {
    scene = { index: 0, act, actTitle, title, from: at, to: at, details };
  };

  nodes.forEach((top, at) => {
    const type = top.type ?? '';
    if (isNonPrintingType(type)) return;
    if (type === 'newAct' || type === 'endOfAct') {
      close();
      omitted = false;
      if (type === 'newAct') { act++; actTitle = singleLine(jsonBlockText(top)).trim(); }
      return;
    }
    if (type === 'sceneHeading') {
      const title = singleLine(jsonBlockText(top)).trim();
      if (!title) return;
      close();
      omitted = top.attrs?.omitted === true;
      if (!omitted) open(at, title, readSceneDetails(top.attrs?.[SCENE_DETAILS_ATTR]));
      return;
    }
    if (omitted) return;
    let last: Moment | null = moments.length && moments[moments.length - 1].cue ? moments[moments.length - 1] : null;
    const visit = (node: JSONContent) => {
      const kind = node.type ?? '';
      if (CONTAINERS.has(kind)) { node.content?.forEach(visit); return; }
      const id = kind === 'customElement' ? String(node.attrs?.customTypeId ?? '') : kind;
      const text = jsonBlockText(node);
      if (!text.trim()) return;
      if (kind === 'character') {
        const { name, off } = readCue(text);
        const names = cueParts(name, alone);
        speech = last = { at, to: at, cue: { names, off }, text: '' };
        moments.push(last);
      } else if (last && (kind === 'parenthetical' || SPOKEN.has(kind))) {
        last.to = at;
        if (kind === 'parenthetical' && SPOKEN_OFF.test(text)) last.cue!.off = true;
        last.text += `${kind === 'parenthetical' ? text : inBrackets(text)}\n`;
      } else if (SPOKEN.has(kind)) {
        if (!speech) return;
        speech = last = { at, to: at, cue: speech.cue, text: `${inBrackets(text)}\n` };
        moments.push(last);
      } else if (NOT_DIRECTIONS.has(kind) || NOT_DIRECTIONS_CUSTOM.has(id)) {
        last = null;
        return;
      } else {
        last = null;
        moments.push({ at, to: at, text });
      }
      if (!scene) open(at, '', null);
    };
    visit(top);
    if (scene) {
      (scene as StageScene).to = at;
      const mark = (node: JSONContent) => {
        for (const m of node.marks ?? []) {
          const name = m.type === 'productionTag' ? castTags.get(String(m.attrs?.tagId)) : undefined;
          if (name) tagged.add(name);
        }
        node.content?.forEach(mark);
      };
      mark(top);
    }
  });
  close();

  const first = (part: StagePart) => Math.min(part.on[0]?.from ?? Infinity, part.heard[0]?.from ?? Infinity);
  const order = [...parts.keys()];
  const listed = [...parts.values()].filter((part) => part.on.length || part.heard.length)
    .sort((a, b) => first(a) - first(b) || order.indexOf(a.name) - order.indexOf(b.name));
  const there = new Set(listed.map((part) => part.name));
  const cast = castLines.map((names) => [...new Set(names.map(resolve))]);
  return {
    scenes, parts: listed, readsDirections,
    castTogether: cast.map((names) => names.filter((name) => there.has(name))).filter((names) => names.length > 1),
    missing: [...new Set(cast.flat())].filter((name) => !there.has(name)),
  };
}

interface Reading {
  find: Finder;
  readsDirections: boolean;
  resolve: (name: string) => string;
  partOf: (name: string) => StagePart;
}

/** Works out one scene: what happens to each part in it, then the stretches they are on stage for. */
function placeScene(scene: StageScene, moments: Moment[], tagged: Set<string>, { find, readsDirections, resolve, partOf }: Reading): void {
  const happenings = new Map<string, Happening[]>();
  const add = (name: string, kind: Happening['kind'], at: number) => {
    const list = happenings.get(name) ?? [];
    list.push({ kind, at });
    happenings.set(name, list);
    // Made here, so that parts there from the start are listed in the order they are met.
    partOf(name);
  };
  const onNow = new Set<string>();
  let last = '';
  for (const moment of moments) {
    const speaker = moment.cue?.names[0] ?? '';
    const moves: Moves = readsDirections
      ? readMoves(moment.text, find, moment.cue?.names.length === 1 ? speaker : '', last)
      : { enter: new Set(), exit: new Set(), named: new Set(find(moment.text).map((n) => n.name)) };
    for (const name of moves.enter) { add(name, 'enter', moment.at); onNow.add(name); }
    for (const name of moment.cue?.names ?? []) {
      // Someone who comes in while speaking is on from there.
      if (moment.cue!.off && !moves.enter.has(name)) { add(name, 'heard', moment.at); partOf(name).heard.push({ from: moment.at, to: moment.to }); }
      else { add(name, 'speak', moment.at); partOf(name).speaks.push({ from: moment.at, to: moment.to }); onNow.add(name); }
    }
    for (const name of moves.named) {
      if (moves.enter.has(name) || moves.exit.has(name) || moment.cue?.names.includes(name)) continue;
      add(name, 'named', moment.at);
      onNow.add(name);
    }
    const gone = new Set(moves.exit);
    if (moves.allBut && !(moves.pair && onNow.size > 2)) for (const name of onNow) if (!moves.allBut.has(name)) gone.add(name);
    // They go once the speech is over.
    for (const name of gone) { add(name, 'exit', moment.to); onNow.delete(name); }
    if (speaker) last = speaker;
    else if (moves.named.size) last = [...moves.named][0];
  }

  for (const [name, list] of happenings) {
    // A name alone does not say when they came, and a later entrance or line does.
    const first = list.find((h) => h.kind !== 'named');
    const stretches: Stretch[] = [];
    let since: number | null = first?.kind === 'enter' || first?.kind === 'heard' ? null : scene.from;
    let heard: number | null = null;
    for (const { kind, at } of list) {
      if (kind === 'enter') since ??= at;
      else if (kind === 'heard') heard = at;
      else if (kind === 'exit') {
        if (since !== null) stretches.push({ from: since, to: at });
        since = heard = null;
      } else if (kind === 'speak' && since === null) {
        // Speaking with no entrance: they came on after calling from off stage, or had not gone after all.
        since = heard ?? stretches.pop()?.from ?? scene.from;
      }
    }
    if (since !== null) stretches.push({ from: since, to: scene.to });
    partOf(name).on.push(...stretches);
  }
  // There by the writer's own word, and in no line or direction.
  for (const name of new Set([...(scene.details?.present ?? []).map((n) => resolve(cueName(n))), ...tagged])) {
    if (name && !happenings.has(name) && !partOf(name).heard.some((s) => s.from >= scene.from && s.to <= scene.to)) {
      partOf(name).on.push({ from: scene.from, to: scene.to });
    }
  }
}
