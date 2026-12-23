/**
 * File › Export › Table Read Audio — the script recorded in its Table Read
 * voices, line by line, saved as one MP3 or as a talking book: an EPUB whose
 * text highlights in step with the recording (utils/talkingBookEpub).
 */
import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { useTableReadStore } from '../stores/tableReadStore';
import { AI_PROVIDERS, isAiProviderConfigured, providerIsRemote, useVoiceSettingsStore } from '../stores/voiceSettingsStore';
import { activeEngineKind } from '../services/tts/engines';
import { onKokoroProgress } from '../services/tts/kokoroClient';
import { readVoicing } from '../services/tts/player';
import { CannotRecordError, recordRead } from '../services/tts/readAudio';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { textDirection } from '../utils/bookModel';
import { singleLine } from '../utils/nodeText';

type Format = 'mp3' | 'epub';

/** A recorded file waiting to be saved. */
interface Finished {
  bytes: Uint8Array;
  name: string;
  filters: { name: string; extensions: string[] }[];
}
const FORMATS: Format[] = ['mp3', 'epub'];

type Phase =
  | { step: 'idle' }
  | { step: 'recording'; done: number; total: number }
  | { step: 'encoding' };

/** Scene heading text by scene number, counted as Table Read counts scenes. */
function sceneTitles(editor: Editor): string[] {
  const titles: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'sceneHeading') titles.push(singleLine(node.textContent));
    return !node.isTextblock;
  });
  return titles;
}

const TableReadExportDialog: React.FC<{ editor: Editor; onClose: () => void }> = ({ editor, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const [format, setFormat] = useState<Format>('epub');
  const [phase, setPhase] = useState<Phase>({ step: 'idle' });
  const [error, setError] = useState('');
  const [finished, setFinished] = useState<Finished | null>(null);
  const abort = useRef<AbortController | null>(null);
  const settings = useVoiceSettingsStore();
  const [download, setDownload] = useState<number | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => onKokoroProgress((p) => setDownload(p.fraction)), []);

  const usesAi = activeEngineKind(settings) === 'ai';
  const ready = usesAi && isAiProviderConfigured(settings);
  const remoteProvider = ready && providerIsRemote(settings.aiProvider)
    ? (settings.aiProvider === 'openai-compatible'
        ? t('tableRead.yourSpeechServer')
        : AI_PROVIDERS.find((p) => p.id === settings.aiProvider)?.label ?? t('tableRead.theProvider'))
    : null;
  const busy = phase.step !== 'idle';

  const openTableRead = () => {
    useTableReadStore.getState().openTableRead();
    onClose();
  };

  /** Offer the finished file; a cancelled or failed save keeps it, so a paid read is never lost. */
  const save = async (file: Finished) => {
    setError('');
    try {
      const { saveFile } = await import('../utils/fileOps');
      if (await saveFile(file.bytes, file.name, file.filters)) {
        onClose();
        return;
      }
    } catch (err) {
      console.error('[TableReadExport] save failed:', err);
      setError(err instanceof Error ? err.message : String(err));
    }
    setFinished(file);
  };

  const run = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setError('');
    setFinished(null);
    setPhase({ step: 'recording', done: 0, total: 0 });
    try {
      const voicing = await readVoicing(editor);
      if (!voicing.lines.length) {
        setError(t('tableRead.export.nothingToRead'));
        setPhase({ step: 'idle' });
        return;
      }
      const parts = await recordRead(voicing, {
        split: format === 'epub' ? 'scenes' : 'read',
        signal: controller.signal,
        onProgress: (done, total) => setPhase({ step: 'recording', done, total }),
      });
      setPhase({ step: 'encoding' });
      const title = useEditorStore.getState().documentTitle.trim() || t('common:untitled');
      const { sanitizeExportFilename } = await import('../utils/exportFilename');
      const filename = sanitizeExportFilename(title);
      let file: Finished;
      if (format === 'mp3') {
        file = { bytes: parts[0].audio, name: `${filename}.mp3`, filters: [{ name: 'MP3', extensions: ['mp3'] }] }; // i18n-ignore: format name
      } else {
        const { buildTalkingBook } = await import('../utils/talkingBookEpub');
        const titles = sceneTitles(editor);
        // The book's language and direction come from what it says, as Publish as a Book works them out.
        const sample = voicing.lines.map((l) => l.text).join('\n').slice(0, 20000);
        const bytes = await buildTalkingBook(parts.map((part) => ({
          title: part.sceneIndex < 0 ? title : titles[part.sceneIndex]?.trim() || t('tableRead.export.sceneN', { n: part.sceneIndex + 1 }),
          audio: part.audio,
          duration: part.duration,
          lines: part.lines.map(({ line, begin, end }) => ({ kind: line.kind, text: line.text, cue: line.cue, begin, end })),
        })), {
          title,
          language: scriptLanguage(sample) ?? i18n.language,
          direction: textDirection(sample),
          contentsLabel: t('tableRead.export.contents'),
          summary: t('tableRead.export.summary'),
        });
        file = { bytes, name: `${filename}.epub`, filters: [{ name: 'EPUB', extensions: ['epub'] }] }; // i18n-ignore: format name
      }
      // Cancel pressed while the file was being put together: no save prompt.
      setPhase({ step: 'idle' });
      if (controller.signal.aborted) return;
      await save(file);
    } catch (err) {
      setPhase({ step: 'idle' });
      if (controller.signal.aborted) return;
      console.error('[TableReadExport] export failed:', err);
      const message = err instanceof CannotRecordError
        ? t('tableRead.export.needsAiVoice')
        : err instanceof Error ? err.message : String(err);
      setError(message);
      showToast(t('tableRead.export.failed'), 'error');
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  };

  const cancel = () => {
    if (busy) abort.current?.abort();
    else onClose();
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={busy ? undefined : onClose}>
      <div
        className="tp-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="table-read-export-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 540, width: '100%' }}
      >
        <div className="dialog-header" id="table-read-export-title">{t('tableRead.export.title')}</div>
        <div className="tp-editor-body" style={{ display: 'block', padding: 20 }}>
          <p style={{ marginTop: 0, marginBottom: 14 }}>{t('tableRead.export.help')}</p>
          <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px' }} disabled={busy}>
            <legend style={{ fontWeight: 600, marginBottom: 8 }}>{t('tableRead.export.format')}</legend>
            {FORMATS.map((id) => (
              <label key={id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', marginBottom: 10 }}>
                <input type="radio" name="table-read-export-format" checked={format === id} onChange={() => { setFormat(id); setFinished(null); }} />
                <span>
                  <strong>{t(`tableRead.export.${id}.label`)}</strong>
                  <span style={{ display: 'block', fontSize: 12, opacity: 0.75 }}>{t(`tableRead.export.${id}.detail`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {!ready && (
            <div className="table-read-notice table-read-notice-warn" role="note">
              <div>
                <p style={{ margin: '0 0 8px' }}>{t('tableRead.export.needsAiVoice')}</p>
                <button type="button" onClick={openTableRead}>{t('tableRead.export.openTableRead')}</button>
              </div>
            </div>
          )}
          {remoteProvider && (
            <div className="table-read-notice table-read-notice-warn" role="note">
              {t('tableRead.remoteWarning', { provider: remoteProvider })} {t('tableRead.export.usage')}
            </div>
          )}
          <div role="status" aria-live="polite" style={{ marginTop: 12, minHeight: 20 }}>
            {phase.step === 'recording' && phase.total > 0 && (
              <>
                <progress value={phase.done} max={phase.total} style={{ width: '100%' }} />
                <div style={{ fontSize: 12 }}>{t('tableRead.export.recording', { done: phase.done + (phase.done < phase.total ? 1 : 0), total: phase.total })}</div>
              </>
            )}
            {busy && download !== null && (
              <>
                <progress max={1} value={download} style={{ width: '100%' }} />
                <div style={{ fontSize: 12 }}>{t('tableRead.kokoroDownloading', { percent: Math.round(download * 100) })}</div>
              </>
            )}
            {phase.step === 'recording' && phase.total === 0 && download === null && <div style={{ fontSize: 12 }}>{t('tableRead.export.preparing')}</div>}
            {phase.step === 'encoding' && <div style={{ fontSize: 12 }}>{t('tableRead.export.encoding')}</div>}
          </div>
          {finished && !busy && (
            <div className="table-read-notice" role="status">{t('tableRead.export.notSaved', { save: t('common:save') })}</div>
          )}
          {error && <p role="alert" style={{ color: 'var(--danger, #c0392b)', marginBottom: 0 }}>{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={cancel}>{t('common:cancel')}</button>
          {finished && !busy
            ? <button className="dialog-primary" onClick={() => { void save(finished); }}>{t('common:save')}</button>
            : <button className="dialog-primary" onClick={() => { void run(); }} disabled={busy || !ready}>{t('common:export')}</button>}
        </div>
      </div>
    </ModalOverlay>
  );
};

export default TableReadExportDialog;
