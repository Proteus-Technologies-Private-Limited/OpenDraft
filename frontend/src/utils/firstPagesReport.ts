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
const holds = (outer: Set<string>, inner: Set<string>) => inner.size > 0 && [...inner].every((word) => outer.has(word));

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
    const words = wordsIn(name);
    const same = [...speakers].filter((speaker) => holds(words, wordsIn(speaker)) || holds(wordsIn(speaker), words));
    // "MAN" could be either of MAN #1 and MAN #2, so it stays a character of its own.
    if (same.length === 1) out.get(same[0])!.add(name);
    else out.set(name, new Set([name]));
  }
  return out;
}

/** How a speech that pushes back starts, in English. */
const REFUSES = new RegExp("^[\\s\"“'‘(—–-]*(?:"
  + "no(?![\\p{L}\\p{N}'’])(?!,? (?:problem|worries|thanks|thank you|idea|doubt|kidding|way))"
  + "|nope\\b|never(?! mind)\\b|absolutely not\\b|like hell\\b|over my dead body\\b|forget it\\b|not a chance\\b"
  + "|don['’]t(?! worry| mention)\\b|stop\\b|shut up\\b|get (?:out|off|away|lost)\\b|back off\\b|let (?:me|go|him|her) (?:go|of)\\b|leave (?:me|him|her|us|them) alone\\b"
  + "|you can['’]t\\b|you (?:lied|liar)\\b|liar\\b|bullshit\\b|how dare\\b|what the (?:hell|fuck)\\b"
  + "|i (?:won['’]t|refuse|told you)\\b|i['’]m not (?:going|doing|leaving|letting|asking)\\b|that['’]s (?:not true|a lie|not fair)\\b)", 'iu');

/** Action that is a fight, a threat or a chase, in English. */
const FIGHTS = new RegExp('\\b(?:slaps|punches|shoves|stabs|strangles|tackles|attacks|ambush(?:es)?|threatens|argu(?:es?|ing)|wrestles?'
  + '|fight(?:s|ing)?(?! (?:back )?(?:the |her |his |their )?(?:tears|sleep|smile|yawn|laugh|urge))'
  + '|shoots (?:at|him|her|them)(?! an? )|(?:screams?|yells?|shouts?|snarls?|lunges?) at'
  + '|(?:points?|aims?|raises?|pulls?|draws?) (?:a|an|the|his|her|their) (?:gun|pistol|revolver|rifle|shotgun|knife|weapon)|storms out)\\b', 'iu');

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
  for (const [who, names] of charactersOf(input, passages)) {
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
    if (!inside(scene.nodeIndex)) return [];
    const { tests } = readSceneDetails(input.doc.content?.[scene.nodeIndex]?.attrs?.[SCENE_DETAILS_ATTR]);
    const tested = Object.entries(tests ?? {}).filter(([, kinds]) => kinds.length).map(([name]) => name);
    return tested.length ? [{ at: scene.nodeIndex, kind: 'tests' as const, who: tested.join(', '), text: scene.heading }] : [];
  })[0];
  const english = !input.language || /^en\b/i.test(input.language);
  const conflicts: Moment[] = marked ? [marked] : [];
  if (english) {
    for (const { text, at, spoken, cue, answers } of opening) {
      const fight = spoken ? null : FIGHTS.exec(text);
      if (!fight && !(answers && REFUSES.test(text))) continue;
      conflicts.push({ at, kind: 'conflict', who: spoken ? `${cue}, ${answers}` : '', text: fight ? lineAt(text, fight.index, fight.index + fight[0].length) : text });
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
