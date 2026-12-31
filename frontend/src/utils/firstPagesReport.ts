/**
 * First Ten Pages, for Tools → Analytics → Reports: what a reader meets in the
 * opening — each character with how the page brings them in, the first scene
 * that looks like conflict, and how much of it is dialogue.
 *
 * It is read on the device from how the script is written, and nothing is
 * scored. Conflict cannot be read off a page with certainty: a scene the writer
 * marked as testing a character is listed as such, and in English the first
 * line that refuses, or action that fights, is offered as a guess with its text.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { characterMatcher, collectReportScenes, knownCharacters, sceneAtNode, type ReportInput } from './scriptReports';
import { characterNamesInCue, INTRODUCED, lineAt } from './clearanceReport';
import { PERSON_TITLES } from './clearanceWords';
import { CONTAINERS } from './elementReports';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { elementTimeline, type TimingOptions } from './scriptTiming';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { cueName } from './scriptStatistics';
import { takeCharacters } from './textSegmentation';
import { t } from '../i18n';

const PAGES = 10;
const TEXT_MAX = 240;

/** Elements that label, join or lay out the script: neither description nor dialogue. */
const LABELS = new Set(['titlePage', 'sceneHeading', 'parenthetical', 'transition', 'newAct', 'endOfAct', 'castList', 'showEpisode']);

/** A piece of description, or a block of a speech, in reading order. */
interface Passage {
  text: string;
  /** Index of the top-level node it is in. */
  at: number;
  spoken: boolean;
  /** The cue it is spoken under; '' for description, or speech without a cue. */
  cue: string;
  /** Who spoke before this speech in the same scene, on the first block of the speech. */
  answers?: string;
}

function passagesOf(doc: JSONContent): Passage[] {
  const out: Passage[] = [];
  let cue = '';
  let opens = false;
  let previous = '';
  const visit = (node: JSONContent, at: number, audio: boolean) => {
    const type = node.type ?? '';
    if (isNonPrintingType(type)) return;
    if (CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child, at, audio || node.attrs?.side === 'audio');
      return;
    }
    const text = jsonBlockText(node).trim();
    if (type === 'character') {
      if (cue && !opens) previous = cue;
      cue = cueName(text);
      opens = true;
      return;
    }
    if (type === 'sceneHeading') { cue = ''; previous = ''; }
    if (LABELS.has(type) || !text) return;
    const spoken = type === 'dialogue' || type === 'lyrics' || (audio && type === 'avPara');
    if (!spoken) {
      if (cue && !opens) previous = cue;
      cue = '';
    }
    out.push({ text, at, spoken, cue: spoken ? cue : '', ...(spoken && opens && previous && previous !== cue ? { answers: previous } : {}) });
    if (spoken) opens = false;
  };
  (doc.content ?? []).forEach((node, at) => visit(node, at, false));
  return out;
}

/** The page of the script each top-level node starts on, from 1, by the printed lines before it. */
function estimatedPages(doc: JSONContent, timing: TimingOptions): number[] {
  // A scene given its own running time is still as long on the page.
  const untimed = { ...doc, content: doc.content?.map((node) => (node.attrs?.timingOverride != null ? { ...node, attrs: { ...node.attrs, timingOverride: null } } : node)) };
  const out: number[] = [];
  for (const element of elementTimeline(untimed, { ...timing, pageTimeSeconds: 60, pacingMultiplier: 1 })) {
    out[element.index] = Math.floor(element.startSeconds / 60) + 1;
  }
  return out;
}

const wordsIn = (name: string) => new Set(name.toUpperCase().split(/[^\p{L}\p{M}\p{N}'’]+/u).filter(Boolean));
/** A name's title and the rest of it: "MRS. HOLLIS" is a MRS and HOLLIS. A title alone ("DETECTIVE") is the name. */
function titleOf(name: string): { title: string; rest: Set<string> } {
  const [first, ...rest] = wordsIn(name);
  return rest.length && PERSON_TITLES.has(first.toLowerCase()) ? { title: first, rest: new Set(rest) } : { title: '', rest: wordsIn(name) };
}
const holds = (outer: Set<string>, inner: Set<string>) => inner.size > 0 && [...inner].every((word) => outer.has(word));

/** Whether two names can be one person's: one has all the words of the other, titles aside unless they differ (MR. and MRS. HOLLIS). */
function sameName(a: string, b: string): boolean {
  const within = (x: Set<string>, y: Set<string>) => holds(x, y) || holds(y, x);
  if (within(wordsIn(a), wordsIn(b))) return true;
  const [one, other] = [titleOf(a), titleOf(b)];
  return !(one.title && other.title) && within(one.rest, other.rest);
}

/**
 * Every character by the name they speak under, with the other names the script
 * has for them: "MAYA TORRES (30s)" in the description is the MAYA who speaks.
 */
function charactersOf(input: ReportInput, passages: Passage[]): Map<string, Set<string>> {
  const spokenCues = passages.map((p) => p.cue).filter(Boolean);
  const cues = new Set([...knownCharacters(input, collectReportScenes(input.doc, input.timing)), ...spokenCues]);
  for (const { text, spoken } of passages) {
    if (!spoken) for (const m of text.matchAll(INTRODUCED)) cues.add(cueName(m[2]));
  }
  const speakers = new Set(spokenCues.flatMap((cue) => characterNamesInCue(cue, cues)));
  const out = new Map([...speakers].map((name) => [name, new Set([name])]));
  for (const name of [...cues].flatMap((cue) => characterNamesInCue(cue, cues))) {
    if (speakers.has(name)) continue;
    const same = [...speakers].filter((speaker) => sameName(speaker, name));
    // "MAN" could be either of MAN #1 and MAN #2, so it stays a character of its own.
    if (same.length === 1) out.get(same[0])!.add(name);
    else out.set(name, new Set([name]));
  }
  return out;
}

/**
 * How a speech that pushes back starts, in English. The first match is the one
 * listed, so a harmless line hides the real conflict: a phrase that is as often
 * friendly is left out, or has to be followed by what makes it a refusal.
 */
const STOPS = '(?=\\s*(?:[.!,;:…—–-]|$))';
const HARMLESS = "(?:thanks|thank you|please|really|not at all|of course|go ahead|you['’]?re right|(?:i|it|that|we|you|he|she|they|everything)(?:['’](?:m|s|re)| am| is| are) (?:just |all |quite |really |perfectly )?(?:fine|good|great|okay|ok|all ?right|alright|right|sorry))";
const REFUSES = new RegExp("^[\\s\"“'‘(—–-]*(?:"
  + `no${STOPS}(?!(?:[\\s,.!…—–-]+no${STOPS})*[\\s,.!…—–-]+${HARMLESS}\\b)`
  + "|no you (?:don|can|won|aren|didn)['’]t\\b"
  + `|n(?:ope|ever)${STOPS}(?!(?:[\\s,.!…—–-]+)${HARMLESS}\\b)|absolutely not\\b|like hell\\b|over my dead body\\b|forget it\\b|not a chance\\b`
  + "|don['’]t(?! (?:worry|mention|forget|know|think so|get up|be (?:sorry|silly|shy|late)|tell me)\\b)\\b"
  + `|stop(?:${STOPS}| (?:it|that|this|him|her|them|\\p{L}+ing)\\b)`
  + `|shut up\\b|get (?:out|off|away)(?:${STOPS}| (?:of|from|me|him|her|them)\\b| my (?:land|property|boat|car|house))|get lost\\b|back off\\b`
  + `|let (?:me|us|him|her|them) go${STOPS}|let go of\\b|leave (?:me|him|her|us|them) alone\\b`
  + "|you can['’]t(?! (?:miss|go wrong)\\b)\\b|you (?:lied|liar)\\b|liar\\b|bullshit\\b|how dare\\b|what the (?:hell|fuck) (?:are|do|did|is wrong)\\b"
  + "|i (?:refuse|told you)\\b|i won['’]t(?! (?:be|tell|keep you|forget|let you down|bite)\\b)\\b"
  + "|i['’]m not (?:going(?! to lie\\b)|doing(?! (?:anything|much)\\b)|leaving|letting|asking)\\b|that['’]s (?:not true|a lie|not fair)\\b)", 'iu');

const PEOPLE = 'man|woman|boy|girl|kid|child|teenager|guy|cop|officer|guard|soldier|driver|stranger|attacker|intruder|thief|burglar|prisoner|brother|sister|father|mother|husband|wife|son|daughter';

/**
 * Finds action that is a fight, a threat or a chase, in English. The verbs all
 * have harmless uses ("punches in the code", "shoves the letter in his
 * pocket"), so they count only when done to a person: "him", one of the
 * script's characters by name, or someone the description calls a person.
 */
function fightFinder(names: Iterable<string>): (text: string) => { start: number; end: number } | null {
  // "Her" and "the driver" can also belong to the thing after them: "her suitcase", "the driver door".
  const alone = '(?=\\s*(?:[.,;:!?…—–-]|$)|\\s+(?:in|into|against|off|out|away|back|down|aside|across|on|onto|over|through|to|toward|towards|with|from|under|behind|until|as|and|again|hard|once|twice)\\b)';
  const forms = [...new Set([...names].flatMap((name) => {
    const words = name.split(/\s+/);
    return [name, words[0], words[words.length - 1]];
  }))].filter((form) => /\p{L}{2}/u.test(form) && !PERSON_TITLES.has(form.toLowerCase().replace(/\.$/, '')))
    .sort((a, b) => b.length - a.length).map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const named = forms.length ? `|(?<name>${forms.join('|')})(?![\\p{L}\\p{N}]|['’]s\\b)` : '';
  const person = `(?:him(?![\\p{L}\\p{N}])|each other\\b|one another\\b|her${alone}|(?:his|her|their|\\p{L}+['’]s) (?:face|jaw|nose|throat)\\b`
    + `|(?:the|a|an|his|her|their|another) (?:\\p{L}+ )?(?:${PEOPLE})${alone}${named})`;
  const fights = new RegExp('(?:^|[^\\p{L}\\p{N}])(?:'
    + `(?:slaps|punches|shoves|stabs|strangles|tackles|attacks|ambushes|threatens|wrestles(?: with)?|fights(?: with| off)?|argu(?:es|ing) with|fighting(?: with| off)?|chases(?: after)?|shoots|(?:screams|yells|shouts|snarls|lunges|shoots) at) ${person}(?! (?:\\p{L}+ )?an? (?:\\p{L}+ )?(?:look|glance|smile|grin|wink|glare)\\b)`
    + '|(?:they|and \\p{L}+) (?:argue|fight|struggle|wrestle)\\b(?! (?:back|for|to|with|over|the|their|through)\\b)'
    + '|(?:points|aims|raises|levels) (?:a|an|the|his|her|their) (?:gun|pistol|revolver|rifle|shotgun|knife|weapon)\\b'
    + '|(?:pulls|draws) (?:a|his|her|their) (?:gun|pistol|revolver|rifle|shotgun|weapon)\\b|storms out\\b)', 'giu');
  return (text) => {
    for (const m of text.matchAll(fights)) {
      // Verbs are matched in any case; a name only as one, so "the guard" is not GUARD and "will" is not WILL.
      if (m.groups?.name && !/^\p{Lu}/u.test(m.groups.name)) continue;
      return { start: m.index, end: m.index + m[0].length };
    }
    return null;
  };
}

interface Moment {
  at: number;
  kind: 'described' | 'speaksFirst' | 'tests' | 'conflict';
  who: string;
  text: string;
}

export function firstPagesReport(given: ReportInput): ReportTable {
  const input = { ...given, doc: withoutSuggestionsJSON(given.doc) };
  const printed = given.pageOrder && given.pages;
  const order = given.pageOrder ?? estimatedPages(input.doc, input.timing);
  const inside = (at: number) => (order[at] ?? Infinity) <= PAGES;
  const pageOf = (at: number) => (printed ? given.pages![at] : String(order[at]));
  const passages = passagesOf(input.doc);
  const opening = passages.filter((p) => inside(p.at));
  const scenes = collectReportScenes(input.doc, input.timing);
  const moments: Moment[] = [];

  const cues = new Set(passages.map((p) => p.cue).filter(Boolean));
  const speakersOf = new Map([...cues].map((cue) => [cue, new Set(characterNamesInCue(cue, cues))]));
  let characters = 0;
  let introduced = 0;
  const cast = charactersOf(input, passages);
  for (const [who, names] of cast) {
    const matchers = [...names].map(characterMatcher);
    const described = passages.findIndex((p) => !p.spoken && matchers.some((named) => named(p.text)));
    const speaks = passages.findIndex((p) => speakersOf.get(p.cue)?.has(who));
    // A profile the script never uses is not met by anybody.
    if (described < 0 && speaks < 0) continue;
    characters++;
    const speaksFirst = speaks >= 0 && (described < 0 || speaks < described);
    if (inside(passages[speaksFirst ? speaks : described].at)) introduced++;
    for (const [kind, index] of [['speaksFirst', speaksFirst ? speaks : -1], ['described', described]] as const) {
      const passage = passages[index];
      if (passage && inside(passage.at)) moments.push({ at: passage.at, kind, who, text: passage.text });
    }
  }

  // The writer's own mark, and what reads like conflict: the first of each.
  const marked = scenes.flatMap((scene) => {
    const attrs = input.doc.content?.[scene.nodeIndex]?.attrs;
    // An omitted scene keeps its details, but nobody reads it.
    if (!inside(scene.nodeIndex) || attrs?.omitted === true) return [];
    const { tests } = readSceneDetails(attrs?.[SCENE_DETAILS_ATTR]);
    const tested = Object.entries(tests ?? {}).filter(([, kinds]) => kinds.length).map(([name]) => name);
    return tested.length ? [{ at: scene.nodeIndex, kind: 'tests' as const, who: tested.join(', '), text: scene.heading }] : [];
  })[0];
  const english = !input.language || /^en\b/i.test(input.language);
  const conflicts: Moment[] = marked ? [marked] : [];
  if (english) {
    const findFight = fightFinder([...cast.values()].flatMap((names) => [...names]));
    for (const { text, at, spoken, cue, answers } of opening) {
      const fight = spoken ? null : findFight(text);
      if (!fight && !(answers && REFUSES.test(text))) continue;
      conflicts.push({ at, kind: 'conflict', who: spoken ? `${cue}, ${answers}` : '', text: fight ? lineAt(text, fight.start, fight.end) : text });
      break;
    }
  }
  moments.push(...conflicts);
  const firstConflict = conflicts.length ? conflicts.reduce((a, b) => (b.at < a.at ? b : a)) : null;

  const words = (list: Passage[]) => list.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
  const all = words(opening);
  const share = all > 0 ? `${Math.round((words(opening.filter((p) => p.spoken)) / all) * 100)}%` : '0%';
  const cut = (text: string) => {
    const line = text.replace(/\s+/g, ' ').trim();
    const short = takeCharacters(line, TEXT_MAX);
    return short.length < line.length ? `${short.trimEnd()}…` : line;
  };

  return {
    title: t('messages:reports.firstPages.label'),
    summary: [
      t('messages:reports.firstPages.introduced', { introduced, characters }),
      t('messages:reports.firstPages.dialogue', { share }),
      firstConflict ? t('messages:reports.firstPages.conflictOn', { page: pageOf(firstConflict.at) })
        : english ? t('messages:reports.firstPages.noConflict') : '',
    ].filter(Boolean).join(' · '),
    columns: [
      t('messages:reports.firstPages.columns.page'), t('messages:reports.scenes.columns.scene'),
      t('messages:reports.firstPages.columns.what'), t('messages:reports.characters.columns.character'),
      t('messages:reports.clearance.columns.line'),
    ],
    rows: moments.sort((a, b) => a.at - b.at).map(({ at, kind, who, text }) => [
      pageOf(at), sceneAtNode(scenes, at)?.number ?? '', t(`messages:reports.firstPages.kinds.${kind}`), who, cut(text),
    ]),
    columnShares: [6, 7, 21, 18, 48],
    notes: [
      t('messages:reports.firstPages.about'),
      t(english ? 'messages:reports.firstPages.guess' : 'messages:reports.firstPages.noGuess', {
        path: [t('menu:tools.tools'), t('menu:tools.characterArcs').replace(/(…|\.\.\.)$/, '')].join(' > '),
      }),
      ...(printed ? [] : [t('messages:reports.firstPages.estimated')]),
    ],
  };
}
