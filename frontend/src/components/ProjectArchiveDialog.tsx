/**
 * Export Project and Import Project: one ZIP that moves a whole project to
 * another machine or account (utils/zipExport, utils/zipImport). Both show
 * what the archive holds before anything is written, and name whatever
 * OpenDraft could not read or bring across.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { ApiError } from '../services/api';
import { saveProjectZip, scanProject, type LeftOut, type ProjectScan, type ZipExportClient } from '../utils/zipExport';
import { importProjectArchive, type OpenedArchive, type ZipImportClient, type ZipImportResult } from '../utils/zipImport';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const LeftOutList: React.FC<{ heading: string; items: LeftOut[] }> = ({ heading, items }) => {
  const { t } = useTranslation('projects');
  if (items.length === 0) return null;
  return (
    <div className="batch-export-failed" role="alert">
      <p>{heading}</p>
      <ul>
        {items.map((item, i) => (
          <li key={i}>
            {item.kind === 'script' ? t('archive.kind.script', { name: item.name })
              : item.kind === 'asset' ? t('archive.kind.asset', { name: item.name })
                : item.kind === 'history' ? t('archive.kind.history', { name: item.name })
                  : t('archive.kind.locations')}
          </li>
        ))}
      </ul>
    </div>
  );
};

/** What the archive holds: the same lines on the way out and on the way in. */
const Contents: React.FC<{ scripts: string[]; files: number; locations: number; history?: number }> = ({ scripts, files, locations, history }) => {
  const { t } = useTranslation('projects');
  return (
    <fieldset className="batch-export-scripts">
      <legend>{t('archive.holds')}</legend>
      <details>
        <summary>{t('archive.scripts', { count: scripts.length })}</summary>
        <ul>{scripts.map((title, i) => <li key={i}>{title}</li>)}</ul>
      </details>
      <span>{t('archive.files', { count: files })}</span>
      <span>{t('archive.locations', { count: locations })}</span>
      {history !== undefined && history > 0 && <span>{t('archive.history', { count: history })}</span>}
    </fieldset>
  );
};

const Frame: React.FC<{ id: string; title: string; busy: boolean; onClose: () => void; footer: React.ReactNode; children: React.ReactNode }> = ({
  id, title, busy, onClose, footer, children,
}) => (
  <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
    <div className="dialog-box batch-export-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="dialog-header" id={id}>{title}</div>
      <div className="dialog-body batch-export-body">{children}</div>
      <div className="dialog-actions batch-import-footer">{footer}</div>
    </div>
  </ModalOverlay>
);

export const ArchiveExportDialog: React.FC<{ projectId: string; client: ZipExportClient; onClose: () => void }> = ({ projectId, client, onClose }) => {
  const { t } = useTranslation(['projects', 'common']);
  const [scan, setScan] = useState<ProjectScan | null>(null);
  const [history, setHistory] = useState(true);
  const [busy, setBusy] = useState(false);
  const [historyRead, setHistoryRead] = useState<{ done: number; total: number } | null>(null);
  // Read once on opening, whatever the parent passes as onClose meanwhile.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let live = true;
    scanProject(projectId, client)
      .then((result) => { if (live) setScan(result); })
      .catch((err) => {
        console.error('[archive] could not read the project', err);
        if (!live) return;
        showToast(t('view.exportFailed', { error: errorText(err) }), 'error');
        close.current();
      });
    return () => { live = false; };
  }, [projectId, client, t]);

  const save = async () => {
    if (!scan) return;
    setBusy(true);
    try {
      const { saved, leftOut } = await saveProjectZip(scan, {
        history: history && scan.versions.length > 0,
        onHistory: (done, total) => setHistoryRead({ done, total }),
      }, client);
      if (!saved) return;
      showToast(leftOut.length > 0 ? t('archive.savedWithGaps', { count: leftOut.length }) : t('archive.saved'), leftOut.length > 0 ? 'info' : 'success');
      onClose();
    } catch (err) {
      console.error('[archive] export failed', err);
      showToast(t('view.exportFailed', { error: errorText(err) }), 'error');
    } finally {
      setBusy(false);
      setHistoryRead(null);
    }
  };

  return (
    <Frame
      id="archive-export-title"
      title={t('archive.exportTitle')}
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <span className="batch-import-summary" aria-live="polite">{!scan ? t('archive.reading') : !busy ? '' : historyRead ? t('archive.savingHistory', historyRead) : t('archive.saving')}</span>
          <span className="batch-export-buttons">
            <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
            <button className="dialog-primary" onClick={() => { void save(); }} disabled={!scan || busy}>{t('archive.save')}</button>
          </span>
        </>
      )}
    >
      <p className="batch-import-intro">{t('archive.exportIntro')}</p>
      {scan && (
        <>
          <Contents scripts={scan.scripts.map((s) => s.meta.title)} files={scan.assets.length} locations={scan.locations.length} />
          {scan.assetsOmitted && <p className="batch-import-intro">{t('archive.filesOmitted')}</p>}
          <fieldset className="batch-export-pdf">
            <legend>{t('archive.historyTitle')}</legend>
            {scan.versions.length > 0 ? (
              <>
                <label>
                  <input type="checkbox" checked={history} disabled={busy} onChange={(e) => setHistory(e.target.checked)} />
                  {t('archive.historyOption', { count: scan.versions.length })}
                </label>
                <p className="batch-export-pdf-only">{t('archive.historyHint')}</p>
              </>
            ) : <p className="batch-export-pdf-only">{t(scan.historyUnread ? 'archive.historyUnread' : 'archive.noHistory')}</p>}
          </fieldset>
          <LeftOutList heading={t('archive.leftOutExport')} items={scan.leftOut} />
        </>
      )}
    </Frame>
  );
};

export const ArchiveImportDialog: React.FC<{
  archive: OpenedArchive;
  client: ZipImportClient;
  onClose: () => void;
  /** The project exists: refresh the list. */
  onImported: (projectId: string) => Promise<void> | void;
  onOpen: (projectId: string) => void;
}> = ({ archive, client, onClose, onImported, onOpen }) => {
  const { t } = useTranslation(['projects', 'common']);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ZipImportResult | null>(null);

  const run = async () => {
    setBusy(true);
    try {
      const imported = await importProjectArchive(archive, client);
      // The project exists from here on: whatever refreshing the list does,
      // the dialog shows the result, so Import is never offered a second time.
      setResult(imported);
      try {
        await onImported(imported.projectId);
      } catch (err) {
        console.warn('[archive] imported, but the project list did not refresh', err);
      }
    } catch (err) {
      console.error('[archive] import failed', err);
      // Sign-in, quota and verify-email refusals already opened their own
      // dialog; a toast on top would only repeat it as raw text.
      if (!(err instanceof ApiError && err.handled)) showToast(t('list.import.failed', { error: errorText(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  // Everything that did not come across, by name.
  const problems = result ? [
    ...result.failed.map((name) => t('archive.kind.script', { name })),
    ...result.assetsFailed.map((name) => t('archive.kind.asset', { name })),
    ...(result.locationsFailed ? [t('archive.kind.locations')] : []),
    ...(result.historyFailed > 0 ? [t('archive.historyFailed', { count: result.historyFailed })] : []),
    ...(!result.propertiesRestored ? [t('archive.kind.properties')] : []),
  ] : [];
  return (
    <Frame
      id="archive-import-title"
      title={t('archive.importTitle')}
      busy={busy}
      onClose={onClose}
      footer={(
        <>
          <span className="batch-import-summary" aria-live="polite">{busy ? t('archive.importing') : result ? t('archive.imported') : ''}</span>
          <span className="batch-export-buttons">
            <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
            {result
              ? <button className="dialog-primary" onClick={() => onOpen(result.projectId)}>{t('archive.open')}</button>
              : <button className="dialog-primary" onClick={() => { void run(); }} disabled={busy}>{t('archive.import')}</button>}
          </span>
        </>
      )}
    >
      <p className="batch-import-intro"><strong>{archive.name}</strong> — {t('archive.importIntro')}</p>
      {result ? (
        <>
          <Contents
            scripts={result.importedTitles}
            files={result.assetsRestored}
            locations={result.locationsRestored}
            history={result.historyRestored}
          />
          {problems.length > 0 && (
            <div className="batch-export-failed" role="alert">
              <p>{t('archive.notRestored')}</p>
              <ul>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
            </div>
          )}
        </>
      ) : (
        <>
          <Contents scripts={archive.scripts} files={archive.assets} locations={archive.locations} history={archive.history} />
          {archive.history > 0 && !client.importVersion && <p className="batch-import-intro">{t('archive.historyNotHere')}</p>}
          {archive.assetsOmitted && <p className="batch-import-intro">{t('archive.filesOmittedImport')}</p>}
        </>
      )}
      <LeftOutList heading={t('archive.leftOutImport')} items={archive.leftOut} />
    </Frame>
  );
};
