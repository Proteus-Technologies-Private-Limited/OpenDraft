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

export const STORYBOARD_ATTR = 'storyboard';

export interface StoryboardFrame {
  id: string;
  assetId: string;
  projectId: string;
  filename: string | null;
  caption: string;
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
export function writeStoryboard(editor: Editor, pos: number, change: (frames: StoryboardFrame[]) => StoryboardFrame[]): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !holdsFrames(node)) throw new Error('The scene heading or shot is gone.');
  const frames = change(readStoryboard(node.attrs[STORYBOARD_ATTR]));
  editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, STORYBOARD_ATTR, storyboardAttr(frames)));
}

/** Where the scene heading or shot holding the frame is now, or null when it is gone. */
export function frameOwner(doc: PmNode, frameId: string): number | null {
  let found: number | null = null;
  doc.forEach((node, pos) => {
    if (found === null && holdsFrames(node) && readStoryboard(node.attrs[STORYBOARD_ATTR]).some((f) => f.id === frameId)) found = pos;
  });
  return found;
}

/**
 * Change the list holding a frame, wherever that scene heading or shot is
 * now: a frame is found by its id, never by where it was when it was drawn.
 */
export function changeFrame(
  editor: Editor, frameId: string, change: (frames: StoryboardFrame[], index: number) => StoryboardFrame[],
): void {
  const pos = frameOwner(editor.state.doc, frameId);
  if (pos === null) throw new Error('The frame is gone.');
  writeStoryboard(editor, pos, (frames) => change(frames, frames.findIndex((f) => f.id === frameId)));
}

/**
 * Follow a position through every change made while something slow (a file
 * picker, an upload) is under way. `current()` is null once the element at it
 * is deleted.
 */
export function followPosition(editor: Editor, pos: number): { current(): number | null; stop(): void } {
  // Followed from just inside the element: an insertion right before it moves it, and only its own deletion covers this point.
  let inside: number | null = pos + 1;
  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (inside === null || !transaction.docChanged) return;
    const mapped = transaction.mapping.mapResult(inside, -1);
    inside = mapped.deletedAcross ? null : mapped.pos;
  };
  editor.on('transaction', follow);
  return { current: () => (inside === null ? null : inside - 1), stop: () => { editor.off('transaction', follow); } };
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
