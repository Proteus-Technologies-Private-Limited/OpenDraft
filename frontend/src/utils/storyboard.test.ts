import { describe, it, expect } from 'vitest';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { collectStoryboard, followPosition, frameCount, frameOwner, moveFrame, readStoryboard, type StoryboardFrame } from './storyboard';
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

  it('finds the element holding a frame wherever it is now', () => {
    const doc = testSchema.nodeFromJSON(script);
    expect(doc.nodeAt(frameOwner(doc, 'f3')!)!.textContent).toBe('CLOSE ON MARA');
    expect(frameOwner(doc, 'nope')).toBeNull();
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
