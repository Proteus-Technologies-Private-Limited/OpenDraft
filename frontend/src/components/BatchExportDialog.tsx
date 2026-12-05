/**
 * A project's Export Scripts…: several scripts in one format, each laid out by
 * its own saved settings, saved together in one ZIP (utils/batchExport).
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { batchExport, batchExportName } from '../utils/batchExport';
import type { SavedExportFormat } from '../utils/savedScriptExport';
import { sanitizeExportFilename } from '../utils/exportFilename';

interface Props {
  projectName: string;
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  onClose: () => void;
}

const FORMATS: Array<{ id: SavedExportFormat; label: string }> = [
  { id: 'pdf', label: 'PDF' }, // i18n-ignore: format name
  { id: 'fdx', label: 'Final Draft (.fdx)' }, // i18n-ignore: format / brand name
  { id: 'odraft', label: 'OpenDraft (.odraft)' }, // i18n-ignore: format / brand name
];

const BatchExportDialog: React.FC<Props> = ({ projectName, scripts, readScript, onClose }) => {
  const { t } = useTranslation(['projects', 'common']);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(scripts.map((s) => s.id)));
  const [format, setFormat] = useState<SavedExportFormat>('pdf');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<Array<{ id: string; title: string; error: string }>>([]);

  const toggle = (id: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const run = async () => {
    const selected = scripts.filter((s) => chosen.has(s.id));
    if (selected.length === 0) return;
    setFailed([]);
    setProgress({ done: 0, total: selected.length });
    try {
      const result = await batchExport(selected, format, {
        readScript,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setFailed(result.failed);
      if (result.written === 0) return;
      const name = batchExportName(projectName, format, sanitizeExportFilename);
      const { saveFile } = await import('../utils/fileOps');
      const saved = await saveFile(result.zip, name, [{ name: 'ZIP', extensions: ['zip'] }]);
      for (const warning of result.warnings) showToast(warning, 'error');
      if (saved) showToast(t('batchExport.saved', { name }), 'success');
    } catch (err) {
      console.error('[batch export] failed', err);
      showToast(t('batchExport.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setProgress(null);
    }
  };

  const busy = progress !== null;
  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box batch-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-export-title"
      >
        <div className="dialog-header" id="batch-export-title">{t('batchExport.title')}</div>
        <div className="dialog-body batch-export-body">
          <p className="batch-import-intro">{t('batchExport.intro')}</p>
          <fieldset className="batch-export-formats">
            <legend>{t('batchExport.format')}</legend>
            {FORMATS.map((f) => (
              <label key={f.id}>
                <input type="radio" name="batch-export-format" checked={format === f.id} disabled={busy} onChange={() => setFormat(f.id)} />
                {f.label}
              </label>
            ))}
          </fieldset>
          <fieldset className="batch-export-scripts">
            <legend>{t('batchExport.scripts')}</legend>
            <div className="story-export-all">
              <button type="button" disabled={busy} onClick={() => setChosen(new Set(scripts.map((s) => s.id)))}>{t('batchExport.all')}</button>
              <button type="button" disabled={busy} onClick={() => setChosen(new Set())}>{t('batchExport.none')}</button>
            </div>
            <ul>
              {scripts.map((script) => (
                <li key={script.id}>
                  <label>
                    <input type="checkbox" checked={chosen.has(script.id)} disabled={busy} onChange={() => toggle(script.id)} />
                    {script.title}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {failed.length > 0 && (
            <div className="batch-export-failed" role="alert">
              <p>{t('batchExport.leftOut')}</p>
              <ul>{failed.map((f) => <li key={f.id}>{f.title}: {f.error}</li>)}</ul>
            </div>
          )}
        </div>
        <div className="dialog-actions batch-import-footer">
          <span className="batch-import-summary" aria-live="polite">
            {progress ? t('batchExport.progress', { done: progress.done, total: progress.total }) : t('batchExport.chosen', { count: chosen.size })}
          </span>
          <span className="batch-export-buttons">
            <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
            <button className="dialog-primary" onClick={() => { void run(); }} disabled={busy || chosen.size === 0}>{t('batchExport.export')}</button>
          </span>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default BatchExportDialog;
