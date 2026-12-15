import { describe, it, expect } from 'vitest';
import {
  addConnectedIdea, addItem, boardAssetIds, boardBounds, connect, disconnect, newBoard, newImage, newNote,
  clampItemSize, nearestItem, normalizeBoards, raiseItem, remapBoardAssets, removeItem, spotFor, updateItem, MAX_ITEM_SIZE, MIN_ITEM_SIZE, NOTE_SIZE, viewShowing,
} from './visualBoards';
import { collectAssetRefs } from '../services/snapshotAssets';
import { remapAssets } from './zipImport';

describe('visual boards', () => {
  it('makes saved boards safe: bad items, unknown colours, dangling and duplicate lines', () => {
    const [b] = normalizeBoards([{
      id: 'b', name: 'Map', kind: 'nope',
      items: [
        { id: 'a', type: 'note', x: 1, y: 2, w: 5, h: 99999, text: 'Hi', color: 'red' },
        { id: 'a', type: 'note', x: 'x' },
        { id: 'i', type: 'image' },
        { id: 'p', type: 'image', assetId: 'asset-1', filename: 'p.png' },
        null,
      ],
      links: [{ from: 'a', to: 'p' }, { from: 'p', to: 'a' }, { from: 'a', to: 'gone' }, { from: 'a', to: 'a' }],
    }, 'junk']);
    expect(b.kind).toBe('mind');
    expect(b.items).toHaveLength(3);
    expect(b.items[0]).toMatchObject({ id: 'a', w: 60, h: 2000, color: '', text: 'Hi' });
    expect(b.items[1].id).not.toBe('a');
    expect(b.items[2]).toMatchObject({ type: 'image', assetId: 'asset-1', filename: 'p.png' });
    expect(b.links).toHaveLength(1);
    expect(normalizeBoards('x')).toEqual([]);
  });

  it('starts a mind map from its central idea, and a mood board empty', () => {
    expect(newBoard('mind', 'M', 'Theme').items).toMatchObject([{ text: 'Theme', color: 'yellow' }]);
    expect(newBoard('mood', 'B').items).toEqual([]);
  });

  it('connects once, disconnects, and removes an item with its lines', () => {
    let b = addItem(addItem(newBoard('mood', 'B'), { ...newNote(0, 0), id: 'x' }), { ...newNote(300, 0), id: 'y' });
    b = connect(b, 'x', 'y');
    expect(connect(b, 'y', 'x')).toBe(b);
    expect(connect(b, 'x', 'x')).toBe(b);
    expect(disconnect(b, b.links[0].id).links).toEqual([]);
    const gone = removeItem(b, 'y');
    expect(gone.items.map((i) => i.id)).toEqual(['x']);
    expect(gone.links).toEqual([]);
    expect(updateItem(b, 'x', { text: 'New' }).items[0].text).toBe('New');
    expect(raiseItem(b, 'x').items.map((i) => i.id)).toEqual(['y', 'x']);
  });

  it('grows connected ideas outward and stacks them without overlap', () => {
    let b = newBoard('mind', 'M', 'Centre');
    const root = b.items[0].id;
    const ids: string[] = [];
    for (let n = 0; n < 4; n++) {
      const r = addConnectedIdea(b, root)!;
      b = r.board;
      ids.push(r.id);
    }
    const kids = ids.map((id) => b.items.find((i) => i.id === id)!);
    expect(b.links).toHaveLength(4);
    expect(kids.some((k) => k.x > b.items[0].x) && kids.some((k) => k.x < b.items[0].x)).toBe(true);
    for (const a of kids) for (const c of kids) {
      if (a === c) continue;
      const overlap = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
      expect(overlap).toBe(false);
    }
    expect(addConnectedIdea(b, 'missing')).toBeNull();
  });

  it('puts a new card where asked unless that covers another, then beside them', () => {
    const b = addItem(newBoard('mood', 'B'), { ...newNote(0, 0), id: 'n' });
    expect(spotFor(b, 1000, 1000, 100, 50)).toEqual({ x: 950, y: 975 });
    expect(spotFor(b, 10, 10, 100, 50)).toEqual({ x: NOTE_SIZE.w + 24, y: 0 });
    expect(boardBounds(b)).toEqual({ x: 0, y: 0, ...NOTE_SIZE });
    expect(boardBounds(newBoard('mood', 'B'))).toBeNull();
  });

  it('keeps board images in backups and project copies', () => {
    const boards = [addItem(newBoard('mood', 'B'), newImage(0, 0, 'asset-9', 'sky.png'))];
    expect(boardAssetIds(boards)).toEqual([{ id: 'asset-9', filename: 'sky.png' }]);
    expect(collectAssetRefs({ type: 'doc', content: [], _visualBoards: boards })).toEqual([{ id: 'asset-9', filename: 'sky.png' }]);
    const remapped = remapBoardAssets(boards, new Map([['asset-9', 'new-9']])) as typeof boards;
    expect(remapped[0].items[0].assetId).toBe('new-9');
    const copied = remapAssets({ type: 'doc', content: [], _visualBoards: boards }, new Map([['asset-9', 'new-9']]), 'p2') as { _visualBoards: typeof boards };
    expect(copied._visualBoards[0].items[0].assetId).toBe('new-9');
    expect(copied._visualBoards[0].items[0].filename).toBe('sky.png');
  });

  it('points an imported board picture at the name its file is stored under', () => {
    const boards = [addItem(newBoard('mood', 'B'), newImage(0, 0, 'asset-9', 'sky.png'))];
    const imported = remapAssets(
      { type: 'doc', content: [], _visualBoards: boards }, new Map([['asset-9', 'new-9']]), 'p2', new Map([['new-9', 'new-9.png']]),
    ) as { _visualBoards: typeof boards };
    expect(imported._visualBoards[0].items[0]).toMatchObject({ assetId: 'new-9', filename: 'new-9.png' });
  });
});

describe('moving between cards from the keyboard', () => {
  const card = (id: string, x: number, y: number) => ({ id, type: 'note' as const, x, y, w: 100, h: 100, text: id, color: '' });
  const cards = [card('centre', 0, 0), card('right', 300, 20), card('far-right', 600, 0), card('below', 10, 300), card('up-right', 200, -400)];

  it('goes to the nearest card that way, preferring one straight ahead', () => {
    expect(nearestItem(cards, 'centre', 'right')?.id).toBe('right');
    expect(nearestItem(cards, 'right', 'right')?.id).toBe('far-right');
    expect(nearestItem(cards, 'centre', 'down')?.id).toBe('below');
    expect(nearestItem(cards, 'centre', 'up')?.id).toBe('up-right');
    expect(nearestItem(cards, 'centre', 'left')).toBeNull();
  });

  it('keeps a resized card within the sizes a board keeps', () => {
    expect(clampItemSize(2500)).toBe(MAX_ITEM_SIZE);
    expect(clampItemSize(10)).toBe(MIN_ITEM_SIZE);
    expect(clampItemSize(120.4)).toBe(120);
  });
});

describe('viewShowing', () => {
  const view = { x: 0, y: 0, zoom: 1 };
  it('leaves the view alone when the card is on screen', () => {
    expect(viewShowing(view, { x: 100, y: 100, w: 50, h: 50 }, 800, 600)).toBe(view);
  });
  it('pans just enough to bring an off-screen card in', () => {
    expect(viewShowing(view, { x: 1000, y: 700, w: 100, h: 50 }, 800, 600)).toEqual({ x: -324, y: -174, zoom: 1 });
    expect(viewShowing(view, { x: -300, y: -20, w: 100, h: 50 }, 800, 600)).toEqual({ x: 324, y: 44, zoom: 1 });
  });
  it('shows the top-left of a card larger than the canvas', () => {
    expect(viewShowing({ x: 0, y: 0, zoom: 2 }, { x: 500, y: 0, w: 600, h: 100 }, 800, 600).x).toBe(-976);
  });
});
