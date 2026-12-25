/**
 * Tools → Shooting Schedule → a day's call sheet (utils/callSheet): the
 * crew call and notes are kept on the shoot day, the rest comes from the
 * schedule, the script and Location Profiles. Saved as a PDF. The day's
 * conflicts are shown here only: the sheet goes to everyone called.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { useProjectStore } from '../stores/projectStore';
import { callSheet } from '../utils/callSheet';
import { scheduleConflicts } from '../utils/scheduleConflicts';
import ScheduleConflictList from './ScheduleConflictList';
import CastCrewDialog from './CastCrewDialog';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { saveTablesPdf } from '../utils/reportExport';
import type { ScheduledDay, ShootDay } from '../utils/shootingSchedule';

const CallSheetDialog: React.FC<{ days: ScheduledDay[]; dayId: string; /** Every character in the script, scheduled first, for Cast & Crew. */
  characters: string[]; onClose: () => void }> = ({ days, dayId, characters, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const setSchedule = useEditorStore((s) => s.setShootingSchedule);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const locations = useLocationStore((s) => s.locations);
  const loadLocations = useLocationStore((s) => s.load);
  const contacts = useEditorStore((s) => s.productionContacts);
  const [busy, setBusy] = useState(false);
  const [castCrewOpen, setCastCrewOpen] = useState(false);

  useEffect(() => { if (projectId) void loadLocations(projectId); }, [projectId, loadLocations]);

  const index = days.findIndex((d) => d.day.id === dayId);
  const day = days[index].day;
  const tables = useMemo(() => callSheet(days, index, locations, contacts), [days, index, locations, contacts]);
  const conflicts = useMemo(() => scheduleConflicts(days, contacts), [days, contacts]);
  // The notes are in the box above; the PDF prints them as the last table.
  const preview = day.notes?.trim() ? tables.slice(0, -1) : tables;
  const edit = (change: Partial<ShootDay>) => {
    const schedule = useEditorStore.getState().shootingSchedule;
    setSchedule(schedule.map((d) => (d.id === dayId ? { ...d, ...change } : d)));
  };

  const save = async () => {
    setBusy(true);
    try {
      if (await saveTablesPdf(tables, sanitizeExportFilename(tables[0].title), documentTitle)) {
        showToast(t('reports.exported', { title: tables[0].title }), 'success');
      }
    } catch (err) {
      console.error('[call sheet] export failed', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box call-sheet" role="dialog" aria-modal="true" aria-labelledby="call-sheet-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
        <div className="dialog-header" id="call-sheet-title">{tables[0].title}</div>
        <div className="dialog-body">
          <div className="call-sheet-fields">
            <label>
              <span>{t('schedule.crewCall')}</span>
              <input type="time" value={day.callTime ?? ''} onChange={(e) => edit({ callTime: e.target.value || undefined })} />
            </label>
            <label className="call-sheet-notes">
              <span>{t('schedule.notes')}</span>
              <textarea rows={3} value={day.notes ?? ''} placeholder={t('schedule.notesPlaceholder')}
                onChange={(e) => edit({ notes: e.target.value || undefined })} />
            </label>
          </div>
          {tables[0].summary && <p className="schedule-summary">{tables[0].summary}</p>}
          <ScheduleConflictList found={conflicts[index]} days={days} />
          {preview.map((table, i) => (
            <section key={i} className="call-sheet-section">
              {i > 0 && <h3>{table.title}</h3>}
              {table.rows.length === 0 ? <p className="schedule-empty">{t('schedule.none')}</p> : (
                <table>
                  <thead><tr>{table.columns.map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
                  <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((v, k) => <td key={k}>{v}</td>)}</tr>)}</tbody>
                </table>
              )}
            </section>
          ))}
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" disabled={busy} onClick={() => void save()}>{t('reports.exportPdf')}</button>
          <button type="button" className="dialog-btn" onClick={() => setCastCrewOpen(true)}>{t('castCrew.open')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
    {castCrewOpen && <CastCrewDialog characters={characters} onClose={() => setCastCrewOpen(false)} />}
    </>
  );
};

export default CallSheetDialog;
