/**
 * Every line's history through the script's checkpoints (Version History),
 * for lines still in the script and lines cut from it.
 *
 * A line has no identity of its own that survives a checkpoint, so it is
 * followed the way the version comparison follows it: each checkpoint is
 * aligned with the next newer one (matchLines), starting from the script as it
 * is now. The line the alignment pairs with it, unchanged, edited or moved, is
 * the same line at that checkpoint. Step by step, so a line rewritten several
 * times is still followed. A line an older checkpoint has and the newer one
 * does not was cut between them; when the same words had come back since, it is
 * that line with a gap in its history, not two lines.
 */
import type { JSONContent } from '@tiptap/react';
import { computeScriptDiff, lineComparer, MAX_PAIR_CELLS, MOVABLE_TYPES } from './scriptDiff';
import { jsonBlockText } from './nodeText';

export interface Checkpoint {
  hash: string;
  short_hash: string;
  message: string;
  date: string;
  /** The script at that checkpoint; null when it was not part of it. */
  doc: JSONContent | null;
}

export type CheckpointInfo = Omit<Checkpoint, 'doc'>;

export interface ParagraphRevision {
  checkpoint: CheckpointInfo;
  /** The paragraph as it was, to restore. */
  node: JSONContent;
  text: string;
  /** The scene it was in, when it has since moved to another. */
  movedFrom: string | null;
  /** The line was cut after this checkpoint and brought back later. */
  cutAfter: boolean;
  /** How many older checkpoints held the same text after this one. */
  alsoIn: number;
}

export interface ParagraphHistory {
  /** Each different text or place the paragraph had, newest first, not counting the newest. */
  revisions: ParagraphRevision[];
  /** The newest checkpoint the paragraph was not in yet, if any was read. */
  addedAfter: CheckpointInfo | null;
}

export interface CutLine {
  node: JSONContent;
  text: string;
  /** Its earlier texts, before the one it was cut with. */
  history: ParagraphHistory;
}

/** Lines cut together: neighbours in the last checkpoint that had them. */
export interface CutPassage {
  id: string;
  /** The newest checkpoint that still had the passage. */
  lastIn: CheckpointInfo;
  /** The scene it was in; null when the passage starts with its own heading. */
  scene: string | null;
  /** Who spoke, when the passage starts inside a speech whose cue was kept. */
  cue: JSONContent | null;
  lines: CutLine[];
  /** Where it was: after this top-level block of today's script (-1: at the top). */
  after: number;
}

/** Words two lines must share to be the same line when both its place and its
 *  text changed. Higher than for a line edited where it stood. */
const MOVED_EDIT_SIMILARITY = 0.6;
/** Shorter lines than this are too common to recognise away from their place. */
const MIN_OWN_WORDS = 4;

/** Elements that belong to the cue before them. */
const SPEECH_TYPES = new Set(['dialogue', 'parenthetical', 'lyrics']);

const textOf = (node: JSONContent) => jsonBlockText(node).trim();
const blocksOf = (doc: JSONContent) => doc.content ?? [];
const keyOf = (node: JSONContent) => `${node.type}\u0000${textOf(node)}`;

/** The key's only holder among `indexes`; keys held twice are left out. */
function uniqueByKey(indexes: number[], keyAt: (index: number) => string): Map<string, number> {
  const seen = new Map<string, number>();
  const repeated = new Set<string>();
  for (const i of indexes) {
    const key = keyAt(i);
    if (seen.has(key)) repeated.add(key);
    seen.set(key, i);
  }
  for (const key of repeated) seen.delete(key);
  return seen;
}

/**
 * Where each top-level block of `newer` sat in the older draft, or -1 when it
 * was not there. The version comparison's pairs, plus three it leaves as one
 * line deleted and another added:
 *
 * - a line both moved and edited, when it is clearly the best match;
 * - a line rewritten until it shares few words: between the same stationary
 *   neighbours, as many of each and of the same elements are the same lines
 *   rewritten, in order;
 * - the short lines beside a moved one (its cue, a "Yes."), which moved with it.
 */
export function matchLines(older: JSONContent, newer: JSONContent): number[] {
  const oldBlocks = blocksOf(older);
  const newBlocks = blocksOf(newer);
  const oldOf = new Array<number>(newBlocks.length).fill(-1);
  const taken = new Array<boolean>(oldBlocks.length).fill(false);
  const moved: number[] = [];
  const pair = (oldIndex: number, newIndex: number) => { oldOf[newIndex] = oldIndex; taken[oldIndex] = true; };
  for (const b of computeScriptDiff(older, newer).blocks) {
    if (b.oldIndex < 0 || b.newIndex < 0) continue;
    pair(b.oldIndex, b.newIndex);
    if (b.type === 'moved') moved.push(b.newIndex);
  }

  const free = (blocks: JSONContent[], isFree: (i: number) => boolean) =>
    blocks.flatMap((node, i) => (isFree(i) && MOVABLE_TYPES.has(node.type ?? '') ? [i] : []));
  const removed = free(oldBlocks, (i) => !taken[i]);
  const added = free(newBlocks, (i) => oldOf[i] < 0);
  if (removed.length * added.length <= MAX_PAIR_CELLS) {
    const score = lineComparer(removed.map((i) => textOf(oldBlocks[i])), added.map((i) => textOf(newBlocks[i])), MIN_OWN_WORDS);
    // The best match on both sides, and no other as good on either.
    const best = (count: number, scoreAt: (k: number) => number) => {
      let at = -1, top = 0, tied = false;
      for (let k = 0; k < count; k++) {
        const value = scoreAt(k);
        if (value > top) { at = k; top = value; tied = false; } else if (value === top) tied = true;
      }
      return top >= MOVED_EDIT_SIMILARITY && !tied ? at : -1;
    };
    const scoreOf = (r: number, a: number) =>
      (oldBlocks[removed[r]].type === newBlocks[added[a]].type ? score(r, a) ?? 0 : 0);
    const bestOld = added.map((_, a) => best(removed.length, (r) => scoreOf(r, a)));
    removed.forEach((oldIndex, r) => {
      const a = best(added.length, (k) => scoreOf(r, k));
      if (a < 0 || bestOld[a] !== r) return;
      pair(oldIndex, added[a]);
      moved.push(added[a]);
    });
  }

  // A cue goes with its speech: the same name over other words is another cue.
  const speaks = (node: JSONContent | undefined) => SPEECH_TYPES.has(node?.type ?? '');
  oldOf.forEach((o, n) => {
    if (o < 0 || newBlocks[n].type !== 'character' || !speaks(oldBlocks[o + 1]) || !speaks(newBlocks[n + 1])) return;
    if (oldOf[n + 1] === o + 1) return;
    oldOf[n] = -1;
    taken[o] = false;
  });

  // A moved line is no landmark for what is left, nor are the lines that went with it.
  const strays = new Set(moved);
  for (const newIndex of moved) {
    for (const step of [-1, 1]) {
      for (let o = oldOf[newIndex] + step, n = newIndex + step;
        o >= 0 && o < oldBlocks.length && n >= 0 && n < newBlocks.length
        && !taken[o] && oldOf[n] < 0 && keyOf(oldBlocks[o]) === keyOf(newBlocks[n]);
        o += step, n += step) { pair(o, n); strays.add(n); }
    }
  }

  // The gaps between lines that stayed where they were.
  let [oldFrom, newFrom] = [0, 0];
  for (let n = 0; n <= newBlocks.length; n++) {
    const end = n === newBlocks.length;
    if (!end && (oldOf[n] < oldFrom || strays.has(n))) continue;
    const oldTo = end ? oldBlocks.length : oldOf[n];
    const gone: number[] = [];
    for (let i = oldFrom; i < oldTo; i++) if (!taken[i]) gone.push(i);
    const fresh: number[] = [];
    for (let i = newFrom; i < n; i++) if (oldOf[i] < 0) fresh.push(i);
    if (gone.length === fresh.length && gone.every((o, k) => oldBlocks[o].type === newBlocks[fresh[k]].type)) {
      gone.forEach((o, k) => pair(o, fresh[k]));
    }
    [oldFrom, newFrom] = [oldTo + 1, n + 1];
  }
  return oldOf;
}

/** One line at one draft. Draft 0 is the script now, 1 the newest checkpoint. */
interface Sighting {
  draft: number;
  index: number;
  node: JSONContent;
  text: string;
  /** The heading of the scene it was in; null in a heading itself. */
  scene: Line | null;
  sceneText: string;
}

interface Line {
  /** Newest first. */
  seen: Sighting[];
  /** The newest draft it was missing from, going back from the last sighting. */
  missingFrom: number | null;
}

const sightingIn = (line: Line, draft: number) => line.seen.find((s) => s.draft === draft)!;

/** A line cut and brought back is told by its words, so it needs some of its own. */
const recognisable = (node: JSONContent) =>
  (MOVABLE_TYPES.has(node.type ?? '') || node.type === 'sceneHeading')
  && textOf(node).split(/\s+/).length >= MIN_OWN_WORDS - 1;

/** Cues and directions left behind by a speech are not worth listing as cut. */
const LABEL_TYPES = new Set(['character', 'parenthetical']);

/**
 * Follows every line back one checkpoint at a time, newest first, so the dialog
 * can show what it has found while older checkpoints are still loading. `add`
 * returns false once the trail ends: the script was not in the checkpoint.
 */
export function lineHistories(current: JSONContent) {
  const checkpoints: CheckpointInfo[] = [];
  const checkpointOf = (draft: number): CheckpointInfo | null => checkpoints[draft - 1] ?? null;
  const drafts: Line[][] = [];
  const cutLines: Line[] = [];
  const missing = new Set<Line>();
  let newer = current;
  let open = true;

  /** Records the draft's lines, giving each block the line `lineAt` names. */
  const record = (doc: JSONContent, draft: number, lineAt: (index: number) => Line) => {
    let scene: Line | null = null;
    let sceneText = '';
    drafts.push(blocksOf(doc).map((node, index) => {
      const line = lineAt(index);
      const text = textOf(node);
      const heading = node.type === 'sceneHeading';
      if (heading) { scene = line; sceneText = text; }
      line.seen.push({ draft, index, node, text, scene: heading ? null : scene, sceneText: heading ? '' : sceneText });
      line.missingFrom = null;
      missing.delete(line);
      return line;
    }));
  };
  const lose = (line: Line, draft: number) => { line.missingFrom = draft; missing.add(line); };
  record(current, 0, () => ({ seen: [], missingFrom: null }));

  /** The missing lines an older draft has again, for its unmatched blocks. */
  const returned = (blocks: JSONContent[], unmatched: number[]): Map<number, Line> => {
    const found = new Map<number, Line>();
    const candidates = [...missing];
    const lastOf = (line: Line) => line.seen[line.seen.length - 1];
    const byKey = uniqueByKey(candidates.map((_, i) => i), (i) => keyOf(lastOf(candidates[i]).node));
    const isFree = new Set(unmatched);
    const claimed = new Set<Line>();
    const claim = (index: number, line: Line) => { found.set(index, line); isFree.delete(index); claimed.add(line); };
    for (const [key, index] of uniqueByKey(unmatched, (i) => keyOf(blocks[i]))) {
      const at = byKey.get(key);
      if (at !== undefined && recognisable(blocks[index])) claim(index, candidates[at]);
    }
    // The short lines beside it came back with it.
    for (const [index, line] of [...found]) {
      const last = lastOf(line);
      for (const step of [-1, 1]) {
        for (let i = index + step, j = last.index + step; isFree.has(i); i += step, j += step) {
          const beside = drafts[last.draft][j];
          if (!beside || !missing.has(beside) || claimed.has(beside) || keyOf(lastOf(beside).node) !== keyOf(blocks[i])) break;
          claim(i, beside);
        }
      }
    }
    return found;
  };

  const historyOf = (line: Line): ParagraphHistory => {
    const revisions: ParagraphRevision[] = [];
    let last = line.seen[0];
    let shown = last;
    for (const s of line.seen.slice(1)) {
      const cutAfter = s.draft - last.draft > 1;
      const moved = s.scene !== last.scene && s.sceneText !== last.sceneText && !!s.sceneText;
      if (cutAfter || moved || s.text !== shown.text) {
        revisions.push({
          checkpoint: checkpointOf(s.draft)!, node: s.node, text: s.text,
          movedFrom: moved ? s.sceneText : null, cutAfter, alsoIn: 0,
        });
        shown = s;
      } else if (revisions.length) {
        revisions[revisions.length - 1].alsoIn++;
      }
      last = s;
    }
    return { revisions, addedAfter: line.missingFrom === null ? null : checkpointOf(line.missingFrom) };
  };

  /** After which line of the script now a line cut from that draft belongs: the
   *  nearest one before it still there, rather one that has not changed scene. */
  const placeOf = (draft: number, index: number): number => {
    const beside = drafts[draft];
    const nowAt = (i: number, sameScene: boolean): number | null => {
      const [now] = beside[i].seen;
      if (now.draft !== 0) return null;
      return !sameScene || now.scene === sightingIn(beside[i], draft).scene ? now.index : null;
    };
    for (const sameScene of [true, false]) {
      for (let i = index - 1; i >= 0; i--) {
        const at = nowAt(i, sameScene);
        if (at !== null) return at;
      }
      for (let i = index + 1; i < beside.length; i++) {
        const at = nowAt(i, sameScene);
        if (at !== null) return at - 1;
      }
    }
    return blocksOf(current).length - 1;
  };

  return {
    add({ doc, ...checkpoint }: Checkpoint): boolean {
      if (!open) return false;
      checkpoints.push(checkpoint);
      const draft = checkpoints.length;
      const newerLines = drafts[draft - 1];
      if (!doc) {
        for (const line of newerLines) lose(line, draft);
        open = false;
        return false;
      }
      const lines = new Map<number, Line>();
      const lost: Line[] = [];
      matchLines(doc, newer).forEach((oldIndex, newIndex) => {
        if (oldIndex >= 0) lines.set(oldIndex, newerLines[newIndex]);
        else lost.push(newerLines[newIndex]);
      });
      const blocks = blocksOf(doc);
      // Before the lines this draft lost: the comparison just ruled those out.
      const back = returned(blocks, blocks.flatMap((_, i) => (lines.has(i) ? [] : [i])));
      for (const line of lost) lose(line, draft);
      record(doc, draft, (index) => {
        const known = lines.get(index) ?? back.get(index);
        if (known) return known;
        const cut: Line = { seen: [], missingFrom: null };
        cutLines.push(cut);
        return cut;
      });
      newer = doc;
      return true;
    },

    /** The history of the block at `index` of the script as it is now. */
    line: (index: number): ParagraphHistory | null => {
      const line = drafts[0][index];
      return line ? historyOf(line) : null;
    },

    /** For each block of a draft, everywhere its line was seen, newest first: draft 0 is
     *  the script now, 1 the first checkpoint added. The same line has the same array in every draft. */
    trails: (draft: number): Array<ReadonlyArray<{ draft: number; index: number; text: string }>> =>
      drafts[draft].map((line) => line.seen),

    /** What was cut, the most recent cut first, in script order within one. */
    cuts: (): CutPassage[] => {
      const passages: Line[][] = [];
      let run: Line[] = [];
      // Lines were recorded newest draft first, in script order within a draft.
      for (const line of cutLines) {
        const here = line.seen[0];
        const before = run[run.length - 1]?.seen[0];
        if (before && before.draft === here.draft && before.index + 1 === here.index && here.node.type !== 'sceneHeading') {
          run.push(line);
        } else {
          run = [line];
          passages.push(run);
        }
      }
      return passages.flatMap((all) => {
        const lines = all.filter((line) => line.seen[0].text);
        if (lines.every((line) => LABEL_TYPES.has(line.seen[0].node.type ?? ''))) return [];
        const first = lines[0].seen[0];
        let after = placeOf(first.draft, first.index);
        // A whole scene goes between scenes, not into the middle of one.
        if (first.node.type === 'sceneHeading') {
          const now = blocksOf(current);
          while (after + 1 < now.length && now[after + 1].type !== 'sceneHeading') after++;
        }
        const blocks = drafts[first.draft];
        let cue: JSONContent | null = null;
        for (let i = first.index; i >= 0 && SPEECH_TYPES.has(sightingIn(blocks[i], first.draft).node.type ?? ''); i--) {
          const before = i > 0 ? sightingIn(blocks[i - 1], first.draft).node : null;
          if (before?.type === 'character') cue = before;
        }
        return [{
          id: `${first.draft}:${first.index}`,
          lastIn: checkpointOf(first.draft)!,
          scene: first.sceneText || null,
          cue,
          lines: lines.map((line) => ({ node: line.seen[0].node, text: line.seen[0].text, history: historyOf(line) })),
          after,
        }];
      });
    },
  };
}
