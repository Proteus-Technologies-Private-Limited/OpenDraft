import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FaCloud, FaExclamationTriangle } from 'react-icons/fa';
import { useTranslation } from 'react-i18next';
import { dispatchApiEvent } from '../services/api';
import {
  deviceSyncStatus, readDeviceSyncMerge, readDeviceSyncStatus, DeviceSyncMessage, resolveDeviceSyncIssue,
  restartDeviceProjectSync, setDeviceProjectSync, subscribeDeviceSync, type DeviceSyncIssue,
} from '../services/deviceProjectSync';
import { MergeConflictDialog, type MergeOutcome } from './MergeConflictDialog';
import { SyncIssuesSummary } from './SyncIssues';
import { showToast } from './Toast';
import { useSettingsStore } from '../stores/settingsStore';

type Outcome = 'account' | 'linked' | 'problem';

export function DeviceProjectSyncControl({ projectId, onSync }: { projectId: string; onSync: () => void }) {
  const { t } = useTranslation(['projects', 'toolbar', 'story']);
  const snapshot = () => deviceSyncStatus(projectId);
  const status = useSyncExternalStore(subscribeDeviceSync, snapshot, snapshot);
  const account = useSettingsStore(state => state.collabAuth.user?.id);
  const accessToken = useSettingsStore(state => state.collabAuth.accessToken);
  const [busy, setBusy] = useState(false);
  // The panel opens from a chip in the project's header.
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<Outcome | string | null>(null);
  const [merge, setMerge] = useState<null | {
    issue: DeviceSyncIssue; title: string;
    base: Record<string, unknown> | null; device: Record<string, unknown>; cloud: Record<string, unknown>;
    cloudRevision: string; treatment: boolean;
  }>(null);
  const lastSynced = status?.lastSynced ?? 0;
  useEffect(() => {
    void readDeviceSyncStatus(projectId).catch(() => setError('problem'));
  }, [projectId, account]);
  useEffect(() => { if (lastSynced) onSync(); }, [lastSynced, onSync]);

  const enabled = status?.enabled === true;
  const state = status?.state;
  const issues = status?.issues ?? [];
  const attention = status?.attention ?? null;

  const run = async (task: () => Promise<Outcome | 'ok' | void>, resolving = false) => {
    setError(null);
    setBusy(true);
    try {
      const outcome = await task();
      if (outcome && outcome !== 'ok') setError(outcome);
    } catch (failure) {
      // A message the sync service wrote for the writer, else a generic one.
      setError(failure instanceof DeviceSyncMessage ? failure.message : resolving ? t('sync.resolveFailed') : 'problem');
    } finally {
      setBusy(false);
    }
  };
  const toggle = () => {
    if (!enabled && !accessToken) {
      dispatchApiEvent('opendraft:auth-required');
      return;
    }
    void run(() => setDeviceProjectSync(projectId, !enabled));
  };
  const resolve = (issue: DeviceSyncIssue, keep: 'device' | 'cloud') =>
    void run(() => resolveDeviceSyncIssue(projectId, issue.id, keep), true);
  const openMerge = (issue: DeviceSyncIssue) => void run(async () => {
    const copies = await readDeviceSyncMerge(projectId, issue.id);
    setMerge({ issue, ...copies });
  }, true);
  // Errors propagate to the dialog, which shows them and stays open.
  const settleMerge = async (outcome: MergeOutcome) => {
    if (!merge) return;
    try {
      await resolveDeviceSyncIssue(projectId, merge.issue.id, outcome.kind,
        outcome.kind === 'merged' ? outcome.content : undefined,
        outcome.kind === 'merged' ? outcome.cloudRevision : undefined);
    } catch (failure) {
      console.error('[cloud] could not settle the merge:', failure);
      throw failure instanceof DeviceSyncMessage ? failure : new Error(t('sync.resolveFailed'));
    }
    setMerge(null);
    onSync();
    if (outcome.kind === 'merged') showToast(t('merge.mergedToast', { context: merge.treatment ? 'treatment' : undefined }), 'success');
  };

  const summary = error
    ? (error === 'account' ? t('sync.account') : error === 'linked' ? t('sync.linked')
      : error === 'problem' ? t('toolbar:status.save.cloudProblem') : error)
    : !enabled ? t('sync.description')
    : attention === 'account' ? t('sync.attentionAccount')
    : attention === 'missing' ? t('sync.attentionMissing')
    : attention === 'linked' ? t('sync.linked')
    : attention === 'unverified' ? t('sync.attentionUnverified')
    : t(({
      off: 'sync.description',
      pending: 'sync.waiting',
      syncing: 'toolbar:status.save.cloudSyncing',
      synced: 'toolbar:status.save.cloudSynced',
      conflict: 'sync.conflict',
      problem: 'toolbar:status.save.cloudProblem',
    } as const)[state ?? 'off']);

  // Anything the writer has to look at turns the chip amber.
  const needsAttention = !!error || !!attention || issues.length > 0 || state === 'conflict' || state === 'problem';
  const chipLabel = !enabled
    ? t('sync.start')
    : attention === 'unverified' && !error
      ? t('sync.chipUnverified')
      : issues.length > 0
      ? t('sync.chipConflicts', { count: issues.length })
      : needsAttention
        ? t('toolbar:status.save.cloudProblem')
        : state === 'syncing'
          ? t('toolbar:status.save.cloudSyncing')
          : state === 'pending'
            ? t('sync.waiting')
            : t('toolbar:status.save.cloudSynced');
  const chipTitle = [summary, lastSynced && !error ? t('toolbar:status.save.cloudLastSync', { time: new Date(lastSynced).toLocaleString() }) : '']
    .filter(Boolean).join('\n');

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      // The merge dialog is a modal of its own; clicking in it keeps the panel.
      if (merge) return;
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !merge) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, merge]);

  return (
    <div className="device-sync-chip-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`device-sync-chip${enabled ? ' on' : ''}${needsAttention ? ' attention' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={chipTitle}
        onClick={() => setOpen((v) => !v)}
      >
        {needsAttention ? <FaExclamationTriangle aria-hidden="true" /> : <FaCloud aria-hidden="true" />}
        <span className="device-sync-chip-label">{chipLabel}</span>
      </button>
      {open && (
        <div className="device-sync device-sync-popover" role="dialog" aria-label={t('sync.panel')}>
          <div className="project-scripts-actions">
            <button className="project-action-btn" type="button" disabled={busy || !status}
              onClick={toggle}>
              {t(enabled ? 'sync.stop' : 'sync.start')}
            </button>
            {enabled && attention === 'account' && (
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => void run(() => restartDeviceProjectSync(projectId))}>{t('sync.accountSwitch')}</button>
            )}
            {enabled && attention === 'unverified' && (
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => dispatchApiEvent('opendraft:email-unverified')}>{t('sync.verifyEmail')}</button>
            )}
            {enabled && attention === 'missing' && (
              <button className="project-action-btn" type="button" disabled={busy}
                onClick={() => void run(() => restartDeviceProjectSync(projectId))}>{t('sync.restart')}</button>
            )}
            <span role="status">
              {summary}
              {enabled && !error && !attention && (state === 'pending' || state === 'conflict' || state === 'problem')
                && status?.pendingExtras.map(part => (
                  <span key={part}> · {t(({
                    details: 'properties.title', locations: 'story:navigator.tabs.locations', assets: 'view.tab.assets',
                  } as const)[part])}</span>
                ))}
              {!!lastSynced && !error && <> · {t('toolbar:status.save.cloudLastSync', { time: new Date(lastSynced).toLocaleString() })}</>}
            </span>
          </div>
          {enabled && !attention && <SyncIssuesSummary projectId={projectId} />}
          {enabled && !error && !attention && status?.onOpen && state === 'synced' && (
            <p className="device-sync-note">{t('sync.updatesOnOpen')}</p>
          )}
          {enabled && !attention && issues.length > 0 && (
            <ul className="device-sync-issues" aria-label={t('sync.conflict')}>
              {issues.map(issue => (
                <li key={issue.id}>
                  <span className="device-sync-issue-title">{issue.title || issue.id}</span>
                  {' · '}
                  {/* Only conflicts are listed here: a refused screenplay, a full
                      account included, is an item in Sync issues (SyncIssuesSummary). */}
                  <span>{t('sync.issueConflict')}</span>
                  {' '}
                  <button className="project-action-btn" type="button" disabled={busy}
                    onClick={() => openMerge(issue)}>{t('merge.reviewMerge')}</button>
                  <button className="project-action-btn" type="button" disabled={busy}
                    onClick={() => resolve(issue, 'device')}>{t('sync.keepDevice')}</button>
                  <button className="project-action-btn" type="button" disabled={busy}
                    onClick={() => resolve(issue, 'cloud')}>{t('sync.keepCloud')}</button>
                </li>
              ))}
              <li className="device-sync-note">{t('sync.resolveNote')}</li>
            </ul>
          )}
        </div>
      )}
      {merge && (
        <MergeConflictDialog title={merge.title || merge.issue.title} base={merge.base} device={merge.device}
          cloud={merge.cloud} cloudRevision={merge.cloudRevision} treatment={merge.treatment} onResolve={settleMerge} onClose={() => setMerge(null)} />
      )}
    </div>
  );
}
