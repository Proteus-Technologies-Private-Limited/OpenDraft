/**
 * Tools → Shooting Schedule…
 *
 * The script's scenes put on shoot days, in shooting order, with each scene's
 * length in eighths of a page and each day's total (utils/shootingSchedule).
 * Scenes are strips in the stripboard's colours, dragged between days and
 * into place, with the arrow buttons for the keyboard; banners mark a move
 * or a meal between them. A day someone cannot work says so
 * (utils/scheduleConflicts). Each day opens a call sheet (CallSheetDialog). The
 * schedule is saved with the script and exports, like a report, as CSV for a
 * scheduling program or as a PDF to hand round.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { FaArrowDown, FaArrowUp, FaClipboardList, FaTimes, FaGripVertical } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useSettledEditorDoc, docJSON } from '../hooks/useEditorTransactions';
import { activeTimingOptions } from '../utils/scriptTiming';
import { BUILT_IN_REPORTS, formatEighths, scheduleScenes } from '../utils/scriptReports';
import { ensureSceneUid, linkableScenes } from '../utils/beatScenes';
import { saveReport } from '../utils/reportExport';
import {
  assignScene, isBanner, layOutSchedule, moveItem, newBannerId, newShootDay, placeStrip, stripColor,
  type ScheduleScene, type ShootDay,
} from '../utils/shootingSchedule';
import CallSheetDialog from './CallSheetDialog';
import CastCrewDialog from './CastCrewDialog';
import { castOrder } from '../utils/callSheet';
import { charactersAway, scheduleConflicts } from '../utils/scheduleConflicts';
import { characterKey } from '../utils/nodeText';
import ScheduleConflictList from './ScheduleConflictList';
import '../styles/shootingSchedule.css';

/** What is being dragged: a strip on a day, or a scene not yet on one. */
type Drag = { id: string } | { scene: ScheduleScene };
/** Where it would land: before a strip of a day, at the end of a day, or off the schedule. */
type Drop = { dayId: string | null; beforeId: string | null };

const STRIP_COLORS = ['int-day', 'ext-day', 'int-night', 'ext-night'] as const;

const ShootingScheduleDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const days = useEditorStore((s) => s.shootingSchedule);
  const setDays = useEditorStore((s) => s.setShootingSchedule);
  const contacts = useEditorStore((s) => s.productionContacts);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const doc = useSettledEditorDoc(editor);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [callSheetDay, setCallSheetDay] = useState<string | null>(null);
  const [castCrewOpen, setCastCrewOpen] = useState(false);

  const scenes = useMemo(() => {
    if (!doc) return [];
    const s = useEditorStore.getState();
    return scheduleScenes({
      doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout),
    });
  }, [doc]);
  const layout = useMemo(() => layOutSchedule(days, scenes), [days, scenes]);
  const conflicts = useMemo(() => scheduleConflicts(layout.days, contacts), [layout.days, contacts]);
  const conflictCount = conflicts.reduce((n, d) => n + d.conflicts.length, 0);
  const away = useMemo(() => new Map(days.map((d) => [d.id, charactersAway(d.date, contacts)])), [days, contacts]);
  // Scheduled cast in call-sheet order, then anyone in scenes not yet on a day.
  const characters = useMemo(() => [...castOrder(layout.days), ...scenes.flatMap((s) => s.cast)], [layout.days, scenes]);
  const total = layout.days.reduce((n, d) => n + d.eighths, 0);
  const update = (next: ShootDay[]) => { if (next !== days) setDays(next); };
  const dayName = (index: number, day: ShootDay) => day.label || t('schedule.dayN', { number: index + 1 });
  /** A day as a place to put a scene, naming anyone in the scene who cannot work then. */
  const dayOption = (index: number, day: ShootDay, scene?: ScheduleScene) => {
    const dates = away.get(day.id);
    const people = new Set((scene?.cast ?? []).flatMap((c) => dates?.get(characterKey(c)) ?? []));
    const name = dayName(index, day);
    return people.size ? t('schedule.conflicts.dayOption', { day: name, people: [...people].join(', ') }) : name;
  };

  /**
   * The scene's stable id, giving its heading one first if it has none. The
   * list shown can lag the editor by an edit, so the heading found at the
   * scene's position must still read the same; otherwise the one heading of
   * that text without an id is used, and none when that is ambiguous.
   */
  const uidFor = (scene: ScheduleScene, index: number): string | null => {
    if (scene.uid) return scene.uid;
    // Without spaces: the list writes a line break in a heading as a space, the editor as nothing.
    const text = (heading: string) => heading.replace(/\s+/g, '');
    const live = linkableScenes(editor.state.doc);
    const matches = (s: (typeof live)[number] | undefined) => !!s && !s.uid && text(s.heading) === text(scene.heading);
    const same = live.filter(matches);
    const target = matches(live[index]) ? live[index]
      : same.length === 1 ? same[0] : null;
    const given = target ? ensureSceneUid(editor.state, target.pos) : null;
    if (!given) return null;
    if (given.tr) editor.view.dispatch(given.tr);
    return given.uid;
  };
  const schedule = (scene: ScheduleScene, dayId: string) => {
    const uid = uidFor(scene, scenes.indexOf(scene));
    if (uid) update(assignScene(useEditorStore.getState().shootingSchedule, uid, dayId));
    else showToast(t('schedule.sceneNotFound'), 'error');
  };
  const editDay = (id: string, change: Partial<ShootDay>) => update(days.map((x) => (x.id === id ? { ...x, ...change } : x)));

  const dropOn = (target: Drop) => {
    const dragged = drag;
    setDrag(null);
    setOver(null);
    if (!dragged) return;
    const id = 'id' in dragged ? dragged.id : uidFor(dragged.scene, scenes.indexOf(dragged.scene));
    if (!id) { showToast(t('schedule.sceneNotFound'), 'error'); return; }
    // A banner belongs on a day; dropped anywhere else it stays where it was.
    if (target.dayId === null && isBanner(id)) return;
    update(placeStrip(useEditorStore.getState().shootingSchedule, id, target.dayId, target.beforeId));
  };
  /** Props that make an element a place to drop a strip. */
  const dropZone = (target: Drop) => ({
    onDragOver: (e: React.DragEvent) => {
      // A banner belongs on a day, so the unscheduled list does not take one.
      if (!drag || (target.dayId === null && 'id' in drag && isBanner(drag.id))) return;
      e.preventDefault();
      e.stopPropagation();
      if (over?.dayId !== target.dayId || over?.beforeId !== target.beforeId) setOver(target);
    },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); dropOn(target); },
  });
  const dragProps = (payload: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      // Selecting a banner's text is not picking up its strip.
      if ((e.target as HTMLElement).closest?.('input, select, button')) { e.preventDefault(); return; }
      e.dataTransfer.effectAllowed = 'move';
      // Firefox starts a drag only with some data set.
      e.dataTransfer.setData('text/plain', 'id' in payload ? payload.id : payload.scene.heading);
      setDrag(payload);
    },
    onDragEnd: () => { setDrag(null); setOver(null); },
  });
  const isOver = (dayId: string | null, beforeId: string | null) => over?.dayId === dayId && over?.beforeId === beforeId;

  const exportAs = async (kind: 'csv' | 'pdf') => {
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'schedule');
    if (!report || !doc) return;
    setBusy(true);
    try {
      const s = useEditorStore.getState();
      const table = report.build({
        doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
        timing: activeTimingOptions(s.pageLayout), shootingSchedule: s.shootingSchedule, sceneFieldSetup: s.sceneFieldSetup,
      });
      if (await saveReport(table, kind, documentTitle)) showToast(t('reports.exported', { title: table.title }), 'success');
    } catch (err) {
      console.error('[schedule] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const sceneLine = (scene: ScheduleScene) => (
    <>
      <span className="schedule-scene-number">{scene.number}</span>
      <span className="schedule-scene-heading">{scene.heading}</span>
      <span className="schedule-scene-pages">{formatEighths(scene.eighths)}</span>
      {scene.cast.length > 0 && <span className="schedule-scene-cast">{scene.cast.join(', ')}</span>}
    </>
  );

  return (
    <>
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box shooting-schedule" role="dialog" aria-modal="true" aria-labelledby="schedule-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="schedule-title">{t('schedule.title')}</div>
        <div className="dialog-body">
          <p className="schedule-summary">
            {t('schedule.summary', { days: layout.days.length, pages: formatEighths(total), unscheduled: layout.unscheduled.length })}
          </p>
          <p className="schedule-conflict-count" role="status">
            {conflictCount > 0 && t('schedule.conflicts.summary', { number: conflictCount })}
          </p>
          {layout.days.length === 0 && <p className="schedule-empty">{t('schedule.empty')}</p>}
          <ul className="schedule-legend" aria-label={t('schedule.legend')}>
            {STRIP_COLORS.map((c) => <li key={c} className={`schedule-strip-${c}`}>{t(`schedule.strip.${c}`)}</li>)}
          </ul>
          <ol className="schedule-days">
            {layout.days.map((d, dayIndex) => (
              <li key={d.day.id} className={`schedule-day${isOver(d.day.id, null) ? ' schedule-drop-end' : ''}`} {...dropZone({ dayId: d.day.id, beforeId: null })}>
                <div className="schedule-day-head">
                  <input className="schedule-day-label" value={d.day.label} placeholder={t('schedule.dayN', { number: d.number })}
                    aria-label={t('schedule.dayName')}
                    onChange={(e) => editDay(d.day.id, { label: e.target.value })} />
                  <input type="date" className="schedule-day-date" value={d.day.date} aria-label={t('schedule.date')}
                    onChange={(e) => editDay(d.day.id, { date: e.target.value })} />
                  <span className="schedule-day-total">{t('schedule.pages', { pages: formatEighths(d.eighths) })}</span>
                  <span className="schedule-day-tools">
                    <button type="button" aria-label={t('schedule.callSheet')} title={t('schedule.callSheet')}
                      onClick={() => setCallSheetDay(d.day.id)}><FaClipboardList /></button>
                    <button type="button" aria-label={t('schedule.dayEarlier')} title={t('schedule.dayEarlier')} disabled={dayIndex === 0}
                      onClick={() => update(moveItem(days, dayIndex, -1))}><FaArrowUp /></button>
                    <button type="button" aria-label={t('schedule.dayLater')} title={t('schedule.dayLater')} disabled={dayIndex === days.length - 1}
                      onClick={() => update(moveItem(days, dayIndex, 1))}><FaArrowDown /></button>
                    <button type="button" aria-label={t('schedule.removeDay', { day: dayName(dayIndex, d.day) })} title={t('schedule.removeDay', { day: dayName(dayIndex, d.day) })}
                      onClick={() => update(days.filter((x) => x.id !== d.day.id))}><FaTimes /></button>
                  </span>
                </div>
                <ScheduleConflictList found={conflicts[dayIndex]} days={layout.days} />
                {d.strips.length === 0 && d.missing.length === 0 && <p className="schedule-empty">{t('schedule.dayEmpty')}</p>}
                <ul className="schedule-scenes">
                  {d.strips.map((strip, i) => {
                    const id = strip.kind === 'scene' ? strip.scene.uid as string : strip.id;
                    const order = d.day.sceneIds.indexOf(id);
                    const move = (delta: number) => editDay(d.day.id, { sceneIds: moveItem(d.day.sceneIds, order, delta) });
                    const tools = (
                      <span className="schedule-scene-tools">
                        <button type="button" aria-label={t('schedule.shootEarlier')} title={t('schedule.shootEarlier')} disabled={i === 0}
                          onClick={() => move(-1)}><FaArrowUp /></button>
                        <button type="button" aria-label={t('schedule.shootLater')} title={t('schedule.shootLater')} disabled={i === d.strips.length - 1}
                          onClick={() => move(1)}><FaArrowDown /></button>
                        <button type="button" aria-label={strip.kind === 'scene' ? t('schedule.unschedule') : t('schedule.removeBanner')}
                          title={strip.kind === 'scene' ? t('schedule.unschedule') : t('schedule.removeBanner')}
                          onClick={() => update(strip.kind === 'scene' ? assignScene(days, id, null) : placeStrip(days, id, null, null))}><FaTimes /></button>
                        {days.length > 1 && (
                          <select className="schedule-assign" value="" aria-label={t('schedule.moveToDay')} title={t('schedule.moveToDay')}
                            onChange={(e) => { if (e.target.value) update(placeStrip(days, id, e.target.value, null)); }}>
                            <option value="">{t('schedule.moveToDay')}</option>
                            {days.map((day, n) => (day.id === d.day.id ? null
                              : <option key={day.id} value={day.id}>{dayOption(n, day, strip.kind === 'scene' ? strip.scene : undefined)}</option>))}
                          </select>
                        )}
                      </span>
                    );
                    const drop = isOver(d.day.id, id) ? ' schedule-drop-before' : '';
                    return strip.kind === 'scene' ? (
                      <li key={id} className={`schedule-scene schedule-strip-${stripColor(strip.scene)}${drop}`}
                        {...dragProps({ id })} {...dropZone({ dayId: d.day.id, beforeId: id })}>
                        {sceneLine(strip.scene)}
                        {tools}
                      </li>
                    ) : (
                      <li key={id} className={`schedule-scene schedule-banner${drop}`}
                        {...dragProps({ id })} {...dropZone({ dayId: d.day.id, beforeId: id })}>
                        <span className="schedule-grip" aria-hidden="true"><FaGripVertical /></span>
                        <input className="schedule-banner-text" value={strip.text} placeholder={t('schedule.bannerPlaceholder')}
                          aria-label={t('schedule.bannerText')}
                          onChange={(e) => editDay(d.day.id, { banners: { ...d.day.banners, [id]: e.target.value } })} />
                        {tools}
                      </li>
                    );
                  })}
                  {d.missing.map((id) => (
                    <li key={id} className="schedule-scene schedule-scene-missing">
                      <span className="schedule-scene-heading">{t('schedule.missing')}</span>
                      <span className="schedule-scene-tools">
                        <button type="button" aria-label={t('schedule.unschedule')} title={t('schedule.unschedule')}
                          onClick={() => update(assignScene(days, id, null))}><FaTimes /></button>
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="schedule-add-banner"
                  onClick={() => update(placeStrip(days, newBannerId(), d.day.id, null))}>
                  {t('schedule.addBanner')}
                </button>
                <span className="schedule-day-break">{t('schedule.endOfDay', { day: dayName(dayIndex, d.day), pages: formatEighths(d.eighths) })}</span>
              </li>
            ))}
          </ol>
          <button type="button" className="dialog-btn" onClick={() => update([...days, newShootDay()])}>{t('schedule.addDay')}</button>
          <div className={`schedule-unscheduled${isOver(null, null) ? ' schedule-drop-end' : ''}`} {...dropZone({ dayId: null, beforeId: null })}>
            <h3 className="schedule-unscheduled-title">{t('schedule.unscheduled', { number: layout.unscheduled.length })}</h3>
            <ul className="schedule-scenes">
              {layout.unscheduled.map((scene) => (
                <li key={`${scene.number}-${scene.heading}-${scenes.indexOf(scene)}`} className={`schedule-scene schedule-strip-${stripColor(scene)}`}
                  {...dragProps(scene.uid ? { id: scene.uid } : { scene })}>
                  {sceneLine(scene)}
                  <select className="schedule-assign" value="" disabled={days.length === 0}
                    aria-label={t('schedule.putOn', { scene: scene.number })}
                    onChange={(e) => { if (e.target.value) schedule(scene, e.target.value); }}>
                    <option value="">{t('schedule.putOnDay')}</option>
                    {days.map((day, i) => <option key={day.id} value={day.id}>{dayOption(i, day, scene)}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || !doc} onClick={() => void exportAs('csv')}>{t('reports.exportCsv')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !doc} onClick={() => void exportAs('pdf')}>{t('reports.exportPdf')}</button>
          <button type="button" className="dialog-btn" onClick={() => setCastCrewOpen(true)}>{t('castCrew.open')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
    {callSheetDay && layout.days.some((d) => d.day.id === callSheetDay) && (
      <CallSheetDialog days={layout.days} dayId={callSheetDay} characters={characters} onClose={() => setCallSheetDay(null)} />
    )}
    {castCrewOpen && <CastCrewDialog characters={characters} onClose={() => setCastCrewOpen(false)} />}
    </>
  );
};

export default ShootingScheduleDialog;
