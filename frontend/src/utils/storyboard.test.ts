import { describe, it, expect } from 'vitest';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { collectStoryboard, findStoryboardTarget, frameCount, moveFrame, readStoryboard, type StoryboardFrame } from './storyboard';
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

  it('finds a scene or shot by its scene uid after the script above it changed', () => {
    const uid = (b: ReturnType<typeof block>, sceneUid: string) => ({ ...b, attrs: { ...b.attrs, sceneUid } });
    const before = testSchema.nodeFromJSON(doc(uid(block('sceneHeading', 'INT. A - DAY'), 's1'), block('shot', 'ANGLE ON B')));
    const [scene] = collectStoryboard(before);
    const after = testSchema.nodeFromJSON(doc(block('action', 'A new line above.'), uid(block('sceneHeading', 'INT. A - DAY'), 's1'), block('shot', 'ANGLE ON B')));
    const [moved] = collectStoryboard(after);
    expect(findStoryboardTarget(after, scene.target)).toBe(moved.pos);
    expect(findStoryboardTarget(after, scene.shots[0].target)).toBe(moved.shots[0].pos);
    expect(findStoryboardTarget(after, { ...scene.target, sceneUid: 'gone' })).toBeNull();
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
