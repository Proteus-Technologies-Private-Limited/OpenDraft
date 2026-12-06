/**
 * How the script uses its words, for Tools → Analytics → Reports: the words
 * it leans on, scene by scene and speaker by speaker, and the phrases it
 * says more than once — the "again?" a reader notices before the writer does.
 *
 * Only what is read or heard counts: action, dialogue and the like. Scene
 * headings, cues and transitions repeat by design, and the characters' own
 * names are left out of the word list for the same reason.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { collectReportScenes, cueName, type ReportInput } from './scriptReports';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { t } from '../i18n';

/** Words too common to tell anything, in English — the language most scripts are written in. */
const STOP_WORDS = new Set(`
a about above after again against all am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers
herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of
off on once only or other our ours ourselves out over own same she should so some such than that the their
theirs them themselves then there these they this those through to too under until up very was we were what
when where which while who whom why will with would you your yours yourself yourselves im youre dont cant
wont isnt its thats theres hes shes theyre were ive youve weve id youd hed shed wed ill youll hell shell
well yeah oh uh um okay ok got get gets go goes going gonna wanna one two back like just
`.trim().split(/\s+/));

/** The most a report lists; a script's long tail of words used twice says little. */
const MAX_ROWS = 300;
/** The longest and shortest phrases looked for, in words. */
const PHRASE_MAX = 6;
const PHRASE_MIN = 3;

/** Elements written to be read or heard, rather than to label or join. */
const SKIPPED = new Set(['sceneHeading', 'character', 'transition', 'titlePage']);
const DIALOGUE = new Set(['dialogue', 'parenthetical', 'lyrics']);

interface Passage {
  scene: string;
  /** Who says it; empty for action and the like. */
  speaker: string;
  words: string[];
}

let segmenter: Intl.Segmenter | null | undefined;

/** The words of a passage, lower-cased: by the locale's own word breaks where the browser has them. */
export function wordsOf(text: string): string[] {
  if (segmenter === undefined) {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  }
  const raw = segmenter
    ? [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment)
    : text.match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}'’]*/gu) ?? [];
  return raw
    .map((w) => w.replace(/[’']/g, '').toLocaleLowerCase())
    .filter((w) => w && !/^\p{N}+$/u.test(w));
}

/** Every passage the script reads or speaks, with its scene and speaker. */
function passages(doc: JSONContent, input: ReportInput): Passage[] {
  const sceneAt = new Map(collectReportScenes(doc, input.timing).map((s) => [s.nodeIndex, s.number]));
  const out: Passage[] = [];
  let scene = '';
  let speaker = '';
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (type === 'dualDialogue' || type === 'dualDialogueColumn') {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (type === 'character') {
      speaker = cueName(jsonBlockText(node));
      return;
    }
    if (SKIPPED.has(type) || isNonPrintingType(type)) return;
    const isDialogue = DIALOGUE.has(type);
    if (!isDialogue) speaker = '';
    const words = wordsOf(jsonBlockText(node));
    if (words.length) out.push({ scene, speaker: isDialogue ? speaker : '', words });
  };
  (doc.content ?? []).forEach((node, i) => {
    if (sceneAt.has(i)) {
      scene = sceneAt.get(i)!;
      speaker = '';
      return;
    }
    if (node.type === 'sceneHeading') return;
    visit(node);
  });
  return out;
}

/** The words of the characters' names, which the word list leaves out. */
function nameWords(input: ReportInput, found: Passage[]): Set<string> {
  const names = new Set<string>();
  for (const p of found) if (p.speaker) names.add(p.speaker);
  for (const profile of input.characterProfiles) if (profile.name) names.add(profile.name);
  return new Set([...names].flatMap((name) => wordsOf(name)));
}

const sceneList = (scenes: Set<string>) => [...scenes].join(', ');

/** Each word the script leans on: how often, in how many scenes, in dialogue or action, and who says it most. */
export function wordUsageReport(input: ReportInput): ReportTable {
  const found = passages(input.doc, input);
  const names = nameWords(input, found);
  const byWord = new Map<string, { uses: number; dialogue: number; scenes: Set<string>; speakers: Map<string, number> }>();
  let total = 0;
  for (const p of found) {
    for (const word of p.words) {
      if (STOP_WORDS.has(word) || names.has(word) || (word.length < 3 && /^[a-z]+$/.test(word))) continue;
      total++;
      const entry = byWord.get(word) ?? { uses: 0, dialogue: 0, scenes: new Set<string>(), speakers: new Map<string, number>() };
      entry.uses++;
      if (p.scene) entry.scenes.add(p.scene);
      if (p.speaker) {
        entry.dialogue++;
        entry.speakers.set(p.speaker, (entry.speakers.get(p.speaker) ?? 0) + 1);
      }
      byWord.set(word, entry);
    }
  }
  const rows = [...byWord.entries()]
    .filter(([, e]) => e.uses > 1)
    .sort((a, b) => b[1].uses - a[1].uses || a[0].localeCompare(b[0]))
    .slice(0, MAX_ROWS)
    .map(([word, e]) => {
      const [top] = [...e.speakers.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      return [word, e.uses, e.scenes.size, e.dialogue, e.uses - e.dialogue, top ? `${top[0]} (${top[1]})` : ''];
    });
  return {
    title: t('messages:reports.wordUsage.label'),
    summary: t('messages:reports.wordUsage.summary', { words: byWord.size, uses: total }),
    columns: [
      t('messages:reports.wordUsage.columns.word'), t('messages:reports.wordUsage.columns.uses'),
      t('messages:reports.wordUsage.columns.scenes'), t('messages:reports.wordUsage.columns.dialogue'),
      t('messages:reports.wordUsage.columns.action'), t('messages:reports.wordUsage.columns.mostBy'),
    ],
    rows,
  };
}

/**
 * Phrases of three to six words the script uses more than once, longest
 * first; a phrase that only ever comes as part of a longer one is that one.
 */
export function repeatedPhrasesReport(input: ReportInput): ReportTable {
  const found = passages(input.doc, input);
  const counts = new Map<string, { uses: number; scenes: Set<string>; size: number }>();
  for (const p of found) {
    for (let size = PHRASE_MAX; size >= PHRASE_MIN; size--) {
      for (let i = 0; i + size <= p.words.length; i++) {
        const words = p.words.slice(i, i + size);
        if (words.every((w) => STOP_WORDS.has(w))) continue;
        const phrase = words.join(' ');
        const entry = counts.get(phrase) ?? { uses: 0, scenes: new Set<string>(), size };
        entry.uses++;
        if (p.scene) entry.scenes.add(p.scene);
        counts.set(phrase, entry);
      }
    }
  }
  const repeated = [...counts.entries()].filter(([, e]) => e.uses > 1);
  const kept = repeated.filter(([phrase, e]) => !repeated.some(([longer, l]) =>
    l.size > e.size && l.uses === e.uses && ` ${longer} `.includes(` ${phrase} `)));
  const rows = kept
    .sort((a, b) => b[1].uses - a[1].uses || b[1].size - a[1].size || a[0].localeCompare(b[0]))
    .slice(0, MAX_ROWS)
    .map(([phrase, e]) => [phrase, e.uses, sceneList(e.scenes)]);
  return {
    title: t('messages:reports.repeatedPhrases.label'),
    summary: t('messages:reports.repeatedPhrases.summary', { phrases: kept.length }),
    columns: [
      t('messages:reports.repeatedPhrases.columns.phrase'), t('messages:reports.wordUsage.columns.uses'),
      t('messages:reports.repeatedPhrases.columns.sceneNumbers'),
    ],
    rows,
  };
}
