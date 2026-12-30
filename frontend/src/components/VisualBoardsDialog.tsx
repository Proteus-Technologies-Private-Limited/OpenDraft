/**
 * View → Visual Boards…
 *
 * Mind maps and mood boards saved with the script (utils/visualBoards): a
 * canvas of notes and images from the project's assets, placed by dragging,
 * joined by lines. Drag the background (or two fingers) to move around, the
 * wheel or a pinch to zoom; double-click the background for a note.
 * On a computer it can pop out into a window of its own (PanelPopout.tsx).
 */
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import MoveMenu from './MoveMenu';
import { t as translate } from '../i18n';
import { FaImage, FaImages, FaLink, FaPlus, FaProjectDiagram, FaStickyNote, FaTrash } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import AltTextField from './AltTextField';
import { PanelPopoutButton } from './PanelPopout';
import { PanelPlaceContext, VISUAL_BOARDS_PANEL } from './panelPlace';
import { editableAltText, exportAlt, readAltText } from '../utils/altText';
import { AssetImagePicker } from './ReferenceImages';
import { announce, showToast } from './Toast';
import { api } from '../services/api';
import { useImageSrc } from '../hooks/useImageSrc';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useAssetStore } from '../stores/assetStore';
import {
  addConnectedIdea, addItem, boardBounds, BOARD_COLORS, connect, disconnect, newBoard, newImage, newNote,
  raiseItem, removeItem, spotFor, updateItem, clampItemSize, nearestItem, type BoardDirection, IMAGE_SIZE, NOTE_SIZE,
  type BoardItem, type BoardKind, type VisualBoard, viewShowing,
} from '../utils/visualBoards';
import '../styles/visualBoards.css';

interface View { x: number; y: number; zoom: number }
type Selection = { item: string } | { link: string } | null;
/** A card being moved or resized, drawn from here until it is let go. */
interface Gesture { id: string; mode: 'move' | 'resize'; startX: number; startY: number; item: BoardItem; moved: boolean }

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

const ARROW_DIRECTIONS: Partial<Record<string, BoardDirection>> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

interface Props {
  onClose: () => void;
  /** Drawn in a window of its own rather than as a dialog. */
  windowed?: boolean;
  /** Whether the dialog offers a window of its own. */
  canPopOut?: boolean;
}

/** The board last shown, so it stays open as the boards move between the dialog and a window. */
let lastBoardId: string | null = null;

const VisualBoardsDialog: React.FC<Props> = ({ onClose, windowed = false, canPopOut = false }) => {
  const { t } = useTranslation(['story', 'common']);
  const boards = useEditorStore((s) => s.visualBoards);
  const setBoards = useEditorStore((s) => s.setVisualBoards);
  const projectId = useProjectStore((s) => s.currentProject?.id ?? '');
  const { assets, setAssets } = useAssetStore();
  const [activeId, setActiveId] = useState<string | null>(lastBoardId ?? boards[0]?.id ?? null);
  // As the Story Timeline: in its window the button goes back to the dialog.
  const place = useContext(PanelPlaceContext);
  const popPlace = useMemo(() => (windowed ? place : { where: 'dock' as const }), [windowed, place]);
  const board = boards.find((b) => b.id === activeId) ?? boards[0] ?? null;
  const [selection, setSelection] = useState<Selection>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  // The selected image's alt text box, opened from the toolbar.
  const [altOpen, setAltOpen] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const listRef = useRef<HTMLUListElement>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [draft, setDraft] = useState<BoardItem | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pan = useRef<{ x: number; y: number; view: View; pinch?: number } | null>(null);

  const selectedItem = selection && 'item' in selection ? board?.items.find((i) => i.id === selection.item) ?? null : null;

  const save = useCallback((next: VisualBoard) => {
    setBoards(useEditorStore.getState().visualBoards.map((b) => (b.id === next.id ? next : b)));
  }, [setBoards]);

  const fit = useCallback((b: VisualBoard | null) => {
    const el = canvasRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const bounds = b && boardBounds(b);
    if (!bounds) { setView({ x: width / 2, y: height / 2, zoom: 1 }); return; }
    const zoom = clampZoom(Math.min(1, (width - 80) / bounds.w, (height - 80) / bounds.h));
    setView({ x: width / 2 - (bounds.x + bounds.w / 2) * zoom, y: height / 2 - (bounds.y + bounds.h / 2) * zoom, zoom });
  }, []);

  const boardId = board?.id;
  useEffect(() => { lastBoardId = boardId ?? null; }, [boardId]);
  useLayoutEffect(() => {
    fit(useEditorStore.getState().visualBoards.find((b) => b.id === boardId) ?? null);
    setSelection(null);
    setEditingId(null);
    setConnectFrom(null);
    setConfirmDelete(false);
  }, [boardId, fit]);

  useEffect(() => {
    if (!projectId || !pickerOpen) return;
    api.listAssets(projectId).then(setAssets).catch((err) => console.warn('Failed to fetch assets:', err));
  }, [projectId, pickerOpen, setAssets]);

  const toWorld = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
  };
  /** The middle of what is on screen, in board coordinates. */
  const screenCentre = () => {
    const r = canvasRef.current?.getBoundingClientRect();
    return r ? { x: (r.width / 2 - view.x) / view.zoom, y: (r.height / 2 - view.y) / view.zoom } : { x: 0, y: 0 };
  };

  const create = (kind: BoardKind) => {
    const count = boards.filter((b) => b.kind === kind).length + 1;
    const name = kind === 'mind' ? t('boards.mindMapN', { number: count }) : t('boards.moodBoardN', { number: count });
    const next = newBoard(kind, name);
    setBoards([...boards, next]);
    setActiveId(next.id);
    if (kind === 'mind') setTimeout(() => { setSelection({ item: next.items[0].id }); setEditingId(next.items[0].id); });
  };

  const deleteBoard = () => {
    if (!board) return;
    const rest = boards.filter((b) => b.id !== board.id);
    setBoards(rest);
    setActiveId(rest[0]?.id ?? null);
    // The confirm button goes away with the board; keep focus in the dialog so
    // Escape still closes it.
    setTimeout(() => {
      const target = rest.length ? listRef.current?.querySelector<HTMLElement>('button[aria-current="true"]') : newRef.current?.querySelector<HTMLElement>('button');
      target?.focus();
    });
  };

  /**
   * Pan so a focused card is on screen. The canvas clips its world and moves
   * it with `view`, so the browser's own scroll-into-view must never apply:
   * it would scroll the clipped canvas behind the view's back.
   */
  const panToItem = (item: BoardItem) => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    setView((v) => viewShowing(v, item, r.width, r.height));
  };

  const addNoteAt = (x: number, y: number, exact = false) => {
    if (!board) return;
    const spot = exact ? { x: x - NOTE_SIZE.w / 2, y: y - NOTE_SIZE.h / 2 } : spotFor(board, x, y, NOTE_SIZE.w, NOTE_SIZE.h);
    const note = newNote(spot.x, spot.y);
    save(addItem(board, note));
    setSelection({ item: note.id });
    setEditingId(note.id);
  };

  const addIdea = () => {
    if (!board || !selectedItem) return;
    const result = addConnectedIdea(board, selectedItem.id);
    if (!result) return;
    save(result.board);
    setSelection({ item: result.id });
    setEditingId(result.id);
  };

  const placeImages = (list: { id: string; filename?: string }[]) => {
    let next = useEditorStore.getState().visualBoards.find((b) => b.id === board?.id);
    if (!next || !list.length) return;
    const centre = screenCentre();
    for (const a of list) {
      const spot = spotFor(next, centre.x, centre.y, IMAGE_SIZE.w, IMAGE_SIZE.h);
      next = addItem(next, newImage(spot.x, spot.y, a.id, a.filename));
    }
    save(next);
  };

  const upload = async (files: FileList | null) => {
    if (!projectId || !board || !files?.length) return;
    setUploading(true);
    const added: { id: string; filename?: string }[] = [];
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const data = await api.uploadAsset(projectId, file, [`board:${board.name}`]);
        const id = data?.id || data?.asset?.id;
        if (id) added.push({ id, filename: data?.filename ?? data?.asset?.filename });
      }
    } catch (err) {
      showToast(t('boards.uploadFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setUploading(false);
      placeImages(added);
    }
  };

  // Moving a card from the keyboard or the Move menu: never past the top or
  // left edge (as on the Beat Board), and said aloud, since nothing else is.
  const nudgeItem = (item: BoardItem, dx: number, dy: number) => {
    if (!board) return;
    const x = Math.max(0, item.x + dx);
    const y = Math.max(0, item.y + dy);
    if (x === item.x && y === item.y) return;
    save(updateItem(board, item.id, { x, y }));
    announce(translate('a11y:move.movedToPoint', { x: Math.round(x), y: Math.round(y) }));
  };

  const removeSelection = () => {
    if (!board || !selection) return;
    if ('item' in selection) save(removeItem(board, selection.item));
    else save(disconnect(board, selection.link));
    setSelection(null);
    // The removed card had focus; keep it in the board so the keys still work.
    canvasRef.current?.focus();
  };

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    setView((v) => {
      const zoom = clampZoom(v.zoom * factor);
      return { zoom, x: px - ((px - v.x) / v.zoom) * zoom, y: py - ((py - v.y) / v.zoom) * zoom };
    });
  }, []);

  // Wheel zoom has to be non-passive to stop the page scrolling.
  const hasCanvas = !!board;
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => ({ ...v, x: v.x - e.deltaX }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [hasCanvas, zoomAt]);

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pan.current = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, view, pinch: Math.hypot(a.x - b.x, a.y - b.y) };
      setGesture(null);
      setDraft(null);
      return;
    }
    if (e.target === e.currentTarget || (e.target as Element).classList.contains('vb-world')) {
      pan.current = { x: e.clientX, y: e.clientY, view };
      setSelection(null);
      setEditingId(null);
      setConnectFrom(null);
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pan.current;
    if (p?.pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const r = canvasRef.current!.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      const zoom = clampZoom(p.view.zoom * Math.hypot(a.x - b.x, a.y - b.y) / p.pinch);
      const ox = p.x - r.left;
      const oy = p.y - r.top;
      setView({ zoom, x: mx - ((ox - p.view.x) / p.view.zoom) * zoom, y: my - ((oy - p.view.y) / p.view.zoom) * zoom });
      return;
    }
    if (p) { setView({ ...p.view, x: p.view.x + e.clientX - p.x, y: p.view.y + e.clientY - p.y }); return; }
    if (!gesture) return;
    const dx = (e.clientX - gesture.startX) / view.zoom;
    const dy = (e.clientY - gesture.startY) / view.zoom;
    if (!gesture.moved && Math.hypot(dx * view.zoom, dy * view.zoom) < 4) return;
    if (!gesture.moved) setGesture({ ...gesture, moved: true });
    const i = gesture.item;
    setDraft(gesture.mode === 'move'
      ? { ...i, x: Math.round(i.x + dx), y: Math.round(i.y + dy) }
      : { ...i, w: clampItemSize(i.w + dx), h: clampItemSize(i.h + dy) });
  };

  const onCanvasPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && pan.current?.pinch) { pan.current = null; return; }
    pan.current = null;
    if (!gesture || !board) return;
    if (draft && gesture.moved) save(raiseItem(updateItem(board, draft.id, { x: draft.x, y: draft.y, w: draft.w, h: draft.h }), draft.id));
    else if (connectFrom && connectFrom !== gesture.id) {
      save(connect(board, connectFrom, gesture.id));
      setConnectFrom(null);
    }
    setGesture(null);
    setDraft(null);
  };

  const startItemGesture = (e: React.PointerEvent, item: BoardItem, mode: Gesture['mode']) => {
    if (editingId === item.id || pointers.current.size > 0) return;
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Captured on the card, not the canvas, so its double-click still reaches it.
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSelection({ item: item.id });
    if (editingId) setEditingId(null);
    setGesture({ id: item.id, mode, startX: e.clientX, startY: e.clientY, item, moved: false });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (editingId || connectFrom || selection) { e.stopPropagation(); setEditingId(null); setConnectFrom(null); setSelection(null); }
      return;
    }
    if (editingId || (e.target as HTMLElement).closest('input, textarea, select, button')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selection) { e.preventDefault(); removeSelection(); }
    // Tab is left to move through the dialog; a connected idea is Ctrl/⌘+Enter.
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && selectedItem) { e.preventDefault(); addIdea(); }
    else if (e.key === 'Enter' && selectedItem) { e.preventDefault(); setEditingId(selectedItem.id); }
    else if (board && e.key.startsWith('Arrow')) {
      const direction = ARROW_DIRECTIONS[e.key];
      if (!direction) return;
      e.preventDefault();
      if (e.altKey && selectedItem) {
        // Alt+arrows move the card; with Shift, further.
        const step = e.shiftKey ? 50 : 10;
        const dx = direction === 'left' ? -step : direction === 'right' ? step : 0;
        const dy = direction === 'up' ? -step : direction === 'down' ? step : 0;
        nudgeItem(selectedItem, dx, dy);
        return;
      }
      // Arrows go from card to card; from the canvas, to the first card.
      const next = selectedItem ? nearestItem(items, selectedItem.id, direction) : items[0] ?? null;
      if (next) canvasRef.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(next.id)}"]`)?.focus({ preventScroll: true });
    }
  };

  const items = useMemo(() => (board?.items ?? []).map((i) => (draft?.id === i.id ? draft : i)), [board, draft]);
  // Drawn in a fixed order and stacked by z-index: moving a card's element to
  // the front between the two clicks of a double-click would send the
  // double-click to the canvas instead.
  const drawOrder = useMemo(() => items.map((item, layer) => ({ item, layer })).sort((a, b) => (a.item.id < b.item.id ? -1 : 1)), [items]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const centreOf = (i: BoardItem) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2 });
  const isSelected = (id: string) => !!selection && 'item' in selection && selection.item === id;
  // One card in the tab order: the selected one, or else the first.
  const focusTarget = selection && 'item' in selection ? selection.item : items[0]?.id;
  const label = (i: BoardItem) => i.text || (i.type === 'image' ? exportAlt(readAltText(i)) || t('boards.image') : t('boards.emptyNote'));

  const box = (
        <div className="dialog-box visual-boards" role={windowed ? 'region' : 'dialog'} aria-modal={windowed ? undefined : true} aria-labelledby="vb-title"
          onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && !windowed) onClose(); }}>
          <div className="dialog-header vb-header">
            <span id="vb-title">{t('boards.title')}</span>
            {(windowed || canPopOut) && (
              <PanelPlaceContext.Provider value={popPlace}>
                <PanelPopoutButton panel={VISUAL_BOARDS_PANEL} className="vb-popout" />
              </PanelPlaceContext.Provider>
            )}
          </div>
          <div className="vb-body">
            <aside className="vb-list">
              <div className="vb-new" ref={newRef}>
                <button type="button" className="dialog-btn" onClick={() => create('mind')}><FaProjectDiagram aria-hidden /> {t('boards.newMindMap')}</button>
                <button type="button" className="dialog-btn" onClick={() => create('mood')}><FaImages aria-hidden /> {t('boards.newMoodBoard')}</button>
              </div>
              <ul aria-label={t('boards.listLabel')} ref={listRef}>
                {boards.map((b) => (
                  <li key={b.id} className={b.id === board?.id ? 'is-active' : ''}>
                    <button type="button" onClick={() => setActiveId(b.id)} aria-current={b.id === board?.id}>
                      {b.kind === 'mind' ? <FaProjectDiagram aria-hidden /> : <FaImages aria-hidden />}
                      <span>{b.name || t('boards.untitled')}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            <section className="vb-main" onKeyDown={onKeyDown}>
              {!board ? (
                <div className="vb-empty">
                  <p>{t('boards.empty')}</p>
                </div>
              ) : (
                <>
                  <div className="vb-toolbar" role="toolbar" aria-label={t('boards.toolbar')}>
                    <input className="vb-name" value={board.name} aria-label={t('boards.name')} placeholder={t('boards.untitled')}
                      onChange={(e) => save({ ...board, name: e.target.value.slice(0, 200) })} />
                    <button type="button" className="dialog-btn" onClick={() => { const c = screenCentre(); addNoteAt(c.x, c.y); }}>
                      <FaStickyNote aria-hidden /> {t('boards.addNote')}
                    </button>
                    <button type="button" className="dialog-btn" disabled={!projectId || uploading} title={projectId ? undefined : t('boards.needsProject')}
                      onClick={() => fileRef.current?.click()}>
                      <FaImage aria-hidden /> {uploading ? t('boards.uploading') : t('boards.addImage')}
                    </button>
                    <button type="button" className="dialog-btn" disabled={!projectId} title={projectId ? undefined : t('boards.needsProject')}
                      onClick={() => setPickerOpen(true)}>
                      {t('boards.fromAssets')}
                    </button>
                    <span className="vb-sep" />
                    <button type="button" className="dialog-btn" disabled={!selectedItem} onClick={addIdea} title={t('boards.addIdeaTip')}>
                      <FaPlus aria-hidden /> {t('boards.addIdea')}
                    </button>
                    <button type="button" className={`dialog-btn${connectFrom ? ' is-on' : ''}`} disabled={!selectedItem && !connectFrom}
                      aria-pressed={!!connectFrom}
                      onClick={() => setConnectFrom(connectFrom ? null : selectedItem?.id ?? null)}>
                      <FaLink aria-hidden /> {t('boards.connect')}
                    </button>
                    {selectedItem?.type === 'image' && (
                      <button type="button" className={`dialog-btn${altOpen ? ' is-on' : ''}`} aria-expanded={altOpen}
                        onClick={() => setAltOpen((open) => !open)}>
                        {t('common:altText.menu')}
                      </button>
                    )}
                    {selectedItem && (
                      <span className="vb-colors" role="group" aria-label={t('boards.colour')}>
                        {['', ...BOARD_COLORS].map((c) => (
                          <button key={c || 'none'} type="button" className={`vb-swatch vb-color-${c || 'none'}${selectedItem.color === c ? ' is-on' : ''}`}
                            aria-pressed={selectedItem.color === c}
                            aria-label={colourName(t, c)} title={colourName(t, c)}
                            onClick={() => save(updateItem(board, selectedItem.id, { color: c }))} />
                        ))}
                      </span>
                    )}
                    {selectedItem && (
                      <MoveMenu
                        className="dialog-btn"
                        itemLabel={label(selectedItem)}
                        options={([['up', 0, -50], ['down', 0, 50], ['left', -50, 0], ['right', 50, 0]] as const).map(([dir, dx, dy]) => ({
                          label: translate(`a11y:move.${dir}`),
                          run: () => nudgeItem(selectedItem, dx, dy),
                          disabled: (dx < 0 && selectedItem.x <= 0) || (dy < 0 && selectedItem.y <= 0),
                        }))}
                      />
                    )}
                    <button type="button" className="dialog-btn" disabled={!selection} onClick={removeSelection}
                      aria-label={t('boards.deleteSelected')} title={t('boards.deleteSelected')}>
                      <FaTrash aria-hidden />
                    </button>
                    <span className="vb-grow" />
                    <span className="vb-zoom">
                      <button type="button" className="dialog-btn" onClick={() => zoomAt(1 / 1.2)} aria-label={t('boards.zoomOut')}>−</button>
                      <span aria-live="polite">{Math.round(view.zoom * 100)}%</span>
                      <button type="button" className="dialog-btn" onClick={() => zoomAt(1.2)} aria-label={t('boards.zoomIn')}>+</button>
                      <button type="button" className="dialog-btn" onClick={() => fit(board)}>{t('boards.fit')}</button>
                    </span>
                  </div>
                  {altOpen && selectedItem?.type === 'image' && (
                    <AltTextField className="vb-alt-text" value={editableAltText(selectedItem)}
                      onChange={(next) => {
                        const current = useEditorStore.getState().visualBoards.find((b) => b.id === board.id);
                        if (current) save(updateItem(current, selectedItem.id, { alt: next.alt, decorative: next.decorative }));
                      }} />
                  )}
                  {connectFrom && <p className="vb-hint" role="status">{t('boards.connectHint')}</p>}
                  <div ref={canvasRef} className={`vb-canvas vb-kind-${board.kind}${connectFrom ? ' is-connecting' : ''}`} tabIndex={0}
                    aria-label={t('boards.canvas', { name: board.name || t('boards.untitled') })}
                    onPointerDown={onCanvasPointerDown} onPointerMove={onCanvasPointerMove}
                    onPointerUp={onCanvasPointerUp} onPointerCancel={onCanvasPointerUp}
                    // Tab, or a note's editor taking focus, can still make the
                    // browser scroll this clipped box; undo it, the view pans instead.
                    onScroll={(e) => { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0; }}
                    onDoubleClick={(e) => {
                      if (e.target !== e.currentTarget && !(e.target as Element).classList.contains('vb-world')) return;
                      const p = toWorld(e.clientX, e.clientY);
                      addNoteAt(p.x, p.y, true);
                    }}>
                    <div className="vb-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
                      <svg className="vb-links" aria-hidden={false}>
                        {board.links.map((l) => {
                          const a = byId.get(l.from);
                          const b = byId.get(l.to);
                          if (!a || !b) return null;
                          const p = centreOf(a);
                          const q = centreOf(b);
                          const on = !!selection && 'link' in selection && selection.link === l.id;
                          return (
                            <g key={l.id} className={`vb-link${on ? ' is-selected' : ''}`}
                              onPointerDown={(e) => { e.stopPropagation(); setSelection({ link: l.id }); }}>
                              <title>{t('boards.linkBetween', { from: label(a), to: label(b) })}</title>
                              <line className="vb-link-hit" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
                              <line className="vb-link-line" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
                            </g>
                          );
                        })}
                      </svg>
                      {drawOrder.map(({ item, layer }) => (
                        <div key={item.id}
                          className={`vb-item vb-${item.type} vb-color-${item.color || 'none'}${isSelected(item.id) ? ' is-selected' : ''}${connectFrom === item.id ? ' is-source' : ''}`}
                          style={{ left: item.x, top: item.y, width: item.w, height: item.h, zIndex: item.id === draft?.id ? items.length + 1 : layer + 1 }}
                          role="button" aria-pressed={isSelected(item.id)} aria-label={label(item)}
                          tabIndex={item.id === focusTarget ? 0 : -1} data-item-id={item.id}
                          onFocus={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (!isSelected(item.id)) setSelection({ item: item.id });
                            panToItem(item);
                          }}
                          onPointerDown={(e) => startItemGesture(e, item, 'move')}
                          onDoubleClick={(e) => { e.stopPropagation(); setEditingId(item.id); }}>
                          {item.type === 'image' && item.assetId && (
                            <BoardImage projectId={projectId} item={item} />
                          )}
                          {editingId === item.id ? (
                            <textarea className="vb-edit" autoFocus defaultValue={item.text}
                              placeholder={item.type === 'image' ? t('boards.caption') : t('boards.notePlaceholder')}
                              aria-label={item.type === 'image' ? t('boards.caption') : t('boards.noteText')}
                              onPointerDown={(e) => e.stopPropagation()}
                              onFocus={(e) => e.currentTarget.select()}
                              onChange={(e) => {
                                const current = useEditorStore.getState().visualBoards.find((b) => b.id === board.id);
                                if (current) save(updateItem(current, item.id, { text: e.currentTarget.value.slice(0, 2000) }));
                              }}
                              onBlur={() => setEditingId((id) => (id === item.id ? null : id))}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); (e.currentTarget.closest('.vb-item') as HTMLElement | null)?.focus(); }
                              }} />
                          ) : item.text ? (
                            <div className={item.type === 'image' ? 'vb-caption' : 'vb-text'}>{item.text}</div>
                          ) : item.type === 'note' ? (
                            <div className="vb-text vb-placeholder">{t('boards.emptyNote')}</div>
                          ) : null}
                          {isSelected(item.id) && editingId !== item.id && (
                            <span className="vb-resize" aria-hidden onPointerDown={(e) => startItemGesture(e, item, 'resize')} />
                          )}
                        </div>
                      ))}
                    </div>
                    {board.items.length === 0 && (
                      <p className="vb-canvas-empty">{board.kind === 'mood' ? t('boards.emptyMood') : t('boards.emptyMind')}</p>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
          <div className="dialog-footer">
            {board && (confirmDelete ? (
              <span className="vb-confirm" role="alert">
                {t('boards.deleteConfirm', { name: board.name || t('boards.untitled') })}
                <button type="button" className="dialog-btn dialog-btn-danger" onClick={deleteBoard}>{t('boards.deleteBoard')}</button>
                <button type="button" className="dialog-btn" onClick={() => setConfirmDelete(false)}>{t('common:cancel')}</button>
              </span>
            ) : (
              <button type="button" className="dialog-btn" onClick={() => setConfirmDelete(true)}>{t('boards.deleteBoard')}</button>
            ))}
            <span className="vb-help">{t('boards.help')}</span>
            <div style={{ flex: 1 }} />
            <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden
            onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
        </div>
  );

  return (
    <>
      {windowed
        ? <div className="visual-boards-window">{box}</div>
        : <ModalOverlay className="dialog-overlay" onClick={onClose}>{box}</ModalOverlay>}
      {pickerOpen && board && (
        <AssetImagePicker
          title={t('boards.pickImages', { name: board.name || t('boards.untitled') })}
          assets={assets}
          linkedIds={board.items.flatMap((i) => (i.assetId ? [i.assetId] : []))}
          emptyText={t('boards.noImages')}
          getUrl={(id) => api.getAssetUrl(projectId, id)}
          onPick={(id) => placeImages([{ id, filename: assets.find((a) => a.id === id)?.filename }])}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
};

/** An image card's picture, fetched with the signed-in user's credentials where the server needs them. */
const BoardImage: React.FC<{ projectId: string; item: BoardItem }> = ({ projectId, item }) => {
  const { url } = useImageSrc({ assetId: item.assetId, projectId, filename: item.filename });
  return url ? <img src={url} alt={item.decorative ? '' : exportAlt(readAltText(item)) || item.text} draggable={false} /> : <span className="vb-image-missing" />;
};

function colourName(t: (key: 'boards.colours.none' | 'boards.colours.yellow' | 'boards.colours.pink' | 'boards.colours.blue' | 'boards.colours.green' | 'boards.colours.purple' | 'boards.colours.grey') => string, c: string): string {
  switch (c) {
    case 'yellow': return t('boards.colours.yellow');
    case 'pink': return t('boards.colours.pink');
    case 'blue': return t('boards.colours.blue');
    case 'green': return t('boards.colours.green');
    case 'purple': return t('boards.colours.purple');
    case 'grey': return t('boards.colours.grey');
    default: return t('boards.colours.none');
  }
}

export default VisualBoardsDialog;
