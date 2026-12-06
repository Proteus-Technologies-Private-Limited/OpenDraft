/**
 * A project's Import: several files, or a folder of them, each becoming a
 * script in the project.
 *
 * Every file is listed with the format it is read as and how it went. Most go
 * in by themselves, one after another. A PDF or RTF waits until the writer
 * reviews it (the import preview, over this dialog) or takes it as read, and
 * the other files carry on meanwhile. A failed file says why and can be tried
 * again on its own. See utils/batchImport.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { pickImportFiles, supportsFolderPick, type PickedImportFile } from '../utils/fileOps';
import { projectImportExtensions } from '../utils/importScreenplay';
import { isImportCancelled } from '../utils/pdfImportReview';
import { filesFromLinks, linksIn } from '../utils/sharedLinks';
import {
  addToQueue, batchCounts, batchFailure, batchItems, importBatchItem, needsReview, type BatchItem, type CreateScript,
} from '../utils/batchImport';

interface Props {
  projectId: string;
  /** The files the writer picked to open the dialog. */
  initial: PickedImportFile[];
  createScript: CreateScript;
  /** A script was added, so the project's list should be read again. */
  onImported: () => void;
  onOpenScript: (scriptId: string) => void;
  onClose: () => void;
  /** Open with the box for shared links showing (File → Import from Link…). */
  startWithLinks?: boolean;
}

const BatchImportDialog: React.FC<Props> = ({ projectId, initial, createScript, onImported, onOpenScript, onClose, startWithLinks = false }) => {
  const { t } = useTranslation(['projects', 'common']);
  const extensions = projectImportExtensions();
  const nextId = useRef(0);
  const newId = () => `batch-${++nextId.current}`;
  const [items, setItems] = useState<BatchItem[]>(() => batchItems(initial, extensions, [], newId));
  const [reviewing, setReviewing] = useState<string | null>(null);
  const running = useRef(false);

  const update = useCallback((id: string, patch: Partial<BatchItem>) =>
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item))), []);

  const run = useCallback(async (item: BatchItem, review: boolean) => {
    update(item.id, { status: 'importing', error: undefined });
    try {
      const { scriptId, notes } = await importBatchItem(item, projectId, createScript, review);
      update(item.id, { status: 'imported', scriptId, notes });
      onImported();
    } catch (err) {
      if (isImportCancelled(err)) {
        update(item.id, { status: 'review' });
        return;
      }
      console.error('[batch import] could not import', item.name, err);
      const { message, stopsQueue } = batchFailure(err);
      setItems((prev) => prev.map((i) => (
        i.id === item.id || (stopsQueue && i.status === 'waiting') ? { ...i, status: 'failed', error: message } : i
      )));
    }
  }, [projectId, createScript, onImported, update]);

  // One file at a time, in order, while any is waiting.
  useEffect(() => {
    if (running.current) return;
    const item = items.find((i) => i.status === 'waiting');
    if (!item) return;
    running.current = true;
    void run(item, false).finally(() => {
      running.current = false;
      setItems((prev) => [...prev]);
    });
  }, [items, run]);

  const review = async (item: BatchItem, withPreview: boolean) => {
    if (withPreview) setReviewing(item.id);
    try {
      await run(item, withPreview);
    } finally {
      if (withPreview) setReviewing(null);
    }
  };

  const add = async (folder: boolean) => {
    try {
      const picked = await pickImportFiles(extensions, folder);
      if (picked.length) setItems((prev) => addToQueue(prev, batchItems(picked, extensions, prev, newId, folder)));
    } catch (err) {
      console.error('[batch import] could not read the chosen files', err);
      showToast(t('view.readFileFailed'), 'error');
    }
  };

  const [linksOpen, setLinksOpen] = useState(startWithLinks);
  const [linkText, setLinkText] = useState('');
  const [fetching, setFetching] = useState(false);
  const addLinks = async () => {
    setFetching(true);
    try {
      const picked = await filesFromLinks(linkText, extensions);
      setItems((prev) => addToQueue(prev, batchItems(picked, extensions, prev, newId)));
      setLinkText('');
      setLinksOpen(false);
    } catch (err) {
      console.error('[link import] could not add the links', err);
      showToast(t('batchImport.link.failed'), 'error');
    } finally {
      setFetching(false);
    }
  };

  const counts = batchCounts(items);
  const busy = counts.pending > 0 || reviewing !== null || fetching;

  const statusText = (item: BatchItem): string => {
    switch (item.status) {
      case 'waiting': return t('batchImport.status.waiting');
      case 'importing': return t('batchImport.status.importing');
      case 'imported': return item.notes.length ? t('batchImport.status.importedWithNotes') : t('batchImport.status.imported');
      case 'review': return t('batchImport.status.review');
      case 'failed': return t('batchImport.status.failed', { message: item.error ?? '' });
      default: return t('batchImport.status.skipped');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box batch-import-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-import-title"
      >
        <div className="dialog-header" id="batch-import-title">{t('batchImport.title')}</div>
        <div className="dialog-body batch-import-body">
          <p className="batch-import-intro">{supportsFolderPick() ? t('batchImport.intro') : t('batchImport.introFiles')}</p>
          <div className="batch-import-add">
            <button type="button" onClick={() => { void add(false); }}>{t('batchImport.addFiles')}</button>
            {supportsFolderPick() && (
              <button type="button" onClick={() => { void add(true); }}>{t('batchImport.addFolder')}</button>
            )}
            {!linksOpen && <button type="button" onClick={() => setLinksOpen(true)}>{t('batchImport.link.add')}</button>}
          </div>
          {linksOpen && (
            <div className="batch-import-links">
              <label htmlFor="batch-import-links">{t('batchImport.link.label')}</label>
              <textarea
                id="batch-import-links"
                className="props-textarea"
                rows={4}
                autoFocus
                value={linkText}
                disabled={fetching}
                onChange={(e) => setLinkText(e.target.value)}
              />
              <p className="batch-import-note">{t('batchImport.link.note')}</p>
              <button type="button" disabled={fetching || linksIn(linkText).length === 0} onClick={() => { void addLinks(); }}>
                {fetching ? t('batchImport.link.fetching') : t('batchImport.link.fetch')}
              </button>
            </div>
          )}
          {items.some((i) => needsReview(i.ext)) && <p className="batch-import-note">{t('batchImport.reviewNote')}</p>}
          {items.some((i) => i.status === 'review' && !needsReview(i.ext)) && <p className="batch-import-note">{t('batchImport.textNote')}</p>}
          {items.some((i) => i.ext === 'docx' && i.status !== 'skipped') && <p className="batch-import-note">{t('batchImport.wordNote')}</p>}
          {items.length === 0 ? (
            <p className="batch-import-empty">{t('batchImport.empty')}</p>
          ) : (
            <ul className="batch-import-list" aria-live="polite">
              {items.map((item) => (
                <li key={item.id} className={`batch-import-row batch-import-${item.status}`}>
                  <div className="batch-import-file">
                    <span className="batch-import-name">{item.name}</span>
                    {item.format && <span className="batch-import-format">{item.format}</span>}
                  </div>
                  <div className="batch-import-state">
                    {statusText(item)}
                    {item.status === 'imported' && item.notes.length > 0 && (
                      <details className="batch-import-notes">
                        <summary>{t('batchImport.showNotes')}</summary>
                        <ul>{item.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
                      </details>
                    )}
                  </div>
                  <div className="batch-import-actions">
                    {item.status === 'review' && (
                      <>
                        {needsReview(item.ext) && (
                          <button type="button" disabled={reviewing !== null} onClick={() => { void review(item, true); }}>
                            {t('batchImport.review')}
                          </button>
                        )}
                        <button type="button" disabled={reviewing !== null} onClick={() => { void review(item, false); }}>
                          {t('batchImport.importAsRead')}
                        </button>
                      </>
                    )}
                    {item.status === 'failed' && item.bytes && (
                      <button type="button" onClick={() => update(item.id, { status: needsReview(item.ext) ? 'review' : 'waiting' })}>
                        {t('batchImport.retry')}
                      </button>
                    )}
                    {item.status === 'imported' && item.scriptId && (
                      // Opening a script leaves this screen, which would stop the files still to go in.
                      <button type="button" disabled={busy} onClick={() => onOpenScript(item.scriptId!)}>{t('batchImport.open')}</button>
                    )}
                    {(item.status === 'waiting' || item.status === 'review' || item.status === 'failed' || item.status === 'skipped') && (
                      <button
                        type="button"
                        className="batch-import-remove"
                        aria-label={t('batchImport.remove', { name: item.name })}
                        title={t('batchImport.remove', { name: item.name })}
                        onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                      >
                        <FaTimes />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="dialog-actions batch-import-footer">
          <span className="batch-import-summary">
            {t('batchImport.summary', { imported: counts.imported, review: counts.review, failed: counts.failed })}
          </span>
          <button className="dialog-primary" onClick={onClose} disabled={busy}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default BatchImportDialog;
