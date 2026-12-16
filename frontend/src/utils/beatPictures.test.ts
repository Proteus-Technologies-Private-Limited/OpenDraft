import { describe, expect, it } from 'vitest';
import {
  attachUploadedPicture, beatPictureSource, compressedDimensions, dataUrlBytes, dataUrlToFile, hasBeatPicture,
  pendingBeatPictures, pictureFileName, SUGGEST_COMPRESS_BYTES, worthCompressing,
} from './beatPictures';
import type { BeatInfo } from '../stores/editorStore';

const beat = (id: string, imageUrl: string, extra: Partial<BeatInfo> = {}): BeatInfo => ({
  id, title: '', description: '', columnId: 'c', position: 0, color: '', imageUrl,
  cardWidth: 0, cardHeight: 0, x: 0, y: 0, imageHeight: 0, ...extra,
});

describe('Beat Board photos (#406)', () => {
  it('reads the size of a data: URL without decoding it', () => {
    expect(dataUrlBytes('data:image/png;base64,AAAA')).toBe(3);
    expect(dataUrlBytes('data:image/png;base64,AAA=')).toBe(2);
    expect(dataUrlBytes('data:image/png;base64,AA==')).toBe(1);
    expect(dataUrlBytes('nonsense')).toBe(0);
    expect(dataUrlToFile('data:image/png;base64,AAAA', 'x.png').size).toBe(3);
  });

  it('lists only the photos still inside the script, named after their beat', () => {
    const beats = [
      beat('a', 'data:image/jpeg;base64,AAAA', { title: '  Inciting incident ' }),
      beat('b', ''),
      beat('c', '', { imageAssetId: 'x' }),
      beat('d', 'https://example.com/pic.png'),
      beat('e', 'data:image/png;base64,AAAAAAAA'),
    ];
    expect(pendingBeatPictures(beats, n => `Beat ${n}`).map(p => [p.beatId, p.label, p.bytes]))
      .toEqual([['a', 'Inciting incident', 3], ['e', 'Beat 5', 6]]);
  });

  it('suggests compressing only when a photo is large', () => {
    expect(worthCompressing([{ bytes: SUGGEST_COMPRESS_BYTES }])).toBe(false);
    expect(worthCompressing([{ bytes: 10 }, { bytes: SUGGEST_COMPRESS_BYTES + 1 }])).toBe(true);
  });

  it('points the beat at the uploaded file only while it still holds that photo', () => {
    const beats = [beat('a', 'data:image/png;base64,AAAA'), beat('b', 'data:image/png;base64,BBBB')];
    const moved = attachUploadedPicture(beats, 'a', 'data:image/png;base64,AAAA', { id: 'f1', filename: 'a.png' })!;
    expect(moved[0]).toMatchObject({ imageUrl: '', imageAssetId: 'f1', imageFilename: 'a.png' });
    expect(moved[1]).toBe(beats[1]);
    expect(attachUploadedPicture(beats, 'a', 'data:image/png;base64,CCCC', { id: 'f1', filename: 'a.png' })).toBeNull();
    expect(attachUploadedPicture(beats, 'zz', 'data:image/png;base64,AAAA', { id: 'f1', filename: 'a.png' })).toBeNull();
  });

  it('loads a photo from inside the script, the open project, or the scratch store', () => {
    expect(beatPictureSource(beat('a', 'data:x'), 'p1')).toMatchObject({ src: 'data:x', assetId: null, scratchId: null });
    const filed = beat('a', '', { imageAssetId: 'f1', imageFilename: 'a.png' });
    expect(beatPictureSource(filed, 'p1')).toMatchObject({ src: null, assetId: 'f1', projectId: 'p1', scratchId: null, filename: 'a.png' });
    expect(beatPictureSource(filed, null)).toMatchObject({ assetId: null, projectId: null, scratchId: 'f1' });
    expect(hasBeatPicture(filed)).toBe(true);
    expect(hasBeatPicture(beat('a', '', { imageAssetId: '' }))).toBe(false);
  });

  it('fits a compressed photo inside the long edge, never enlarging it', () => {
    expect(compressedDimensions(4032, 3024)).toEqual({ width: 2000, height: 1500 });
    expect(compressedDimensions(1080, 1920)).toEqual({ width: 1080, height: 1920 });
    expect(compressedDimensions(3000, 9000)).toEqual({ width: 667, height: 2000 });
  });

  it('names the file after the beat', () => {
    expect(pictureFileName('Act 1: "Meet"', 'image/jpeg')).toBe('Act 1 Meet.jpg');
    expect(pictureFileName('', 'image/png')).toBe('beat.png');
  });
});
