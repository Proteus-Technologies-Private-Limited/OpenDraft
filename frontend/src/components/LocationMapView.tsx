/**
 * The Map tab of a location: a picture of the area (a town plan, a floor plan,
 * a map of the story's world) with the project's other locations pinned on it.
 *
 * A pinned location can have a map of its own, so a kingdom leads to a city and
 * the city to a house. Pins are kept as fractions of the picture, so they stay
 * put at any size and when a redrawn picture of the same area replaces it.
 *
 * The same picture can carry action sequences: numbered events, joined in the
 * order they happen, each tied to its scene. One sequence, or the locations,
 * shows at a time.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LocationEntry, LocationMap } from '../services/api';
import type { SceneBrief } from '../utils/sceneDetails';
import type { LinkableScene } from '../utils/beatScenes';
import { addSequence, mapsShowing, newMapId, onMap, withEvent, withPin, withSequence, withoutPin, withoutSequence } from '../utils/locationData';
import { singleLine } from '../utils/nodeText';
import { useImageSrc } from '../hooks/useImageSrc';
import { confirmAction } from '../utils/confirmAction';
import { ImageSlot } from './StoryPanelParts';
import MapSequencePanel from './MapSequencePanel';
import Select from './Select';

const ZOOMS = [1, 1.5, 2, 3, 4];
/** Pointer travel, in px, before a press on a pin counts as a drag. */
const DRAG_SLOP = 4;
/** How far an arrow key moves a pin, as a fraction of the picture; with Shift, further. */
const NUDGE = 0.005;
const NUDGE_FAR = 0.05;
/** The view choice that starts a sequence rather than showing one. */
const NEW_SEQUENCE = 'new';
const NO_MAP: LocationMap = { imageAssetId: '', pins: [] };
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

interface Props {
  projectId: string;
  location: LocationEntry;
  locations: LocationEntry[];
  scenesByLocation: ReadonlyMap<string, SceneBrief[]>;
  /** The open script's scenes, for tying events to. */
  scenes: readonly LinkableScene[];
  /** The scene's stable id, given one if it has none; null when it could not be (the writer has been told). */
  sceneIdOf: (scene: LinkableScene) => string | null;
  /** The action sequence on show, '' for the locations; undefined until the writer picks. */
  shownSequence: string | undefined;
  onShowSequence: (id: string) => void;
  /** The picture has been deleted from the project since. */
  imageMissing: boolean;
  /**
   * Make a change to the map as it is stored now, which may hold pins a co-writer
   * added since. An empty imageAssetId takes the map off. Resolves false when it was not saved.
   */
  onSave: (change: (map: LocationMap) => LocationMap) => Promise<boolean>;
  onOpenLocation: (id: string, tab: 'details' | 'map') => void;
  onOpenScene: (scene: { pos: number }) => void;
}

const LocationMapView: React.FC<Props> = ({
  projectId, location, locations, scenesByLocation, scenes, sceneIdOf, shownSequence, onShowSequence, imageMissing, onSave, onOpenLocation, onOpenScene,
}) => {
  const { t } = useTranslation(['story', 'menu']);
  // What the writer has done, shown at once and until the last save is back.
  const [draft, setDraft] = useState<LocationMap | null>(null);
  const latest = useRef<LocationMap | null>(null);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The selected pin goes where the map is clicked next. */
  const [moving, setMoving] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [zoom, setZoom] = useState(1);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);
  const focusPin = useRef<string | null>(null);
  /** An event just put in its place takes the cursor, to say what happens there. */
  const [writeAbout, setWriteAbout] = useState<string | null>(null);

  const map = draft ?? location.map ?? null;
  const image = useImageSrc({ assetId: map?.imageAssetId, projectId });
  const byId = new Map(locations.map((l) => [l.id, l]));
  // A location deleted since takes its pin with it.
  const pins = (map?.pins ?? []).filter((p) => byId.has(p.locationId));
  const sequences = map?.sequences ?? [];
  // A map with only sequences opens on its first.
  const sequenceId = shownSequence ?? (pins.length ? '' : sequences[0]?.id);
  const sequence = sequences.find((s) => s.id === sequenceId) ?? null;
  const events = sequence?.events ?? [];
  const selected = sequence ? null : pins.find((p) => p.locationId === selectedId) ?? null;
  const selectedEvent = events.findIndex((e) => e.id === selectedId);
  const parents = mapsShowing(locations, location.id);

  /** Show a pin on its way, before it is let go. */
  const preview = (next: LocationMap | null) => {
    latest.current = next;
    setDraft(next);
  };
  /** Show a change now and save it after the ones before it, so none is written over by an older one. */
  const commit = (change: (map: LocationMap) => LocationMap) => {
    const next = change(map ?? NO_MAP);
    preview(next);
    saves.current = saves.current.then(() => onSave(change)).then(() => {
      if (latest.current === next) setDraft(null);
    });
  };
  /** Put what is on show, an event of the sequence or a location's pin, at a place. */
  const moved = (m: LocationMap, id: string, x: number, y: number) => (
    sequence ? withEvent(m, sequence.id, id, { x, y }) : withPin(m, id, x, y)
  );
  const place = (id: string, x: number, y: number) => commit((m) => moved(m, id, x, y));

  const pointOf = (e: { clientX: number; clientY: number }) => {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };

  // Zooming keeps the middle of the view where it was.
  const centre = useRef<{ x: number; y: number } | null>(null);
  const viewCentre = () => {
    const f = frameRef.current!;
    const c = canvasRef.current!;
    return {
      x: onMap((f.scrollLeft + f.clientWidth / 2) / (c.offsetWidth || 1)),
      y: onMap((f.scrollTop + Math.min(f.clientHeight, c.offsetHeight) / 2) / (c.offsetHeight || 1)),
    };
  };
  const zoomBy = (step: number) => {
    const next = ZOOMS[ZOOMS.indexOf(zoom) + step];
    if (!next) return;
    centre.current = viewCentre();
    setZoom(next);
  };
  useLayoutEffect(() => {
    const f = frameRef.current;
    const c = canvasRef.current;
    if (!centre.current || !f || !c) return;
    f.scrollLeft = centre.current.x * c.offsetWidth - f.clientWidth / 2;
    f.scrollTop = centre.current.y * c.offsetHeight - f.clientHeight / 2;
    centre.current = null;
  }, [zoom]);

  // A pin just added takes the focus, so the arrow keys move it straight away.
  useEffect(() => {
    if (!focusPin.current) return;
    canvasRef.current?.querySelector<HTMLElement>(`[data-pin="${focusPin.current}"]`)?.focus({ preventScroll: true });
    focusPin.current = null;
  });

  const parentLinks = parents.length > 0 && (
    <div className="sp-note">
      {t('locations.map.onMapOf')}{' '}
      {parents.map((p, i) => (
        <React.Fragment key={p.id}>
          {i > 0 && ' · '}
          <button type="button" className="sp-link" onClick={() => onOpenLocation(p.id, 'map')}>{p.name}</button>
        </React.Fragment>
      ))}
    </div>
  );

  const picture = (
    <ImageSlot
      projectId={projectId}
      assetId={null}
      name={t('locations.map.imageName', { name: location.name })}
      uploadTag={`location:${location.name}`}
      onChange={(assetId) => {
        if (!assetId) return;
        setReplacing(false);
        commit((m) => ({ ...m, imageAssetId: assetId }));
      }}
    />
  );

  if (!map?.imageAssetId || imageMissing || image.missing) {
    return (
      <>
        {parentLinks}
        <div className="sp-note">{map?.imageAssetId ? t('locations.map.missing') : t('locations.map.help')}</div>
        {picture}
      </>
    );
  }

  const addPin = (id: string) => {
    if (!id) return;
    const { x, y } = viewCentre();
    place(id, x, y);
    setSelectedId(id);
    setMoving(true);
    focusPin.current = id;
  };
  const removePin = (id: string) => {
    commit((m) => withoutPin(m, id));
    setSelectedId(null);
    setMoving(false);
  };
  const removeMap = async () => {
    const question = sequences.length ? 'locations.map.confirmRemoveAll' : 'locations.map.confirmRemove';
    if (!(await confirmAction(t(question, { name: location.name })))) return;
    commit(() => NO_MAP);
    setSelectedId(null);
    setMoving(false);
  };

  const showView = (id: string) => {
    setSelectedId(null);
    setMoving(false);
    if (id !== NEW_SEQUENCE) { onShowSequence(id); return; }
    const created = newMapId('seq');
    commit((m) => addSequence(m, created, t('locations.sequence.defaultName', { n: sequences.length + 1 })));
    onShowSequence(created);
  };
  const addEvent = () => {
    if (!sequence) return;
    const id = newMapId('evt');
    const at = viewCentre();
    // The action usually goes on in the scene it was in.
    const sceneId = events[events.length - 1]?.sceneId;
    commit((m) => withSequence(m, sequence.id, (s) => ({ ...s, events: [...s.events, { id, text: '', ...(sceneId ? { sceneId } : {}), ...at }] })));
    setSelectedId(id);
    setMoving(true);
    focusPin.current = id;
  };
  const removeEvent = async (id: string) => {
    if (!sequence) return;
    const index = events.findIndex((e) => e.id === id);
    if (index < 0) return;
    if (events[index].text.trim() && !(await confirmAction(t('locations.sequence.confirmRemoveEvent', { n: index + 1 })))) return;
    commit((m) => withSequence(m, sequence.id, (s) => ({ ...s, events: s.events.filter((e) => e.id !== id) })));
    setSelectedId(null);
    setMoving(false);
  };
  const removeSequence = async () => {
    if (!sequence) return;
    if (events.length && !(await confirmAction(t('locations.sequence.confirmDelete', { name: sequenceName(sequence.name) })))) return;
    commit((m) => withoutSequence(m, sequence.id));
    showView('');
  };
  const sequenceName = (name: string) => name || t('locations.sequence.unnamed');

  const unpinned = locations
    .filter((l) => l.id !== location.id && !pins.some((p) => p.locationId === l.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const scenesAt = (id: string) => scenesByLocation.get(id) ?? [];

  const onPinPointerDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id, startX: e.clientX, startY: e.clientY, moved: false };
  };
  const onPinPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < DRAG_SLOP) return;
    d.moved = true;
    const { x, y } = pointOf(e);
    preview(moved(map, d.id, x, y));
  };
  const onPinPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    const { x, y } = pointOf(e);
    setMoving(false);
    place(d.id, x, y);
  };
  const onPinPointerCancel = () => {
    if (drag.current?.moved) preview(null);
    drag.current = null;
  };
  const onPinKeyDown = (e: React.KeyboardEvent, pin: { id: string; x: number; y: number }) => {
    const step = ARROWS[e.key];
    if (step) {
      e.preventDefault();
      const by = e.shiftKey ? NUDGE_FAR : NUDGE;
      preview(moved(map, pin.id, pin.x + step[0] * by, pin.y + step[1] * by));
    } else if (e.key === 'Delete') {
      e.preventDefault();
      if (sequence) void removeEvent(pin.id);
      else removePin(pin.id);
    } else if (e.key === 'Escape' && moving) {
      e.stopPropagation();
      setMoving(false);
    }
  };
  /** What a pin and an event share: selecting, dragging and moving with the arrow keys. */
  const pinProps = (pin: { id: string; x: number; y: number }) => ({
    type: 'button' as const,
    'data-pin': pin.id,
    style: { left: `${pin.x * 100}%`, top: `${pin.y * 100}%` },
    'aria-pressed': pin.id === selectedId,
    onClick: () => { if (pin.id !== selectedId) { setSelectedId(pin.id); setMoving(false); } },
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => onPinPointerDown(e, pin.id),
    onPointerMove: onPinPointerMove,
    onPointerUp: onPinPointerUp,
    onPointerCancel: onPinPointerCancel,
    onKeyDown: (e: React.KeyboardEvent) => onPinKeyDown(e, pin),
    onKeyUp: (e: React.KeyboardEvent) => { if (ARROWS[e.key]) place(pin.id, pin.x, pin.y); },
  });

  const selectedLoc = selected ? byId.get(selected.locationId)! : null;

  return (
    <>
      {parentLinks}
      <div className="sp-tools loc-map-tools">
        <Select className="sp-select" value={sequence?.id ?? ''} aria-label={t('locations.sequence.view')} onChange={(e) => showView(e.target.value)}>
          <option value="">{t('locations.sequence.locations')}</option>
          {sequences.map((s) => <option key={s.id} value={s.id}>{sequenceName(s.name)}</option>)}
          <option value={NEW_SEQUENCE}>{t('locations.sequence.new')}</option>
        </Select>
      </div>
      <div className="sp-tools loc-map-tools">
        {sequence ? (
          <button type="button" className="sp-btn sp-btn-primary" disabled={!image.url} onClick={addEvent}>{t('locations.sequence.addEvent')}</button>
        ) : (
          <Select className="sp-select" value="" disabled={!image.url || unpinned.length === 0} aria-label={t('locations.map.addPin')}
            onChange={(e) => addPin(e.target.value)}>
            <option value="">{t('locations.map.addPin')}</option>
            {unpinned.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        )}
        <button type="button" className="sp-btn" disabled={zoom === ZOOMS[0]} onClick={() => zoomBy(-1)}
          title={t('menu:view.zoomOut')} aria-label={t('menu:view.zoomOut')}>&minus;</button>
        <button type="button" className="sp-btn" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => zoomBy(1)}
          title={t('menu:view.zoomIn')} aria-label={t('menu:view.zoomIn')}>+</button>
      </div>
      <div className="loc-map-frame" ref={frameRef}>
        <div
          ref={canvasRef}
          className={`loc-map-canvas${moving ? ' moving' : ''}`}
          style={{ width: `${zoom * 100}%` }}
          onClick={(e) => {
            // A click on a pin selects it; only one on the picture moves the chosen pin there.
            if ((e.target as HTMLElement).closest('[data-pin]')) return;
            if (moving && selectedId) {
              const { x, y } = pointOf(e);
              setMoving(false);
              place(selectedId, x, y);
              if (selectedEvent >= 0 && !events[selectedEvent].text) setWriteAbout(selectedId);
            } else {
              setSelectedId(null);
            }
          }}
        >
          {image.url && <img src={image.url} alt={t('locations.map.imageName', { name: location.name })} draggable={false} />}
          {image.url && !sequence && pins.map((pin) => {
            const loc = byId.get(pin.locationId)!;
            const count = scenesAt(loc.id).length;
            return (
              <button
                key={loc.id}
                {...pinProps({ id: loc.id, x: pin.x, y: pin.y })}
                className={`loc-map-pin${loc.id === selectedId ? ' selected' : ''}${loc.map ? ' has-map' : ''}`}
                aria-label={`${loc.name}, ${t('characters.scenesShort', { count })}`}
              >
                <span className="loc-map-dot">{count}</span>
                <span className="loc-map-name">{loc.name}</span>
              </button>
            );
          })}
          {/* Under a sequence the locations only say what is where. */}
          {image.url && sequence && pins.map((pin) => (
            <span key={pin.locationId} className="loc-map-place" aria-hidden="true" style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}>
              {byId.get(pin.locationId)!.name}
            </span>
          ))}
          {image.url && events.length > 1 && (
            <svg className="loc-map-path" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={events.map((e) => `${e.x},${e.y}`).join(' ')} />
              <polyline points={events.map((e) => `${e.x},${e.y}`).join(' ')} />
            </svg>
          )}
          {image.url && events.map((event, i) => {
            const what = singleLine(event.text).trim();
            return (
              <button
                key={event.id}
                {...pinProps(event)}
                className={`loc-map-pin loc-map-event${event.id === selectedId ? ' selected' : ''}`}
                aria-label={what ? `${i + 1}. ${what}` : t('locations.sequence.event', { n: i + 1 })}
              >
                <span className="loc-map-dot">{i + 1}</span>
                {what && <span className="loc-map-name">{what}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {moving && selectedLoc && (
        <div className="sp-note" role="status">{t('locations.map.moving', { name: selectedLoc.name })}</div>
      )}
      {moving && selectedEvent >= 0 && (
        <div className="sp-note" role="status">{t('locations.sequence.moving', { n: selectedEvent + 1 })}</div>
      )}
      {sequence && (
        <MapSequencePanel
          key={sequence.id}
          sequence={sequence}
          selectedId={selectedId}
          moving={moving}
          writeAbout={writeAbout}
          onWriting={() => setWriteAbout(null)}
          scenes={scenes}
          sceneIdOf={sceneIdOf}
          onSelect={(id) => { setSelectedId(id); setMoving(false); }}
          onMove={() => setMoving((m) => !m)}
          onChange={commit}
          onRemoveEvent={(id) => void removeEvent(id)}
          onDelete={() => void removeSequence()}
          onOpenScene={onOpenScene}
        />
      )}
      {selectedLoc && (
        <div className="sp-scard">
          <div className="sp-scard-head">
            <span className="sp-strong">{selectedLoc.name}</span>
            <span className="sp-note">{t('characters.scenesShort', { count: scenesAt(selectedLoc.id).length })}</span>
          </div>
          {scenesAt(selectedLoc.id).map((s) => (
            <div key={s.pos}>
              <span className="sp-scene-num" style={s.color ? { background: s.color } : undefined}>{s.number ?? s.index + 1}</span>{' '}
              <button type="button" className="sp-link" onClick={() => onOpenScene(s)}>{s.heading || t('sceneDetails.untitled')}</button>
            </div>
          ))}
          <div className="sp-chips">
            <button type="button" className="sp-btn" onClick={() => onOpenLocation(selectedLoc.id, 'details')}>{t('locations.map.openLocation')}</button>
            {selectedLoc.map && (
              <button type="button" className="sp-btn" onClick={() => onOpenLocation(selectedLoc.id, 'map')}>{t('locations.map.openMap')}</button>
            )}
            <button type="button" className="sp-btn" aria-pressed={moving} onClick={() => setMoving((m) => !m)}>{t('locations.map.move')}</button>
            <button type="button" className="sp-btn" onClick={() => removePin(selectedLoc.id)}>{t('locations.map.removePin')}</button>
          </div>
        </div>
      )}
      <div className="sp-chips">
        <button type="button" className="sp-btn" aria-expanded={replacing} onClick={() => setReplacing((r) => !r)}>{t('locations.map.replace')}</button>
        <button type="button" className="sp-btn sp-btn-danger" onClick={() => void removeMap()}>{t('locations.map.remove')}</button>
      </div>
      {replacing && picture}
    </>
  );
};

export default LocationMapView;
