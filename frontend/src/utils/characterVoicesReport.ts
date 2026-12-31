/**
 * Character Voices, for Tools → Analytics → Reports: how two characters talk,
 * side by side. How long their speeches and sentences are, the words only one
 * of them uses, and every line they have, scene by scene.
 *
 * It reads the script as it prints: pending suggestions and omitted scenes are
 * left out. Only what is spoken counts, so sung lyrics and parentheticals do not.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { CONTAINERS } from './elementReports';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { ABBREVIATION, collectReportScenes, countWords, cueName, type ReportInput } from './scriptReports';
import { nameWords, tokensOf } from './wordUsage';

/** The most words listed for each character; the rest are counted. */
const MAX_WORDS = 40;

interface Speech {
  /** Index of the scene's heading among the top-level nodes, -1 before the first scene. */
  scene: number;
  text: string;
}

/** Every speaker's speeches in script order. A speech is all that is said under one cue. */
function collectVoices(doc: JSONContent): Map<string, Speech[]> {
  const voices = new Map<string, Speech[]>();
  let scene = -1;
  let omitted = false;
  let speaker = '';
  let speech: Speech | null = null;
  const visit = (node: JSONContent) => {
    const type = node.type || '';
    if (CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (isNonPrintingType(type) || type === 'parenthetical' || type === 'lyrics') return;
    if (type === 'character') {
      speaker = cueName(jsonBlockText(node));
      speech = null;
    } else if (type !== 'dialogue') {
      speaker = '';
    } else if (speaker && !omitted) {
      const text = jsonBlockText(node).replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (speech) {
        // Carried on after a parenthetical.
        speech.text += ` ${text}`;
        return;
      }
      speech = { scene, text };
      voices.set(speaker, [...(voices.get(speaker) ?? []), speech]);
    }
  };
  (doc.content ?? []).forEach((node, i) => {
    if (node.type === 'sceneHeading' && jsonBlockText(node).trim()) {
      scene = i;
      omitted = node.attrs?.omitted === true;
    }
    if (node.type !== 'titlePage') visit(node);
  });
  return voices;
}

const wordsIn = (speeches: Speech[]) => speeches.reduce((n, s) => n + countWords(s.text), 0);

/** Speakers, the one with the most to say first. */
const ranked = (voices: Map<string, Speech[]>): string[] => [...voices]
  .map(([name, speeches]) => ({ name, words: wordsIn(speeches) }))
  .sort((a, b) => b.words - a.words || a.name.localeCompare(b.name))
  .map(({ name }) => name);

export const voiceSpeakers = (doc: JSONContent): string[] => ranked(collectVoices(withoutSuggestionsJSON(doc)));

/** The two to compare: those chosen, where they still speak, or else the two with the most to say. */
export function voicePair(speakers: string[], chosen?: readonly string[]): string[] {
  const kept = (chosen ?? []).map((name) => (speakers.includes(name) ? name : null));
  const free = speakers.filter((name) => !kept.includes(name));
  return [0, 1].map((i) => kept[i] ?? free.shift()).filter((name) => name !== undefined);
}

/** Closing marks with any quotes after them; a full stop inside "3.5" or "a.m" is not one. */
const SENTENCE_END = /[.!?…؟।॥۔]+["”’'»)\]]*(?=\s|$)|[。！？]+/gu;

/** The sentences of a speech. "Mr." does not end one, nor does a pause that carries on: "I... don't know." */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  const take = (to: number) => {
    const sentence = text.slice(from, to).trim();
    if (/[\p{L}\p{N}]/u.test(sentence)) out.push(sentence);
    from = to;
  };
  for (const mark of text.matchAll(SENTENCE_END)) {
    const end = mark.index + mark[0].length;
    if (/^[.…]/.test(mark[0]) && (ABBREVIATION.test(text.slice(from, end)) || /^\s+\p{Ll}/u.test(text.slice(end)))) continue;
    take(end);
  }
  take(text.length);
  return out;
}

/** How often each word is said, by the form it is counted under, with how it is written. */
function vocabulary(speeches: Speech[], names: Set<string>): Map<string, { written: string; uses: number }> {
  const out = new Map<string, { written: string; uses: number }>();
  for (const { word, written, capital } of speeches.flatMap((s) => tokensOf(s.text))) {
    if (capital && names.has(word)) continue;
    const entry = out.get(word) ?? { written, uses: 0 };
    entry.uses++;
    out.set(word, entry);
  }
  return out;
}

function onlyIn(own: ReturnType<typeof vocabulary>, other: ReturnType<typeof vocabulary>): string {
  const words = [...own].filter(([word]) => !other.has(word)).map(([, entry]) => entry)
    .sort((a, b) => b.uses - a.uses || a.written.localeCompare(b.written));
  const list = words.slice(0, MAX_WORDS).map(({ written, uses }) => (uses > 1 ? `${written} (${uses})` : written)).join(', ');
  return words.length > MAX_WORDS ? `${list}, +${words.length - MAX_WORDS}` : list;
}

const average = (total: number, of: number) => (of ? Math.round((total / of) * 10) / 10 : 0);

export function characterVoicesReport(input: ReportInput): ReportTable {
  const doc = withoutSuggestionsJSON(input.doc);
  const voices = collectVoices(doc);
  const speakers = ranked(voices);
  const pair = voicePair(speakers, input.voicePair);
  const title = t('messages:reports.characterVoices.label');
  const first = t('messages:reports.characterVoices.columns.compared');
  if (pair.length < 2) return { title, summary: t('messages:reports.characterVoices.empty'), columns: [first, ...pair], rows: [] };

  const names = nameWords(input, speakers);
  const sides = pair.map((name) => {
    const speeches = voices.get(name)!;
    const lengths = speeches.flatMap((s) => sentencesOf(s.text))
      .map((s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length);
    return { speeches, words: wordsIn(speeches), lengths, vocabulary: vocabulary(speeches, names) };
  });
  const [a, b] = sides;
  const row = (label: string, of: (side: typeof a) => string | number) => [label, of(a), of(b)];
  const linesIn = (scene: number) => (side: typeof a) => side.speeches.filter((s) => s.scene === scene).map((s) => s.text).join('\n\n');

  const headings = new Map(collectReportScenes(doc, input.timing).map((s) => [s.nodeIndex, `${s.number}. ${s.heading}`]));
  const scenes = [...new Set(sides.flatMap((side) => side.speeches.map((s) => s.scene)))].sort((x, y) => x - y);

  return {
    title,
    columns: [first, ...pair],
    rows: [
      row(t('messages:reports.characters.columns.speeches'), (s) => s.speeches.length),
      row(t('messages:reports.characters.columns.words'), (s) => s.words),
      row(t('messages:reports.characterVoices.perSpeech'), (s) => average(s.words, s.speeches.length)),
      row(t('messages:reports.characterVoices.perSentence'), (s) => average(s.lengths.reduce((n, l) => n + l, 0), s.lengths.length)),
      row(t('messages:reports.characterVoices.longest'), (s) => s.lengths.reduce((most, l) => Math.max(most, l), 0)),
      [t('messages:reports.characterVoices.onlyWords'), onlyIn(a.vocabulary, b.vocabulary), onlyIn(b.vocabulary, a.vocabulary)],
      ...scenes.map((scene) => row(headings.get(scene) ?? t('messages:reports.characterVoices.beforeScenes'), linesIn(scene))),
    ],
    columnShares: [20, 40, 40],
    notes: [t('messages:reports.characterVoices.note')],
  };
}
