/**
 * Tools → Shooting Schedule…
 *
 * The script's scenes put on shoot days, in shooting order, with each scene's
 * length in eighths of a page and each day's total (utils/shootingSchedule).
 * The schedule is saved with the script and exports, like a report, as CSV for
 * a scheduling program or as a PDF to hand round.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { FaArrowDown, FaArrowUp, FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useSettledEditorDoc, docJSON } from '../hooks/useEditorTransactions';
import { activeTimingOptions } from '../utils/scriptTiming';
import { BUILT_IN_REPORTS, formatEighths, scheduleScenes } from '../utils/scriptReports';
import { ensureSceneUid, linkableScenes } from '../utils/beatScenes';
import { saveReport } from '../utils/reportExport';
import {
  assignScene, layOutSchedule, moveItem, newShootDay, type ScheduleScene, type ShootDay,
} from '../utils/shootingSchedule';
import '../styles/shootingSchedule.css';

const ShootingScheduleDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const days = useEditorStore((s) => s.shootingSchedule);
  const setDays = useEditorStore((s) => s.setShootingSchedule);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const doc = useSettledEditorDoc(editor);
  const [busy, setBusy] = useState(false);

  const scenes = useMemo(() => {
    if (!doc) return [];
    const s = useEditorStore.getState();
    return scheduleScenes({
      doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout),
    });
  }, [doc]);
  const layout = useMemo(() => layOutSchedule(days, scenes), [days, scenes]);
  const total = layout.days.reduce((n, d) => n + d.eighths, 0);
  const update = (next: ShootDay[]) => setDays(next);
  const dayName = (index: number, day: ShootDay) => day.label || t('schedule.dayN', { number: index + 1 });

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

  const exportAs = async (kind: 'csv' | 'pdf') => {
    const report = BUILT_IN_REPORTS.find((r) => r.id === 'schedule');
    if (!report || !doc) return;
    setBusy(true);
    try {
      const s = useEditorStore.getState();
      const table = report.build({
        doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
        timing: activeTimingOptions(s.pageLayout), shootingSchedule: s.shootingSchedule,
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
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box shooting-schedule" role="dialog" aria-modal="true" aria-labelledby="schedule-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="schedule-title">{t('schedule.title')}</div>
        <div className="dialog-body">
          <p className="schedule-summary">
            {t('schedule.summary', { days: layout.days.length, pages: formatEighths(total), unscheduled: layout.unscheduled.length })}
          </p>
          {layout.days.length === 0 && <p className="schedule-empty">{t('schedule.empty')}</p>}
          <ol className="schedule-days">
            {layout.days.map((d, dayIndex) => (
              <li key={d.day.id} className="schedule-day">
                <div className="schedule-day-head">
                  <input className="schedule-day-label" value={d.day.label} placeholder={t('schedule.dayN', { number: d.number })}
                    aria-label={t('schedule.dayName')}
                    onChange={(e) => update(days.map((x) => (x.id === d.day.id ? { ...x, label: e.target.value } : x)))} />
                  <input type="date" className="schedule-day-date" value={d.day.date} aria-label={t('schedule.date')}
                    onChange={(e) => update(days.map((x) => (x.id === d.day.id ? { ...x, date: e.target.value } : x)))} />
                  <span className="schedule-day-total">{t('schedule.pages', { pages: formatEighths(d.eighths) })}</span>
                  <span className="schedule-day-tools">
                    <button type="button" aria-label={t('schedule.dayEarlier')} title={t('schedule.dayEarlier')} disabled={dayIndex === 0}
                      onClick={() => update(moveItem(days, dayIndex, -1))}><FaArrowUp /></button>
                    <button type="button" aria-label={t('schedule.dayLater')} title={t('schedule.dayLater')} disabled={dayIndex === days.length - 1}
                      onClick={() => update(moveItem(days, dayIndex, 1))}><FaArrowDown /></button>
                    <button type="button" aria-label={t('schedule.removeDay', { day: dayName(dayIndex, d.day) })} title={t('schedule.removeDay', { day: dayName(dayIndex, d.day) })}
                      onClick={() => update(days.filter((x) => x.id !== d.day.id))}><FaTimes /></button>
                  </span>
                </div>
                {d.scenes.length === 0 && d.missing.length === 0 && <p className="schedule-empty">{t('schedule.dayEmpty')}</p>}
                <ul className="schedule-scenes">
                  {d.scenes.map((scene, i) => {
                    const order = d.day.sceneIds.indexOf(scene.uid as string);
                    return (
                      <li key={scene.uid} className="schedule-scene">
                        {sceneLine(scene)}
                        <span className="schedule-scene-tools">
                          <button type="button" aria-label={t('schedule.shootEarlier')} title={t('schedule.shootEarlier')} disabled={i === 0}
                            onClick={() => update(days.map((x) => (x.id === d.day.id ? { ...x, sceneIds: moveItem(x.sceneIds, order, -1) } : x)))}><FaArrowUp /></button>
                          <button type="button" aria-label={t('schedule.shootLater')} title={t('schedule.shootLater')} disabled={i === d.scenes.length - 1}
                            onClick={() => update(days.map((x) => (x.id === d.day.id ? { ...x, sceneIds: moveItem(x.sceneIds, order, 1) } : x)))}><FaArrowDown /></button>
                          <button type="button" aria-label={t('schedule.unschedule')} title={t('schedule.unschedule')}
                            onClick={() => update(assignScene(days, scene.uid as string, null))}><FaTimes /></button>
                        </span>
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
              </li>
            ))}
          </ol>
          <button type="button" className="dialog-btn" onClick={() => update([...days, newShootDay()])}>{t('schedule.addDay')}</button>
          <h3 className="schedule-unscheduled-title">{t('schedule.unscheduled', { number: layout.unscheduled.length })}</h3>
          <ul className="schedule-scenes">
            {layout.unscheduled.map((scene) => (
              <li key={`${scene.number}-${scene.heading}-${scenes.indexOf(scene)}`} className="schedule-scene">
                {sceneLine(scene)}
                <select className="schedule-assign" value="" disabled={days.length === 0}
                  aria-label={t('schedule.putOn', { scene: scene.number })}
                  onChange={(e) => { if (e.target.value) schedule(scene, e.target.value); }}>
                  <option value="">{t('schedule.putOnDay')}</option>
                  {days.map((day, i) => <option key={day.id} value={day.id}>{dayName(i, day)}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || !doc} onClick={() => void exportAs('csv')}>{t('reports.exportCsv')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !doc} onClick={() => void exportAs('pdf')}>{t('reports.exportPdf')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ShootingScheduleDialog;
