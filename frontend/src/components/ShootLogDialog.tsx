/**
 * Tools → Shooting Schedule → a day's script supervisor log (utils/shootLog):
 * the setups shot of each scene, their takes, and the scene lined with them;
 * how much of each scene the day got; and the day's times and notes. The daily
 * report, the day's lined script and its take log are saved from here
 * (utils/shootLogReports, utils/linedScriptPdf).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { characterKey } from '../utils/nodeText';
import { confirmAction } from '../utils/confirmAction';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { saveReport, saveTablesPdf } from '../utils/reportExport';
import { formatEighths, shootDayTitle, type ReportInput } from '../utils/scriptReports';
import { formatSceneDuration } from '../utils/scriptTiming';
import { isEpisodeScene, sceneLabel, type ScheduledDay, type ScheduleScene } from '../utils/shootingSchedule';
import { dailyReport, eighthsLeft, loggedScenes, ratingLabel, takeLogReport } from '../utils/shootLogReports';
import {
  DAY_TIMES, EMPTY_LOG, TAKE_RATINGS, cameraOn, coverage, laneColor, nextSlate, nextTake, parseTakeTime, sceneLines, setCoverage, speakersIn,
  type DayLog, type SceneLine, type Setup, type ShootLog, type Take, type TakeRating,
} from '../utils/shootLog';
import { uuid } from '../utils/uuid';
import '../styles/shootLog.css';

interface Props {
  days: ScheduledDay[];
  dayId: string;
  /** The script, and its scenes as the schedule shows them. */
  doc: JSONContent;
  scenes: ScheduleScene[];
  /** The scene's stable id, given to its heading first if it has none; null when it cannot be found. */
  sceneIdFor: (scene: ScheduleScene) => string | null;
  /** What a report is built from, for the take log. */
  reportInput: () => ReportInput;
  /** Save these scenes as a lined script. */
  onExportLined: (sceneIds: string[]) => Promise<void>;
  onClose: () => void;
}

const ShootLogDialog: React.FC<Props> = ({ days, dayId, doc, scenes, sceneIdFor, reportInput, onExportLined, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'messages', 'menu']);
  const saved = useEditorStore((s) => s.shootLog);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const log = saved ?? EMPTY_LOG;
  const day = days.find((d) => d.day.id === dayId)!;
  const dayLog: DayLog = log.days[dayId] ?? { scenes: {} };
  /** The chosen scene. A scene given its id just now is not in `scenes` with it until the document settles. */
  const [picked, setPicked] = useState<{ id: string; scene?: ScheduleScene } | null>(null);
  const [setupId, setSetupId] = useState<string | null>(null);
  const [edge, setEdge] = useState<'from' | 'to' | null>(null);
  const [busy, setBusy] = useState(false);
  /** The setup being timed and when it rolled. */
  const [rolling, setRolling] = useState<{ setupId: string; at: number } | null>(null);

  const listed = useMemo(() => loggedScenes(saved, day, days, scenes), [saved, day, days, scenes]);
  const other = picked && !listed.some((s) => s.id === picked.id)
    ? scenes.find((s) => s.uid === picked.id) ?? scenes.find((s) => s === picked.scene) : undefined;
  const choices = other ? [...listed, { id: picked!.id, scene: other }] : listed;
  const current = choices.find((s) => s.id === picked?.id) ?? choices[0];
  const lined = useMemo(() => sceneLines(doc), [doc]);
  const lines = current ? lined.get(current.id) : undefined;
  const setups = current ? log.setups.filter((s) => s.sceneId === current.id) : [];
  const setup = setups.find((s) => s.id === setupId) ?? setups[setups.length - 1];

  /** Change the log as it is now, which a collaborator or the last keystroke may have moved on. */
  const change = (edit: (now: ShootLog) => ShootLog) => {
    const { shootLog, setShootLog } = useEditorStore.getState();
    setShootLog(edit(shootLog ?? EMPTY_LOG));
  };
  const editDay = (edit: Partial<DayLog>) => change((now) => ({
    ...now, days: { ...now.days, [dayId]: { ...(now.days[dayId] ?? { scenes: {} }), ...edit } },
  }));
  const editSetup = (id: string, edit: (s: Setup) => Setup) => change((now) => ({ ...now, setups: now.setups.map((s) => (s.id === id ? edit(s) : s)) }));
  const editTake = (id: string, edit: Partial<Take>) => editSetup(setup.id, (s) => ({ ...s, takes: s.takes.map((take) => (take.id === id ? { ...take, ...edit } : take)) }));

  const chooseScene = (value: string) => {
    setSetupId(null);
    setEdge(null);
    if (!value.startsWith('#')) { setPicked({ id: value }); return; }
    const scene = scenes[Number(value.slice(1))];
    const id = sceneIdFor(scene);
    if (id) setPicked({ id, scene });
    else showToast(t('schedule.sceneNotFound'), 'error');
  };

  const addSetup = () => {
    if (!current) return;
    const { number, heading } = current.scene;
    const added: Setup = { id: uuid(), sceneId: current.id, scene: { number, heading }, dayId, slate: nextSlate(log.setups, number), shot: '', off: [], takes: [] };
    change((now) => ({ ...now, setups: [...now.setups, added] }));
    setSetupId(added.id);
    setEdge(null);
  };
  const removeSetup = async (s: Setup) => {
    if (s.takes.length > 0 && !await confirmAction(t('shootLog.confirmRemoveSetup', { slate: s.slate }))) return;
    if (rolling?.setupId === s.id) setRolling(null);
    change((now) => ({ ...now, setups: now.setups.filter((x) => x.id !== s.id) }));
    setSetupId(null);
  };

  const removeTake = (id: string, take: Take) => {
    const place = setup.takes.indexOf(take);
    editSetup(id, (s) => ({ ...s, takes: s.takes.filter((x) => x.id !== take.id) }));
    showToast(t('shootLog.takeRemoved', { number: take.number, slate: setup.slate }), 'info', {
      label: t('menu:edit.undo'),
      run: () => editSetup(id, (s) => (s.takes.some((x) => x.id === take.id) ? s : { ...s, takes: [...s.takes.slice(0, place), take, ...s.takes.slice(place)] })),
    });
  };

  const cut = () => {
    if (!rolling) return;
    const seconds = Math.max(1, Math.round((Date.now() - rolling.at) / 1000));
    editSetup(rolling.setupId, (s) => ({ ...s, takes: [...s.takes, nextTake(s, seconds)] }));
    setRolling(null);
  };
  // A take still rolling is kept when the log is closed, and so is a time still being typed.
  const close = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    cut();
    onClose();
  };

  const shot = current ? dayLog.scenes[current.id] : undefined;
  const left = current ? eighthsLeft(saved, current.id, current.scene.eighths, dayId) : 0;
  /** No day can get more of a scene than there is of it; one cut or omitted since has no length to go by. */
  const longest = current && !current.scene.omitted ? current.scene.eighths || undefined : undefined;
  const setShot = (value: DayLog['scenes'][string] | null) => {
    const next = { ...dayLog.scenes };
    if (value) next[current!.id] = value; else delete next[current!.id];
    editDay({ scenes: next });
  };

  const pickLine = (index: number) => {
    if (!edge || !setup || !lines) return;
    editSetup(setup.id, (s) => setCoverage(s, lines, edge, index));
    setEdge(edge === 'from' ? 'to' : null);
  };

  const run = async (save: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const title = await save();
      if (title) showToast(t('reports.exported', { title }), 'success');
    } catch (err) {
      console.error('[shoot log] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };
  const saveDaily = () => run(async () => {
    const tables = dailyReport(saved, days, dayId, scenes);
    return await saveTablesPdf(tables, sanitizeExportFilename(tables[0].title), documentTitle) ? tables[0].title : null;
  });
  const saveTakes = () => run(async () => {
    const table = takeLogReport({ ...reportInput(), part: dayId });
    return await saveReport(table, 'csv', documentTitle) ? table.title : null;
  });
  const daySetups = log.setups.filter((s) => s.dayId === dayId);
  const linedIds = [...new Set(daySetups.map((s) => s.sceneId))].filter((id) => lined.has(id));
  const at = setup && lines ? coverage(setup, lines) : null;
  const rollingSetup = rolling && log.setups.find((s) => s.id === rolling.setupId);
  const cutButton = rolling && (
    <button type="button" className="dialog-btn shoot-log-cut" onClick={cut}>
      {t('shootLog.cut')} {rollingSetup?.slate} <RunningTime since={rolling.at} />
    </button>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box shoot-log" role="dialog" aria-modal="true" aria-labelledby="shoot-log-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (edge) setEdge(null); else close(); } }}>
        <div className="dialog-header" id="shoot-log-title">{t('shootLog.title', { day: shootDayTitle(day) })}</div>
        <div className="dialog-body">
          <div className="shoot-log-fields">
            {DAY_TIMES.map((key) => (
              <label key={key}>
                <span>{t(`shootLog.${key}`)}</span>
                <input type="time" value={dayLog[key] ?? ''} onChange={(e) => editDay({ [key]: e.target.value || undefined })} />
              </label>
            ))}
            <label className="shoot-log-wide">
              <span>{t('messages:reports.callSheet.notes')}</span>
              <textarea rows={2} value={dayLog.notes ?? ''} onChange={(e) => editDay({ notes: e.target.value || undefined })} />
            </label>
          </div>
          <div className="shoot-log-fields">
            <label className="shoot-log-wide">
              <span>{t('shootLog.scene')}</span>
              <select value={current?.id ?? ''} onChange={(e) => chooseScene(e.target.value)}>
                {!current && <option value="">—</option>}
                {choices.map(({ id, scene }) => <option key={id} value={id}>{sceneLabel(scene)} · {scene.heading}</option>)}
                <optgroup label={t('shootLog.anotherScene')}>
                  {scenes.map((scene, i) => (scene.omitted || choices.some((c) => c.id === scene.uid || c.scene === scene) ? null
                    : <option key={i} value={`#${i}`}>{scene.number} · {scene.heading}</option>))}
                </optgroup>
              </select>
            </label>
            {current && (
              <label>
                <span>{t('shootLog.state')}</span>
                <select value={shot ? (shot.done ? 'done' : 'part') : ''} onChange={(e) => setShot(e.target.value
                  ? { done: e.target.value === 'done', eighths: e.target.value === 'done' ? left : shot?.eighths ?? 0 } : null)}>
                  <option value="">{t('shootLog.notShot')}</option>
                  <option value="part">{t('shootLog.partShot')}</option>
                  <option value="done">{t('shootLog.done')}</option>
                </select>
              </label>
            )}
            {shot && (
              <label>
                <span>{t('shootLog.eighths')}</span>
                <span className="shoot-log-eighths">
                  <input type="number" min={0} max={longest} step={1} value={shot.eighths}
                    onChange={(e) => setShot({ ...shot, eighths: Math.min(longest ?? Infinity, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                  {formatEighths(shot.eighths)} / {formatEighths(current!.scene.eighths)}
                </span>
              </label>
            )}
          </div>

          {!current ? <p className="schedule-empty">{t('shootLog.noScenes')}</p> : (
            <div className="shoot-log-columns">
              <section className="shoot-log-setups" aria-label={t('shootLog.setups')}>
                <div className="shoot-log-tabs">
                  {setups.map((s, i) => (
                    <button key={s.id} type="button" className="shoot-log-tab" aria-pressed={s === setup}
                      style={{ '--lane': laneColor(i) } as React.CSSProperties} onClick={() => { setSetupId(s.id); setEdge(null); }}>
                      {s.slate || '?'}
                    </button>
                  ))}
                  <button type="button" className="dialog-btn" onClick={addSetup}>{t('shootLog.addSetup')}</button>
                </div>
                {!setup && cutButton && <div className="shoot-log-roll">{cutButton}</div>}
                {setup && (
                  <>
                    <div className="shoot-log-fields">
                      <label className="shoot-log-slate">
                        <span>{t('shootLog.slate')}</span>
                        <input value={setup.slate} onChange={(e) => editSetup(setup.id, (s) => ({ ...s, slate: e.target.value }))} />
                      </label>
                      <label className="shoot-log-wide">
                        <span>{t('shootLog.shot')}</span>
                        <input value={setup.shot} placeholder={t('shootLog.shotPlaceholder')}
                          onChange={(e) => editSetup(setup.id, (s) => ({ ...s, shot: e.target.value }))} />
                      </label>
                      <label>
                        <span>{t('messages:reports.schedule.columns.day')}</span>
                        <select value={days.some((d) => d.day.id === setup.dayId) ? setup.dayId : ''}
                          onChange={(e) => editSetup(setup.id, (s) => ({ ...s, dayId: e.target.value }))}>
                          {!days.some((d) => d.day.id === setup.dayId) && <option value="">{t('shootLog.noDay')}</option>}
                          {days.map((d) => <option key={d.day.id} value={d.day.id}>{shootDayTitle(d)}</option>)}
                        </select>
                      </label>
                      <button type="button" className="shoot-log-remove" aria-label={t('shootLog.removeSetup', { slate: setup.slate })}
                        title={t('shootLog.removeSetup', { slate: setup.slate })} onClick={() => void removeSetup(setup)}><FaTimes /></button>
                    </div>
                    {setup.takes.length > 0 && <TakeTable takes={setup.takes} onEdit={editTake}
                      onRemove={(take) => removeTake(setup.id, take)} />}
                    <div className="shoot-log-roll">
                      {cutButton || (
                        <button type="button" className="dialog-btn dialog-btn-primary" onClick={() => setRolling({ setupId: setup.id, at: Date.now() })}>{t('shootLog.roll')}</button>
                      )}
                      <button type="button" className="dialog-btn" disabled={!!rolling}
                        onClick={() => editSetup(setup.id, (s) => ({ ...s, takes: [...s.takes, nextTake(s)] }))}>{t('shootLog.addTake')}</button>
                    </div>
                    {lines && at && (
                      <div className="shoot-log-coverage">
                        {(['from', 'to'] as const).map((which) => (
                          <button key={which} type="button" className="shoot-log-edge" aria-pressed={edge === which} onClick={() => setEdge(edge === which ? null : which)}>
                            <span>{t(which === 'from' ? 'shootLog.starts' : 'shootLog.ends')}</span> {lines[at[which]]?.text}
                          </button>
                        ))}
                        {at.check && <p className="shoot-log-check" role="status">{t('shootLog.check')}</p>}
                        {speakersIn(lines).length > 0 && (
                          <fieldset>
                            <legend>{t('shootLog.offCamera')}</legend>
                            {speakersIn(lines).map((name) => (
                              <label key={name}>
                                <input type="checkbox" checked={setup.off.includes(name)}
                                  onChange={(e) => editSetup(setup.id, (s) => ({
                                    ...s, off: e.target.checked ? [...s.off, characterKey(name)] : s.off.filter((c) => c !== name),
                                  }))} />
                                {name}
                              </label>
                            ))}
                          </fieldset>
                        )}
                      </div>
                    )}
                  </>
                )}
              </section>
              <section className="shoot-log-script">
                {lines ? (
                  <>
                    <p className="schedule-empty" role="status">{edge ? t(edge === 'from' ? 'shootLog.pickFrom' : 'shootLog.pickTo') : t('shootLog.linedHelp')}</p>
                    <LinedScene lines={lines} setups={setups} selected={setup?.id} onPick={edge ? pickLine : undefined} />
                  </>
                ) : current.scene !== picked?.scene && <p className="schedule-empty">{t(isEpisodeScene(current.id) ? 'shootLog.otherEpisode' : 'shootLog.sceneGone')}</p>}
              </section>
            </div>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy} onClick={() => void saveDaily()}>{t('shootLog.dailyPdf')}</button>
          <button type="button" className="dialog-btn" disabled={busy || linedIds.length === 0} onClick={() => void run(async () => { await onExportLined(linedIds); return null; })}>{t('shootLog.linedPdf')}</button>
          <button type="button" className="dialog-btn" disabled={busy || daySetups.length === 0} onClick={() => void saveTakes()}>{t('shootLog.takeLogCsv')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={close}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

/** The scene's lines with each setup's line beside them; the lines are buttons while one is being chosen. */
const LinedScene: React.FC<{ lines: SceneLine[]; setups: Setup[]; selected?: string; onPick?: (index: number) => void }> = ({ lines, setups, selected, onPick }) => {
  const spans = setups.map((s) => coverage(s, lines));
  const Line = onPick ? 'button' : 'div';
  return (
    <ol className="shoot-log-lines">
      {lines.map((line, i) => (
        <li key={line.nodeIndex} className={`shoot-log-line shoot-log-line-${line.type}`}>
          {setups.map((s, lane) => {
            const { from, to } = spans[lane];
            const covered = i >= from && i <= to;
            return (
              <span key={s.id} aria-hidden="true" style={{ '--lane': laneColor(lane) } as React.CSSProperties}
                className={['shoot-log-lane', covered ? `is-${cameraOn(s, line)}` : '', s.id === selected ? 'is-selected' : '', i === to ? 'is-end' : ''].join(' ')}>
                {i === from && <b>{s.slate}</b>}
              </span>
            );
          })}
          <Line {...(onPick ? { type: 'button' as const, onClick: () => onPick(i) } : {})} className="shoot-log-text">{line.text}</Line>
        </li>
      ))}
    </ol>
  );
};

const TakeTable: React.FC<{ takes: Take[]; onEdit: (id: string, edit: Partial<Take>) => void; onRemove: (take: Take) => void }> = ({ takes, onEdit, onRemove }) => {
  const { t } = useTranslation(['tools']);
  return (
    <div className="shoot-log-takes">
      <table>
        <thead>
          <tr>
            <th>{t('shootLog.take')}</th><th>{t('shootLog.ratingLabel')}</th><th>{t('shootLog.time')}</th>
            <th>{t('shootLog.cameraRoll')}</th><th>{t('shootLog.soundRoll')}</th><th>{t('shootLog.note')}</th><td />
          </tr>
        </thead>
        <tbody>
          {takes.map((take) => (
            <tr key={take.id} className={take.rating === 'circled' ? 'is-circled' : undefined}>
              <th scope="row"><span className="shoot-log-number">{take.number}</span></th>
              <td>
                <select aria-label={t('shootLog.ratingLabel')} value={take.rating ?? ''} onChange={(e) => onEdit(take.id, { rating: (e.target.value || undefined) as TakeRating | undefined })}>
                  <option value="">—</option>
                  {TAKE_RATINGS.map((r) => <option key={r} value={r}>{ratingLabel(r)}</option>)}
                </select>
              </td>
              <td><TimeInput seconds={take.seconds} onChange={(seconds) => onEdit(take.id, { seconds })} /></td>
              {(['cameraRoll', 'soundRoll', 'note'] as const).map((field) => (
                <td key={field}>
                  <input aria-label={t(`shootLog.${field}`)} value={take[field] ?? ''} onChange={(e) => onEdit(take.id, { [field]: e.target.value || undefined })} />
                </td>
              ))}
              <td>
                <button type="button" className="shoot-log-remove" aria-label={t('shootLog.removeTake', { number: take.number })}
                  title={t('shootLog.removeTake', { number: take.number })} onClick={() => onRemove(take)}><FaTimes /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** A take's running time, read when the writer is done typing it. */
const TimeInput: React.FC<{ seconds?: number; onChange: (seconds: number | undefined) => void }> = ({ seconds, onChange }) => {
  const { t } = useTranslation(['tools']);
  const shown = seconds ? formatSceneDuration(seconds) : '';
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const typed = text === null ? null : parseTakeTime(text);
    if (typed !== null) onChange(typed || undefined);
    setText(null);
  };
  return (
    <input aria-label={t('shootLog.time')} placeholder="0:00" className="shoot-log-time" value={text ?? shown}
      onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
  );
};

const RunningTime: React.FC<{ since: number }> = ({ since }) => {
  const [now, setNow] = useState(since);
  const timer = useRef(0);
  useEffect(() => {
    timer.current = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer.current);
  }, []);
  return <span aria-hidden="true">{formatSceneDuration((now - since) / 1000)}</span>;
};

export default ShootLogDialog;
