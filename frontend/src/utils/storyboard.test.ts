import type { JSONContent } from '@tiptap/core';
import { describe, it, expect } from 'vitest';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import {
  collectStoryboard, followPosition, frameCount, frameOwner, freshFrameIds, moveFrame, readStoryboard, throughWholeReplace, type StoryboardFrame,
} from './storyboard';
import { collectAssetRefs } from '../services/snapshotAssets';
import { remapAssets } from './zipImport';

const frame = (id: string, caption = ''): StoryboardFrame => ({ id, assetId: `a-${id}`, projectId: 'p1', filename: `${id}.png`, caption });
const withFrames = (b: ReturnType<typeof block>, frames: StoryboardFrame[]) => ({ ...b, attrs: { storyboard: frames } });

const script = doc(
  block('action', 'Before any scene.'),
  withFrames(block('sceneHeading', 'INT. LIGHTHOUSE - NIGHT'), [frame('f1', 'Wide on the tower')]),
  block('action', 'Rain.'),
  withFrames(block('shot', 'CLOSE ON MARA'), [frame('f2'), frame('f3')]),
  block('sceneHeading', 'EXT. CLIFFS - DAWN'),
  block('shot', 'ANGLE ON THE SEA'),
);

describe('storyboard', () => {
  it('lists each scene with its frames and its shots’ frames', () => {
    const scenes = collectStoryboard(testSchema.nodeFromJSON(script));
    expect(scenes.map((s) => [s.heading, s.frames.map((f) => f.caption), s.shots.map((sh) => [sh.text, sh.frames.length])])).toEqual([
      ['INT. LIGHTHOUSE - NIGHT', ['Wide on the tower'], [['CLOSE ON MARA', 2]]],
      ['EXT. CLIFFS - DAWN', [], [['ANGLE ON THE SEA', 0]]],
    ]);
    expect(frameCount(scenes)).toBe(3);
  });

  it('keeps the frames through the schema, and drops anything that is not a frame', () => {
    const node = testSchema.nodeFromJSON(script).child(1);
    expect(readStoryboard(node.attrs.storyboard)).toEqual([frame('f1', 'Wide on the tower')]);
    expect(readStoryboard([{ id: 'x' }, 'junk', null, frame('ok')])).toEqual([frame('ok')]);
    expect(readStoryboard('nope')).toEqual([]);
  });

  it('follows a shot through edits made while a picture is added, and lets go of one that is deleted', () => {
    let state = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(script) });
    const handlers: Array<(e: { transaction: Transaction }) => void> = [];
    const editor = {
      on: (_: string, h: (e: { transaction: Transaction }) => void) => handlers.push(h),
      off: (_: string, h: (e: { transaction: Transaction }) => void) => handlers.splice(handlers.indexOf(h), 1),
    } as unknown as Editor;
    const apply = (tr: Transaction) => { state = state.apply(tr); handlers.forEach((h) => h({ transaction: tr })); };
    const shot = collectStoryboard(state.doc)[1].shots[0];
    const followed = followPosition(editor, shot.pos);
    // Another shot is written into the same scene, ahead of it, while the picker is open.
    const heading = collectStoryboard(state.doc)[1].pos;
    apply(state.tr.insert(heading + state.doc.nodeAt(heading)!.nodeSize, testSchema.nodeFromJSON(block('shot', 'INSERT - THE MAP'))));
    expect(followed.current()).not.toBe(shot.pos);
    expect(state.doc.nodeAt(followed.current()!)!.textContent).toBe('ANGLE ON THE SEA');
    apply(state.tr.delete(followed.current()!, followed.current()! + state.doc.nodeAt(followed.current()!)!.nodeSize));
    expect(followed.current()).toBeNull();
    followed.stop();
    expect(handlers).toHaveLength(0);
  });

  it('follows a shot through a collaborator\'s change, which arrives as the whole document replaced', () => {
    let state = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(script) });
    const handlers: Array<(e: { transaction: Transaction }) => void> = [];
    const editor = {
      on: (_: string, h: (e: { transaction: Transaction }) => void) => handlers.push(h),
      off: (_: string, h: (e: { transaction: Transaction }) => void) => handlers.splice(handlers.indexOf(h), 1),
    } as unknown as Editor;
    // As y-prosemirror applies a remote update: the whole document, rebuilt.
    const remote = (edit: (blocks: JSONContent[]) => JSONContent[]) => {
      const blocks = edit(state.doc.toJSON().content as JSONContent[]);
      const tr = state.tr.replaceWith(0, state.doc.content.size, testSchema.nodeFromJSON(doc(...blocks)).content);
      state = state.apply(tr);
      handlers.forEach((h) => h({ transaction: tr }));
    };
    const textAt = (pos: number | null) => (pos === null ? null : state.doc.nodeAt(pos)!.textContent);
    const shot = collectStoryboard(state.doc)[1].shots[0];
    const followed = followPosition(editor, shot.pos);

    remote((b) => [...b, block('action', 'Elsewhere, later.')]);
    expect(textAt(followed.current())).toBe('ANGLE ON THE SEA');
    remote((b) => [block('action', 'A new opening.'), ...b]);
    expect(textAt(followed.current())).toBe('ANGLE ON THE SEA');
    // A like element written just before it.
    remote((b) => { const i = b.findIndex((n) => n.content?.[0]?.text === 'ANGLE ON THE SEA'); return [...b.slice(0, i), block('shot', 'ANGLE ON THE BOAT'), ...b.slice(i)]; });
    expect(textAt(followed.current())).toBe('ANGLE ON THE SEA');
    // Its own text edited.
    remote((b) => b.map((n) => (n.content?.[0]?.text === 'ANGLE ON THE SEA' ? block('shot', 'WIDE - ANGLE ON THE SEA') : n)));
    expect(textAt(followed.current())).toBe('WIDE - ANGLE ON THE SEA');
    // Deleted, with the like element before it left.
    remote((b) => b.filter((n) => n.content?.[0]?.text !== 'WIDE - ANGLE ON THE SEA'));
    expect(followed.current()).toBeNull();
    followed.stop();
  });

  it('follows an element through one change that edits text on both sides of it', () => {
    const before = testSchema.nodeFromJSON(doc(
      block('sceneHeading', 'INT. A'), block('action', 'One.'), block('shot', 'TARGET'), block('action', 'Two.'),
    ));
    const after = testSchema.nodeFromJSON(doc(
      block('sceneHeading', 'INT. A'), block('action', 'One, edited.'), block('shot', 'TARGET'), block('action', 'Two, edited.'),
    ));
    const at = before.child(0).nodeSize + before.child(1).nodeSize;
    const found = throughWholeReplace(before, after, at);
    expect(found === null ? null : after.nodeAt(found)!.textContent).toBe('TARGET');
  });

  it('tells apart like empty shots side by side', () => {
    const shots = (...texts: string[]) => texts.map((text) => (text ? block('shot', text) : { type: 'shot' }));
    const before = testSchema.nodeFromJSON(doc(block('action', 'Start.'), ...shots('', '', 'LAST')));
    const after = testSchema.nodeFromJSON(doc(block('action', 'Start, edited.'), ...shots('', '', 'LAST')));
    const second = before.child(0).nodeSize + before.child(1).nodeSize;
    expect(throughWholeReplace(before, after, second)).toBe(after.child(0).nodeSize + after.child(1).nodeSize);
    const first = before.child(0).nodeSize;
    expect(throughWholeReplace(before, after, first)).toBe(after.child(0).nodeSize);
  });

  it('gives pasted frames new ids when the script already has them', () => {
    const pasted = testSchema.nodeFromJSON(doc(withFrames(block('shot', 'COPY'), [frame('f2'), frame('new')]))).content;
    const fresh = readStoryboard(freshFrameIds(pasted, new Set(['f1', 'f2'])).child(0).attrs.storyboard);
    expect(fresh.map((f) => f.id === 'f2')).toEqual([false, false]);
    expect(fresh[1].id).toBe('new');
    expect(fresh.map((f) => f.assetId)).toEqual(['a-f2', 'a-new']);
    expect(freshFrameIds(pasted, new Set(['other']))).toBe(pasted);
  });

  it('finds the element holding a frame wherever it is now', () => {
    const doc = testSchema.nodeFromJSON(script);
    expect(doc.nodeAt(frameOwner(doc, 'f3')!)!.textContent).toBe('CLOSE ON MARA');
    expect(frameOwner(doc, 'nope')).toBeNull();
  });

  it('takes a scene written where another was deleted for a different scene', () => {
    const heading = (text: string, sceneUid: string) => ({ ...block('sceneHeading', text), attrs: { sceneUid } });
    const before = testSchema.nodeFromJSON(doc(block('action', 'Start.'), heading('INT. A', 'a'), block('action', 'End.')));
    const after = testSchema.nodeFromJSON(doc(block('action', 'Start.'), heading('INT. B', 'b'), block('action', 'End.')));
    expect(throughWholeReplace(before, after, before.child(0).nodeSize)).toBeNull();
    const edited = testSchema.nodeFromJSON(doc(block('action', 'Start.'), heading('INT. A, EDITED', 'a'), block('action', 'End.')));
    expect(throughWholeReplace(before, edited, before.child(0).nodeSize)).toBe(edited.child(0).nodeSize);
  });

  it('finds frames on a scene heading in an AV cell, and follows it through a whole-document replace', () => {
    const cell = (...content: JSONContent[]) => ({ type: 'avCell', content });
    const av = (text: string) => ({ type: 'avBlock', content: [{ type: 'avRow', content: [
      cell(block('avPara', text)),
      cell({ ...block('sceneHeading', 'INT. STUDIO'), attrs: { sceneUid: 's1', storyboard: [frame('av1')] } }),
    ] }] });
    let state = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('action', 'Open.'), av('Music up.'))) });
    const at = frameOwner(state.doc, 'av1')!;
    expect(state.doc.nodeAt(at)!.textContent).toBe('INT. STUDIO');

    const handlers: Array<(e: { transaction: Transaction }) => void> = [];
    const editor = { on: (_: string, h: (e: { transaction: Transaction }) => void) => handlers.push(h), off: () => {} } as unknown as Editor;
    const followed = followPosition(editor, at);
    const remote = (blocks: JSONContent[]) => {
      const tr = state.tr.replaceWith(0, state.doc.content.size, testSchema.nodeFromJSON(doc(...blocks)).content);
      state = state.apply(tr);
      handlers.forEach((h) => h({ transaction: tr }));
    };
    remote([block('action', 'A new opening.'), block('action', 'Open.'), av('Music up.')]);
    expect(state.doc.nodeAt(followed.current()!)!.textContent).toBe('INT. STUDIO');
    // The other cell of its row edited: found again by its scene id.
    remote([block('action', 'A new opening.'), block('action', 'Open.'), av('Music up, louder.')]);
    expect(state.doc.nodeAt(followed.current()!)!.textContent).toBe('INT. STUDIO');
  });

  it('points an imported frame at the name its picture is stored under', () => {
    const moved = remapAssets(script, new Map([['a-f1', 'n1']]), 'p2', new Map([['n1', 'n1.png']]));
    expect((moved.content![1].attrs!.storyboard as StoryboardFrame[])[0]).toMatchObject({ assetId: 'n1', projectId: 'p2', filename: 'n1.png' });
  });

  it('moves a frame, and leaves the list alone for a move off either end', () => {
    const frames = [frame('a'), frame('b'), frame('c')];
    expect(moveFrame(frames, 0, 2).map((f) => f.id)).toEqual(['b', 'c', 'a']);
    expect(moveFrame(frames, 0, -1)).toBe(frames);
  });

  it('puts the frames’ pictures in backups and archives, and points them at an imported project', () => {
    expect(collectAssetRefs(script as Record<string, unknown>).map((r) => r.id).sort()).toEqual(['a-f1', 'a-f2', 'a-f3']);
    const moved = remapAssets(script, new Map([['a-f2', 'new-f2']]), 'p2');
    const shot = moved.content![3].attrs!.storyboard as StoryboardFrame[];
    expect(shot.map((f) => [f.assetId, f.projectId])).toEqual([['new-f2', 'p2'], ['a-f3', 'p1']]);
  });
});
