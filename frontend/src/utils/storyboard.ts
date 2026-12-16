/**
 * Storyboard frames for a screenplay: pictures with a caption, kept on the
 * scene heading they belong to, or on a shot for frames of that shot. Kept as
 * a node attribute, so they travel with the scene through save, collaboration,
 * cut and paste, and leave the printed page alone.
 *
 * A frame holds an asset reference, never the bytes, as an image node does.
 */
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { uuid } from './uuid';
import { sceneUidOf } from './beatScenes';

export const STORYBOARD_ATTR = 'storyboard';

export interface StoryboardFrame {
  id: string;
  assetId: string;
  projectId: string;
  filename: string | null;
  caption: string;
  /** What the frame shows, for readers who cannot see it (utils/altText). Absent = not described. */
  alt?: string;
  /** Marked as adding nothing a reader would miss. */
  decorative?: boolean;
}

/** The frames in an attribute value, dropping anything that is not one. */
export function readStoryboard(value: unknown): StoryboardFrame[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): StoryboardFrame[] => {
    if (!raw || typeof raw !== 'object') return [];
    const f = raw as Record<string, unknown>;
    if (typeof f.id !== 'string' || typeof f.assetId !== 'string' || !f.assetId || typeof f.projectId !== 'string') return [];
    return [{
      id: f.id,
      assetId: f.assetId,
      projectId: f.projectId,
      filename: typeof f.filename === 'string' ? f.filename : null,
      caption: typeof f.caption === 'string' ? f.caption : '',
      ...(typeof f.alt === 'string' && f.alt ? { alt: f.alt } : {}),
      ...(f.decorative === true ? { decorative: true } : {}),
    }];
  });
}

/** The attribute value for a list of frames: null when there are none. */
export function storyboardAttr(frames: StoryboardFrame[]): StoryboardFrame[] | null {
  return frames.length ? frames : null;
}

/** The TipTap attribute spec the scene heading and the shot share. */
export const storyboardAttribute = {
  default: null,
  keepOnSplit: false,
  parseHTML: (el: HTMLElement) => {
    try {
      return storyboardAttr(readStoryboard(JSON.parse(el.getAttribute('data-storyboard') || 'null')));
    } catch {
      return null;
    }
  },
  renderHTML: (attrs: Record<string, unknown>) => {
    const frames = readStoryboard(attrs[STORYBOARD_ATTR]);
    return frames.length ? { 'data-storyboard': JSON.stringify(frames) } : {};
  },
};

export interface StoryboardShot {
  pos: number;
  text: string;
  frames: StoryboardFrame[];
}

export interface StoryboardScene {
  pos: number;
  heading: string;
  number: string | null;
  frames: StoryboardFrame[];
  shots: StoryboardShot[];
}

/**
 * Every scene in order with its frames and its shots' frames. Shots before
 * the first scene heading are left out: a frame needs a scene to belong to.
 */
export function collectStoryboard(doc: PmNode): StoryboardScene[] {
  const scenes: StoryboardScene[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name === 'sceneHeading') {
      scenes.push({
        pos,
        heading: node.textContent,
        number: node.attrs.sceneNumber ? String(node.attrs.sceneNumber) : null,
        frames: readStoryboard(node.attrs[STORYBOARD_ATTR]),
        shots: [],
      });
    } else if (node.type.name === 'shot' && scenes.length) {
      scenes[scenes.length - 1].shots.push({ pos, text: node.textContent, frames: readStoryboard(node.attrs[STORYBOARD_ATTR]) });
    }
  });
  return scenes;
}

/** How many frames the whole storyboard has. */
export const frameCount = (scenes: StoryboardScene[]) =>
  scenes.reduce((sum, s) => sum + s.frames.length + s.shots.reduce((n, shot) => n + shot.frames.length, 0), 0);

const holdsFrames = (node: PmNode | null | undefined) => node?.type.name === 'sceneHeading' || node?.type.name === 'shot';

/**
 * Rewrite the frames on the scene heading or shot at `pos`. Throws when there
 * is none there, so the caller can tell the writer.
 */
export function writeStoryboard(
  editor: Editor, pos: number, change: (frames: StoryboardFrame[]) => StoryboardFrame[], options: { history?: boolean } = {},
): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !holdsFrames(node)) throw new Error('The scene heading or shot is gone.');
  const frames = change(readStoryboard(node.attrs[STORYBOARD_ATTR]));
  const tr = editor.state.tr.setNodeAttribute(pos, STORYBOARD_ATTR, storyboardAttr(frames));
  if (options.history === false) tr.setMeta('addToHistory', false);
  editor.view.dispatch(tr);
}

/** Where the scene heading or shot holding the frame is now, or null when it is gone. */
export function frameOwner(doc: PmNode, frameId: string): number | null {
  let found: number | null = null;
  // Scene headings and shots in AV cells hold frames too.
  doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (holdsFrames(node) && readStoryboard(node.attrs[STORYBOARD_ATTR]).some((f) => f.id === frameId)) found = pos;
    return !node.isTextblock;
  });
  return found;
}

/**
 * Change the list holding a frame, wherever that scene heading or shot is
 * now: a frame is found by its id, never by where it was when it was drawn.
 */
export function changeFrame(
  editor: Editor, frameId: string, change: (frames: StoryboardFrame[], index: number) => StoryboardFrame[],
  options: { history?: boolean } = {},
): void {
  const pos = frameOwner(editor.state.doc, frameId);
  if (pos === null) throw new Error('The frame is gone.');
  writeStoryboard(editor, pos, (frames) => change(frames, frames.findIndex((f) => f.id === frameId)), options);
}

/** The top-level blocks of a document with where each starts. */
function blocks(doc: PmNode): Array<{ node: PmNode; pos: number }> {
  const out: Array<{ node: PmNode; pos: number }> = [];
  doc.forEach((node, pos) => { out.push({ node, pos }); });
  return out;
}

/** Above this many block pairs to compare, a change is too big to follow an element through. */
const MAX_ALIGNED = 1_000_000;

/**
 * Pairs of blocks that are the same in `a` and `b`, in order: the longest
 * common subsequence, so a run of like blocks (empty shots) pairs up in order.
 */
function alignBlocks(a: PmNode[], b: PmNode[]): Array<[number, number]> {
  const n = a.length;
  const m = b.length;
  const len: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      len[i][j] = a[i].eq(b[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i].eq(b[j])) { pairs.push([i, j]); i++; j++; } else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++;
  }
  return pairs;
}

/**
 * Where the block at `at` is after `before` became `after` in one piece, as a
 * collaborator's change arrives (y-prosemirror replaces the whole document).
 *
 * The blocks both documents share are lined up in order. A block among them
 * is where its partner is. One that changed is found between the shared
 * blocks around it: the same element if that stretch holds as many blocks of
 * its type on both sides, in the same place among them. Otherwise it was
 * deleted, or too much changed to tell, and the answer is null.
 */
export function throughWholeReplace(before: PmNode, after: PmNode, at: number): number | null {
  const a = blocks(before);
  const b = blocks(after);
  const index = a.findIndex((block) => block.pos === at);
  if (index < 0) return null;
  let head = 0;
  while (head < a.length && head < b.length && a[head].node.eq(b[head].node)) head++;
  if (index < head) return b[index].pos;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail].node.eq(b[b.length - 1 - tail].node)) tail++;
  if (index >= a.length - tail) return b[b.length - (a.length - index)].pos;

  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  if (midA.length * midB.length > MAX_ALIGNED) return null;
  const pairs = alignBlocks(midA.map((x) => x.node), midB.map((x) => x.node));
  const target = index - head;
  const matched = pairs.find(([i]) => i === target);
  if (matched) return midB[matched[1]].pos;
  const prev = pairs.filter(([i]) => i < target).pop() ?? [-1, -1];
  const next = pairs.find(([i]) => i > target) ?? [midA.length, midB.length];
  const type = midA[target].node.type;
  const likeA = midA.slice(prev[0] + 1, next[0]).filter((x) => x.node.type === type);
  const likeB = midB.slice(prev[1] + 1, next[1]).filter((x) => x.node.type === type);
  if (likeA.length !== likeB.length) return null;
  const partner = likeB[likeA.findIndex((x) => x.pos === midA[target].pos)];
  // A scene deleted and another written in its place: the two scene ids tell them apart.
  const was = sceneUidOf(midA[target].node.attrs);
  const now = sceneUidOf(partner.node.attrs);
  return was && now && was !== now ? null : partner.pos;
}

/**
 * Where the element at `at` is after a whole-document replace, when it may
 * be inside a block (an AV cell): its block is followed, then the element is
 * found in it at the same place, or by its scene id once the block changed.
 */
function throughWholeReplaceNested(before: PmNode, after: PmNode, at: number): number | null {
  const $at = before.resolve(at);
  if ($at.depth === 0) return throughWholeReplace(before, after, at);
  const top = $at.before(1);
  const moved = throughWholeReplace(before, after, top);
  if (moved === null) return null;
  const block = after.nodeAt(moved)!;
  if (block.eq(before.nodeAt(top)!)) return moved + (at - top);
  const uid = sceneUidOf(before.nodeAt(at)?.attrs);
  if (!uid) return null;
  let found: number | null = null;
  block.descendants((node, pos) => {
    if (found === null && sceneUidOf(node.attrs) === uid) found = moved + 1 + pos;
    return found === null && !node.isTextblock;
  });
  return found;
}

const replacesWholeDoc = (tr: Transaction) => {
  const size = tr.before.content.size;
  return tr.steps.some((step) => step instanceof ReplaceStep && step.from === 0 && step.to === size);
};

/**
 * Follow a position through every change made while something slow (a file
 * picker, an upload) is under way. `current()` is null once the element at it
 * is deleted.
 */
export function followPosition(editor: Editor, pos: number): { current(): number | null; stop(): void } {
  let at: number | null = pos;
  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (at === null || !transaction.docChanged) return;
    if (replacesWholeDoc(transaction)) {
      at = throughWholeReplaceNested(transaction.before, transaction.doc, at);
      return;
    }
    // Followed from just inside the element: an insertion right before it moves it, and only its own deletion covers this point.
    const mapped = transaction.mapping.mapResult(at + 1, -1);
    at = mapped.deletedAcross ? null : mapped.pos - 1;
  };
  editor.on('transaction', follow);
  return { current: () => at, stop: () => { editor.off('transaction', follow); } };
}

/** Move the frame at `from` to `to` in a copy of the list. */
export function moveFrame(frames: StoryboardFrame[], from: number, to: number): StoryboardFrame[] {
  if (to < 0 || to >= frames.length || from === to) return frames;
  const next = frames.slice();
  const [frame] = next.splice(from, 1);
  next.splice(to, 0, frame);
  return next;
}

/** The frames in a stored node's attributes, for the code that packs and remaps assets. */
export function storyboardFramesIn(attrs: Record<string, unknown> | null | undefined): StoryboardFrame[] {
  return attrs ? readStoryboard(attrs[STORYBOARD_ATTR]) : [];
}

/** The pasted blocks, with new ids for frames whose ids the script already has. */
export function freshFrameIds(content: Fragment, taken: ReadonlySet<string>): Fragment {
  let changed = false;
  const nodes: PmNode[] = [];
  content.forEach((node) => {
    const frames = holdsFrames(node) ? readStoryboard(node.attrs[STORYBOARD_ATTR]) : [];
    if (frames.some((f) => taken.has(f.id))) {
      changed = true;
      const renamed = frames.map((f) => (taken.has(f.id) ? { ...f, id: uuid() } : f));
      nodes.push(node.type.create({ ...node.attrs, [STORYBOARD_ATTR]: renamed }, node.content, node.marks));
    } else {
      nodes.push(node);
    }
  });
  return changed ? Fragment.fromArray(nodes) : content;
}

/**
 * A pasted scene or shot gets its frames under new ids: a frame is found by
 * its id (frameOwner), so a copy sharing them would be edited in place of the
 * original. A drag that moves text keeps them, as the original goes.
 */
export function storyboardPastePlugin(): Plugin {
  return new Plugin({
    key: new PluginKey('storyboardPaste'),
    props: {
      transformPasted: (slice, view) => {
        if (view.dragging?.move) return slice;
        const taken = new Set<string>();
        view.state.doc.forEach((node) => {
          if (holdsFrames(node)) for (const f of readStoryboard(node.attrs[STORYBOARD_ATTR])) taken.add(f.id);
        });
        if (taken.size === 0) return slice;
        const content = freshFrameIds(slice.content, taken);
        return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
      },
    },
  });
}
