import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import {
  readOfflineCloudMerge, resolveOfflineCloudConflict, type OfflineCloudStatus,
} from '../services/offlineCloud';
import { confirmAction } from '../utils/confirmAction';
import { MergeConflictDialog, type MergeOutcome } from './MergeConflictDialog';
import { showToast } from './Toast';

interface Props {
  projectId: string;
  scriptId: string;
  state: OfflineCloudStatus['state'] | undefined;
  editor: Editor;
  /** Save what is on screen to the device copy. False when it could not be. */
  saveEdits: () => Promise<boolean>;
  onReload: () => void;
  /** The treatment is gone from the cloud and the writer let the device copy go. */
  onRemoved: () => void;
}

/**
 * Settles a treatment changed both here and on another device, or one the cloud
 * refused. Edits stop uploading until it is settled, so the editor has to offer
 * the same choices as the screenplay editor.
 */
export function TreatmentCloudConflict({ projectId, scriptId, state, editor, saveEdits, onReload, onRemoved }: Props) {
  const { t } = useTranslation(['toolbar', 'projects']);
  const [busy, setBusy] = useState(false);
  const [merge, setMerge] = useState<Awaited<ReturnType<typeof readOfflineCloudMerge>> | null>(null);

  /** Run with typing held, after what is on screen is in the device copy.
   *  Typing stays held when `work` says the editor is about to load again. */
  const withEditsHeld = async (work: () => Promise<boolean>): Promise<void> => {
    let reloading = false;
    setBusy(true);
    editor.setEditable(false, false);
    try {
      if (!(await saveEdits())) return;
      reloading = await work();
    } finally {
      if (!reloading && !editor.isDestroyed) editor.setEditable(true, false);
      setBusy(false);
    }
  };

  /** Returns whether the editor's text is being replaced. */
  const settle = async ({ kind, ...outcome }: MergeOutcome & { content?: Record<string, unknown> }): Promise<boolean> => {
    const result = await resolveOfflineCloudConflict(projectId, scriptId, kind, outcome.content);
    setMerge(null);
    if (result === 'removed') onRemoved();
    else if (kind !== 'device') onReload();
    if (kind === 'merged') showToast(t('projects:merge.mergedToast'), 'success');
    return result === 'removed' || kind !== 'device';
  };

  const report = (error: unknown) => {
    console.warn('[TreatmentEditor] could not settle the cloud conflict:', error);
    showToast(error instanceof Error ? error.message : t('toolbar:status.save.cloudProblem'), 'error');
  };

  const keepWhole = async (kind: 'cloud' | 'device') => {
    const question = kind === 'cloud' ? 'toolbar:status.save.cloudUseConfirm' : 'toolbar:status.save.cloudUploadConfirm';
    if (!(await confirmAction(t(question)))) return;
    await withEditsHeld(() => settle({ kind })).catch(report);
  };

  const openMerge = () => withEditsHeld(async () => {
    setMerge(await readOfflineCloudMerge(projectId, scriptId));
    return false;
  }).catch(report);

  return (
    <>
      {(state === 'conflict' || state === 'problem') && (
        <div className="save-failure-banner cloud-sync-banner" role="status">
          <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
          <span className="save-failure-text">
            {t(state === 'conflict' ? 'toolbar:status.save.cloudConflict' : 'toolbar:status.save.cloudProblem')}
          </span>
          {state === 'conflict' && (
            <button type="button" className="save-failure-btn" disabled={busy}
              onClick={() => void openMerge()}>{t('projects:merge.reviewMerge')}</button>
          )}
          <button type="button" className="save-failure-btn" disabled={busy}
            onClick={() => void keepWhole('cloud')}>{t('toolbar:status.save.cloudUseVersion')}</button>
          <button type="button" className="save-failure-btn" disabled={busy}
            onClick={() => void keepWhole('device')}>{t('toolbar:status.save.cloudUploadVersion')}</button>
        </div>
      )}
      {merge && (
        <MergeConflictDialog title={merge.title} base={merge.base} device={merge.device} cloud={merge.cloud}
          onResolve={async (outcome) => { await settle(outcome); }} onClose={() => setMerge(null)} />
      )}
    </>
  );
}
