import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { CloudCopyDeletedError, readOfflineCloudMerge, type OfflineCloudStatus } from '../services/offlineCloud';
import type { ConflictChoice, SettledConflict } from '../services/treatmentSession';
import { confirmAction } from '../utils/confirmAction';
import { docHasAnyText } from '../utils/docText';
import { MergeConflictDialog, type MergeOutcome } from './MergeConflictDialog';
import { showToast } from './Toast';

interface Props {
  projectId: string;
  scriptId: string;
  state: OfflineCloudStatus['state'] | undefined;
  editor: Editor;
  settle: (choice: ConflictChoice) => Promise<SettledConflict>;
  /** Save a treatment deleted from the cloud as a new one. Returns its id. */
  keepAsNew: () => Promise<string>;
  onSettled: (settled: SettledConflict) => void;
  onKept: (scriptId: string) => void;
}

/**
 * Settles a treatment changed both here and on another device, or one the cloud
 * refused. Edits stop uploading until it is settled, so the editor has to offer
 * the same choices as the screenplay editor. It has no Save As, so a treatment
 * deleted from the cloud can be saved as a new one here instead.
 */
export function TreatmentCloudConflict({
  projectId, scriptId, state, editor, settle, keepAsNew, onSettled, onKept,
}: Props) {
  const { t } = useTranslation(['story', 'toolbar', 'projects']);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [merge, setMerge] = useState<Awaited<ReturnType<typeof readOfflineCloudMerge>> | null>(null);

  /** Run a button's work with typing held. It must never fail without a word:
   *  the writer is stuck until one of these buttons works. Typing stays held
   *  when `work` says the editor is about to load something else. */
  const run = async (work: () => Promise<boolean>): Promise<void> => {
    let leaving = false;
    setBusy(true);
    editor.setEditable(false, false);
    try {
      leaving = await work();
    } catch (error) {
      console.warn('[TreatmentEditor] could not settle the cloud conflict:', error);
      if (error instanceof CloudCopyDeletedError) setDeleted(true);
      else showToast((error instanceof Error && error.message) || t('toolbar:status.save.cloudProblem'), 'error');
    } finally {
      if (!leaving && !editor.isDestroyed) editor.setEditable(true, false);
      setBusy(false);
    }
  };

  /** Returns whether the text on screen is being replaced. */
  const finish = async (choice: ConflictChoice): Promise<boolean> => {
    const settled = await settle(choice);
    setMerge(null);
    if (settled.renameError !== undefined && settled.result !== 'removed') {
      const why = settled.renameError instanceof Error ? settled.renameError.message : '';
      showToast(t('story:treatment.cloud.renameFailed', { message: why }), 'error');
    }
    if (choice.kind === 'merged') showToast(t('projects:merge.mergedToast'), 'success');
    onSettled(settled);
    return settled.result === 'removed' || settled.reload;
  };

  const keepWhole = async (kind: 'cloud' | 'device') => {
    const question = kind === 'cloud' ? 'story:treatment.cloud.useConfirm' : 'story:treatment.cloud.uploadConfirm';
    if (await confirmAction(t(question))) await run(() => finish({ kind }));
  };

  const openMerge = () => run(async () => {
    const copies = await readOfflineCloudMerge(projectId, scriptId);
    const onScreen = editor.getJSON() as Record<string, unknown>;
    setMerge({ ...copies, device: docHasAnyText(onScreen) ? onScreen : copies.device });
    return false;
  });

  const resolveMerge = async (outcome: MergeOutcome, device: Record<string, unknown>) => {
    try {
      await finish({ kind: outcome.kind, content: outcome.kind === 'merged' ? outcome.content : device });
    } catch (error) {
      // Any other failure is shown in the dialog, which stays open.
      if (!(error instanceof CloudCopyDeletedError)) throw error;
      setMerge(null);
      setDeleted(true);
    }
  };

  const saveAsNew = () => run(async () => {
    const id = await keepAsNew();
    showToast(t('story:treatment.cloud.savedAsNew'), 'success');
    onKept(id);
    return true;
  });

  const discard = async () => {
    if (!(await confirmAction(t('story:treatment.cloud.discardConfirm')))) return;
    await run(() => finish({ kind: 'cloud', whenDeleted: 'remove' }));
  };

  const button = (label: string, onClick: () => Promise<void>) => (
    <button type="button" className="save-failure-btn" disabled={busy} onClick={() => void onClick()}>{label}</button>
  );

  return (
    <>
      {(state === 'conflict' || state === 'problem') && (
        <div className="save-failure-banner cloud-sync-banner" role="status">
          <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
          <span className="save-failure-text">
            {deleted ? t('story:treatment.cloud.deleted')
              : t(state === 'conflict' ? 'toolbar:status.save.cloudConflict' : 'toolbar:status.save.cloudProblem')}
          </span>
          {deleted ? (
            <>
              {button(t('story:treatment.cloud.saveAsNew'), saveAsNew)}
              {button(t('story:treatment.cloud.discard'), discard)}
            </>
          ) : (
            <>
              {state === 'conflict' && button(t('projects:merge.reviewMerge'), openMerge)}
              {button(t('toolbar:status.save.cloudUseVersion'), () => keepWhole('cloud'))}
              {button(t('toolbar:status.save.cloudUploadVersion'), () => keepWhole('device'))}
            </>
          )}
        </div>
      )}
      {merge && (
        <MergeConflictDialog title={merge.title} base={merge.base} device={merge.device} cloud={merge.cloud}
          wholeNote={t('story:treatment.cloud.mergeWholeNote')}
          onResolve={(outcome) => resolveMerge(outcome, merge.device)} onClose={() => setMerge(null)} />
      )}
    </>
  );
}
