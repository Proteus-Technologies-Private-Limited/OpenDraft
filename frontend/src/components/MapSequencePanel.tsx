/**
 * An action sequence under its map (LocationMapView): the chosen event's words,
 * scene and place in the order, then every event in the order they happen.
 */
import React, { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { LocationMap, MapSequence } from '../services/api';
import type { LinkableScene } from '../utils/beatScenes';
import { shiftEvent, withEvent, withSequence } from '../utils/locationData';
import { DraftText } from './StoryPanelParts';
import Select from './Select';

/** The choice shown for a link to a scene the open script does not have. */
const MISSING = 'missing';

interface Props {
  sequence: MapSequence;
  selectedId: string | null;
  moving: boolean;
  /** The event whose words the writer should be put into, once it is on screen. */
  writeAbout: string | null;
  onWriting: () => void;
  scenes: readonly LinkableScene[];
  sceneIdOf: (scene: LinkableScene) => string | null;
  onSelect: (id: string) => void;
  onMove: () => void;
  onChange: (change: (map: LocationMap) => LocationMap) => void;
  onRemoveEvent: (id: string) => void;
  onDelete: () => void;
  onOpenScene: (scene: { pos: number }) => void;
}

const MapSequencePanel: React.FC<Props> = ({
  sequence, selectedId, moving, writeAbout, onWriting, scenes, sceneIdOf, onSelect, onMove, onChange, onRemoveEvent, onDelete, onOpenScene,
}) => {
  const { t } = useTranslation(['story']);
  const fieldId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const { events } = sequence;
  const index = events.findIndex((e) => e.id === selectedId);
  const event = events[index];
  const sceneOf = (sceneId: string | undefined) => (sceneId ? scenes.find((s) => s.uid === sceneId) ?? null : null);
  const chosen = sceneOf(event?.sceneId);

  useEffect(() => {
    if (!writeAbout) return;
    cardRef.current?.querySelector('textarea')?.focus();
    onWriting();
  }, [writeAbout, onWriting]);

  /** Scenes are offered by place, since one nothing links to yet has no id. */
  const chooseScene = (value: string) => {
    if (value === MISSING) return;
    const sceneId = value ? sceneIdOf(scenes[Number(value)]) : '';
    if (sceneId !== null) onChange((m) => withEvent(m, sequence.id, event.id, { sceneId }));
  };
  const shift = (by: -1 | 1) => onChange((m) => shiftEvent(m, sequence.id, event.id, by));

  return (
    <>
      {event && (
        <div className="sp-scard" ref={cardRef}>
          <div className="sp-field">
            <label className="sp-label" htmlFor={`${fieldId}-text`}>{t('locations.sequence.event', { n: index + 1 })}</label>
            <DraftText key={event.id} id={`${fieldId}-text`} multiline value={event.text} placeholder={t('locations.sequence.eventPlaceholder')}
              onCommit={(text) => onChange((m) => withEvent(m, sequence.id, event.id, { text }))} />
          </div>
          <div className="sp-field">
            <span className="sp-label">{t('locations.sequence.scene')}</span>
            <Select className="sp-select" value={chosen ? String(chosen.index) : event.sceneId ? MISSING : ''}
              aria-label={t('locations.sequence.scene')} onChange={(e) => chooseScene(e.target.value)}>
              <option value="">{t('locations.sequence.noScene')}</option>
              {event.sceneId && !chosen && <option value={MISSING}>{t('locations.sequence.otherScene')}</option>}
              {scenes.map((s) => <option key={s.pos} value={String(s.index)}>{`${s.number}. ${s.heading}`}</option>)}
            </Select>
          </div>
          <div className="sp-chips">
            <button type="button" className="sp-btn" disabled={index === 0} onClick={() => shift(-1)}>{t('locations.sequence.earlier')}</button>
            <button type="button" className="sp-btn" disabled={index === events.length - 1} onClick={() => shift(1)}>{t('locations.sequence.later')}</button>
            <button type="button" className="sp-btn" aria-pressed={moving} onClick={onMove}>{t('locations.sequence.move')}</button>
            <button type="button" className="sp-btn" onClick={() => onRemoveEvent(event.id)}>{t('locations.sequence.removeEvent')}</button>
          </div>
        </div>
      )}
      {events.length === 0 ? <div className="sp-note">{t('locations.sequence.help')}</div> : (
        <ol className="loc-map-events">
          {events.map((e, i) => {
            const scene = sceneOf(e.sceneId);
            return (
              <li key={e.id} className={e.id === event?.id ? 'current' : undefined}>
                <span className="loc-map-event-num" aria-hidden="true">{i + 1}</span>
                <div>
                  <button type="button" className="sp-link" aria-current={e.id === event?.id || undefined} onClick={() => onSelect(e.id)}>
                    {e.text.trim() || t('locations.sequence.event', { n: i + 1 })}
                  </button>
                  {scene && (
                    <div className="sp-note">
                      <button type="button" className="sp-link" onClick={() => onOpenScene(scene)}>{`${scene.number}. ${scene.heading}`}</button>
                    </div>
                  )}
                  {e.sceneId && !scene && <div className="sp-note">{t('locations.sequence.otherScene')}</div>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <div className="sp-field">
        <label className="sp-label" htmlFor={`${fieldId}-name`}>{t('locations.sequence.name')}</label>
        <DraftText id={`${fieldId}-name`} value={sequence.name}
          onCommit={(name) => {
            if (!name.trim()) return false;
            onChange((m) => withSequence(m, sequence.id, (s) => ({ ...s, name: name.trim() })));
          }} />
      </div>
      <div className="sp-chips">
        <button type="button" className="sp-btn sp-btn-danger" onClick={onDelete}>{t('locations.sequence.delete')}</button>
      </div>
    </>
  );
};

export default MapSequencePanel;
