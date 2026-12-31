/**
 * Tools → Shooting Schedule → What Changed…
 *
 * What a new draft changes for the shoot (utils/scheduleChanges): the shoot
 * days, scenes, cast and tagged items affected since the schedule was made, or
 * since a checkpoint or another draft; or what a draft from another script or
 * a file would change. Nothing is altered: the writer moves the strips, then
 * marks the schedule as up to date.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { ReportTableView } from './ReportTableView';
import { showToast } from './Toast';
import { api, type ScriptMeta, type VersionInfo } from '../services/api';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { formatDate, formatDateTime } from '../i18n/format';
import { confirmAction } from '../utils/confirmAction';
import { draftText } from '../utils/draftTree';
import { isImportCancelled } from '../utils/pdfImportReview';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { saveReport, saveTablesPdf } from '../utils/reportExport';
import { savedReportInput } from '../utils/savedReportInput';
import type { SceneSnapshot } from '../utils/scheduleBaseline';
import { sceneSnapshots } from '../utils/sceneSnapshots';
import { againstNewDraft, CHANGE_PARTS, changeSummary, changeTables, scheduleChanges, type ChangePart } from '../utils/scheduleChanges';
import type { ReportInput } from '../utils/scriptReports';
import type { ScheduledDay } from '../utils/shootingSchedule';
import '../styles/shootingSchedule.css';

const versionName = (v: VersionInfo) => [formatDateTime(v.date), v.message].filter(Boolean).join(' · ');

/** The two sides of a comparison, and what the newer or older one is called. */
interface Compared {
  /** Its entry in the list; "" for a file. */
  choice: string;
  name: string;
  older: SceneSnapshot[];
  newer: SceneSnapshot[];
  /** The newer side is the script the schedule is in. */
  live: boolean;
  /** The draft carries no tags or scene details, so those are not compared. */
  partial?: boolean;
}

const SCHEDULED = 'b';

const ScheduleChangesDialog: React.FC<{
  days: ScheduledDay[];
  /** The script as it is now. */
  input: ReportInput;
  onClose: () => void;
}> = ({ days, input, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const baseline = useEditorStore((s) => s.scheduleBaseline);
  const setBaseline = useEditorStore((s) => s.setScheduleBaseline);
  const draftTree = useEditorStore((s) => s.draftTree);
  const categories = useEditorStore((s) => s.tagCategories);
  // The script as it was when this opened; the window under it hands over a new copy each time it draws.
  const [mine] = useState(input);
  const now = useMemo(() => sceneSnapshots(mine), [mine]);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [picked, setPicked] = useState<Compared | null>(null);
  const [part, setPart] = useState<ChangePart | ''>('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // The last choice made: a slower read of an earlier one must not replace it.
  const reading = useRef(0);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    const failed = (err: unknown) => console.warn('[schedule] could not list what to compare with', err);
    if (scriptId) api.getVersions(projectId, scriptId).then((list) => { if (!cancelled) setVersions(list); }).catch(failed);
    api.listScripts(projectId).then((list) => { if (!cancelled) setScripts(list.filter((s) => s.id !== scriptId)); }).catch(failed);
    return () => { cancelled = true; };
  }, [projectId, scriptId]);

  const compared: Compared | null = picked ?? (baseline && {
    choice: SCHEDULED, name: '', older: baseline.scenes, newer: now, live: true,
  });
  const found = useMemo(() => {
    if (!compared) return null;
    const changes = scheduleChanges(compared.older, compared.newer, days, categories, { live: compared.live, sinceScheduled: compared.choice === SCHEDULED });
    return { summary: changeSummary(changes), tables: changeTables(changes, categories) };
    // `compared` is made anew each time this draws; its two sides are not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compared?.older, compared?.newer, compared?.live, compared?.choice, days, categories]);

  /** Read what to compare with; `read` gives null when the writer picked nothing. */
  const pick = async (read: () => Promise<Compared | null>) => {
    const turn = ++reading.current;
    setBusy(true);
    try {
      const next = await read();
      if (turn !== reading.current || !next) return;
      const empty = (next.live ? next.older : next.newer).length === 0;
      setMessage(empty ? t('scheduleChanges.noScenes', { name: next.name }) : '');
      if (!empty) setPicked(next);
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('[schedule] could not read the draft to compare with', err);
      if (turn === reading.current) setMessage(t('scheduleChanges.readFailed'));
    } finally {
      if (turn === reading.current) setBusy(false);
    }
  };
  const newDraft = (choice: string, name: string, draft: ReportInput): Compared =>
    ({ choice, name, live: false, ...againstNewDraft(mine, draft) });

  const choose = (choice: string) => {
    if (choice === SCHEDULED) { reading.current++; setBusy(false); setMessage(''); setPicked(null); return; }
    const [kind, id] = [choice.slice(0, 1), choice.slice(1)];
    void pick(async () => {
      if (kind === 'd') {
        const draft = draftTree?.drafts.find((d) => d.id === id);
        if (!draftTree || !draft) return null;
        return { choice, name: draft.name, live: true, newer: now, older: sceneSnapshots({ ...mine, doc: draftText(draftTree, id, mine.doc) }) };
      }
      if (!projectId) return null;
      if (kind === 'v') {
        const version = versions.find((v) => v.hash === id);
        if (!version || !scriptId) return null;
        const { content } = await api.getScriptAtVersion(projectId, id, scriptId);
        return { choice, name: versionName(version), live: true, newer: now, older: sceneSnapshots(savedReportInput(content)) };
      }
      const script = await api.getScript(projectId, id);
      return newDraft(choice, script.meta.title, savedReportInput(script.content));
    });
  };
  const chooseFile = () => void pick(async () => {
    const [{ openTextOrBinaryFile }, { binaryImportExtensions, importFilters, parseScreenplayImport }] = await Promise.all([
      import('../utils/fileOps'), import('../utils/importScreenplay'),
    ]);
    const file = await openTextOrBinaryFile(importFilters(), binaryImportExtensions());
    if (!file) return null;
    const { doc, metadata } = await parseScreenplayImport(file.name, file.bytes ?? file.text ?? '', { hydrateStores: false, reviewPurpose: 'compare' });
    // Measured on this script's pages, so another app's margins do not read as longer scenes.
    return newDraft('', file.name, { ...savedReportInput({ ...(doc as Record<string, unknown>), ...metadata }), timing: mine.timing });
  });

  const markUpToDate = async () => {
    if (baseline && !await confirmAction(t('scheduleChanges.confirmUpToDate'))) return;
    setBaseline({ takenAt: new Date().toISOString(), scenes: now });
    choose(SCHEDULED);
  };

  const since = compared && (compared.choice === SCHEDULED
    ? t('scheduleChanges.sinceSchedule', { date: formatDate(baseline?.takenAt ?? '') })
    : compared.live ? t('scheduleChanges.since', { name: compared.name }) : t('scheduleChanges.newDraft', { name: compared.name }));
  const shown = found ? CHANGE_PARTS.filter((p) => (part ? p === part : found.tables[p].rows.length > 0)) : [];

  const exportAs = async (kind: 'csv' | 'pdf') => {
    if (!found || !since) return;
    setBusy(true);
    const title = t('scheduleChanges.title');
    try {
      const tables = shown.map((p) => found.tables[p]);
      const saved = kind === 'csv'
        ? await saveReport({ ...found.tables[part || 'scenes'], title: `${title} - ${found.tables[part || 'scenes'].title}` }, 'csv', documentTitle)
        : await saveTablesPdf(tables.map((table, i) => (i ? table : { ...table, summary: since })), sanitizeExportFilename(title), documentTitle);
      if (saved) showToast(t('reports.exported', { title }), 'success');
    } catch (err) {
      console.error('[schedule] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const drafts = draftTree?.drafts.filter((d) => d.id !== draftTree.currentId) ?? [];
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box schedule-changes" role="dialog" aria-modal="true" aria-labelledby="schedule-changes-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="schedule-changes-title">{t('scheduleChanges.title')}</div>
        <div className="dialog-body">
          <div className="schedule-changes-sources">
            <label>{t('scheduleChanges.compare')}
              <select className="schedule-assign" value={compared?.choice ?? ''} onChange={(e) => choose(e.target.value)}>
                {!compared?.choice && <option value="" disabled>{compared?.name || t('budget.choose')}</option>}
                {baseline && <option value={SCHEDULED}>{t('scheduleChanges.sinceSchedule', { date: formatDate(baseline.takenAt) })}</option>}
                {drafts.length > 0 && (
                  <optgroup label={t('scheduleChanges.sinceDraft')}>
                    {drafts.map((d) => <option key={d.id} value={`d${d.id}`}>{d.name}</option>)}
                  </optgroup>
                )}
                {versions.length > 0 && (
                  <optgroup label={t('budget.checkpoints')}>
                    {versions.map((v) => <option key={v.hash} value={`v${v.hash}`}>{versionName(v)}</option>)}
                  </optgroup>
                )}
                {scripts.length > 0 && (
                  <optgroup label={t('scheduleChanges.newDraftScript')}>
                    {scripts.map((s) => <option key={s.id} value={`s${s.id}`}>{s.title}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
            <button type="button" className="dialog-btn" onClick={chooseFile}>{t('scheduleChanges.chooseFile')}</button>
            {found && (
              <label>{t('reports.show')}
                <select className="schedule-assign" value={part} onChange={(e) => setPart(e.target.value as ChangePart | '')}>
                  <option value="">{t('reports.everything')}</option>
                  {CHANGE_PARTS.map((p) => <option key={p} value={p}>{found.tables[p].title}</option>)}
                </select>
              </label>
            )}
          </div>
          {message && <p className="schedule-summary" role="alert">{message}</p>}
          {!compared && <p className="schedule-summary">{t('scheduleChanges.noBaseline')}</p>}
          {found && (
            <>
              <p className="schedule-summary" role="status">
                {[since, found.summary || t('scheduleChanges.nothing')].join(' · ')}
              </p>
              {compared?.partial && <p className="schedule-summary">{t('scheduleChanges.partial')}</p>}
              {found.summary && shown.map((p) => (
                <section key={p} aria-label={found.tables[p].title}>
                  <h3>{found.tables[p].title}</h3>
                  {found.tables[p].rows.length ? <ReportTableView table={found.tables[p]} /> : <p className="schedule-empty">{t('schedule.none')}</p>}
                </section>
              ))}
            </>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy || !found?.summary} onClick={() => void exportAs('csv')}>{t('reports.exportCsv')}</button>
          <button type="button" className="dialog-btn" disabled={busy || !found?.summary} onClick={() => void exportAs('pdf')}>{t('reports.exportPdf')}</button>
          {(!compared || compared.live) && (
            <button type="button" className="dialog-btn" disabled={busy} title={t('scheduleChanges.upToDateTip')} onClick={() => void markUpToDate()}>
              {t('scheduleChanges.upToDate')}
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ScheduleChangesDialog;
