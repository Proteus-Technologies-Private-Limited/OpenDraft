/**
 * File › Export › Add-ons, for an export that takes a while: progress and
 * Cancel while it runs, and the finished file kept if the save prompt is
 * cancelled, so the writer never has to redo the work (or pay for it twice).
 *
 * An exporter that records Table Read also gets the voice notices: that the
 * voices on this device can't be recorded, that every line goes to a cloud
 * provider, and how the Kokoro voice download is going.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useTableReadStore } from '../stores/tableReadStore';
import { AI_PROVIDERS, isAiProviderConfigured, providerIsRemote, useVoiceSettingsStore } from '../stores/voiceSettingsStore';
import { activeEngineKind } from '../services/tts/engines';
import { onKokoroProgress } from '../services/tts/kokoroClient';
import { LineNotReadError } from '../services/tts/types';
import type { JSONContent } from '@tiptap/core';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { NothingToRecordError, recordTableRead } from '../plugins/host';
import { resolvePluginText, type PluginDocumentContext, type PluginExporter, type PluginExportPlan } from '../plugins/registry';

/** A finished file waiting to be saved. */
interface Finished {
  bytes: Uint8Array | string;
  name: string;
  filters: { name: string; extensions: string[] }[];
}

type Progress = { fraction: number | null; label: string };

interface Props {
  exporter: PluginExporter;
  editor: Editor;
  title: string;
  /** The script as exporters get it (File → Export's own snapshot). */
  snapshot: () => JSONContent;
  onClose: () => void;
}

const PluginExportDialog: React.FC<Props> = ({ exporter, editor, title, snapshot, onClose }) => {
  const { t } = useTranslation(['tools', 'common', 'menu']);
  const label = resolvePluginText(exporter.labelKey, exporter.label);
  const description = exporter.description ? resolvePluginText(exporter.descriptionKey, exporter.description) : '';
  const [plan, setPlan] = useState<PluginExportPlan | null>(exporter.prepare ? null : {});
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState('');
  const [finished, setFinished] = useState<Finished | null>(null);
  const abort = useRef<AbortController | null>(null);
  const settings = useVoiceSettingsStore();
  const [download, setDownload] = useState<number | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => (exporter.usesTableRead ? onKokoroProgress((p) => setDownload(p.fraction)) : undefined), [exporter.usesTableRead]);

  const context = (extra: Partial<PluginDocumentContext> = {}): PluginDocumentContext => ({ editor, doc: snapshot(), title, ...extra });

  useEffect(() => {
    if (!exporter.prepare) return;
    let live = true;
    exporter.prepare(context())
      .then((p) => { if (live) setPlan(p); })
      .catch((err) => { if (live) setPlan({ unavailable: err instanceof Error ? err.message : String(err) }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the dialog opens
  }, [exporter]);

  const usesAi = activeEngineKind(settings) === 'ai';
  const voicesReady = !exporter.usesTableRead || (usesAi && isAiProviderConfigured(settings));
  const remoteProvider = exporter.usesTableRead && voicesReady && providerIsRemote(settings.aiProvider)
    ? (settings.aiProvider === 'openai-compatible'
        ? t('tableRead.yourSpeechServer')
        : AI_PROVIDERS.find((p) => p.id === settings.aiProvider)?.label ?? t('tableRead.theProvider'))
    : null;
  const busy = progress !== null;
  const canRun = !!plan && !plan.unavailable && voicesReady;

  const openTableRead = () => {
    useTableReadStore.getState().openTableRead();
    onClose();
  };

  /** Offer the finished file; a cancelled or failed save keeps it. */
  const save = async (file: Finished) => {
    setError('');
    try {
      const { saveFile } = await import('../utils/fileOps');
      if (await saveFile(file.bytes, file.name, file.filters)) {
        onClose();
        return;
      }
    } catch (err) {
      console.error(`[plugins] saving export "${exporter.id}" failed:`, err);
      setError(err instanceof Error ? err.message : String(err));
    }
    setFinished(file);
  };

  const run = async () => {
    if (!plan) return;
    const controller = new AbortController();
    const { signal } = controller;
    abort.current = controller;
    setError('');
    setFinished(null);
    setProgress({ fraction: null, label: exporter.usesTableRead ? t('tableRead.export.preparing') : '' });
    const report = (fraction: number | null, text = '') => { if (!signal.aborted) setProgress({ fraction, label: text }); };
    let skipped = 0;
    try {
      const bytes = await exporter.export(context({
        signal,
        progress: report,
        recordTableRead: exporter.usesTableRead
          ? (opts) => recordTableRead({
              ...opts,
              editor,
              signal,
              onProgress: (done, total) => report(total ? done / total : null, t('tableRead.export.recording', { done: Math.min(done + 1, total), total })),
              onSkip: () => { skipped++; },
            })
          : undefined,
      }));
      // Cancel pressed while the file was being put together: no save prompt.
      setProgress(null);
      if (signal.aborted) return;
      const extension = plan.extension ?? exporter.extension;
      await save({
        bytes,
        name: `${sanitizeExportFilename(title)}.${extension}`,
        filters: [{ name: plan.filterName ?? exporter.filterName ?? label, extensions: [extension] }],
      });
      if (skipped) showToast(t('tableRead.export.skipped', { count: skipped }), 'info');
    } catch (err) {
      setProgress(null);
      if (signal.aborted) return;
      console.error(`[plugins] export "${exporter.id}" failed:`, err);
      const message = err instanceof NothingToRecordError
        ? t('tableRead.export.nothingToRead')
        : err instanceof Error && err.name === 'CannotRecordError'
          ? t('tableRead.export.needsAiVoice')
          : err instanceof LineNotReadError
            ? t('tableRead.export.refused', { provider: err.provider })
            : err instanceof Error ? err.message : String(err);
      setError(message);
      showToast(t('menu:toasts.exportFailed', { message }), 'error');
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  };

  const cancel = () => {
    if (busy) abort.current?.abort();
    else onClose();
  };

  // A stray click beside the dialog mustn't throw away a running export or a file not saved yet.
  return (
    <ModalOverlay className="dialog-overlay" onClick={busy || finished ? undefined : onClose}>
      <div
        className="tp-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plugin-export-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 540, width: '100%' }}
      >
        <div className="dialog-header" id="plugin-export-title">{label}</div>
        <div className="tp-editor-body" style={{ display: 'block', padding: 20 }}>
          {description && <p style={{ marginTop: 0, marginBottom: 14 }}>{description}</p>}
          {plan?.unavailable && <div className="table-read-notice table-read-notice-warn" role="note">{plan.unavailable}</div>}
          {plan?.note && !plan.unavailable && <div className="table-read-notice" role="note">{plan.note}</div>}
          {!voicesReady && !plan?.unavailable && (
            <div className="table-read-notice table-read-notice-warn" role="note">
              <div>
                <p style={{ margin: '0 0 8px' }}>{t('tableRead.export.needsAiVoice')}</p>
                <button type="button" onClick={openTableRead}>{t('tableRead.export.openTableRead')}</button>
              </div>
            </div>
          )}
          {remoteProvider && !plan?.unavailable && (
            <div className="table-read-notice table-read-notice-warn" role="note">
              {t('tableRead.remoteWarning', { provider: remoteProvider })} {t('tableRead.export.usage')}
            </div>
          )}
          <div role="status" aria-live="polite" style={{ marginTop: 12, minHeight: 20 }}>
            {/* No value: the bar moves on its own, so a step with no measure doesn't look stuck. */}
            {progress && (progress.fraction !== null
              ? <progress value={progress.fraction} max={1} style={{ width: '100%' }} />
              : <progress style={{ width: '100%' }} />)}
            {progress?.label && <div style={{ fontSize: 12 }}>{progress.label}</div>}
            {busy && download !== null && (
              <>
                <progress max={1} value={download} style={{ width: '100%' }} />
                <div style={{ fontSize: 12 }}>{t('tableRead.kokoroDownloading', { percent: Math.round(download * 100) })}</div>
              </>
            )}
          </div>
          {finished && !busy && (
            <div className="table-read-notice" role="status">{t('pluginExport.notSaved', { save: t('common:save') })}</div>
          )}
          {error && <p role="alert" style={{ color: 'var(--danger, #c0392b)', marginBottom: 0 }}>{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={cancel}>{t('common:cancel')}</button>
          {finished && !busy
            ? <button className="dialog-primary" onClick={() => { void save(finished); }}>{t('common:save')}</button>
            : <button className="dialog-primary" onClick={() => { void run(); }} disabled={busy || !canRun}>{t('common:export')}</button>}
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PluginExportDialog;
