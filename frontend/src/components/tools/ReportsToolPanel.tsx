import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaDownload } from 'react-icons/fa';
import type { ReportTable } from '../../plugins/registry';
import { saveReport } from '../../utils/reportExport';
import { isFigure, reportsFor } from '../../utils/scriptReports';
import { useBudgetAmountsStore } from '../../stores/budgetAmountsStore';
import { AmountsHiddenNote, HideAmountsButton } from '../BudgetAmounts';
import { DEFAULT_TIMING_OPTIONS } from '../../utils/scriptTiming';
import { normalizePluginData } from '../../utils/pluginData';
import { STORY_BIBLE_KEY, readStoryBible } from '../../utils/storyBible';
import { knowledgeScenes } from '../../utils/storyKnowledge';
import { readingLanguage, savedLanguage } from '../../utils/documentLanguage';
import { ReportCell } from '../ReportTableView';
import VoicePairPicker from '../VoicePairPicker';
import type { LoadedScript } from './toolTypes';

interface Props {
  loaded: LoadedScript;
  onError: (msg: string | null) => void;
}

const PREVIEW_ROWS = 200;

const ReportsToolPanel: React.FC<Props> = ({ loaded, onError }) => {
  const { t } = useTranslation(['tools', 'common']);
  const availableReports = useMemo(
    () => reportsFor(loaded.doc, loaded.template ?? loaded.templateId ?? '').filter((r) => r.id !== 'script-health'),
    [loaded],
  );
  const [selectedId, setSelectedId] = useState(availableReports[0]?.id ?? 'scenes');
  const [voices, setVoices] = useState<string[]>();
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const hideMoney = useBudgetAmountsStore((s) => s.hidden);

  const table: ReportTable | null = useMemo(() => {
    const report = availableReports.find((r) => r.id === selectedId) ?? availableReports[0];
    if (!report) return null;
    try {
      return report.build({
        doc: loaded.doc,
        characterProfiles: loaded.characterProfiles,
        tags: loaded.tags,
        tagCategories: loaded.tagCategories,
        timing: DEFAULT_TIMING_OPTIONS,
        notes: [],
        generalNotes: [],
        shootingSchedule: loaded.shootingSchedule,
        productionContacts: loaded.productionContacts,
        budget: loaded.budget,
        shootLog: loaded.shootLog,
        musicCueSheet: loaded.musicCueSheet,
        promptBook: loaded.promptBook,
        distribution: loaded.distribution,
        lineNotes: loaded.lineNotes,
        plotlines: loaded.plotlines,
        sceneFieldSetup: loaded.sceneFieldSetup,
        title: loaded.title,
        voicePair: voices,
        language: readingLanguage(loaded.doc, savedLanguage(loaded.payload ?? {})),
        knowledge: [{
          entries: readStoryBible(normalizePluginData(loaded.payload?._pluginData)[STORY_BIBLE_KEY]),
          scripts: [{ title: loaded.title, scenes: knowledgeScenes(loaded.doc) }],
        }],
      });
    } catch (err) {
      console.warn('[reports] failed building report:', err);
      return null;
    }
  }, [availableReports, loaded, selectedId, voices]);

  const handleExport = async (kind: 'csv' | 'pdf') => {
    if (!table) return;
    onError(null);
    setBusy(kind);
    try {
      await saveReport(table, kind, loaded.title);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError(t('tools:reports.exportFailed', { message: msg }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="od-tools-panel">
      <div className="od-tools-reports-header">
        <h2>{t('tools:reports.title')}</h2>
        <div className="od-tools-actions-row">
          <button
            type="button"
            className="od-tools-btn-secondary"
            disabled={!table || busy !== null}
            onClick={() => void handleExport('csv')}
          >
            <FaDownload />
            <span>{t('tools:reports.exportCsv')}</span>
          </button>
          <button
            type="button"
            className="od-tools-btn-primary"
            disabled={!table || busy !== null}
            onClick={() => void handleExport('pdf')}
          >
            <FaDownload />
            <span>{t('tools:reports.exportPdf')}</span>
          </button>
        </div>
      </div>

      <div className="od-tools-samples" style={{ justifyContent: 'flex-start', borderTop: 0, marginTop: 4, paddingTop: 0 }}>
        {availableReports.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`od-tools-sample-chip${selectedId === r.id ? ' active' : ''}`}
            onClick={() => setSelectedId(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {table && (
        <div style={{ marginTop: 16 }}>
          {selectedId === 'character-voices' && <VoicePairPicker doc={loaded.doc} value={voices} onChange={setVoices} />}
          {table.summary && <p className="od-tools-muted">{table.summary}</p>}
          {table.money && <div className="budget-amounts"><HideAmountsButton /><AmountsHiddenNote /></div>}
          {table.rows.length === 0 ? (
            <p className="od-tools-muted">{t('tools:reports.empty')}</p>
          ) : (
            <>
              {table.rows.length > PREVIEW_ROWS && (
                <p className="od-tools-muted">
                  {t('tools:reports.previewLimit', { shown: PREVIEW_ROWS, total: table.rows.length })}
                </p>
              )}
              <div className="od-tools-table-wrap">
                <table className="od-tools-table">
                  <thead>
                    <tr>
                      {table.columns.map((col, idx) => <th key={idx}>{col}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.slice(0, PREVIEW_ROWS).map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => <td key={cIdx} className={isFigure(table, cell) ? 'report-figure' : undefined}><ReportCell table={table} value={cell} column={cIdx} hideMoney={hideMoney} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!!table.notes?.length && (
            <div className="reports-notes">{table.notes.map((note, i) => <p key={i}>{note}</p>)}</div>
          )}
        </div>
      )}
    </section>
  );
};

export default ReportsToolPanel;
