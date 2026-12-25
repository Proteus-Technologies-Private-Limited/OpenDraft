import { describe, expect, it } from 'vitest';
import { collectAssetRefs, mimeFor } from '../services/snapshotAssets';
import { readSceneDetails, sceneDetailsAttr, withVoiceNotes } from './sceneDetails';
import { clockTime, readVoiceNotes, voiceNotesIn, type VoiceNote } from './voiceNotes';
import { remapAssets } from './zipImport';

const note = (id: string, extra: Partial<VoiceNote> = {}): VoiceNote => ({
  id, assetId: `asset-${id}`, projectId: 'p1', filename: `asset-${id}.m4a`, seconds: 12, created: '2026-12-25T10:00:00.000Z', text: '', ...extra,
});
const script = (...notes: VoiceNote[]) => ({
  type: 'doc',
  content: [
    { type: 'sceneHeading', attrs: { sceneDetails: { voiceNotes: notes } }, content: [{ type: 'text', text: 'INT. HALL - DAY' }] },
    { type: 'screenplayImage', attrs: { assetId: 'picture', filename: 'picture.png' } },
  ],
});

describe('voice notes on a scene', () => {
  it('survive being read back from the scene heading', () => {
    const details = withVoiceNotes(readSceneDetails(null), () => [note('a', { text: 'Slower here.' })]);
    expect(readSceneDetails(JSON.stringify(sceneDetailsAttr(details))).voiceNotes).toEqual([note('a', { text: 'Slower here.' })]);
  });

  it('leave nothing behind when the last one is removed', () => {
    const details = withVoiceNotes(readSceneDetails(null), () => [note('a')]);
    expect(sceneDetailsAttr(withVoiceNotes(details, () => []))).toBeNull();
  });

  it('drop what is not a voice note', () => {
    expect(readVoiceNotes([null, 'x', { id: 'a' }, { assetId: 'b' }, note('c'), note('c'), note('d', { seconds: NaN })]))
      .toEqual([note('c'), note('d', { seconds: 0 })]);
    expect(voiceNotesIn({ sceneDetails: 'x' })).toEqual([]);
  });

  it('are backed up with the script, after its pictures', () => {
    expect(collectAssetRefs(script(note('a'), note('b'))).map((r) => r.id)).toEqual(['picture', 'asset-a', 'asset-b']);
    expect(mimeFor('asset-a.m4a')).toBe('audio/mp4');
  });

  it('follow their files into an imported project', () => {
    const moved = remapAssets(script(note('a'), note('b')), new Map([['asset-a', 'new-a']]), 'p2', new Map([['new-a', 'new-a.m4a']]));
    const attrs = moved.content[0].attrs as Record<string, unknown>;
    expect(voiceNotesIn(attrs)).toEqual([note('a', { assetId: 'new-a', projectId: 'p2', filename: 'new-a.m4a' }), note('b')]);
  });

  it('show their length as a clock does', () => {
    expect([0, 9.9, 65, 3725].map(clockTime)).toEqual(['0:00', '0:09', '1:05', '1:02:05']);
  });
});
