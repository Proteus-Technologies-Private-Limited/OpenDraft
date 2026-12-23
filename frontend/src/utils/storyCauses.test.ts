import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { block, doc, pmDoc } from '../test/screenplaySchema';
import { readSceneDetails, SCENE_DETAILS_ATTR } from './sceneDetails';
import { dropTakenSceneUids, SCENE_UID_ATTR } from './beatScenes';
import {
  causeLinks, causeLinkTransaction, causeScenes, storyOrder, storyPlaceChoices, storyPlaceTransaction, STORY_START, withLeadsTo,
  type CauseScene,
} from './storyCauses';

const scene = (uid: string | null, storyAfter = '', leadsTo: string[] = []): CauseScene => ({ uid, storyAfter, leadsTo });

describe('storyOrder', () => {
  it('keeps the script order when nothing is moved', () => {
    expect(storyOrder([scene('a'), scene('b'), scene('c')])).toEqual([0, 1, 2]);
  });

  it('puts a flashback right after the scene it names, and a scene at the start first', () => {
    const scenes = [scene('a'), scene('b'), scene('c'), scene('d', 'a'), scene('e', STORY_START)];
    expect(storyOrder(scenes)).toEqual([4, 0, 3, 1, 2]);
  });

  it('follows chains of moved scenes', () => {
    expect(storyOrder([scene('a'), scene('b'), scene('c', 'd'), scene('d', 'a')])).toEqual([0, 3, 2, 1]);
  });

  it('leaves a scene where it is when it names itself, a missing scene or a loop', () => {
    expect(storyOrder([scene('a', 'a'), scene('b', 'gone'), scene('c', 'd'), scene('d', 'c'), scene('e')]))
      .toEqual([0, 1, 2, 3, 4]);
  });

  it('places every scene exactly once', () => {
    const uids = 'abcdefghij'.split('');
    for (let run = 0; run < 50; run++) {
      const scenes = uids.map((uid) => {
        const r = Math.floor(Math.random() * 14);
        return scene(Math.random() < 0.1 ? null : uid, r < 10 ? uids[r] : r === 10 ? STORY_START : '');
      });
      expect([...storyOrder(scenes)].sort((x, y) => x - y)).toEqual(uids.map((_, i) => i));
    }
  });
});

describe('causeLinks', () => {
  it('lists links between live scenes and marks an effect that happens first in the story', () => {
    const scenes = [scene('a', '', ['b', 'gone', 'a']), scene('b'), scene('c', STORY_START, ['a'])];
    expect(causeLinks(scenes)).toEqual([
      { from: 0, to: 1, effectFirst: false },
      { from: 2, to: 0, effectFirst: false },
    ]);
    expect(causeLinks([scene('a'), scene('b', '', ['a'])])).toEqual([{ from: 1, to: 0, effectFirst: true }]);
  });
});

describe('scene details', () => {
  it('keeps links and story place, and drops what is malformed', () => {
    const d = readSceneDetails({ leadsTo: ['x', 'x', 3, '', '__proto__'], storyAfter: 'y' });
    expect(d.leadsTo).toEqual(['x']);
    expect(d.storyAfter).toBe('y');
    expect(withLeadsTo(d, 'x', false).leadsTo).toBeUndefined();
  });
});

describe('transactions', () => {
  const state = () => EditorState.create({
    doc: pmDoc(doc(block('sceneHeading', 'INT. A - DAY'), block('action', 'One.'), block('sceneHeading', 'INT. B - DAY'), block('action', 'Two.'))),
  });

  it('links two scenes, giving the effect an id, and unlinks them', () => {
    let s = state();
    const [a, b] = causeScenes(s.doc);
    s = s.apply(causeLinkTransaction(s, a.pos, b.pos, true)!);
    const linked = causeScenes(s.doc);
    expect(linked[1].uid).toBeTruthy();
    expect(linked[0].leadsTo).toEqual([linked[1].uid]);
    expect(causeLinkTransaction(s, a.pos, a.pos, true)).toBeNull();
    s = s.apply(causeLinkTransaction(s, a.pos, b.pos, false)!);
    expect(s.doc.nodeAt(a.pos)!.attrs[SCENE_DETAILS_ATTR]).toBeNull();
  });

  it('moves a scene in the story and back', () => {
    let s = state();
    const [a, b] = causeScenes(s.doc);
    s = s.apply(storyPlaceTransaction(s, a.pos, b.pos)!);
    expect(storyOrder(causeScenes(s.doc))).toEqual([1, 0]);
    s = s.apply(storyPlaceTransaction(s, a.pos, null)!);
    expect(storyOrder(causeScenes(s.doc))).toEqual([0, 1]);
    s = s.apply(storyPlaceTransaction(s, b.pos, STORY_START)!);
    expect(storyOrder(causeScenes(s.doc))).toEqual([1, 0]);
  });

  it('never makes a story-order loop, and does not offer one', () => {
    let s = state();
    const [a, b] = causeScenes(s.doc);
    s = s.apply(storyPlaceTransaction(s, a.pos, b.pos)!);
    expect(storyPlaceTransaction(s, b.pos, a.pos)).toBeNull();
    expect([...storyPlaceChoices(causeScenes(s.doc), 1)]).toEqual([]);
    expect([...storyPlaceChoices(causeScenes(s.doc), 0)]).toEqual([1]);
  });

  it('leaves a scene in its script place once the scene it was placed after is deleted', () => {
    let s = state();
    const [a, b] = causeScenes(s.doc);
    s = s.apply(storyPlaceTransaction(s, a.pos, b.pos)!);
    expect(causeScenes(s.doc)[0].storyAfter).not.toBe('');
    const heading = s.doc.nodeAt(b.pos)!;
    s = s.apply(s.tr.delete(b.pos, b.pos + heading.nodeSize));
    expect(causeScenes(s.doc).map((c) => c.storyAfter)).toEqual(['']);
  });

  it('gives a copy, or the second half of a split heading, none of the original links', () => {
    let s = state();
    const [a, b] = causeScenes(s.doc);
    s = s.apply(causeLinkTransaction(s, a.pos, b.pos, true)!);
    s = s.apply(storyPlaceTransaction(s, a.pos, b.pos)!);
    const original = s.doc.nodeAt(a.pos)!;
    // Pasted: the paste plugin drops the id and the links.
    const pasted = dropTakenSceneUids(s.doc.type.schema.nodes.doc.create(null, [original]).content,
      new Set([original.attrs[SCENE_UID_ATTR]])).firstChild!;
    expect(pasted.attrs[SCENE_UID_ATTR]).toBeNull();
    expect(readSceneDetails(pasted.attrs[SCENE_DETAILS_ATTR]).leadsTo).toBeUndefined();
    expect(readSceneDetails(pasted.attrs[SCENE_DETAILS_ATTR]).storyAfter).toBeUndefined();
    // A duplicate (a split heading) keeps the attrs but counts for nothing.
    s = s.apply(s.tr.insert(s.doc.content.size, original));
    const scenes = causeScenes(s.doc);
    expect(scenes).toHaveLength(3);
    expect(scenes[2].leadsTo).toEqual([]);
    expect(causeLinks(scenes)).toHaveLength(1);
    expect(storyOrder(scenes)).toEqual([1, 0, 2]);
  });
});
