import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import MoveMenu, { stepOptions, type MoveOption } from './MoveMenu';
import { beatPlace, moveBeatInColumn, moveBeatToColumn } from '../utils/beatMoves';
import type { MoveStep } from '../utils/listMoves';
import { colorName } from '../utils/colorNames';
import { t as translate } from '../i18n';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import {
  DndContext,
  closestCenter,
  pointerWithin,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  useDroppable,
} from '@dnd-kit/core';
import type {
  DragEndEvent,
  DragStartEvent,
  DragOverEvent,
  CollisionDetection,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import AltTextField from './AltTextField';
import { editableAltText, exportAlt, readAltText } from '../utils/altText';
import { useEditorStore, type BeatInfo, type BeatLinkPreview } from '../stores/editorStore';
import { api } from '../services/api';
import {
  beatSceneIds,
  ensureSceneUid,
  findSceneByUid,
  linkableScenes,
  resolveBeatScenes,
  sceneUidOf,
  toggleBeatScene,
  type LinkableScene,
} from '../utils/beatScenes';
import { announce, showToast } from './Toast';
import { useImageSrc } from '../hooks/useImageSrc';
import { useProjectStore } from '../stores/projectStore';
import { offerBeatPictures } from '../services/beatPictureUpload';
import { beatPictureSource, dataUrlBytes, hasBeatPicture } from '../utils/beatPictures';
import { BeatTemplateDialog } from './BeatTemplateDialog';

/* ─── Linked scenes (utils/beatScenes) ─── */
interface BeatScenesApi {
  /** The script's scenes; empty when the board has no editor to read. */
  scenes: LinkableScene[];
  /** Whether linking can give a scene the id it needs. */
  canLink: boolean;
  toggleScene: (beatId: string, scene: LinkableScene) => void;
  removeLink: (beatId: string, sceneId: string) => void;
  goToScene: (sceneId: string) => void;
}

/** How a card moves without dragging (MoveMenu): set by the board, read by each card. */
interface BeatMoveApi {
  options: (beat: BeatInfo) => MoveOption[];
  step?: (beat: BeatInfo, step: MoveStep) => void;
}
const BeatMoveContext = createContext<BeatMoveApi | null>(null);

const BeatScenesContext = createContext<BeatScenesApi>({
  scenes: [],
  canLink: false,
  toggleScene: () => {},
  removeLink: () => {},
  goToScene: () => {},
});

const sceneLabel = (s: LinkableScene) => `${s.number}. ${s.heading}`;

const BEAT_COLORS = [
  '', '#8b5cf6', '#4f46e5', '#2563eb', '#059669',
  '#eab308', '#f97316', '#ef4444', '#000000', '#ffffff',
];

/* ─── URL detection ─── */
const URL_REGEX = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/g;

function extractUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(URL_REGEX);
  return matches ? [...new Set(matches)] : [];
}

/* ─── Link Preview fetcher with in-memory cache ─── */
const _previewCache = new Map<string, BeatLinkPreview | 'loading' | 'error'>();

function useLinkPreviews(
  beatId: string,
  description: string,
  existingPreviews: BeatLinkPreview[] | undefined,
  onUpdate: (id: string, updates: Partial<BeatInfo>) => void,
) {
  const urls = useMemo(() => extractUrls(description), [description]);

  useEffect(() => {
    if (urls.length === 0) return;

    // Find URLs that aren't already cached on the beat or in the in-memory cache
    const existingUrls = new Set((existingPreviews || []).map((p) => p.url));
    const newUrls = urls.filter((u) => !existingUrls.has(u) && _previewCache.get(u) !== 'loading');

    if (newUrls.length === 0) {
      // Check if any cached previews can fill in
      const cached = urls
        .map((u) => _previewCache.get(u))
        .filter((v): v is BeatLinkPreview => !!v && typeof v === 'object');
      if (cached.length > 0 && cached.length > (existingPreviews || []).length) {
        onUpdate(beatId, { linkPreviews: cached });
      }
      return;
    }

    for (const url of newUrls) {
      _previewCache.set(url, 'loading');
      api.fetchLinkPreview(url).then((resp) => {
        const preview: BeatLinkPreview = {
          url: resp.url,
          title: resp.title,
          description: resp.description,
          image: resp.image,
          siteName: resp.site_name,
        };
        _previewCache.set(url, preview);
        // Merge into beat's cached previews
        const store = useEditorStore.getState();
        const beat = store.beats.find((b) => b.id === beatId);
        const current = beat?.linkPreviews || [];
        if (!current.some((p) => p.url === url)) {
          onUpdate(beatId, { linkPreviews: [...current, preview] });
        }
      }).catch(() => {
        _previewCache.set(url, 'error');
      });
    }
  }, [beatId, urls, existingPreviews, onUpdate]);

  // Return only previews for URLs still in the description
  return useMemo(() => {
    return (existingPreviews || []).filter((p) => urls.includes(p.url));
  }, [existingPreviews, urls]);
}

/* ─── Link Preview Card ─── */
const LinkPreviewCard: React.FC<{
  preview: BeatLinkPreview;
  onRemove: () => void;
}> = ({ preview, onRemove }) => {
  const { t } = useTranslation(['story', 'common']);
  return (
  <a
    className="beat-link-preview"
    href={preview.url}
    target="_blank"
    rel="noopener noreferrer"
    title={preview.url}
    onClick={(e) => e.stopPropagation()}
  >
    {preview.image && (
      <div className="beat-link-preview-image">
        <img src={preview.image} alt="" loading="lazy" />
      </div>
    )}
    <div className="beat-link-preview-body">
      {preview.siteName && <div className="beat-link-preview-site">{preview.siteName}</div>}
      <div className="beat-link-preview-title">{preview.title || preview.url}</div>
      {preview.description && <div className="beat-link-preview-desc">{preview.description}</div>}
    </div>
    <button
      className="beat-link-preview-remove"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onRemove(); }}
      title={t('beatBoard.removePreview')}
    >&times;</button>
  </a>
  );
};

/* ─── Render description text with clickable links ─── */
const DescriptionWithLinks: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return null;
  const parts = text.split(URL_REGEX);
  const urls = text.match(URL_REGEX) || [];
  const elements: React.ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]) elements.push(<span key={`t${i}`}>{parts[i]}</span>);
    if (urls[i]) {
      elements.push(
        <a
          key={`u${i}`}
          className="beat-desc-link"
          href={urls[i]}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          {urls[i]}
        </a>,
      );
    }
  }
  return <div className="beat-card-description-rendered">{elements}</div>;
};

/* ─── Beat Card Resize Handle (pointer events for mouse + touch) ─── */
const useResizeHandle = (
  onResize: (dw: number, dh: number) => void,
) => {
  const startRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = (e.target as HTMLElement).closest('.beat-card') as HTMLElement;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      startRef.current = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };

      const onMove = (ev: PointerEvent) => {
        if (!startRef.current) return;
        onResize(
          Math.max(160, startRef.current.w + (ev.clientX - startRef.current.x)),
          Math.max(80, startRef.current.h + (ev.clientY - startRef.current.y)),
        );
      };
      const onUp = () => {
        startRef.current = null;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    },
    [onResize],
  );

  return onPointerDown;
};

/* ─── Column Resize Handle (pointer events for mouse + touch) ─── */
const useColumnResize = (onResize: (width: number) => void) => {
  const startRef = useRef<{ x: number; w: number } | null>(null);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const col = (e.target as HTMLElement).closest('.beat-column') as HTMLElement;
      if (!col) return;
      startRef.current = { x: e.clientX, w: col.getBoundingClientRect().width };

      const onMove = (ev: PointerEvent) => {
        if (!startRef.current) return;
        onResize(Math.max(200, startRef.current.w + (ev.clientX - startRef.current.x)));
      };
      const onUp = () => {
        startRef.current = null;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    },
    [onResize],
  );

  return onPointerDown;
};

/* ─── Shared Beat Card Content (used in both auto and custom modes) ─── */
interface BeatCardContentProps {
  beat: BeatInfo;
  onUpdate: (id: string, updates: Partial<BeatInfo>) => void;
  onDelete: (id: string) => void;
  dragHandleProps?: Record<string, unknown>;
  resizePointerDown: (e: React.PointerEvent) => void;
}

const BeatCardContent: React.FC<BeatCardContentProps> = ({
  beat, onUpdate, onDelete, dragHandleProps, resizePointerDown,
}) => {
  const { t } = useTranslation(['story', 'common']);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showPlotlines, setShowPlotlines] = useState(false);
  const plotlines = useEditorStore((s) => s.plotlines);
  const beatPlotlines = plotlines.filter((p) => beat.plotlineIds?.includes(p.id));
  const togglePlotline = (id: string) => {
    const ids = beat.plotlineIds ?? [];
    onUpdate(beat.id, { plotlineIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  };
  const sceneLinks = useContext(BeatScenesContext);
  const moves = useContext(BeatMoveContext);
  const [showScenes, setShowScenes] = useState(false);
  const [sceneFilter, setSceneFilter] = useState('');
  /**
   * Where the scene picker sits, fixed to the viewport and worked out once when
   * it opens. Drawn inside the card it was clipped by the column (it opened up
   * into the column header), and it rode along with its button — ticking a
   * scene adds a chip row above the button, so the list moved under the finger
   * and the next tap landed on the wrong scene. Fixed and portalled, it stays
   * where it opened while the card grows underneath it.
   */
  const [scenePickerPos, setScenePickerPos] = useState<React.CSSProperties | null>(null);
  const sceneBtnRef = useRef<HTMLButtonElement>(null);
  const scenePickerRef = useRef<HTMLDivElement>(null);
  const closeScenePicker = useCallback(() => { setShowScenes(false); setScenePickerPos(null); }, []);
  const toggleScenePicker = () => {
    if (showScenes) { closeScenePicker(); return; }
    const btn = sceneBtnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    // Below the button when the list fits there, otherwise above it.
    const below = window.innerHeight - r.bottom >= 300 || r.top < 300;
    setScenePickerPos(below
      ? { position: 'fixed', top: r.bottom + 4, left, width, maxHeight: window.innerHeight - r.bottom - 12 }
      : { position: 'fixed', bottom: window.innerHeight - r.top + 4, left, width, maxHeight: r.top - 12 });
    setSceneFilter('');
    setShowScenes(true);
  };
  // Close on a click or tap outside, on Esc, and when the board scrolls (the
  // list is fixed to where the button was).
  useEffect(() => {
    if (!showScenes) return;
    const inside = (t: EventTarget | null) =>
      t instanceof Node && (!!scenePickerRef.current?.contains(t) || !!sceneBtnRef.current?.contains(t));
    const onDown = (e: PointerEvent) => { if (!inside(e.target)) closeScenePicker(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeScenePicker(); } };
    const onScroll = (e: Event) => { if (!inside(e.target)) closeScenePicker(); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeScenePicker);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeScenePicker);
    };
  }, [showScenes, closeScenePicker]);
  const linkedIds = beatSceneIds(beat);
  const { linked: linkedScenes, missing: missingScenes } = useMemo(
    () => resolveBeatScenes(beat, sceneLinks.scenes),
    [beat, sceneLinks.scenes],
  );
  const pickableScenes = useMemo(() => {
    const q = sceneFilter.trim().toLowerCase();
    return q ? sceneLinks.scenes.filter((s) => sceneLabel(s).toLowerCase().includes(q)) : sceneLinks.scenes;
  }, [sceneLinks.scenes, sceneFilter]);
  const [descFocused, setDescFocused] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const descHeightRef = useRef<number | null>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const imgH = beat.imageHeight || 0;
  const isImgFull = imgH === -1; // -1 = full card

  // Fetch and cache link previews for URLs in description
  const linkPreviews = useLinkPreviews(beat.id, beat.description, beat.linkPreviews, onUpdate);

  const handleRemovePreview = useCallback(
    (url: string) => {
      const updated = (beat.linkPreviews || []).filter((p) => p.url !== url);
      onUpdate(beat.id, { linkPreviews: updated });
      _previewCache.set(url, 'error'); // prevent re-fetch
    },
    [beat.id, beat.linkPreviews, onUpdate],
  );

  const cardStyle: React.CSSProperties = {
    ...(beat.color ? { borderLeftColor: beat.color, borderLeftWidth: 4 } : {}),
    ...(beat.cardHeight ? { height: beat.cardHeight, overflow: 'auto' } : {}),
  };

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        // Shown at once from inside the script, then moved into the project's
        // files (#406): asked first when it is large, and kept inside the script
        // until the upload succeeds.
        onUpdate(beat.id, { imageUrl: dataUrl, imageAssetId: '', imageFilename: '' });
        const { currentProject, currentScriptId } = useProjectStore.getState();
        if (currentProject) {
          offerBeatPictures(currentProject.id, currentScriptId, [{
            beatId: beat.id,
            label: beat.title.trim() || file.name,
            dataUrl,
            bytes: dataUrlBytes(dataUrl),
          }]);
        }
      };
      reader.onerror = () => {
        console.warn('[beat board] could not read the picture', reader.error);
        showToast(t('beatBoard.pictures.readFailed'), 'error');
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    },
    [beat.id, beat.title, onUpdate, t],
  );
  const projectId = useProjectStore((s) => s.currentProject?.id ?? null);
  const picture = useImageSrc(beatPictureSource(beat, projectId));
  const hasPicture = hasBeatPicture(beat);

  /* Image resize via bottom-edge drag */
  const imgResizeRef = useRef<{ startY: number; startH: number } | null>(null);
  const onImgResizeDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const imgContainer = (e.target as HTMLElement).closest('.beat-card-image') as HTMLElement;
      if (!imgContainer) return;
      imgResizeRef.current = { startY: e.clientY, startH: imgContainer.getBoundingClientRect().height };

      const onMove = (ev: PointerEvent) => {
        if (!imgResizeRef.current) return;
        const newH = Math.max(40, imgResizeRef.current.startH + (ev.clientY - imgResizeRef.current.startY));
        onUpdate(beat.id, { imageHeight: newH });
      };
      const onUp = () => {
        imgResizeRef.current = null;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    },
    [beat.id, onUpdate],
  );

  // The image's alt text, opened from the image's own buttons.
  const [altOpen, setAltOpen] = useState(false);
  const altKeys = { alt: 'imageAlt', decorative: 'imageDecorative' };
  const altButton = (
    <button
      className="beat-card-image-action-btn"
      onClick={() => setAltOpen((open) => !open)}
      aria-expanded={altOpen}
      aria-label={t('common:altText.label')}
      title={t('common:altText.label')}
    >{t('common:altText.short')}</button>
  );
  const altEditor = altOpen && (
    <AltTextField
      className="beat-card-image-alt"
      value={editableAltText(beat, altKeys)}
      onChange={(next) => onUpdate(beat.id, { imageAlt: next.alt, imageDecorative: next.decorative })}
    />
  );

  const imgStyle: React.CSSProperties = isImgFull
    ? { flex: 1, maxHeight: 'none' }
    : imgH > 0
      ? { height: imgH, maxHeight: 'none' }
      : {};

  const imgElStyle: React.CSSProperties = isImgFull
    ? { maxHeight: 'none', height: '100%' }
    : imgH > 0
      ? { maxHeight: imgH }
      : {};

  return (
    <div className={`beat-card${isImgFull ? ' beat-card-img-full' : ''}`} style={cardStyle}>
      {/* Floating drag handle over image */}
      {hasPicture && (
        <span className="beat-drag-icon beat-drag-icon-floating" {...(dragHandleProps || {})} style={{ touchAction: 'none' }}>&#x2630;</span>
      )}
      {hasPicture && (
        <>
          <div className="beat-card-image" style={imgStyle}>
            {picture.url
              ? <img src={picture.url} alt={exportAlt(readAltText(beat, altKeys))} style={imgElStyle} />
              : <div className={`beat-card-image-placeholder${picture.missing ? ' missing' : ''}`} style={imgElStyle} />}
            {!isImgFull && (
              <>
                <div className="beat-card-image-actions">
                  {altButton}
                  <button
                    className="beat-card-image-action-btn"
                    onClick={() => onUpdate(beat.id, { imageHeight: -1 })}
                    title={t('beatBoard.fillCard')}
                  >&#x229E;</button>
                  {imgH !== 0 && (
                    <button
                      className="beat-card-image-action-btn"
                      onClick={() => onUpdate(beat.id, { imageHeight: 0 })}
                      title={t('beatBoard.resetImageSize')}
                    >&#8634;</button>
                  )}
                  <button
                    className="beat-card-image-remove"
                    onClick={() => onUpdate(beat.id, { imageUrl: '', imageAssetId: '', imageFilename: '', imageHeight: 0, imageAlt: '', imageDecorative: false })}
                    title={t('beatBoard.removeImage')}
                  >&times;</button>
                </div>
                <div
                  className="beat-card-image-resize-handle"
                  onPointerDown={onImgResizeDown}
                  style={{ touchAction: 'none' }}
                />
              </>
            )}
          </div>
          {isImgFull && (
            <div className="beat-card-image-actions-floating">
              {altButton}
              <button
                className="beat-card-image-action-btn"
                onClick={() => onUpdate(beat.id, { imageHeight: 0 })}
                title={t('beatBoard.defaultSize')}
              >&#x229F;</button>
              <button
                className="beat-card-image-remove"
                onClick={() => onUpdate(beat.id, { imageUrl: '', imageAssetId: '', imageFilename: '', imageHeight: 0, imageAlt: '', imageDecorative: false })}
                title={t('beatBoard.removeImage')}
              >&times;</button>
            </div>
          )}
          {altEditor}
        </>
      )}

      {isImgFull ? (
        <div className="beat-card-content-bottom">
          <div className="beat-card-top">
            <span className="beat-drag-icon" {...(dragHandleProps || {})} style={{ touchAction: 'none' }}>&#x2630;</span>
            <input
              className="beat-card-title"
              value={beat.title}
              onChange={(e) => onUpdate(beat.id, { title: e.target.value })}
              placeholder={t('beatBoard.beatTitle')}
            />
            <button className="beat-card-delete" onClick={() => onDelete(beat.id)} title={t('beatBoard.deleteBeat')}>&times;</button>
          </div>
          {descFocused ? (
            <textarea
              ref={descRef}
              className="beat-card-description"
              value={beat.description}
              onChange={(e) => onUpdate(beat.id, { description: e.target.value })}
              onBlur={() => { if (descRef.current) descHeightRef.current = descRef.current.offsetHeight; setDescFocused(false); }}
              placeholder={t('beatBoard.describe')}
              rows={2}
              style={descHeightRef.current ? { height: descHeightRef.current } : undefined}
              autoFocus
            />
          ) : (
            <div className="beat-card-description-view" onClick={() => setDescFocused(true)}
              style={descHeightRef.current ? { minHeight: descHeightRef.current } : undefined}>
              {beat.description ? <DescriptionWithLinks text={beat.description} /> : (
                <span className="beat-card-desc-placeholder">{t('beatBoard.describe')}</span>
              )}
            </div>
          )}
          {linkPreviews.length > 0 && (
            <div className="beat-link-previews">
              {linkPreviews.map((p) => (
                <LinkPreviewCard key={p.url} preview={p} onRemove={() => handleRemovePreview(p.url)} />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="beat-card-top">
            <span className="beat-drag-icon" {...(dragHandleProps || {})} style={{ touchAction: 'none' }}>&#x2630;</span>
            <input
              className="beat-card-title"
              value={beat.title}
              onChange={(e) => onUpdate(beat.id, { title: e.target.value })}
              placeholder={t('beatBoard.beatTitle')}
            />
            <button className="beat-card-delete" onClick={() => onDelete(beat.id)} title={t('beatBoard.deleteBeat')}>&times;</button>
          </div>
          {descFocused ? (
            <textarea
              ref={descRef}
              className="beat-card-description"
              value={beat.description}
              onChange={(e) => onUpdate(beat.id, { description: e.target.value })}
              onBlur={() => { if (descRef.current) descHeightRef.current = descRef.current.offsetHeight; setDescFocused(false); }}
              placeholder={t('beatBoard.describe')}
              rows={3}
              style={descHeightRef.current ? { height: descHeightRef.current } : undefined}
              autoFocus
            />
          ) : (
            <div className="beat-card-description-view" onClick={() => setDescFocused(true)}
              style={descHeightRef.current ? { minHeight: descHeightRef.current } : undefined}>
              {beat.description ? <DescriptionWithLinks text={beat.description} /> : (
                <span className="beat-card-desc-placeholder">{t('beatBoard.describe')}</span>
              )}
            </div>
          )}
          {linkPreviews.length > 0 && (
            <div className="beat-link-previews">
              {linkPreviews.map((p) => (
                <LinkPreviewCard key={p.url} preview={p} onRemove={() => handleRemovePreview(p.url)} />
              ))}
            </div>
          )}
        </>
      )}

      {beatPlotlines.length > 0 && (
        <div className="beat-card-plotlines">
          {beatPlotlines.map((p) => (
            <span key={p.id} className="beat-plotline-chip" style={{ borderColor: p.color, color: p.color }}>
              {p.name || t('beatBoard.plotline')}
            </span>
          ))}
        </div>
      )}

      {(linkedScenes.length > 0 || missingScenes.length > 0) && (
        <div className="beat-card-scenes">
          {linkedScenes.map((s) => (
            <button
              key={s.uid!}
              className="beat-scene-chip"
              onClick={() => sceneLinks.goToScene(s.uid!)}
              title={t('beatBoard.goToScene', { scene: sceneLabel(s) })}
            >
              <span className="beat-scene-chip-label">{sceneLabel(s)}</span>
            </button>
          ))}
          {missingScenes.map((id) => (
            <span
              key={id}
              className="beat-scene-chip beat-scene-chip-missing"
              title={t('beatBoard.sceneDeletedTitle')}
            >
              {t('beatBoard.sceneDeleted')}
              <button
                className="beat-scene-chip-remove"
                onClick={() => sceneLinks.removeLink(beat.id, id)}
                title={t('beatBoard.removeLink')}
                aria-label={t('beatBoard.removeLinkAria')}
              >&times;</button>
            </span>
          ))}
        </div>
      )}

      <div className="beat-card-toolbar" style={{ marginTop: 'auto' }}>
        {moves && (
          <MoveMenu
            className="beat-toolbar-btn beat-move"
            itemLabel={beat.title || t('beatBoard.beatTitle')}
            options={moves.options(beat)}
            onStep={moves.step ? (step) => moves.step!(beat, step) : undefined}
          />
        )}
        <div className="beat-color-picker-wrap">
          <button
            className="beat-toolbar-btn"
            onClick={() => setShowColorPicker(!showColorPicker)}
            title={beat.color ? `${t('beatBoard.color')}: ${colorName(beat.color) ?? beat.color}` : t('beatBoard.color')}
            aria-label={beat.color ? `${t('beatBoard.color')}: ${colorName(beat.color) ?? beat.color}` : t('beatBoard.color')}
            aria-expanded={showColorPicker}
            style={beat.color ? { color: beat.color } : undefined}
          >&#9679;</button>
          {showColorPicker && (
            <div className="beat-color-picker">
              {BEAT_COLORS.map((c) => (
                <button
                  key={c || 'none'}
                  className={`beat-color-swatch${beat.color === c ? ' active' : ''}`}
                  style={c ? { background: c } : undefined}
                  onClick={() => { onUpdate(beat.id, { color: c }); setShowColorPicker(false); }}
                  title={c ? (colorName(c) ?? c) : t('beatBoard.noColor')}
                  aria-label={c ? (colorName(c) ?? c) : t('beatBoard.noColor')}
                  aria-pressed={beat.color === c}
                >{!c && <span className="beat-color-none">&times;</span>}</button>
              ))}
            </div>
          )}
        </div>
        {plotlines.length > 0 && (
          <div className="beat-color-picker-wrap">
            <button
              className="beat-toolbar-btn"
              onClick={() => setShowPlotlines(!showPlotlines)}
              title={t('beatBoard.plotlines')}
              aria-label={t('beatBoard.plotlines')}
              aria-expanded={showPlotlines}
            >&#8801;</button>
            {showPlotlines && (
              <div className="beat-plotline-picker">
                {plotlines.map((p) => (
                  <label key={p.id} className="beat-plotline-option">
                    <input
                      type="checkbox"
                      checked={!!beat.plotlineIds?.includes(p.id)}
                      onChange={() => togglePlotline(p.id)}
                    />
                    <span className="beat-plotline-dot" style={{ background: p.color }} />
                    <span>{p.name || t('beatBoard.plotline')}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        {sceneLinks.canLink && (
          <div className="beat-color-picker-wrap">
            <button
              ref={sceneBtnRef}
              className={`beat-toolbar-btn${linkedIds.length ? ' beat-toolbar-btn-on' : ''}`}
              onClick={toggleScenePicker}
              title={t('beatBoard.linkedScenes')}
              aria-label={t('beatBoard.linkedScenes')}
              aria-expanded={showScenes}
            >&#127916;</button>
            {showScenes && scenePickerPos && createPortal(
              <div
                ref={scenePickerRef}
                className="beat-scene-picker"
                role="group"
                aria-label={t('beatBoard.linkedScenes')}
                style={scenePickerPos}
                // The card under it is draggable; keep presses here from starting a drag.
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="beat-scene-picker-title">{t('beatBoard.linkedScenes')}</div>
                {sceneLinks.scenes.length === 0 ? (
                  <div className="beat-scene-picker-empty">{t('beatBoard.noScenesYet')}</div>
                ) : (
                  <>
                    {sceneLinks.scenes.length > 8 && (
                      <input
                        className="beat-scene-picker-filter"
                        value={sceneFilter}
                        onChange={(e) => setSceneFilter(e.target.value)}
                        placeholder={t('beatBoard.findScene')}
                        aria-label={t('beatBoard.findSceneAria')}
                        autoFocus
                      />
                    )}
                    <div className="beat-scene-picker-list">
                      {pickableScenes.map((s) => (
                        <label key={s.pos} className="beat-plotline-option" title={sceneLabel(s)}>
                          <input
                            type="checkbox"
                            checked={!!s.uid && linkedIds.includes(s.uid)}
                            onChange={() => sceneLinks.toggleScene(beat.id, s)}
                          />
                          <span className="beat-scene-picker-label">{sceneLabel(s)}</span>
                        </label>
                      ))}
                      {pickableScenes.length === 0 && (
                        <div className="beat-scene-picker-empty">{t('beatBoard.noSceneMatches')}</div>
                      )}
                    </div>
                  </>
                )}
              </div>,
              document.body,
            )}
          </div>
        )}
        <button className="beat-toolbar-btn" onClick={() => fileInputRef.current?.click()} title={t('beatBoard.attachImage')}>&#128247;</button>
        <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleFileChange} />
        {(beat.cardWidth > 0 || beat.cardHeight > 0) && (
          <button
            className="beat-toolbar-btn"
            onClick={() => onUpdate(beat.id, { cardWidth: 0, cardHeight: 0 })}
            title={t('beatBoard.resetSize')}
          >&#8634;</button>
        )}
      </div>

      {/* Resize handle */}
      <div className="beat-card-resize-handle" onPointerDown={resizePointerDown} style={{ touchAction: 'none' }} />
    </div>
  );
};

/* ─── Sortable Beat Card (auto-arrange mode) ─── */
interface SortableBeatCardProps {
  beat: BeatInfo;
  onUpdate: (id: string, updates: Partial<BeatInfo>) => void;
  onDelete: (id: string) => void;
}

const SortableBeatCard: React.FC<SortableBeatCardProps> = ({ beat, onUpdate, onDelete }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: beat.id });

  const wrapStyle: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    width: beat.cardWidth || undefined,
    flexShrink: 0,
  };

  const handleResize = useCallback(
    (w: number, h: number) => {
      onUpdate(beat.id, { cardWidth: w, cardHeight: h });
    },
    [beat.id, onUpdate],
  );
  const resizePointerDown = useResizeHandle(handleResize);

  return (
    <div ref={setNodeRef} style={wrapStyle} className="beat-card-wrap">
      <BeatCardContent
        beat={beat}
        onUpdate={onUpdate}
        onDelete={onDelete}
        dragHandleProps={{ ...attributes, ...listeners }}
        resizePointerDown={resizePointerDown}
      />
    </div>
  );
};

/* ─── Free-position Beat Card (custom-arrange mode) ─── */
interface FreeBeatCardProps {
  beat: BeatInfo;
  onUpdate: (id: string, updates: Partial<BeatInfo>) => void;
  onDelete: (id: string) => void;
}

const FreeBeatCard: React.FC<FreeBeatCardProps> = ({ beat, onUpdate, onDelete }) => {
  const dragRef = useRef<{ startX: number; startY: number; beatX: number; beatY: number } | null>(null);

  const handleResize = useCallback(
    (w: number, h: number) => {
      onUpdate(beat.id, { cardWidth: w, cardHeight: h });
    },
    [beat.id, onUpdate],
  );
  const resizePointerDown = useResizeHandle(handleResize);

  const bx = beat.x || 0;
  const by = beat.y || 0;

  const onDragPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = { startX: e.clientX, startY: e.clientY, beatX: bx, beatY: by };

      const onMove = (ev: PointerEvent) => {
        if (!dragRef.current) return;
        const newX = Math.max(0, dragRef.current.beatX + (ev.clientX - dragRef.current.startX));
        const newY = Math.max(0, dragRef.current.beatY + (ev.clientY - dragRef.current.startY));
        onUpdate(beat.id, { x: newX, y: newY });
      };
      const onUp = () => {
        dragRef.current = null;
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    },
    [beat.id, bx, by, onUpdate],
  );

  const wrapStyle: React.CSSProperties = {
    position: 'absolute',
    left: bx,
    top: by,
    width: beat.cardWidth || 240,
    zIndex: 1,
  };

  return (
    <div style={wrapStyle} className="beat-card-wrap beat-card-wrap-free">
      <BeatCardContent
        beat={beat}
        onUpdate={onUpdate}
        onDelete={onDelete}
        dragHandleProps={{ onPointerDown: onDragPointerDown, style: { touchAction: 'none', cursor: 'grab' } }}
        resizePointerDown={resizePointerDown}
      />
    </div>
  );
};

/* ─── DragOverlay card ─── */
const BeatCardOverlay: React.FC<{ beat: BeatInfo }> = ({ beat }) => (
  <div className="beat-card beat-card-overlay" style={beat.color ? { borderLeftColor: beat.color, borderLeftWidth: 4 } : {}}>
    <div className="beat-card-top"><span className="beat-drag-icon">&#x2630;</span><input className="beat-card-title" value={beat.title} readOnly /></div>
  </div>
);

/* ─── Custom Canvas (free-form mode) ─── */
interface CustomCanvasProps {
  beats: BeatInfo[];
  onUpdateBeat: (id: string, updates: Partial<BeatInfo>) => void;
  onDeleteBeat: (id: string) => void;
}

const CustomCanvas: React.FC<CustomCanvasProps> = ({
  beats, onUpdateBeat, onDeleteBeat,
}) => {
  return (
    <div className="beat-custom-canvas">
      {beats.map((beat) => (
        <FreeBeatCard
          key={beat.id}
          beat={beat}
          onUpdate={onUpdateBeat}
          onDelete={onDeleteBeat}
        />
      ))}
    </div>
  );
};

/* ─── Custom collision detection: prefer beat cards, fallback to column droppables ─── */
const beatCollisionDetection: CollisionDetection = (args) => {
  const centerCollisions = closestCenter(args);
  if (centerCollisions.length > 0) return centerCollisions;
  return pointerWithin(args);
};

/* ─── Main Beat Board ─── */
interface BeatBoardProps {
  /** The script's editor, for linking beats to its scenes. Without one the
   *  board works as before, minus scene links. */
  editor?: Editor | null;
  /** Drawn as the split screen's second pane, where the board is not "open"
   *  in the full-view sense. */
  embedded?: boolean;
  onRequestClose?: () => void;
}

const BeatBoard: React.FC<BeatBoardProps> = ({ editor = null, embedded = false, onRequestClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const {
    beats, beatBoardOpen, beatColumns, beatArrangeMode,
    addBeat, updateBeat, deleteBeat, setBeats,
    addBeatColumn, updateBeatColumn, deleteBeatColumn,
    setBeatArrangeMode, toggleBeatBoard,
    beatUndo, beatRedo,
  } = useEditorStore();

  // The script's scenes, kept current while the board is open — a
  // collaborator can add or move scenes meanwhile. Watched through
  // 'transaction', not 'update': loading a script sets its content without an
  // update event, so a board already open when the app started (the panel is
  // restored) kept the empty document's scene list and showed every linked
  // scene as deleted.
  const [docVersion, setDocVersion] = useState(0);
  useEffect(() => {
    if (!editor || (!beatBoardOpen && !embedded)) return;
    const bump = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) setDocVersion((v) => v + 1);
    };
    editor.on('transaction', bump);
    // The document may have changed while the board was closed.
    setDocVersion((v) => v + 1);
    return () => { editor.off('transaction', bump); };
  }, [editor, beatBoardOpen, embedded]);
  const scenes = useMemo<LinkableScene[]>(
    () => (editor && !editor.isDestroyed && (beatBoardOpen || embedded) ? linkableScenes(editor.state.doc) : []),
    // docVersion stands for editor.state.doc, which is not a React value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, docVersion, beatBoardOpen, embedded],
  );

  const sceneLinks = useMemo<BeatScenesApi>(() => ({
    scenes,
    canLink: !!editor && !editor.isDestroyed,
    toggleScene: (beatId, scene) => {
      if (!editor || editor.isDestroyed) return;
      const beat = useEditorStore.getState().beats.find((b) => b.id === beatId);
      if (!beat) return;
      try {
        let uid = scene.uid;
        if (!uid) {
          // First link to this scene: its heading needs an id.
          if (!editor.isEditable) {
            showToast(t('beatBoard.toast.readOnly'), 'error');
            return;
          }
          const given = ensureSceneUid(editor.state, scene.pos);
          if (!given) {
            showToast(t('beatBoard.toast.sceneMoved'), 'error');
            return;
          }
          if (given.tr) {
            editor.view.dispatch(given.tr);
            // A suggester's session keeps a new id but not a changed one
            // (editor/suggestions onlyGivesSceneIds): link only what landed.
            if (sceneUidOf(editor.state.doc.nodeAt(scene.pos)?.attrs) !== given.uid) {
              showToast(t('beatBoard.toast.suggesting'), 'error');
              return;
            }
          }
          uid = given.uid;
        }
        updateBeat(beatId, { sceneIds: toggleBeatScene(beat, uid) });
      } catch (err) {
        console.error('[BeatBoard] could not link the beat to the scene', err);
        showToast(t('beatBoard.toast.linkFailed'), 'error');
      }
    },
    removeLink: (beatId, sceneId) => {
      const beat = useEditorStore.getState().beats.find((b) => b.id === beatId);
      if (!beat) return;
      updateBeat(beatId, { sceneIds: beatSceneIds(beat).filter((id) => id !== sceneId) });
    },
    goToScene: (sceneId) => {
      if (!editor || editor.isDestroyed) return;
      if (!findSceneByUid(editor.state.doc, sceneId)) {
        showToast(t('beatBoard.toast.sceneGone'), 'info');
        return;
      }
      // The board stands in for the script; close it, then go to the scene
      // once the script is back on screen.
      if (!embedded && useEditorStore.getState().beatBoardOpen) toggleBeatBoard();
      setTimeout(() => requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const scene = findSceneByUid(editor.state.doc, sceneId);
        if (!scene) return;
        try {
          editor.chain().focus().setTextSelection(scene.pos + 1).scrollIntoView().run();
        } catch (err) {
          console.error('[BeatBoard] could not go to the linked scene', err);
        }
      }), 0);
    },
  }), [editor, scenes, updateBeat, toggleBeatBoard, embedded, t]);

  const boardRef = useRef<HTMLDivElement>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [maximizedColumnId, setMaximizedColumnId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  // Undo/redo + Escape keyboard shortcuts — only when focus is inside the beat board
  useEffect(() => {
    if (!beatBoardOpen && !embedded) return;
    const handler = (e: KeyboardEvent) => {
      const focusInBoard = !!boardRef.current?.contains(document.activeElement);
      // Escape restores maximized column. The full view owns the screen, so it
      // answers even when focus has dropped to <body>; an embedded board shares
      // the screen with the script and only answers while focus is inside it.
      if (e.key === 'Escape' && maximizedColumnId && (focusInBoard || !embedded)) {
        e.preventDefault();
        setMaximizedColumnId(null);
        return;
      }
      if (!focusInBoard) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        beatUndo();
      } else if (mod && ((e.key === 'z' && e.shiftKey) || e.key === 'y')) {
        e.preventDefault();
        e.stopPropagation();
        beatRedo();
      }
    };
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [beatBoardOpen, embedded, beatUndo, beatRedo, maximizedColumnId]);

  const sortedColumns = [...beatColumns].sort((a, b) => a.position - b.position);
  const isSingleColumn = sortedColumns.length === 1;

  const handleAddColumn = useCallback(() => {
    // i18n-ignore: stored as the column's title, so it is data the writer can rename
    addBeatColumn(`Column ${beatColumns.length + 1}`);
  }, [addBeatColumn, beatColumns.length]);

  const handleDragStart = useCallback((e: DragStartEvent) => setActiveDragId(String(e.active.id)), []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) return;
      const activeBeat = beats.find((b) => b.id === active.id);
      if (!activeBeat) return;

      const overId = String(over.id);

      // Check if dragging over a beat in a different column
      const overBeat = beats.find((b) => b.id === overId);
      if (overBeat && overBeat.columnId !== activeBeat.columnId) {
        setBeats(beats.map((b) => b.id === activeBeat.id ? { ...b, columnId: overBeat.columnId } : b));
        return;
      }

      // Check if dragging over an empty column droppable (id starts with "column-drop-")
      if (overId.startsWith('column-drop-')) {
        const targetColId = overId.replace('column-drop-', '');
        if (targetColId !== activeBeat.columnId) {
          setBeats(beats.map((b) => b.id === activeBeat.id ? { ...b, columnId: targetColId, position: 0 } : b));
        }
      }
    },
    [beats, setBeats],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragId(null);
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const activeBeat = beats.find((b) => b.id === active.id);
      const overBeat = beats.find((b) => b.id === over.id);
      if (!activeBeat || !overBeat) return;

      const columnId = overBeat.columnId;
      const updated = beats.map((b) => b.id === activeBeat.id ? { ...b, columnId } : b);
      const colBeats = updated.filter((b) => b.columnId === columnId).sort((a, b) => a.position - b.position);
      const oldIdx = colBeats.findIndex((b) => b.id === active.id);
      const newIdx = colBeats.findIndex((b) => b.id === over.id);
      if (oldIdx === -1 || newIdx === -1) return;
      const reordered = arrayMove(colBeats, oldIdx, newIdx);
      const posMap = new Map(reordered.map((b, i) => [b.id, i]));
      setBeats(updated.map((b) => { const p = posMap.get(b.id); return p !== undefined ? { ...b, position: p } : b; }));
    },
    [beats, setBeats],
  );

  const activeBeat = activeDragId ? beats.find((b) => b.id === activeDragId) : null;

  // Moving a beat without dragging it: within its column or to another, or
  // nudged about the free-form canvas.
  const moveApi = useMemo<BeatMoveApi>(() => {
    const said = (beatsAfter: BeatInfo[], id: string) => {
      const beat = beatsAfter.find((b) => b.id === id);
      const place = beatPlace(beatsAfter, id);
      const column = sortedColumns.find((c) => c.id === beat?.columnId);
      if (place) announce(translate('a11y:move.movedToColumn', { position: place[0] + 1, total: place[1], column: column?.title || '' }));
    };
    if (beatArrangeMode === 'custom') {
      const nudge = (beat: BeatInfo, dx: number, dy: number) => {
        updateBeat(beat.id, { x: Math.max(0, (beat.x || 0) + dx), y: Math.max(0, (beat.y || 0) + dy) });
      };
      return {
        options: (beat) => [
          { label: translate('a11y:move.up'), run: () => nudge(beat, 0, -40), disabled: (beat.y || 0) <= 0 },
          { label: translate('a11y:move.down'), run: () => nudge(beat, 0, 40) },
          { label: translate('a11y:move.left'), run: () => nudge(beat, -40, 0), disabled: (beat.x || 0) <= 0 },
          { label: translate('a11y:move.right'), run: () => nudge(beat, 40, 0) },
        ],
      };
    }
    const step = (beat: BeatInfo, s: MoveStep) => {
      const next = moveBeatInColumn(useEditorStore.getState().beats, beat.id, s);
      if (next) { setBeats(next); said(next, beat.id); }
    };
    return {
      step,
      options: (beat) => {
        const [index, length] = beatPlace(beats, beat.id) ?? [0, 1];
        const columns = sortedColumns.filter((c) => c.id !== beat.columnId).map((c, i) => ({
          label: translate('a11y:move.toColumn', { column: c.title || translate('a11y:move.untitledColumn') }),
          separatorBefore: i === 0,
          run: () => {
            const next = moveBeatToColumn(useEditorStore.getState().beats, beat.id, c.id);
            if (next) { setBeats(next); said(next, beat.id); }
          },
        }));
        return [...stepOptions(index, length, (s) => step(beat, s)), ...columns];
      },
    };
  }, [beatArrangeMode, beats, sortedColumns, setBeats, updateBeat]);

  // Ensure at least one column exists for adding beats in custom mode
  const defaultColumnId = sortedColumns.length > 0 ? sortedColumns[0].id : '';

  const handleAddBeatFree = useCallback(() => {
    // i18n-ignore: stored as the column's / beat's title (data the writer can rename)
    const colId = defaultColumnId || addBeatColumn('Column 1');
    const offset = (beats.length % 10) * 30;
    addBeat('New Beat', colId);
    setTimeout(() => {
      const store = useEditorStore.getState();
      const latest = store.beats[store.beats.length - 1];
      if (latest && (latest.x || 0) === 0 && (latest.y || 0) === 0) {
        updateBeat(latest.id, { x: 40 + offset, y: 40 + offset });
      }
    }, 0);
  }, [defaultColumnId, beats.length, addBeat, addBeatColumn, updateBeat]);

  if (!beatBoardOpen && !embedded) return null;

  return (
    <BeatScenesContext.Provider value={sceneLinks}>
    <BeatMoveContext.Provider value={moveApi}>
    <div className="beat-board" ref={boardRef}>
      <div className="beat-board-header">
        <span className="beat-board-title">{t('beatBoard.title')}</span>
        <span className="beat-board-info">
          {t('beatBoard.beatCount', { count: beats.length })}
        </span>

        {/* Mode toggle */}
        <div className="beat-mode-toggle">
          <button
            className={`beat-mode-btn${beatArrangeMode === 'auto' ? ' active' : ''}`}
            onClick={() => setBeatArrangeMode('auto')}
            title={t('beatBoard.autoArrangeTitle')}
          >{t('beatBoard.autoArrange')}</button>
          <button
            className={`beat-mode-btn${beatArrangeMode === 'custom' ? ' active' : ''}`}
            onClick={() => setBeatArrangeMode('custom')}
            title={t('beatBoard.customTitle')}
          >{t('beatBoard.custom')}</button>
        </div>

        <button className="beat-board-add-col-btn" onClick={() => setTemplatesOpen(true)}>{t('beatTemplates.open')}</button>
        {beatArrangeMode === 'auto' ? (
          <button className="beat-board-add-col-btn" onClick={handleAddColumn}>{t('beatBoard.addColumn')}</button>
        ) : (
          <button className="beat-board-add-col-btn" onClick={handleAddBeatFree}>{t('beatBoard.addBeat')}</button>
        )}

        {/* The board replaces the script, and on a touch device the Tools menu
            that opened it is not an obvious way back out. */}
        <button
          className="panel-close-btn"
          onClick={onRequestClose ?? toggleBeatBoard}
          title={t('beatBoard.close')}
          aria-label={t('beatBoard.close')}
        >
          &times;
        </button>
      </div>

      {beatArrangeMode === 'auto' ? (
        <DndContext sensors={sensors} collisionDetection={beatCollisionDetection} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>
          <div className={`beat-board-columns${maximizedColumnId ? ' beat-board-columns-maximized' : ''}`}>
            {/* A new script's board has no columns, and nothing else on it
                says where beats come from. */}
            {sortedColumns.length === 0 && (
              <div className="beat-board-empty">
                <p>{t('beatBoard.empty')}</p>
                <div className="beat-board-empty-actions">
                  <button className="beat-board-add-col-btn" onClick={() => setTemplatesOpen(true)}>{t('beatTemplates.open')}</button>
                  <button className="beat-board-add-col-btn" onClick={handleAddColumn}>{t('beatBoard.addColumn')}</button>
                </div>
              </div>
            )}
            {sortedColumns.map((col) => {
              if (maximizedColumnId && maximizedColumnId !== col.id) return null;
              const colBeats = beats.filter((b) => b.columnId === col.id).sort((a, b) => a.position - b.position);

              return <BeatColumnView
                key={col.id}
                col={col}
                colBeats={colBeats}
                isSingleColumn={isSingleColumn || maximizedColumnId === col.id}
                isMaximized={maximizedColumnId === col.id}
                onToggleMaximize={() => setMaximizedColumnId(maximizedColumnId === col.id ? null : col.id)}
                showMaximizeBtn={true}
                onUpdateColumn={updateBeatColumn}
                onDeleteColumn={deleteBeatColumn}
                onAddBeat={addBeat}
                onUpdateBeat={updateBeat}
                onDeleteBeat={deleteBeat}
              />;
            })}
          </div>
          <DragOverlay dropAnimation={{ duration: 200, easing: 'ease' }}>{activeBeat ? <BeatCardOverlay beat={activeBeat} /> : null}</DragOverlay>
        </DndContext>
      ) : (
        <CustomCanvas
          beats={beats}
          onUpdateBeat={updateBeat}
          onDeleteBeat={deleteBeat}
        />
      )}
      {templatesOpen && <BeatTemplateDialog onClose={() => setTemplatesOpen(false)} />}
    </div>
    </BeatMoveContext.Provider>
    </BeatScenesContext.Provider>
  );
};

/* ─── Column component with resize handle ─── */
interface BeatColumnViewProps {
  col: { id: string; title: string; width: number };
  colBeats: BeatInfo[];
  isSingleColumn: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  showMaximizeBtn: boolean;
  onUpdateColumn: (id: string, updates: Partial<{ title: string; width: number }>) => void;
  onDeleteColumn: (id: string) => void;
  onAddBeat: (title: string, columnId: string) => void;
  onUpdateBeat: (id: string, updates: Partial<BeatInfo>) => void;
  onDeleteBeat: (id: string) => void;
}

const BeatColumnView: React.FC<BeatColumnViewProps> = ({
  col, colBeats, isSingleColumn, isMaximized, onToggleMaximize, showMaximizeBtn,
  onUpdateColumn, onDeleteColumn, onAddBeat, onUpdateBeat, onDeleteBeat,
}) => {
  const { t } = useTranslation(['story', 'common']);
  const colResizePointerDown = useColumnResize((w) => onUpdateColumn(col.id, { width: w }));
  const { setNodeRef: setDropRef } = useDroppable({ id: `column-drop-${col.id}` });

  const colStyle: React.CSSProperties = isMaximized
    ? { flex: 1, maxWidth: 'none', minWidth: 0 }
    : isSingleColumn
      ? { flex: 1, maxWidth: 'none', minWidth: 0 }
      : col.width > 0
        ? { width: col.width, minWidth: 200, maxWidth: 'none', flexShrink: 0 }
        : {};

  return (
    <div className={`beat-column${isMaximized ? ' beat-column-maximized' : ''}`} style={colStyle}>
      <div className="beat-column-header">
        <input
          className="beat-column-title-input"
          value={col.title}
          onChange={(e) => onUpdateColumn(col.id, { title: e.target.value })}
          placeholder={t('beatBoard.columnName')}
        />
        {showMaximizeBtn && (
          <button
            className="beat-column-maximize"
            onClick={onToggleMaximize}
            title={isMaximized ? t('beatBoard.restoreColumn') : t('beatBoard.maximizeColumn')}
          >{isMaximized ? '\u29C9' : '\u2922'}</button>
        )}
        <button className="beat-column-delete" onClick={() => onDeleteColumn(col.id)} title={t('beatBoard.deleteColumn')}>&times;</button>
      </div>
      <SortableContext items={colBeats.map((b) => b.id)} strategy={verticalListSortingStrategy}>
        <div ref={setDropRef} className={`beat-column-cards${isSingleColumn ? ' beat-column-cards-wrap' : ''}`}>
          {colBeats.map((beat) => (
            <SortableBeatCard key={beat.id} beat={beat} onUpdate={onUpdateBeat} onDelete={onDeleteBeat} />
          ))}
        </div>
      </SortableContext>
      <button className="beat-add-btn" onClick={() => onAddBeat(/* i18n-ignore: stored beat title */ 'New Beat', col.id)}>{t('beatBoard.addBeat')}</button>
      {/* Column resize handle (right edge) */}
      {!isSingleColumn && !isMaximized && <div className="beat-column-resize-handle" onPointerDown={colResizePointerDown} style={{ touchAction: 'none' }} />}
    </div>
  );
};

export default BeatBoard;
