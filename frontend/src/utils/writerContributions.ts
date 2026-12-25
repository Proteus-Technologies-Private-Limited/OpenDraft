/**
 * How much of the script as it stands comes from each writer's draft, for a
 * writer taking over a script and for working out credit.
 *
 * The drafts are put in order, oldest first, and every line of the script is
 * followed back through them (utils/paragraphHistory). A word belongs to the
 * draft it first appeared in on that line, so a line one writer wrote and
 * another trimmed stays the first writer's, less what was added to it. Words
 * of a paragraph that was split or joined are followed too (utils/runOnWords).
 *
 * It counts words. It does not weigh them, and it decides no credit.
 */
import type { JSONContent } from '@tiptap/react';
import type { ReportTable } from '../plugins/registry';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { CONTAINERS } from './elementReports';
import { jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { lineHistories } from './paragraphHistory';
import { diffWords, MOVABLE_TYPES } from './scriptDiff';
import { runOnWords, type NewerWord, type OlderWord } from './runOnWords';
import { cueName } from './scriptStatistics';

/** One line of the script now. Drafts are counted from 0, the oldest; the script now is the last. */
export interface TracedLine {
  type: string;
  text: string;
  sceneNumber: string;
  /** The draft the line was first in, however it read there; for a heading, the draft its scene is from. */
  firstIn: number;
  /** The draft each of its words is from. */
  origins: number[];
}

export interface TracedScript {
  lines: TracedLine[];
  /** The first draft each character has a cue in. */
  characters: Map<string, number>;
}

/** A line's text in one of the drafts that have it. */
interface Sighting {
  draft: number;
  index: number;
  text: string;
}

/** A line rewritten until fewer of its words than this share are left is a new line. */
const KEPT_SHARE = 0.5;

const SPEECH_TYPES = new Set(['dialogue', 'lyrics', 'parenthetical']);

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/** A word as it is compared: a new capital or comma does not make it a new word. */
const wordKey = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '') || word;

/** The script's printed elements, one after another, out of dual dialogue and AV rows. */
function printedLines(doc: JSONContent): JSONContent {
  const flat = (node: JSONContent): JSONContent[] =>
    (CONTAINERS.has(node.type ?? '') ? (node.content ?? []).flatMap(flat) : [node]);
  return {
    type: 'doc',
    content: (withoutSuggestionsJSON(doc).content ?? [])
      .filter((node) => node.type !== 'titlePage' && !isNonPrintingType(node.type))
      .flatMap(flat)
      .filter((node) => jsonBlockText(node).trim() && node.attrs?.omitted !== true),
  };
}

/** Which word of `before` each word of `text` is, or -1 for a new one; null when the line is a new line. */
function keptWords(before: string, text: string): number[] | null {
  const old = wordsOf(before).map(wordKey);
  const now = wordsOf(text).map(wordKey);
  // Part of the line, or the line with more around it, is matched as it stands.
  const within = (whole: string[], part: string[]) => {
    for (let at = 0; at + part.length <= whole.length; at++) if (part.every((word, k) => word === whole[at + k])) return at;
    return -1;
  };
  const cutTo = within(old, now);
  if (cutTo >= 0) return now.map((_, k) => cutTo + k);
  const grownFrom = within(now, old);
  if (grownFrom >= 0) return now.map((_, k) => (k >= grownFrom && k < grownFrom + old.length ? k - grownFrom : -1));
  const result: number[] = [];
  let at = 0;
  let kept = 0;
  for (const part of diffWords(old.join(' '), now.join(' '))) {
    if (!part.text.trim()) continue;
    if (part.kind === 'added') { result.push(-1); continue; }
    if (part.kind === 'same') { result.push(at); kept++; }
    at++;
  }
  return kept < KEPT_SHARE * Math.min(old.length, now.length) ? null : result;
}

/**
 * A heading is not followed when its scene moves: the same place and time head
 * many scenes. Here its scene can tell. When lines of the scene are in an
 * earlier draft, and that draft has the same heading with no other line of the
 * script now claiming it, the heading is from there too.
 */
function followMovedHeadings(drafts: JSONContent[], seen: Sighting[][]): void {
  const now = drafts[drafts.length - 1].content ?? [];
  const isHeading = (node: JSONContent) => node.type === 'sceneHeading';
  const held = drafts.map((doc) => {
    const counts = new Map<string, number>();
    for (const node of doc.content ?? []) {
      if (!isHeading(node)) continue;
      const text = jsonBlockText(node).trim();
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    return counts;
  });
  const claim = ({ draft, text }: Pick<Sighting, 'draft' | 'text'>) => held[draft].set(text, (held[draft].get(text) ?? 0) - 1);
  now.forEach((node, i) => { if (isHeading(node)) seen[i].forEach(claim); });
  now.forEach((node, i) => {
    if (!isHeading(node)) return;
    let sceneFrom = Infinity;
    for (let k = i + 1; k < now.length && !isHeading(now[k]); k++) sceneFrom = Math.min(sceneFrom, seen[k][0].draft);
    const { draft: first, text } = seen[i][0];
    for (let draft = first - 1; draft >= sceneFrom; draft--) {
      if ((held[draft].get(text) ?? 0) <= 0) continue;
      const index = (drafts[draft].content ?? []).findIndex((other) => isHeading(other) && jsonBlockText(other).trim() === text);
      const found = { draft, index, text };
      claim(found);
      seen[i].unshift(found);
    }
  });
}

/** What is known of a line at the newest draft read so far that has it. */
interface LineState extends Sighting {
  origins: number[];
  /** Every text it has had: a line put back the way it was is its first writer's again. */
  earlier: Map<string, number[]>;
}

/** The draft each word is from, for every line of every draft. `trails` has where each line was seen. */
function wordOrigins(drafts: JSONContent[], trails: Array<ReadonlyArray<object>>): number[][][] {
  const states = new Map<object, LineState>();
  const result: number[][][] = [];
  let older: OlderWord[] = [];
  let olderOrigins: number[] = [];
  let olderStart = new Map<number, number>();
  drafts.forEach((doc, draft) => {
    const newer: NewerWord[] = [];
    const newerStart = new Map<number, number>();
    const lines = (doc.content ?? []).map((node, index) => {
      const text = jsonBlockText(node).trim();
      const words = wordsOf(text);
      const before = states.get(trails[draft][index]);
      const kept = before ? keptWords(before.text, text) : null;
      const back = before?.earlier.get(text);
      const origins = back ?? words.map((_, k) => (kept && kept[k] >= 0 ? before!.origins[kept[k]] : draft));
      if (MOVABLE_TYPES.has(node.type ?? '')) {
        const start = before?.draft === draft - 1 ? olderStart.get(before.index) : undefined;
        newerStart.set(index, newer.length);
        words.forEach((word, k) => {
          const known = kept && kept[k] >= 0;
          newer.push({ key: wordKey(word), line: index, from: known && start !== undefined ? start + kept[k] : -1, open: !known && !back });
        });
      }
      return { text, origins, earlier: before?.earlier ?? new Map<string, number[]>() };
    });
    const from = runOnWords(older, newer);
    newer.forEach((word, n) => {
      if (word.open && from[n] >= 0) lines[word.line].origins[n - newerStart.get(word.line)!] = olderOrigins[from[n]];
    });
    lines.forEach((line, index) => {
      line.earlier.set(line.text, line.origins);
      states.set(trails[draft][index], { ...line, draft, index });
    });
    result.push(lines.map((line) => line.origins));
    older = newer;
    olderOrigins = newer.map((word, n) => lines[word.line].origins[n - newerStart.get(word.line)!]);
    olderStart = newerStart;
  });
  return result;
}

/** The lines written in the scene whose heading is at `index`: no heading and no names over speeches. */
function sceneBody(doc: JSONContent, index: number): number[] {
  const nodes = doc.content ?? [];
  const body: number[] = [];
  for (let i = index + 1; i < nodes.length && nodes[i].type !== 'sceneHeading'; i++) {
    if (nodes[i].type !== 'character') body.push(i);
  }
  return body;
}

/** Follow every line of `current` back through `drafts`, oldest first. */
export async function traceScript(drafts: JSONContent[], current: JSONContent): Promise<TracedScript> {
  const all = [...drafts, current].map(printedLines);
  const now = all.length - 1;
  const histories = lineHistories(all[now]);
  for (let d = now - 1; d >= 0; d--) {
    // Let the page paint and take input between full-script comparisons.
    await new Promise((resolve) => setTimeout(resolve, 0));
    histories.add({ hash: String(d), short_hash: '', message: '', date: '', doc: all[d] });
  }

  const origins = wordOrigins(all, all.map((_, d) => histories.trails(now - d)))[now];
  const lineSeen = histories.trails(0).map((trail) =>
    trail.map(({ draft, index, text }) => ({ draft: now - draft, index, text })).reverse());
  const followed = lineSeen.map((seen) => seen[0].draft);
  followMovedHeadings(all, lineSeen);
  const lines = (all[now].content ?? []).map((node, index): TracedLine => {
    const [first] = lineSeen[index];
    let firstIn = first.draft;
    let from = origins[index].map((origin) => (origin === followed[index] ? firstIn : origin));
    if (node.type === 'sceneHeading') {
      // The same heading over a scene with nothing left of the one it had is a new scene's.
      const body = sceneBody(all[now], index).flatMap((i) => origins[i]);
      const oldest = body.reduce((a, b) => Math.min(a, b), now);
      if (body.length && oldest > firstIn && sceneBody(all[firstIn], first.index).length) {
        firstIn = oldest;
        from = from.map((origin) => Math.max(origin, oldest));
      }
    } else {
      firstIn = from.reduce((a, b) => Math.min(a, b), firstIn);
    }
    const number = node.attrs?.sceneNumber;
    return {
      type: node.type ?? '', text: jsonBlockText(node).trim(), origins: from, firstIn,
      sceneNumber: number != null ? String(number).trim() : '',
    };
  });

  const characters = new Map<string, number>();
  all.forEach((doc, d) => {
    for (const node of doc.content ?? []) {
      const name = node.type === 'character' ? cueName(jsonBlockText(node)) : '';
      if (name && !characters.has(name)) characters.set(name, d);
    }
  });
  return { lines, characters };
}

export interface CreditedDraft {
  name: string;
  /** Who wrote it; the draft's own name stands in while this is blank. */
  writer: string;
}

export const CONTRIBUTION_VIEWS = ['writers', 'scenes', 'characters'] as const;
export type ContributionView = (typeof CONTRIBUTION_VIEWS)[number];

const percent = (part: number, whole: number) =>
  formatNumber(whole ? part / whole : 0, { style: 'percent', maximumFractionDigits: 1 });

/** The report: `drafts` names each draft traced, oldest first, the script now last. */
export function contributionReport(script: TracedScript, drafts: CreditedDraft[], view: ContributionView): ReportTable {
  // A writer of several drafts is one writer, however the name was capitalised.
  const writers: Array<{ key: string; name: string; drafts: string[] }> = [];
  const writerOf = drafts.map(({ name, writer }, d) => {
    const given = writer.trim().replace(/\s+/g, ' ');
    const key = given ? `name:${given.toLocaleLowerCase()}` : `draft:${d}`;
    let at = writers.findIndex((w) => w.key === key);
    if (at < 0) at = writers.push({ key, name: given || t('messages:reports.contributions.writerOf', { draft: name }), drafts: [] }) - 1;
    writers[at].drafts.push(name);
    return at;
  });

  const tally = () => writers.map(() => 0);
  const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
  const total = tally();
  const speech = tally();
  const scenesStarted = tally();
  const scenes: Array<{ number: string; heading: string; startedBy: string; words: number[] }> = [];
  const speakers = new Map<string, number[]>();
  let speaker = '';
  let numbered = 0;
  for (const line of script.lines) {
    // A name over a speech is a label, not writing.
    if (line.type === 'character') { speaker = cueName(line.text); continue; }
    if (line.type === 'sceneHeading') {
      const by = writerOf[line.firstIn];
      numbered++;
      scenesStarted[by]++;
      scenes.push({ number: line.sceneNumber || String(numbered), heading: singleLine(line.text), startedBy: writers[by].name, words: tally() });
    } else if (scenes.length === 0) {
      scenes.push({ number: '', heading: t('messages:reports.contributions.beforeFirst'), startedBy: writers[writerOf[line.firstIn]].name, words: tally() });
    }
    const spoken = SPEECH_TYPES.has(line.type);
    if (!spoken) speaker = '';
    const said = spoken && speaker ? speakers.get(speaker) ?? tally() : null;
    if (said) speakers.set(speaker, said);
    for (const origin of line.origins) {
      const w = writerOf[origin];
      total[w]++;
      scenes[scenes.length - 1].words[w]++;
      if (spoken) speech[w]++;
      if (said) said[w]++;
    }
  }

  const words = sum(total);
  const startedBy = t('messages:reports.contributions.columns.startedBy');
  const wordCount = t('messages:reports.characters.columns.words');
  const report = {
    title: t('messages:reports.contributions.label'),
    summary: t('messages:reports.contributions.summary', { words: formatNumber(words) }),
    notes: [
      t('messages:reports.contributions.compared'),
      ...drafts.map(({ name }, d) => `${d + 1}. ${name} — ${writers[writerOf[d]].name}`),
      t('messages:reports.contributions.limits'),
    ],
  };
  const shares = (counts: number[]) => counts.map((n) => percent(n, sum(counts)));

  if (view === 'scenes') {
    return {
      ...report,
      columns: [t('messages:reports.scenes.columns.scene'), t('messages:reports.scenes.columns.heading'), startedBy, wordCount, ...writers.map((w) => w.name)],
      rows: scenes.map((s) => [s.number, s.heading, s.startedBy, sum(s.words), ...shares(s.words)]),
      repeatColumns: 2,
    };
  }
  if (view === 'characters') {
    return {
      ...report,
      columns: [t('messages:reports.characters.columns.character'), startedBy, wordCount, ...writers.map((w) => w.name)],
      rows: [...speakers].sort((a, b) => sum(b[1]) - sum(a[1]) || a[0].localeCompare(b[0]))
        .map(([name, counts]) => [name, writers[writerOf[script.characters.get(name) ?? drafts.length - 1]].name, sum(counts), ...shares(counts)]),
      repeatColumns: 1,
    };
  }
  const introduced = tally();
  for (const name of speakers.keys()) introduced[writerOf[script.characters.get(name) ?? drafts.length - 1]]++;
  return {
    ...report,
    columns: [
      t('messages:reports.contributions.columns.writer'), t('collab:drafts.title'),
      wordCount, t('messages:reports.contributions.columns.share'),
      t('messages:reports.contributions.columns.dialogue'), t('messages:reports.contributions.columns.dialogueShare'),
      t('messages:reports.contributions.columns.other'),
      t('messages:reports.contributions.columns.scenes'), t('messages:reports.contributions.columns.characters'),
    ],
    rows: writers.map((w, i) => ({ w, i })).sort((a, b) => total[b.i] - total[a.i]).map(({ w, i }) => [
      w.name, w.drafts.join(', '), total[i], percent(total[i], words),
      speech[i], percent(speech[i], sum(speech)), total[i] - speech[i],
      scenesStarted[i], introduced[i],
    ]),
  };
}
