/**
 * Visual boards: free canvases saved with the script (`_visualBoards`,
 * utils/saveContent) for thinking in pictures rather than pages.
 *
 * A board holds cards — notes and images from the project's assets — placed
 * anywhere, and lines between them. A mind map is a board that starts from one
 * central idea and grows by adding connected ideas; a mood board is a board
 * that starts empty and is mostly images. Both are the same thing underneath,
 * so either can hold anything.
 */
import { MAX_ALT_LENGTH } from './altText';
import { uuid } from './uuid';

export type BoardKind = 'mind' | 'mood';
export type BoardItemType = 'note' | 'image';

export interface BoardItem {
  id: string;
  type: BoardItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** A note's text, or an image's caption. */
  text: string;
  /** One of BOARD_COLORS, or '' for the default. */
  color: string;
  /** An image's project asset. */
  assetId?: string;
  filename?: string;
  /** An image's alt text (utils/altText). Absent = not described. */
  alt?: string;
  /** An image marked decorative: no description needed. */
  decorative?: boolean;
}

export interface BoardLink {
  id: string;
  from: string;
  to: string;
}

export interface VisualBoard {
  id: string;
  name: string;
  kind: BoardKind;
  items: BoardItem[];
  links: BoardLink[];
}

export const BOARD_COLORS = ['yellow', 'pink', 'blue', 'green', 'purple', 'grey'] as const;

export const NOTE_SIZE = { w: 180, h: 72 };
export const IMAGE_SIZE = { w: 240, h: 180 };
export const MIN_ITEM_SIZE = 60;
export const MAX_ITEM_SIZE = 2000;
const MAX_TEXT = 2000;
const MAX_COORD = 100000;

const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

function normalizeItem(raw: unknown, seen: Set<string>): BoardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type: BoardItemType = r.type === 'image' ? 'image' : 'note';
  const assetId = str(r.assetId, 200);
  if (type === 'image' && !assetId) return null;
  let id = str(r.id, 100);
  if (!id || seen.has(id)) id = uuid();
  seen.add(id);
  const size = type === 'image' ? IMAGE_SIZE : NOTE_SIZE;
  const color = str(r.color, 20);
  return {
    id, type,
    x: num(r.x, 0, -MAX_COORD, MAX_COORD), y: num(r.y, 0, -MAX_COORD, MAX_COORD),
    w: num(r.w, size.w, MIN_ITEM_SIZE, MAX_ITEM_SIZE), h: num(r.h, size.h, MIN_ITEM_SIZE, MAX_ITEM_SIZE),
    text: str(r.text, MAX_TEXT),
    color: (BOARD_COLORS as readonly string[]).includes(color) ? color : '',
    ...(type === 'image' ? {
      assetId, ...(str(r.filename, 300) ? { filename: str(r.filename, 300) } : {}),
      ...(str(r.alt, MAX_ALT_LENGTH) ? { alt: str(r.alt, MAX_ALT_LENGTH) } : {}),
      ...(r.decorative === true ? { decorative: true } : {}),
    } : {}),
  };
}

/** Boards as a file or a collaborator sent them, made safe to use. */
export function normalizeBoards(raw: unknown): VisualBoard[] {
  if (!Array.isArray(raw)) return [];
  const boardIds = new Set<string>();
  const out: VisualBoard[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const r = b as Record<string, unknown>;
    let id = str(r.id, 100);
    if (!id || boardIds.has(id)) id = uuid();
    boardIds.add(id);
    const itemIds = new Set<string>();
    const items = (Array.isArray(r.items) ? r.items : [])
      .map((i) => normalizeItem(i, itemIds)).filter((i): i is BoardItem => i !== null);
    const present = new Set(items.map((i) => i.id));
    const pairs = new Set<string>();
    const links: BoardLink[] = [];
    for (const l of Array.isArray(r.links) ? r.links : []) {
      if (!l || typeof l !== 'object') continue;
      const { from, to, id: linkId } = l as Record<string, unknown>;
      if (typeof from !== 'string' || typeof to !== 'string' || from === to || !present.has(from) || !present.has(to)) continue;
      const pair = [from, to].sort().join('|');
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      links.push({ id: typeof linkId === 'string' && linkId ? linkId : uuid(), from, to });
    }
    out.push({ id, name: str(r.name, 200), kind: r.kind === 'mood' ? 'mood' : 'mind', items, links });
  }
  return out;
}

export function newNote(x: number, y: number, text = ''): BoardItem {
  return { id: uuid(), type: 'note', x, y, ...NOTE_SIZE, text, color: '' };
}

export function newImage(x: number, y: number, assetId: string, filename?: string): BoardItem {
  return { id: uuid(), type: 'image', x, y, ...IMAGE_SIZE, text: '', color: '', assetId, ...(filename ? { filename } : {}) };
}

/** A new board; a mind map starts from its central idea. */
export function newBoard(kind: BoardKind, name: string, centralIdea = ''): VisualBoard {
  const items = kind === 'mind' ? [{ ...newNote(-NOTE_SIZE.w / 2, -NOTE_SIZE.h / 2, centralIdea), color: 'yellow' }] : [];
  return { id: uuid(), name, kind, items, links: [] };
}

export function updateItem(board: VisualBoard, id: string, patch: Partial<Omit<BoardItem, 'id' | 'type'>>): VisualBoard {
  return { ...board, items: board.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) };
}

export function addItem(board: VisualBoard, item: BoardItem): VisualBoard {
  return { ...board, items: [...board.items, item] };
}

/** The board without the item and its lines. */
export function removeItem(board: VisualBoard, id: string): VisualBoard {
  return {
    ...board,
    items: board.items.filter((i) => i.id !== id),
    links: board.links.filter((l) => l.from !== id && l.to !== id),
  };
}

/** The board with a line between two items; unchanged if there already is one. */
export function connect(board: VisualBoard, from: string, to: string): VisualBoard {
  if (from === to || !board.items.some((i) => i.id === from) || !board.items.some((i) => i.id === to)) return board;
  if (board.links.some((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))) return board;
  return { ...board, links: [...board.links, { id: uuid(), from, to }] };
}

export function disconnect(board: VisualBoard, linkId: string): VisualBoard {
  return { ...board, links: board.links.filter((l) => l.id !== linkId) };
}

/** Brings an item to the front, so it draws over the others. */
export function raiseItem(board: VisualBoard, id: string): VisualBoard {
  const item = board.items.find((i) => i.id === id);
  if (!item || board.items[board.items.length - 1] === item) return board;
  return { ...board, items: [...board.items.filter((i) => i !== item), item] };
}

const centre = (i: BoardItem) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2 });

/**
 * A new idea connected to `parentId`, placed away from the parent on the side
 * it already grows towards (outward from the centre of the board), and below
 * the ideas already there so it does not cover them.
 */
export function addConnectedIdea(board: VisualBoard, parentId: string): { board: VisualBoard; id: string } | null {
  const parent = board.items.find((i) => i.id === parentId);
  if (!parent) return null;
  const pc = centre(parent);
  const linked = new Set(board.links.flatMap((l) => (l.from === parentId ? [l.to] : l.to === parentId ? [l.from] : [])));
  const others = board.items.filter((i) => i.id !== parentId);
  const mid = others.length
    ? { x: board.items.reduce((n, i) => n + centre(i).x, 0) / board.items.length, y: board.items.reduce((n, i) => n + centre(i).y, 0) / board.items.length }
    : pc;
  const side = pc.x < mid.x - 1 ? -1 : 1;
  const x = side > 0 ? parent.x + parent.w + 80 : parent.x - 80 - NOTE_SIZE.w;
  const column = board.items.filter((i) => linked.has(i.id) && Math.abs(i.x - x) < NOTE_SIZE.w);
  const y = column.length ? Math.max(...column.map((i) => i.y + i.h)) + 24 : parent.y + (parent.h - NOTE_SIZE.h) / 2;
  const child = newNote(x, y);
  return { board: connect(addItem(board, child), parentId, child.id), id: child.id };
}

/** Where a new card goes when none is given: right of everything, level with the top. */
export function nextFreeSpot(board: VisualBoard): { x: number; y: number } {
  if (!board.items.length) return { x: -IMAGE_SIZE.w / 2, y: -IMAGE_SIZE.h / 2 };
  const right = Math.max(...board.items.map((i) => i.x + i.w));
  const top = Math.min(...board.items.map((i) => i.y));
  return { x: right + 24, y: top };
}

/** Where a w×h card centred on (cx, cy) can go: there if it covers nothing, else the next free spot. */
export function spotFor(board: VisualBoard, cx: number, cy: number, w: number, h: number): { x: number; y: number } {
  const x = cx - w / 2;
  const y = cy - h / 2;
  const covers = board.items.some((i) => x < i.x + i.w && i.x < x + w && y < i.y + i.h && i.y < y + h);
  return covers ? nextFreeSpot(board) : { x, y };
}

/** The rectangle around every item, or null for an empty board. */
export function boardBounds(board: VisualBoard): { x: number; y: number; w: number; h: number } | null {
  if (!board.items.length) return null;
  const x = Math.min(...board.items.map((i) => i.x));
  const y = Math.min(...board.items.map((i) => i.y));
  const r = Math.max(...board.items.map((i) => i.x + i.w));
  const b = Math.max(...board.items.map((i) => i.y + i.h));
  return { x, y, w: r - x, h: b - y };
}

/** Every project asset the boards show, for backups and project copies. */
export function boardAssetIds(raw: unknown): { id: string; filename?: string }[] {
  return normalizeBoards(raw).flatMap((b) => b.items)
    .filter((i) => i.type === 'image' && i.assetId)
    .map((i) => ({ id: i.assetId as string, ...(i.filename ? { filename: i.filename } : {}) }));
}

/**
 * The boards with asset ids swapped, for a project copied with new ids, and
 * each picture's file name updated where the storage named it afresh.
 */
export function remapBoardAssets(
  raw: unknown, idMap: Map<string, string>, filenames: Map<string, string> = new Map(),
): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((b) => {
    if (!b || typeof b !== 'object' || !Array.isArray((b as Record<string, unknown>).items)) return b;
    const items = ((b as Record<string, unknown>).items as unknown[]).map((i) => {
      if (!i || typeof i !== 'object') return i;
      const rec = i as Record<string, unknown>;
      const newId = typeof rec.assetId === 'string' ? idMap.get(rec.assetId) : undefined;
      if (!newId) return rec;
      const filename = filenames.get(newId);
      return { ...rec, assetId: newId, ...(filename ? { filename } : {}) };
    });
    return { ...(b as Record<string, unknown>), items };
  });
}

/** A card's size while it is resized, within what a board keeps. */
export const clampItemSize = (size: number) => Math.min(MAX_ITEM_SIZE, Math.max(MIN_ITEM_SIZE, Math.round(size)));

export type BoardDirection = 'left' | 'right' | 'up' | 'down';

/**
 * The card an arrow key moves focus to: the nearest one whose centre lies that
 * way, with cards straight ahead preferred over ones off to the side.
 */
export function nearestItem(items: readonly BoardItem[], fromId: string, direction: BoardDirection): BoardItem | null {
  const from = items.find((i) => i.id === fromId);
  if (!from) return null;
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  let best: BoardItem | null = null;
  let bestScore = Infinity;
  for (const item of items) {
    if (item.id === fromId) continue;
    const dx = item.x + item.w / 2 - cx;
    const dy = item.y + item.h / 2 - cy;
    const ahead = direction === 'right' ? dx : direction === 'left' ? -dx : direction === 'down' ? dy : -dy;
    const aside = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (ahead <= 0) continue;
    const score = ahead + aside * 2;
    if (score < bestScore) { bestScore = score; best = item; }
  }
  return best;
}

/**
 * The pan/zoom view moved as little as it takes to show `item` inside a canvas
 * of `width` by `height`, with `margin` around it. The same view comes back
 * when the card is already on screen.
 */
export function viewShowing<V extends { x: number; y: number; zoom: number }>(
  view: V, item: Pick<BoardItem, 'x' | 'y' | 'w' | 'h'>, width: number, height: number, margin = 24,
): V {
  const shift = (start: number, size: number, room: number) => {
    const end = start + size;
    if (start < margin) return margin - start;
    if (end > room - margin) return Math.max(margin - start, room - margin - end);
    return 0;
  };
  const dx = shift(item.x * view.zoom + view.x, item.w * view.zoom, width);
  const dy = shift(item.y * view.zoom + view.y, item.h * view.zoom, height);
  return dx || dy ? { ...view, x: view.x + dx, y: view.y + dy } : view;
}
