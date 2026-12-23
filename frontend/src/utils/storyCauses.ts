/**
 * Cause and effect between scenes, and the order the story happens in.
 *
 * Both are kept in a scene heading's details (utils/sceneDetails), so they
 * move with the scene when it is cut, pasted or reordered and reach
 * collaborators like any other edit:
 *
 * - `leadsTo`: the stable ids (utils/beatScenes) of the scenes this one leads
 *   to. A link names the scene, not its place, so it survives reordering.
 * - `storyAfter`: where the scene happens in the story when that is not where
 *   it is in the script — right after another scene (a flashback told late), or
 *   STORY_START (a flash-forward or cold open that happens last is told by
 *   putting the others before it). Absent: where it is in the script.
 *
 * The story order is worked out from those: every scene that is not moved
 * keeps its script order, and each moved scene comes right after the scene it
 * names. An effect that happens in the story before its cause is pointed out.
 */
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import { linkableScenes, SCENE_UID_ATTR, type LinkableScene } from './beatScenes';
import { readSceneDetails, sceneDetailsAttr, SCENE_DETAILS_ATTR, type SceneDetails } from './sceneDetails';
import { uuid } from './uuid';

/** `storyAfter` for a scene that happens before every other one. */
export const STORY_START = 'start';

/** A scene as cause and effect see it. */
export interface CauseScene {
  uid: string | null;
  leadsTo: readonly string[];
  storyAfter: string;
}

/**
 * The script's scenes (as linkableScenes counts them) with their links. Only
 * a scene with an id of its own has links or a story place: a heading split
 * in two, or a copy, shares the original's details but not its id. A story
 * place after a scene that is no longer in the script is no place: the scene
 * stays where the script has it.
 */
export function causeScenes(doc: PmNode): Array<LinkableScene & CauseScene> {
  const scenes = linkableScenes(doc);
  const present = new Set(scenes.map((s) => s.uid).filter(Boolean));
  return scenes.map((scene) => {
    if (!scene.uid) return { ...scene, leadsTo: [], storyAfter: '' };
    const d = readSceneDetails(doc.nodeAt(scene.pos)?.attrs[SCENE_DETAILS_ATTR]);
    const after = d.storyAfter ?? '';
    const placed = after === STORY_START || (after !== scene.uid && present.has(after));
    return { ...scene, leadsTo: d.leadsTo ?? [], storyAfter: placed ? after : '' };
  });
}

/** The scene with a link to the scene `uid` made, or taken away. */
export function withLeadsTo(d: SceneDetails, uid: string, on: boolean, all = false): SceneDetails {
  const list = d.leadsTo ?? [];
  if (all) {
    if (!list.length) return d;
  } else if (!uid || list.includes(uid) === on) return d;
  const leadsTo = all ? [] : on ? [...list, uid] : list.filter((id) => id !== uid);
  const next: SceneDetails = { ...d };
  if (leadsTo.length) next.leadsTo = leadsTo;
  else delete next.leadsTo;
  return next;
}

/** The scene placed in the story after the scene `uid`, at the start, or ('') where it is in the script. */
export function withStoryAfter(d: SceneDetails, uid: string): SceneDetails {
  if (uid === (d.storyAfter ?? '')) return d;
  const next: SceneDetails = { ...d };
  if (uid) next.storyAfter = uid;
  else delete next.storyAfter;
  return next;
}

/**
 * The scenes' indexes in story order. A scene that names a scene that is gone,
 * itself, or a chain that comes back round to it stays where it is in the script.
 */
export function storyOrder(scenes: readonly CauseScene[]): number[] {
  const byUid = new Map<string, number>();
  scenes.forEach((s, i) => { if (s.uid && !byUid.has(s.uid)) byUid.set(s.uid, i); });
  const anchorOf = (i: number): string | null => {
    const after = scenes[i].storyAfter;
    if (!after) return null;
    if (after === STORY_START) return STORY_START;
    const target = byUid.get(after);
    return target === undefined || target === i ? null : after;
  };
  // A chain of "after" that comes back to where it began moves none of its scenes.
  const moved = scenes.map((_, i) => {
    const seen = new Set<number>([i]);
    let anchor = anchorOf(i);
    while (anchor && anchor !== STORY_START) {
      const next = byUid.get(anchor)!;
      if (seen.has(next)) return false;
      seen.add(next);
      anchor = anchorOf(next);
    }
    return anchorOf(i) !== null;
  });
  const children = new Map<string, number[]>();
  scenes.forEach((_, i) => {
    if (!moved[i]) return;
    const anchor = anchorOf(i)!;
    children.set(anchor, [...(children.get(anchor) ?? []), i]);
  });
  const out: number[] = [];
  const emit = (i: number) => {
    out.push(i);
    const uid = scenes[i].uid;
    if (uid && byUid.get(uid) === i) for (const child of children.get(uid) ?? []) emit(child);
  };
  for (const child of children.get(STORY_START) ?? []) emit(child);
  scenes.forEach((_, i) => { if (!moved[i]) emit(i); });
  return out;
}

export interface CauseLink {
  /** Index of the scene that leads to the other. */
  from: number;
  to: number;
  /** The effect happens in the story before its cause. */
  effectFirst: boolean;
}

/** Every link between two live scenes, by index, in script order of their causes. */
export function causeLinks(scenes: readonly CauseScene[], order: readonly number[] = storyOrder(scenes)): CauseLink[] {
  const byUid = new Map<string, number>();
  scenes.forEach((s, i) => { if (s.uid && !byUid.has(s.uid)) byUid.set(s.uid, i); });
  const place = new Map<number, number>();
  order.forEach((index, at) => place.set(index, at));
  const links: CauseLink[] = [];
  scenes.forEach((s, from) => {
    for (const uid of s.leadsTo) {
      const to = byUid.get(uid);
      if (to === undefined || to === from) continue;
      links.push({ from, to, effectFirst: (place.get(to) ?? to) < (place.get(from) ?? from) });
    }
  });
  return links;
}

/**
 * The id of the scene heading at `pos`, given one in `tr` when it has none (or
 * shares a copy's). A scene given a new id drops any links it carried as a
 * copy, so they never come back as its own.
 */
function uidIn(tr: Transaction, scenes: readonly LinkableScene[], pos: number): string | null {
  const scene = scenes.find((s) => s.pos === pos);
  if (!scene) return null;
  if (scene.uid) return scene.uid;
  const uid = uuid();
  tr.setNodeAttribute(pos, SCENE_UID_ATTR, uid);
  changeDetails(tr, pos, (d) => withStoryAfter(withLeadsTo(d, '', false, true), ''));
  return uid;
}

function changeDetails(tr: Transaction, pos: number, change: (d: SceneDetails) => SceneDetails): void {
  const node = tr.doc.nodeAt(pos);
  if (!node) return;
  const before = readSceneDetails(node.attrs[SCENE_DETAILS_ATTR]);
  const after = change(before);
  if (after !== before) tr.setNodeAttribute(pos, SCENE_DETAILS_ATTR, sceneDetailsAttr(after));
}

/**
 * Make (or, with `on` false, take away) the link "the scene at `causePos`
 * leads to the scene at `effectPos`". Kept out of undo history, like every
 * other scene detail.
 */
export function causeLinkTransaction(state: EditorState, causePos: number, effectPos: number, on: boolean): Transaction | null {
  if (causePos === effectPos) return null;
  const scenes = linkableScenes(state.doc);
  const tr = state.tr;
  if (!on) {
    const effect = scenes.find((s) => s.pos === effectPos)?.uid;
    if (effect) changeDetails(tr, causePos, (d) => withLeadsTo(d, effect, false));
  } else {
    const effect = uidIn(tr, scenes, effectPos);
    if (!effect || !uidIn(tr, scenes, causePos)) return null;
    changeDetails(tr, causePos, (d) => withLeadsTo(d, effect, true));
  }
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
}

/** Whether placing the scene at `pos` after the scene `after` makes a chain that comes back to it. */
function wouldLoop(doc: PmNode, pos: number, after: string): boolean {
  const scenes = causeScenes(doc);
  const own = scenes.find((s) => s.pos === pos)?.uid;
  if (!own) return false;
  const byUid = new Map(scenes.filter((s) => s.uid).map((s) => [s.uid!, s]));
  const seen = new Set<string>();
  let at: string | undefined = after;
  while (at && at !== STORY_START && !seen.has(at)) {
    if (at === own) return true;
    seen.add(at);
    at = byUid.get(at)?.storyAfter || undefined;
  }
  return false;
}

/** Scenes the scene at `pos` can be placed after without a loop, by index. */
export function storyPlaceChoices(scenes: readonly CauseScene[], index: number): Set<number> {
  const own = scenes[index]?.uid;
  const byUid = new Map(scenes.map((s, i) => [s.uid, i] as const).filter(([u]) => !!u));
  const ok = new Set<number>();
  scenes.forEach((s, i) => {
    if (i === index) return;
    if (!own) { ok.add(i); return; }
    const seen = new Set<string>();
    let at: string | undefined = s.uid ?? undefined;
    let loops = false;
    while (at && at !== STORY_START && !seen.has(at)) {
      if (at === own) { loops = true; break; }
      seen.add(at);
      const j = byUid.get(at);
      at = j === undefined ? undefined : scenes[j].storyAfter || undefined;
    }
    if (!loops) ok.add(i);
  });
  return ok;
}

/**
 * Place the scene at `pos` in the story: after the scene at `afterPos`,
 * at the start (STORY_START), or where it is in the script (null).
 */
export function storyPlaceTransaction(state: EditorState, pos: number, after: number | typeof STORY_START | null): Transaction | null {
  if (after === pos) return null;
  const scenes = linkableScenes(state.doc);
  if (!scenes.some((s) => s.pos === pos)) return null;
  const tr = state.tr;
  const value = after === null ? '' : after === STORY_START ? STORY_START : uidIn(tr, scenes, after);
  if (value === null) return null;
  if (value) uidIn(tr, scenes, pos);
  // Never a loop: a scene placed after one that already follows it in the story moves nothing.
  if (value && value !== STORY_START && wouldLoop(tr.doc, pos, value)) return null;
  changeDetails(tr, pos, (d) => withStoryAfter(d, value));
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
}
