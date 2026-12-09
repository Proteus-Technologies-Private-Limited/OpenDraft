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

/**
 * Where a strip of frames lives: a scene by its uid, or a shot by its place
 * among that scene's shots. `pos` is only the fallback for a heading with no
 * uid, since a position goes stale as soon as the script is edited.
 */
export interface StoryboardTarget {
  pos: number;
  sceneUid: string | null;
  shot: number | null;
}

export interface StoryboardShot {
  pos: number;
  target: StoryboardTarget;
  text: string;
  frames: StoryboardFrame[];
}

export interface StoryboardScene {
  pos: number;
  target: StoryboardTarget;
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
      const sceneUid = typeof node.attrs.sceneUid === 'string' && node.attrs.sceneUid ? node.attrs.sceneUid : null;
      scenes.push({
        pos,
        target: { pos, sceneUid, shot: null },
        heading: node.textContent,
        number: node.attrs.sceneNumber ? String(node.attrs.sceneNumber) : null,
        frames: readStoryboard(node.attrs[STORYBOARD_ATTR]),
        shots: [],
      });
    } else if (node.type.name === 'shot' && scenes.length) {
      const scene = scenes[scenes.length - 1];
      scene.shots.push({
        pos,
        target: { pos, sceneUid: scene.target.sceneUid, shot: scene.shots.length },
        text: node.textContent,
        frames: readStoryboard(node.attrs[STORYBOARD_ATTR]),
      });
    }
  });
  return scenes;
}

/** How many frames the whole storyboard has. */
export const frameCount = (scenes: StoryboardScene[]) =>
  scenes.reduce((sum, s) => sum + s.frames.length + s.shots.reduce((n, shot) => n + shot.frames.length, 0), 0);

/** Where the target is in `doc` now, or null when it is gone. */
export function findStoryboardTarget(doc: PmNode, target: StoryboardTarget): number | null {
  if (!target.sceneUid) {
    const node = doc.nodeAt(target.pos);
    return node?.type.name === (target.shot === null ? 'sceneHeading' : 'shot') ? target.pos : null;
  }
  const scene = collectStoryboard(doc).find((s) => s.target.sceneUid === target.sceneUid);
  if (!scene) return null;
  if (target.shot === null) return scene.pos;
  return scene.shots[target.shot]?.pos ?? null;
}

/**
 * Rewrite the frames on the scene heading or shot the target names, wherever
 * it is now. Throws when it is gone, so the caller can tell the writer.
 */
export function writeStoryboard(editor: Editor, target: StoryboardTarget, change: (frames: StoryboardFrame[]) => StoryboardFrame[]): void {
  const pos = findStoryboardTarget(editor.state.doc, target);
  const node = pos === null ? null : editor.state.doc.nodeAt(pos);
  if (pos === null || !node) throw new Error('The scene heading or shot is gone.');
  const frames = change(readStoryboard(node.attrs[STORYBOARD_ATTR]));
  editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, STORYBOARD_ATTR, storyboardAttr(frames)));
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
