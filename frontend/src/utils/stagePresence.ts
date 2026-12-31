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
export function cueParts(name: string, alone: ReadonlySet<string>): string[] {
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

/** `owned`: only as in "MARY's coat", which does not put MARY there. */
interface Found { name: string; start: number; end: number; owned: boolean }
type Finder = (text: string) => Found[];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every part named in a direction, longest names first so SOLDIER is not found in SOLDIER 1. */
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
        found.push({ name, start, end, owned: !!m[3] });
        rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end);
      }
    }
    return found.sort((a, b) => a.start - b.start);
  };
}

// ── Directions ──────────────────────────────────────────────────────────────

/** Ways of moving that take someone on ("in") or off ("out"); "comes out" and "goes in" could be either, so they are neither. */
const MOVES = 'walks?|walking|runs?|running|rush(?:es|ing)?|storms?|storming|strides?|hurr(?:y|ies|ying)|staggers?|staggering|stumbles?|stumbling|creeps?|creeping|wanders?|wandering|marches|dash(?:es|ing)?|slips?|fl(?:y|ies|ying)|sneaks?|drifts?|limps?|dances?|tiptoes?|trudges?';
const PLACE = '(?:room|house|stage|shop|office|bar|kitchen|building|hall)';
const FOLLOWED = 'with|through|by|at|and|carrying|wearing|as|after|followed|left|right|upstage|downstage';
const STOPS = '\\s*(?:[,.;:!?)\\]]|$)';
/** What can come after an entrance, and after an exit: "walks out from behind the door" is no exit, "appears to sleep" no entrance. */
const ENTERED = `(?=${STOPS}|\\s+(?:${FOLLOWED}|from)\\b)`;
const LEFT = `(?=${STOPS}|\\s+(?:${FOLLOWED}|to)\\b)`;
const VERB = new RegExp([
  '\\b(?<enter>(?:re-?)?enter(?:s|ing)?\\b',
  `(?:comes?|coming|steps?|bursts?|bursting|${MOVES})\\s+(?:back\\s+)?(?:in|on(?:[\\s-]?stage)?|into the room)${ENTERED}`,
  `(?:returns?|returning|arrives?|arriving|appears?|appearing)(?:${ENTERED}|(?=\\s+(?:in|on)\\b)))`,
].join('|') + '|' + [
  '\\b(?<exit>exeunt\\b|exit(?:s|ed|ing)?\\b',
  `(?:goes|going|${MOVES})\\s+(?:back\\s+)?(?:out|off(?:[\\s-]?stage)?)${LEFT}`,
  `runs?\\s+away${LEFT}`,
  `(?:leaves?|leaving)(?:${LEFT}|(?=\\s+(?:the ${PLACE}|him|her|them|together|quickly|slowly)${STOPS}))`,
  `(?:disappears?|vanish(?:es)?)${LEFT})`,
].join('|'), 'giu');
/** Before a verb: it is a noun ("the exit"), or it does not happen ("starts to exit", "never leaves"). */
const NOT_A_MOVE = /\b(?:the|an?|his|her|their|to|not|never|almost|nearly|cannot|can['’]t|won['’]t|doesn['’]t|don['’]t|emergency|fire)\s+$/i;
/** After "enter" or "exit": something other than a room ("enters the code"), or someone the script does not know ("Exit the maid", "Exit Maid"). */
const OF_SOMETHING = new RegExp(`^\\s+(?:the|an?|his|her|their|its|two|three|some|several)\\s+(?!${PLACE}\\b)`, 'i');
const OF_A_STRANGER = /^\s+(?!(?:Stage|Left|Right|Upstage|Downstage|All|Omnes|Both|Everyone|Everybody)\b)\p{Lu}\p{L}+/u;
const EVERYONE = /\b(?:all|everyone|everybody|omnes|both|they|others)\b/i;
const PAIR = /\b(?:both|they)\b/i;
const ALL_OF_THEM = /\b(?:all|everyone|everybody|omnes|others)\b/i;
/** Straight after the verb: "Exit all", "exits, followed by the others". */
const EVERYONE_AFTER = /^\s*(?:all|omnes|both|everyone|everybody)\b|^\s*,?\s*(?:with|followed by)\s+(?:all|everyone|(?:all\s+)?the\s+others)\b/i;
const EXCEPT = /\b(?:but|except(?: for)?|save(?: for)?)\b/i;
const ADVERBS = '[\\s,()"“”]*(?:(?:\\p{L}+ly|then|now|also|both|and|but)\\b[\\s,()"“”]*)*';
/** A verb with nobody before it: "Exits.", "(then exiting)". */
const NO_SUBJECT = new RegExp(`^${ADVERBS}$`, 'iu');
/** "She exits", with nothing else that could be doing it. */
const PRONOUN = new RegExp(`^${ADVERBS}(?:he|she)\\b(?:${ADVERBS}|[^,]*\\band\\s+(?:\\p{L}+ly\\s+)?)$`, 'iu');
/** Between a name and its verb: nothing much, a remark ("MARY, the cook, exits"), or what they do first ("kisses TOM and exits"). */
const BESIDE = /^[\s,]*(?:\p{L}+ly|then|both|all|now|also)?[\s,]*$/iu;
const REMARK = /^\s*(?:,[^,]*,|\([^)]*\))\s*(?:\p{L}+ly\s+)?$/iu;
const AND_THEN = /(?:,|\)|\b(?:and|then|but))\s*(?:(?:\p{L}+ly|then)\s+)?$/iu;
/** Someone or something else starts to do it: "looks up as the light flickers and goes out". */
const ANOTHER_SUBJECT = /\b(?:as|while|when|until)\b|(?:,|\band)\s+(?:the|an?|his|her|their|its|he|she|they|it|some(?:one|body|thing))\s+\p{L}+/iu;
/** Before a name that is not doing anything: "to TOM, exiting". */
const TOWARDS = /\b(?:to|at|for|after|of|with|by|behind|beside|near|from|past|towards?|over|without|about)\s+(?:the\s+)?$/i;
/** Before the name of someone who need not be there: "stares after TOM", "a photo of TOM". */
const ABSENT = /\b(?:after|for|of|about|without)\s+(?:the\s+)?$/i;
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
  /** Of those, the ones only spoken of as people who need not be there: "stares after TOM". */
  absent: Set<string>;
}

/** Who a move with no name can be about. */
export interface Context {
  /** Who "Exits." and "(exiting)" are about: the speaker, or the last person met. */
  self?: string;
  /** Who "She exits." is about: the one person in the direction before; nobody when it could be two. */
  pronoun?: string;
}

/** The one person a text names, or '' when it names none or several. */
const onlyName = (names: readonly Found[]): string => (new Set(names.map((n) => n.name)).size === 1 ? names[0].name : '');

/** The entrances and exits in a direction. Whoever it is not sure about goes nowhere. */
export function readMoves(text: string, find: Finder, { self = '', pronoun = '' }: Context = {}): Moves {
  const moves: Moves = { enter: new Set(), exit: new Set(), named: new Set(), absent: new Set() };
  // Seen again after going, so they are back or had not gone.
  const stay = (name: string) => { moves.exit.delete(name); moves.allBut?.add(name); };
  for (const sentence of sentencesOf(text)) {
    const all = find(sentence);
    const names = all.filter((n) => !n.owned);
    const before = (n: Found) => sentence.slice(0, n.start);
    const moved = new Set<string>();
    const move = (leaving: boolean, name: string) => {
      moved.add(name);
      if (leaving) moves.exit.add(name);
      else { moves.enter.add(name); stay(name); }
    };
    // The names in a run that belong together, reading on from the first, or back from the last.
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
    const verbs = [...sentence.matchAll(VERB)].filter((m) => {
      if (NOT_A_MOVE.test(sentence.slice(0, m.index))) return false;
      const end = m.index + m[0].length;
      if (!/^(?:re-?)?(?:enter|exit|exeunt)/i.test(m[0])) return true;
      const rest = sentence.slice(end);
      const next = names.find((n) => n.start >= end);
      if (next && /^\s+(?:the\s+|an?\s+)?$/i.test(sentence.slice(end, next.start))) return true;
      return !OF_SOMETHING.test(rest) && !OF_A_STRANGER.test(rest);
    });
    let taken = 0;
    let doer: string[] = [];
    verbs.forEach((verb, v) => {
      const end = verb.index + verb[0].length;
      const next = verbs[v + 1]?.index ?? sentence.length;
      const leaving = !!verb.groups?.exit;
      const ahead = names.filter((n) => n.start >= taken && n.end <= verb.index);
      const after = names.filter((n) => n.start >= end && n.end <= next);
      const lead = sentence.slice(taken, verb.index);
      const rest = sentence.slice(end, next);
      const first = taken === 0;
      taken = end;

      if (leaving) {
        const kept = EXCEPT.exec(sentence);
        const word = [...lead.matchAll(new RegExp(EVERYONE, 'gi'))].pop();
        const theyGo = !!word && (kept ? kept.index < verb.index : !ahead.length && doesIt(lead.slice(word.index + word[0].length)));
        if (theyGo || (!ahead.length && (EVERYONE_AFTER.test(rest) || /^exeunt$/i.test(verb[0])))) {
          // "Exeunt MARY and TOM" names who goes.
          const going = kept || theyGo || EVERYONE_AFTER.test(rest) ? [] : runFrom(after);
          if (going.length) { for (const n of going) move(true, n.name); return; }
          const spared = new Set(kept ? names.filter((n) => n.start > kept.index).map((n) => n.name) : []);
          if (/\b(?:others|rest)\b/i.test(lead + rest) && !kept) {
            // The others are everyone but whoever it has been about.
            for (const name of [...moves.named, ...names.map((n) => n.name), self, pronoun]) if (name) spared.add(name);
            if (!spared.size) return;
          }
          moves.allBut = spared;
          moves.pair = PAIR.test(lead + rest) && !ALL_OF_THEM.test(lead + rest);
          return;
        }
      }

      const until = (n: Found) => sentence.slice(n.end, verb.index);
      let who: string[] = [];
      const towards = (n: Found) => TOWARDS.test(before(n)) && /,/.test(until(n));
      const subjects = ahead.filter((n) => !towards(n));
      if (subjects.length) {
        const own = runTo(subjects);
        const head = runFrom(subjects);
        const between = until(own[own.length - 1]);
        // "TOM watches MARY exit" is MARY.
        if (own[own.length - 1] === ahead[ahead.length - 1] && (BESIDE.test(between) || REMARK.test(between))) who = own.map((n) => n.name);
        else {
          // "MARY kisses TOM and exits" is MARY, unless someone else has started doing something.
          const someoneElse = ahead.some((n) => !head.includes(n) && /(?:,|\band)\s*(?:the\s+)?$/i.test(before(n)) && /^\s+\p{Ll}+s\b/u.test(sentence.slice(n.end)));
          if (!someoneElse && doesIt(until(head[head.length - 1]))) who = head.map((n) => n.name);
        }
      } else if (NO_SUBJECT.test(lead) || (ahead.length && /,\s*$/.test(lead))) {
        // "Enter MARY and TOM", "Exit, with the tray, MARY".
        const named = first && /^(?:re-?)?(?:enter|exit)s?$/i.test(verb[0]) ? runFrom(after) : [];
        if (named.length) {
          who = named.map((n) => n.name);
          taken = named[named.length - 1].end;
        } else who = !first && doer.length ? doer : [self];
      } else if (!first && /^\s*(?:,|and\b|then\b)\s*(?:and\s+|then\s+)?\p{Ll}+s\s/u.test(lead) && doesIt(lead)) {
        // "MARY enters, looks around and exits."
        who = doer;
      } else if (PRONOUN.test(lead) && !all.length) {
        who = [pronoun];
      }
      who = who.filter(Boolean);
      for (const name of who) move(leaving, name);
      const along = after.filter((n) => !who.includes(n.name));
      if (who.length && along.length && ALONG.test(rest.slice(0, along[0].start - end))) {
        for (const n of runFrom(along)) { move(leaving, n.name); who.push(n.name); }
      }
      doer = who;
    });
    for (const n of names) {
      if (ABSENT.test(before(n))) { if (!moves.named.has(n.name)) moves.absent.add(n.name); } else {
        moves.absent.delete(n.name);
        if (!moved.has(n.name)) stay(n.name);
      }
      moves.named.add(n.name);
    }
    if (all.length) self = pronoun = onlyName(all);
    else if (/\b(?:the|an?)\s+\p{L}+\s+\p{Ll}+s\b/u.test(sentence)) pronoun = '';
  }
  return moves;
}

/** Whether a verb after this text is still done by whoever came before it. */
function doesIt(between: string): boolean {
  return BESIDE.test(between) || REMARK.test(between) || (AND_THEN.test(between) && !ANOTHER_SUBJECT.test(between));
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

interface Happening { kind: 'enter' | 'exit' | 'speak' | 'heard' | 'named' | 'absent'; at: number }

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
  let context: Context = {};
  for (const moment of moments) {
    const speaker = moment.cue?.names[0] ?? '';
    const moves: Moves = readsDirections
      ? readMoves(moment.text, find, moment.cue ? { self: moment.cue.names.length === 1 ? speaker : '' } : context)
      : { enter: new Set(), exit: new Set(), absent: new Set(), named: new Set(find(moment.text).filter((n) => !n.owned).map((n) => n.name)) };
    for (const name of moves.enter) { add(name, 'enter', moment.at); onNow.add(name); }
    for (const name of moment.cue?.names ?? []) {
      // Someone who comes in while speaking is on from there.
      if (moment.cue!.off && !moves.enter.has(name)) { add(name, 'heard', moment.at); partOf(name).heard.push({ from: moment.at, to: moment.to }); }
      else { add(name, 'speak', moment.at); partOf(name).speaks.push({ from: moment.at, to: moment.to }); onNow.add(name); }
    }
    for (const name of moves.named) {
      if (moves.enter.has(name) || moves.exit.has(name) || moment.cue?.names.includes(name)) continue;
      add(name, moves.absent.has(name) ? 'absent' : 'named', moment.at);
      if (!moves.absent.has(name)) onNow.add(name);
    }
    const gone = new Set(moves.exit);
    if (moves.allBut && !(moves.pair && onNow.size > 2)) for (const name of onNow) if (!moves.allBut.has(name)) gone.add(name);
    // They go once the speech is over.
    for (const name of gone) { add(name, 'exit', moment.to); onNow.delete(name); }
    // After a speech, "She exits." can be anyone who was listening.
    if (moment.cue) context = { self: moment.cue.names.length === 1 ? speaker : '' };
    else {
      const about = onlyName(find(moment.text));
      if (about) context = { self: about, pronoun: about };
      else if (moment.text.trim()) context = {};
    }
  }

  for (const [name, list] of happenings) {
    // A name alone does not say when they came, and a later entrance or line does.
    const first = list.find((h) => h.kind !== 'named' && h.kind !== 'absent');
    const stretches: Stretch[] = [];
    let since: number | null = first?.kind === 'enter' || first?.kind === 'heard' ? null : scene.from;
    let heard: number | null = null;
    list.forEach(({ kind, at }, i) => {
      if (kind === 'enter') since ??= at;
      else if (kind === 'heard') heard = at;
      else if (kind === 'exit') {
        if (since !== null) stretches.push({ from: since, to: at });
        since = heard = null;
      } else if (kind === 'speak' && since === null) {
        // Speaking with no entrance: they came on after calling from off stage, or had not gone after all.
        since = heard ?? stretches.pop()?.from ?? scene.from;
      } else if (kind === 'named' && since === null && heard === null && stretches.length) {
        // Named again, so they had not gone after all, unless they come back on later.
        const next = list.slice(i).find((h) => h.kind !== 'named' && h.kind !== 'absent');
        if (next?.kind !== 'enter') since = stretches.pop()!.from;
      }
    });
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
