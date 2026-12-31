/**
 * A project's Export Scripts…: several scripts, in one or more formats, each
 * laid out by its own saved settings, saved together in one ZIP
 * (utils/batchExport). A PDF can be a reading copy, or carry the recipient's
 * name across every page. The choices can be kept as a preset and run again
 * in one click, here or from File → Export Scripts with Preset
 * (utils/exportPresets).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { useSettingsStore } from '../stores/settingsStore';
import { batchExport, batchExportName, type BatchExportFailure } from '../utils/batchExport';
import { SAVED_EXPORT_FORMATS, SAVED_EXPORT_EXTENSIONS, SAVED_EXPORT_LABELS, type SavedExportFormat } from '../utils/savedExportFormats';
import { DEFAULT_EXPORT_CHOICE, choiceOf, describeChoice, effectiveChoice, type ExportChoice, type ExportPreset } from '../utils/exportPresets';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { uuid } from '../utils/uuid';

interface Props {
  projectName: string;
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  onClose: () => void;
  /** Export every script with this preset as soon as the dialog opens. */
  runPreset?: ExportPreset;
}

const formatLabel = (format: SavedExportFormat) =>
  format === 'pdf' ? SAVED_EXPORT_LABELS.pdf : `${SAVED_EXPORT_LABELS[format]} (.${SAVED_EXPORT_EXTENSIONS[format]})`;

const BatchExportDialog: React.FC<Props> = ({ projectName, scripts, readScript, onClose, runPreset }) => {
  const { t } = useTranslation(['projects', 'common']);
  const presets = useSettingsStore((s) => s.exportPresets);
  const setPresets = useSettingsStore((s) => s.setExportPresets);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(scripts.map((s) => s.id)));
  const [choice, setChoice] = useState<ExportChoice>(() => (runPreset ? choiceOf(runPreset) : DEFAULT_EXPORT_CHOICE));
  const [presetName, setPresetName] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<BatchExportFailure[]>([]);

  const toggle = (id: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleFormat = (format: SavedExportFormat) => setChoice((prev) => ({
    ...prev,
    formats: prev.formats.includes(format) ? prev.formats.filter((f) => f !== format) : [...prev.formats, format],
  }));

  const run = async (exportChoice: ExportChoice) => {
    const selected = scripts.filter((s) => chosen.has(s.id));
    if (selected.length === 0 || effectiveChoice(exportChoice).formats.length === 0) return;
    setFailed([]);
    setProgress({ done: 0, total: selected.length });
    try {
      const result = await batchExport(selected, exportChoice, {
        readScript,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setFailed(result.failed);
      if (result.written === 0) return;
      const name = batchExportName(projectName, exportChoice, sanitizeExportFilename);
      const { saveFile } = await import('../utils/fileOps');
      const saved = await saveFile(result.zip, name, [{ name: 'ZIP', extensions: ['zip'] }]);
      for (const warning of result.warnings) showToast(warning, 'error');
      if (saved) for (const notice of result.notices) showToast(notice, 'info');
      if (saved) showToast(t('batchExport.saved', { name }), 'success');
    } catch (err) {
      console.error('[batch export] failed', err);
      showToast(t('batchExport.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setProgress(null);
    }
  };

  const runWith = (preset: ExportPreset) => {
    setChoice(choiceOf(preset));
    void run(choiceOf(preset));
  };

  // From the File menu: one click exports everything with the preset.
  const autoRan = useRef(false);
  useEffect(() => {
    if (!runPreset || autoRan.current) return;
    autoRan.current = true;
    void run(choiceOf(runPreset));
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savePreset = () => {
    const name = (presetName ?? '').trim();
    if (!name) return;
    setPresets([...presets, { id: uuid(), name, ...effectiveChoice(choice) }]);
    setPresetName(null);
    showToast(t('batchExport.preset.saved', { name }), 'success');
  };

  const busy = progress !== null;
  const pdf = choice.formats.includes('pdf');
  const canExport = chosen.size > 0 && choice.formats.length > 0;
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
          {presets.length > 0 && (
            <fieldset className="batch-export-presets">
              <legend>{t('batchExport.preset.title')}</legend>
              <ul>
                {presets.map((preset) => (
                  <li key={preset.id}>
                    <button
                      type="button"
                      className="batch-export-preset-run"
                      disabled={busy || chosen.size === 0}
                      title={`${t('batchExport.preset.run', { name: preset.name })} — ${describeChoice(preset)}`}
                      aria-label={t('batchExport.preset.run', { name: preset.name })}
                      onClick={() => runWith(preset)}
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      className="batch-import-remove"
                      disabled={busy}
                      aria-label={t('batchExport.preset.remove', { name: preset.name })}
                      title={t('batchExport.preset.remove', { name: preset.name })}
                      onClick={() => setPresets(presets.filter((p) => p.id !== preset.id))}
                    >
                      <FaTimes />
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <fieldset className="batch-export-formats">
            <legend>{t('batchExport.formats')}</legend>
            {SAVED_EXPORT_FORMATS.map((format) => (
              <label key={format}>
                <input type="checkbox" checked={choice.formats.includes(format)} disabled={busy} onChange={() => toggleFormat(format)} />
                {formatLabel(format)}
              </label>
            ))}
          </fieldset>
          {pdf && (
            <fieldset className="batch-export-pdf">
              <legend>{t('batchExport.pdfOptions')}</legend>
              {choice.formats.length > 1 && <p className="batch-export-pdf-only">{t('batchExport.pdfOnly')}</p>}
              <label>
                <input
                  type="checkbox"
                  checked={choice.readingCopy}
                  disabled={busy}
                  onChange={(e) => setChoice((prev) => ({ ...prev, readingCopy: e.target.checked }))}
                />
                {t('batchExport.readingCopy')}
              </label>
              <label className="batch-export-watermark">
                {t('batchExport.watermark')}
                <input
                  className="props-input"
                  value={choice.watermark}
                  disabled={busy}
                  placeholder={t('batchExport.watermarkHint')}
                  onChange={(e) => setChoice((prev) => ({ ...prev, watermark: e.target.value }))}
                />
              </label>
            </fieldset>
          )}
          <div className="batch-export-save-preset">
            {presetName === null ? (
              <button type="button" disabled={busy || choice.formats.length === 0} onClick={() => setPresetName(describeChoice(choice))}>
                {t('batchExport.preset.save')}
              </button>
            ) : (
              <>
                <label htmlFor="batch-export-preset-name">{t('batchExport.preset.name')}</label>
                <input
                  id="batch-export-preset-name"
                  className="props-input"
                  autoFocus
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter that confirms a word in an input method is not the writer's Enter.
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) savePreset();
                    if (e.key === 'Escape') { e.stopPropagation(); setPresetName(null); }
                  }}
                />
                <button type="button" disabled={!presetName.trim()} onClick={savePreset}>{t('batchExport.preset.saveConfirm')}</button>
                <button type="button" onClick={() => setPresetName(null)}>{t('common:cancel')}</button>
              </>
            )}
          </div>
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
              <ul>
                {failed.map((f) => (
                  <li key={`${f.id}:${f.format ?? ''}`}>
                    {f.title}{f.format ? ` (${SAVED_EXPORT_LABELS[f.format]})` : ''}: {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="dialog-actions batch-import-footer">
          <span className="batch-import-summary" aria-live="polite">
            {progress ? t('batchExport.progress', { done: progress.done, total: progress.total }) : t('batchExport.chosen', { count: chosen.size })}
          </span>
          <span className="batch-export-buttons">
            <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
            <button className="dialog-primary" onClick={() => { void run(choice); }} disabled={busy || !canExport}>{t('batchExport.export')}</button>
          </span>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default BatchExportDialog;
