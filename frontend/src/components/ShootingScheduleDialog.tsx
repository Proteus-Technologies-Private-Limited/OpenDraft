/**
 * Tools → Shooting Schedule…
 *
 * The script's scenes put on shoot days, in shooting order, with each scene's
 * length in eighths of a page and each day's total (utils/shootingSchedule).
 * Scenes are strips in the stripboard's colours, dragged between days and
 * into place, with the arrow buttons for the keyboard; banners mark a move
 * or a meal between them. A day can be a second unit's, and one unit can be
 * shown and exported alone; scenes of the project's other episodes can be put
 * on the days beside the script's own (utils/scheduleEpisodes). A day someone
 * cannot work says so (utils/scheduleConflicts), and What Changed lists what a
 * new draft changes for the days (ScheduleChangesDialog). Each day opens a call sheet (CallSheetDialog)
 * and, once it is shot, the script supervisor's log (ShootLogDialog). The
 * schedule is saved with the script and exports, like a report, as CSV for a
 * scheduling program or as a PDF to hand round.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { FaArrowDown, FaArrowUp, FaClipboardList, FaTimes, FaGripVertical, FaVideo } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import type { ScriptMeta } from '../services/api';
import { projectApi } from '../services/projectApi';
import { scriptApi } from '../services/scriptApi';
import { episodeScripts } from '../utils/seriesReports';
import { savedReportInput } from '../utils/savedReportInput';
import { episodeSceneOf, refreshEpisode, scheduledEpisodeIds, unscheduledIn, type ReadEpisode } from '../utils/scheduleEpisodes';
import { useSettledEditorDoc, docJSON } from '../hooks/useEditorTransactions';
import { activeTimingOptions } from '../utils/scriptTiming';
import { formatEighths, scheduleReport, scheduleScenes, shootDayName, shootDayTitle, unitName, type ReportInput } from '../utils/scriptReports';
import { ensureSceneUid, linkableScenes } from '../utils/beatScenes';
import { saveReport } from '../utils/reportExport';
import { confirmAction } from '../utils/confirmAction';
import { dayHasLog, withoutDay } from '../utils/shootLog';
import {
  assignScene, cleanUnit, isBanner, layOutSchedule, moveItem, newBannerId, newShootDay, placeEpisodeScene, placeStrip,
  scheduleUnits, stripColor, unitKey, type EpisodeScene, type ScheduledDay, type ScheduleScene, type ShootDay,
} from '../utils/shootingSchedule';
import CallSheetDialog from './CallSheetDialog';
import ShootLogDialog from './ShootLogDialog';
import CastCrewDialog from './CastCrewDialog';
import { castOrder } from '../utils/callSheet';
import { charactersAway, scheduleConflicts } from '../utils/scheduleConflicts';
import { characterKey } from '../utils/nodeText';
import ScheduleConflictList from './ScheduleConflictList';
import ScheduleChangesDialog from './ScheduleChangesDialog';
import { baselineAfter } from '../utils/scheduleBaseline';
import { sceneSnapshots } from '../utils/sceneSnapshots';
import { changeSummary, scheduleChanges } from '../utils/scheduleChanges';
import '../styles/shootingSchedule.css';

/** What is being dragged: a strip on a day, or a scene of this script or of another episode not yet on one. */
type Drag = { id: string } | { scene: ScheduleScene } | { episodeScene: EpisodeScene };
/** Where it would land: before a strip of a day, at the end of a day, or off the schedule. */
type Drop = { dayId: string | null; beforeId: string | null };

const STRIP_COLORS = ['int-day', 'ext-day', 'int-night', 'ext-night'] as const;

/** A script of the project read for the schedule: its scenes as it was last saved. */
async function readEpisode(projectId: string, script: ScriptMeta): Promise<ReadEpisode> {
  const { content } = await scriptApi.getScript(projectId, script.id);
  // Not the same as an empty script, whose scenes are gone from it.
  if (!content) throw new Error('the script came without its content');
  return { scriptId: script.id, title: script.title, scenes: scheduleScenes(savedReportInput(content)) };
}

/** A day's unit, taken when the writer is done typing it, so half a name never becomes a unit. */
const UnitInput: React.FC<{ unit: string; units: string[]; onChange: (unit: string) => void }> = ({ unit, units, onChange }) => {
  const { t } = useTranslation(['tools']);
  const [text, setText] = useState(unit);
  const commit = () => {
    // The spelling already in use, so "2nd unit" joins "2nd Unit"; the main unit by its own name is the main unit.
    const typed = cleanUnit(text) && unitKey(text.trim()) !== unitKey(unitName('')) ? cleanUnit(text) : '';
    const known = units.find((u) => unitKey(u) === unitKey(typed)) ?? typed;
    setText(known);
    if (known !== unit) onChange(known);
  };
  return (
    <input className="schedule-day-unit" list="schedule-units" value={text} placeholder={unitName('')} aria-label={t('schedule.unit')}
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
};

const ShootingScheduleDialog: React.FC<{ editor: Editor; /** Save these scenes as a lined script PDF. */
  onExportLined: (sceneIds: string[]) => Promise<void>; onClose: () => void }> = ({ editor, onExportLined, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const days = useEditorStore((s) => s.shootingSchedule);
  const setDays = useEditorStore((s) => s.setShootingSchedule);
  const baseline = useEditorStore((s) => s.scheduleBaseline);
  const setBaseline = useEditorStore((s) => s.setScheduleBaseline);
  const contacts = useEditorStore((s) => s.productionContacts);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const doc = useSettledEditorDoc(editor);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [callSheetDay, setCallSheetDay] = useState<string | null>(null);
  const [logDay, setLogDay] = useState<string | null>(null);
  const [changesOpen, setChangesOpen] = useState(false);
  const [castCrewOpen, setCastCrewOpen] = useState(false);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  /** The unit shown, by its unitKey; null for all of them. */
  const [unitShown, setUnitShown] = useState<string | null>(null);
  /** The project's other scripts, and those read so far. */
  const [others, setOthers] = useState<ScriptMeta[]>([]);
  const [read, setRead] = useState<Record<string, ReadEpisode>>({});
  /** Whose unscheduled scenes are listed: another script's id, or "" for this one. */
  const [source, setSource] = useState('');

  const scenes = useMemo(() => {
    if (!doc) return [];
    const s = useEditorStore.getState();
    return scheduleScenes({
      doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout),
    });
  }, [doc]);
  const hasBaseline = !!baseline;
  const snapshots = useMemo(() => {
    if (!doc || !hasBaseline) return null;
    const s = useEditorStore.getState();
    return sceneSnapshots({
      doc: docJSON(doc), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout),
    });
  }, [doc, hasBaseline]);
  const layout = useMemo(() => layOutSchedule(days, scenes), [days, scenes]);
  const changed = useMemo(() => (baseline && snapshots
    ? changeSummary(scheduleChanges(baseline.scenes, snapshots, layout.days, useEditorStore.getState().tagCategories, true)) : ''), [baseline, snapshots, layout.days]);
  // By the day's id: the list can show one unit's days, while a person's other day can be another unit's.
  const conflicts = useMemo(() => {
    const found = scheduleConflicts(layout.days, contacts);
    return new Map(layout.days.map((d, i) => [d.day.id, found[i]]));
  }, [layout.days, contacts]);
  const away = useMemo(() => new Map(days.map((d) => [d.id, charactersAway(d.date, contacts)])), [days, contacts]);
  // Scheduled cast in call-sheet order, then anyone in scenes not yet on a day.
  const characters = useMemo(() => [...castOrder(layout.days), ...scenes.flatMap((s) => s.cast)], [layout.days, scenes]);
  const units = scheduleUnits(days);
  const unit = unitShown !== null && units.some((u) => unitKey(u) === unitShown) ? unitShown : null;
  const shownDays = unit === null ? layout.days : layout.days.filter((d) => unitKey(d.day.unit) === unit);
  const total = shownDays.reduce((n, d) => n + d.eighths, 0);
  const conflictCount = shownDays.reduce((n, d) => n + conflicts.get(d.day.id)!.conflicts.length, 0);
  const episode: ReadEpisode | undefined = read[source];
  const episodeScenes = useMemo(() => (episode ? unscheduledIn(episode, days) : []), [episode, days]);

  // The project's other episodes, and the strips already taken from them as those scripts read now.
  useEffect(() => {
    if (!projectId || !scriptId) return;
    let cancelled = false;
    void (async () => {
      const list = episodeScripts(await projectApi.listScripts(projectId)).filter((s) => s.id !== scriptId);
      if (cancelled) return;
      setOthers(list);
      const scheduled = new Set(scheduledEpisodeIds(useEditorStore.getState().shootingSchedule));
      for (const script of list.filter((s) => scheduled.has(s.id))) {
        try {
          const found = await readEpisode(projectId, script);
          if (cancelled) return;
          setRead((r) => ({ ...r, [script.id]: found }));
          const now = useEditorStore.getState().shootingSchedule;
          const next = refreshEpisode(now, found);
          if (next !== now) setDays(next);
        } catch (err) {
          // Its strips keep what the schedule last knew of them.
          console.warn('[schedule] could not read', script.title, err);
        }
      }
    })().catch((err) => console.warn('[schedule] could not list the project\'s scripts', err));
    return () => { cancelled = true; };
  }, [projectId, scriptId, setDays]);

  const chooseSource = async (id: string) => {
    setSource(id);
    const script = others.find((s) => s.id === id);
    if (!projectId || !script || read[id]) return;
    try {
      const found = await readEpisode(projectId, script);
      setRead((r) => ({ ...r, [id]: found }));
    } catch (err) {
      console.error('[schedule] could not read', script.title, err);
      showToast(t('schedule.episodeFailed', { title: script.title }), 'error');
      setSource((now) => (now === id ? '' : now));
    }
  };
  const update = (next: ShootDay[]) => {
    if (next === days) return;
    // Read from the editor: the scene just placed may have been given its id a moment ago.
    const now = () => sceneSnapshots({ ...reportInput(), doc: docJSON(editor.state.doc) });
    const kept = baselineAfter(baseline, useEditorStore.getState().shootingSchedule, next, now);
    if (kept !== baseline) setBaseline(kept);
    setDays(next);
  };
  /** A day as a place to put a scene, naming anyone in the scene who cannot work then. */
  const dayOption = (d: ScheduledDay, scene?: ScheduleScene) => {
    const dates = away.get(d.day.id);
    const people = new Set((scene?.cast ?? []).flatMap((c) => dates?.get(characterKey(c)) ?? []));
    const name = shootDayTitle(d);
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
    if (episode) {
      update(placeEpisodeScene(useEditorStore.getState().shootingSchedule, episodeSceneOf(episode, scene), dayId, null));
      return;
    }
    const uid = uidFor(scene, scenes.indexOf(scene));
    if (uid) update(assignScene(useEditorStore.getState().shootingSchedule, uid, dayId));
    else showToast(t('schedule.sceneNotFound'), 'error');
  };
  const editDay = (id: string, change: Partial<ShootDay>) => update(days.map((x) => (x.id === id ? { ...x, ...change } : x)));

  /** Past the day before or after it on show, which another unit's days can stand between. */
  const moveDay = (d: ScheduledDay, delta: number) => {
    const next = shownDays[shownDays.indexOf(d) + delta];
    const from = layout.days.indexOf(d);
    if (next) update(moveItem(days, from, layout.days.indexOf(next) - from));
  };

  const dropOn = (target: Drop) => {
    const dragged = drag;
    setDrag(null);
    setOver(null);
    if (!dragged) return;
    if ('episodeScene' in dragged) {
      if (target.dayId) update(placeEpisodeScene(useEditorStore.getState().shootingSchedule, dragged.episodeScene, target.dayId, target.beforeId));
      return;
    }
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
      e.dataTransfer.setData('text/plain', 'id' in payload ? payload.id : 'scene' in payload ? payload.scene.heading : payload.episodeScene.heading);
      setDrag(payload);
    },
    onDragEnd: () => { setDrag(null); setOver(null); },
  });
  const isOver = (dayId: string | null, beforeId: string | null) => over?.dayId === dayId && over?.beforeId === beforeId;

  const removeDay = async (id: string) => {
    if (dayHasLog(useEditorStore.getState().shootLog, id) && !await confirmAction(t('shootLog.removeDay'))) return;
    const s = useEditorStore.getState();
    s.setShootLog(withoutDay(s.shootLog, id));
    setDays(s.shootingSchedule.filter((x) => x.id !== id));
  };

  const reportInput = (): ReportInput => {
    const s = useEditorStore.getState();
    return {
      doc: docJSON(doc!), characterProfiles: s.characterProfiles, tags: s.tags, tagCategories: s.tagCategories,
      timing: activeTimingOptions(s.pageLayout), shootingSchedule: s.shootingSchedule, shootLog: s.shootLog, sceneFieldSetup: s.sceneFieldSetup,
      title: documentTitle,
    };
  };
  const exportAs = async (kind: 'csv' | 'pdf') => {
    if (!doc) return;
    setBusy(true);
    try {
      const table = scheduleReport({ ...reportInput(), part: unit ?? undefined });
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
      <span className="schedule-scene-heading">
        {scene.episode && <span className="schedule-scene-episode">{scene.episode}</span>}{scene.heading}
      </span>
      <span className="schedule-scene-pages">{formatEighths(scene.eighths)}</span>
      {scene.cast.length > 0 && <span className="schedule-scene-cast">{scene.cast.join(', ')}</span>}
      {scene.check && <span className="schedule-scene-check">{t('schedule.checkScene')}</span>}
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
            {t('schedule.summary', { days: shownDays.length, pages: formatEighths(total), unscheduled: layout.unscheduled.length })}
          </p>
          <p className="schedule-conflict-count" role="status">
            {conflictCount > 0 && t('schedule.conflicts.summary', { number: conflictCount })}
          </p>
          {/* Not while the list lags the editor: a scene just placed would read as typed again until its new id is here. */}
          {changed && days.length > 0 && doc === editor.state.doc && (
            <p className="schedule-changed" role="status">
              {t('scheduleChanges.notice', { changes: changed })}{' '}
              <button type="button" className="schedule-link" onClick={() => setChangesOpen(true)}>{t('scheduleChanges.see')}</button>
            </p>
          )}
          {units.length > 1 && (
            <label className="schedule-filter">
              <span>{t('reports.show')}</span>
              <select className="schedule-assign" value={unit ?? '*'} onChange={(e) => setUnitShown(e.target.value === '*' ? null : e.target.value)}>
                <option value="*">{t('schedule.allUnits')}</option>
                {units.map((u) => <option key={unitKey(u)} value={unitKey(u)}>{unitName(u)}</option>)}
              </select>
            </label>
          )}
          <datalist id="schedule-units">
            {[...new Set([...units.filter(Boolean), t('schedule.secondUnit')])].map((u) => <option key={u} value={u} />)}
          </datalist>
          {layout.days.length === 0 && <p className="schedule-empty">{t('schedule.empty')}</p>}
          <ul className="schedule-legend" aria-label={t('schedule.legend')}>
            {STRIP_COLORS.map((c) => <li key={c} className={`schedule-strip-${c}`}>{t(`schedule.strip.${c}`)}</li>)}
          </ul>
          <ol className="schedule-days">
            {shownDays.map((d, dayIndex) => (
              <li key={d.day.id} className={`schedule-day${isOver(d.day.id, null) ? ' schedule-drop-end' : ''}`} {...dropZone({ dayId: d.day.id, beforeId: null })}>
                <div className="schedule-day-head">
                  <input className="schedule-day-label" value={d.day.label} placeholder={shootDayName({ ...d, day: { ...d.day, label: '' } })}
                    aria-label={t('schedule.dayName')}
                    onChange={(e) => editDay(d.day.id, { label: e.target.value })} />
                  <input type="date" className="schedule-day-date" value={d.day.date} aria-label={t('schedule.date')}
                    onChange={(e) => editDay(d.day.id, { date: e.target.value })} />
                  <UnitInput key={d.day.unit ?? ''} unit={d.day.unit ?? ''} units={units} onChange={(name) => editDay(d.day.id, { unit: name || undefined })} />
                  <span className="schedule-day-total">{t('schedule.pages', { pages: formatEighths(d.eighths) })}</span>
                  <span className="schedule-day-tools">
                    <button type="button" aria-label={t('schedule.callSheet')} title={t('schedule.callSheet')}
                      onClick={() => setCallSheetDay(d.day.id)}><FaClipboardList /></button>
                    <button type="button" aria-label={t('shootLog.open')} title={t('shootLog.open')}
                      onClick={() => setLogDay(d.day.id)}><FaVideo /></button>
                    <button type="button" aria-label={t('schedule.dayEarlier')} title={t('schedule.dayEarlier')} disabled={dayIndex === 0}
                      onClick={() => moveDay(d, -1)}><FaArrowUp /></button>
                    <button type="button" aria-label={t('schedule.dayLater')} title={t('schedule.dayLater')} disabled={dayIndex === shownDays.length - 1}
                      onClick={() => moveDay(d, 1)}><FaArrowDown /></button>
                    <button type="button" aria-label={t('schedule.removeDay', { day: shootDayTitle(d) })} title={t('schedule.removeDay', { day: shootDayTitle(d) })}
                      onClick={() => void removeDay(d.day.id)}><FaTimes /></button>
                  </span>
                </div>
                <ScheduleConflictList found={conflicts.get(d.day.id)!} days={layout.days} />
                {d.strips.length === 0 && d.missing.length === 0 && <p className="schedule-empty">{t('schedule.dayEmpty')}</p>}
                <ul className="schedule-scenes">
                  {d.strips.map((strip, i) => {
                    const { id } = strip;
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
                          onClick={() => update(placeStrip(days, id, null, null))}><FaTimes /></button>
                        {days.length > 1 && (
                          <select className="schedule-assign" value="" aria-label={t('schedule.moveToDay')} title={t('schedule.moveToDay')}
                            onChange={(e) => { if (e.target.value) update(placeStrip(days, id, e.target.value, null)); }}>
                            <option value="">{t('schedule.moveToDay')}</option>
                            {layout.days.map((other) => (other === d ? null
                              : <option key={other.day.id} value={other.day.id}>{dayOption(other, strip.kind === 'scene' ? strip.scene : undefined)}</option>))}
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
                          onClick={() => update(placeStrip(days, id, null, null))}><FaTimes /></button>
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="schedule-add-banner"
                  onClick={() => update(placeStrip(days, newBannerId(), d.day.id, null))}>
                  {t('schedule.addBanner')}
                </button>
                <span className="schedule-day-break">{t('schedule.endOfDay', { day: shootDayTitle(d), pages: formatEighths(d.eighths) })}</span>
              </li>
            ))}
          </ol>
          <button type="button" className="dialog-btn" onClick={() => update([...days, newShootDay(units.find((u) => unitKey(u) === unit))])}>{t('schedule.addDay')}</button>
          <div className={`schedule-unscheduled${isOver(null, null) ? ' schedule-drop-end' : ''}`} {...dropZone({ dayId: null, beforeId: null })}>
            <h3 className="schedule-unscheduled-title">{t('schedule.unscheduled', { number: (source ? episodeScenes : layout.unscheduled).length })}</h3>
            {others.length > 0 && (
              <label className="schedule-filter">
                <span>{t('schedule.scenesFrom')}</span>
                <select className="schedule-assign" value={source} onChange={(e) => void chooseSource(e.target.value)}>
                  <option value="">{t('schedule.thisScript')}</option>
                  {others.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                </select>
              </label>
            )}
            {source && !episode && <p className="schedule-empty" role="status">{t('schedule.readingEpisode')}</p>}
            {episode && episodeScenes.length === 0 && <p className="schedule-empty">{t('schedule.none')}</p>}
            <ul className="schedule-scenes">
              {(source ? episodeScenes : layout.unscheduled).map((scene) => (
                <li key={`${source}-${scene.number}-${scene.heading}-${(episode?.scenes ?? scenes).indexOf(scene)}`} className={`schedule-scene schedule-strip-${stripColor(scene)}`}
                  {...dragProps(episode ? { episodeScene: episodeSceneOf(episode, scene) } : scene.uid ? { id: scene.uid } : { scene })}>
                  {sceneLine(scene)}
                  <select className="schedule-assign" value="" disabled={days.length === 0}
                    aria-label={t('schedule.putOn', { scene: scene.number })}
                    onChange={(e) => { if (e.target.value) schedule(scene, e.target.value); }}>
                    <option value="">{t('schedule.putOnDay')}</option>
                    {layout.days.map((d) => <option key={d.day.id} value={d.day.id}>{dayOption(d, scene)}</option>)}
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
          <button type="button" className="dialog-btn" disabled={!doc || days.length === 0} onClick={() => setChangesOpen(true)}>{t('scheduleChanges.open')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
    {callSheetDay && layout.days.some((d) => d.day.id === callSheetDay) && (
      <CallSheetDialog days={layout.days} dayId={callSheetDay} characters={characters} onClose={() => setCallSheetDay(null)} />
    )}
    {logDay && doc && layout.days.some((d) => d.day.id === logDay) && (
      <ShootLogDialog days={layout.days} dayId={logDay} doc={docJSON(doc)} scenes={scenes} sceneIdFor={(scene) => uidFor(scene, scenes.indexOf(scene))}
        reportInput={reportInput} onExportLined={onExportLined} onClose={() => setLogDay(null)} />
    )}
    {changesOpen && doc && <ScheduleChangesDialog days={layout.days} input={{ ...reportInput(), doc: docJSON(editor.state.doc) }} onClose={() => setChangesOpen(false)} />}
    {castCrewOpen && <CastCrewDialog characters={characters} onClose={() => setCastCrewOpen(false)} />}
    </>
  );
};

export default ShootingScheduleDialog;
