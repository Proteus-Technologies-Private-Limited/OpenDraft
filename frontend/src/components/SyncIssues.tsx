/** Items a device-project sync stopped retrying, and the writer's way out.
 *
 * Shown in three places: a badge on the account chip (every project), a pill on
 * the affected screenplay or asset, and the Sync issues panel those open. The
 * panel is mounted once (App.tsx) and opened by `openSyncIssues`. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { FaExclamationTriangle } from 'react-icons/fa';
import {
  deviceSyncVersion, DeviceSyncMessage, keepSyncItemSide, leaveOutSyncItem, retrySyncItem,
  subscribeDeviceSync, syncItemsNeedingDecision,
} from '../services/deviceProjectSync';
import { MAX_SYNC_ATTEMPTS, needsDecision, type SyncAttempt } from '../services/syncAttempts';
import { ModalOverlay } from './ModalOverlay';
import { OPEN_SYNC_ISSUES, openSyncIssues, useProjectSyncItems, useSyncIssueCount, type OpenSyncIssues } from '../hooks/useSyncIssues';
import '../styles/syncIssues.css';

/** The badge on the account chip. Nothing under the limit. */
export function SyncIssuesBadge() {
  const { t } = useTranslation('projects');
  const count = useSyncIssueCount();
  if (!count) return null;
  return (
    <span className="sync-issues-badge" title={t('syncIssues.badgeTitle', { count })} aria-label={t('syncIssues.badgeTitle', { count })}>
      <FaExclamationTriangle aria-hidden="true" /> {count}
    </span>
  );
}

/** "Retrying (2 of 5)", "Not synced · needs a decision" or "This device only" on
 * a screenplay row or asset; nothing for an item that is in step. */
export function SyncItemPill({ projectId, items }: { projectId: string; items: string[] }) {
  const { t } = useTranslation('projects');
  const all = useProjectSyncItems(projectId);
  const records = all.filter(record => items.includes(record.item));
  const stuck = records.find(needsDecision);
  if (stuck) {
    return (
      <button type="button" className="sync-item-pill sync-item-pill--decision"
        onClick={event => { event.stopPropagation(); openSyncIssues({ projectId, item: stuck.item }); }}>
        <FaExclamationTriangle aria-hidden="true" /> {t('syncIssues.pillDecision')}
      </button>
    );
  }
  const retrying = records.find(record => !record.kept);
  if (retrying) {
    return (
      <span className="sync-item-pill" title={t('syncIssues.nextTry', { time: new Date(retrying.next_try).toLocaleTimeString() })}>
        {t('syncIssues.pillRetrying', { attempt: retrying.attempts, max: MAX_SYNC_ATTEMPTS })}
      </span>
    );
  }
  if (records.some(record => record.kept && record.kind === 'upload')) {
    return <span className="sync-item-pill sync-item-pill--kept">{t('syncIssues.pillKept')}</span>;
  }
  return null;
}

type Entry = { projectId: string; projectName: string; record: SyncAttempt };

export function SyncIssuesPanel() {
  const { t } = useTranslation(['projects', 'common']);
  const [open, setOpen] = useState<OpenSyncIssues | null>(null);
  const [scope, setScope] = useState<'project' | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = useSyncExternalStore(subscribeDeviceSync, deviceSyncVersion, deviceSyncVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the published statuses
  const entries = useMemo(() => syncItemsNeedingDecision(), [version]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenSyncIssues>).detail ?? {};
      setOpen(detail);
      setScope(detail.projectId ? 'project' : 'all');
      setExpanded(detail.projectId && detail.item ? `${detail.projectId}|${detail.item}` : null);
      setError(null);
    };
    window.addEventListener(OPEN_SYNC_ISSUES, onOpen);
    return () => window.removeEventListener(OPEN_SYNC_ISSUES, onOpen);
  }, []);

  if (!open) return null;
  const shown = scope === 'project' && open.projectId ? entries.filter(entry => entry.projectId === open.projectId) : entries;
  const groups = new Map<string, Entry[]>();
  for (const entry of shown) groups.set(entry.projectId, [...(groups.get(entry.projectId) ?? []), entry]);

  const act = async (entry: Entry, task: () => Promise<void>) => {
    const key = `${entry.projectId}|${entry.record.item}`;
    setBusy(key);
    setError(null);
    try {
      await task();
    } catch (failure) {
      console.error('[cloud] could not settle a sync issue:', failure);
      setError(failure instanceof DeviceSyncMessage ? failure.message : t('sync.resolveFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay sync-issues-overlay" onClick={() => setOpen(null)} dialogLabel={t('syncIssues.title')}>
      <aside className="sync-issues-panel" onClick={event => event.stopPropagation()}>
        <header className="sync-issues-header">
          <h2>{t('syncIssues.title')}</h2>
          <button type="button" className="sync-issues-close" onClick={() => setOpen(null)} aria-label={t('common:close')}>×</button>
        </header>
        {open.projectId && (
          <div className="sync-issues-filter" role="tablist">
            {(['project', 'all'] as const).map(value => (
              <button key={value} type="button" role="tab" aria-selected={scope === value}
                className={scope === value ? 'active' : ''} onClick={() => setScope(value)}>
                {t(value === 'project' ? 'syncIssues.thisProject' : 'syncIssues.allProjects')}
              </button>
            ))}
          </div>
        )}
        <p className="sync-issues-intro">{t('syncIssues.intro', { max: MAX_SYNC_ATTEMPTS })}</p>
        {error && <p className="sync-issues-error" role="alert">{error}</p>}
        {!shown.length && <p className="sync-issues-empty">{t('syncIssues.empty')}</p>}
        {[...groups].map(([projectId, list]) => (
          <section key={projectId} className="sync-issues-group">
            {scope === 'all' && <h3>{list[0].projectName}</h3>}
            <ul>
              {list.map(entry => {
                const key = `${entry.projectId}|${entry.record.item}`;
                const isOpen = expanded === key || shown.length === 1;
                return (
                  <li key={key} className={`sync-issue${isOpen ? ' open' : ''}`}>
                    <button type="button" className="sync-issue-summary" aria-expanded={isOpen}
                      onClick={() => setExpanded(isOpen ? null : key)}>
                      <FaExclamationTriangle aria-hidden="true" />
                      <span className="sync-issue-name">{itemName(entry.record, t)}</span>
                      <span className="sync-issue-problem">{t(`syncIssues.problem.${entry.record.problem}`)}</span>
                    </button>
                    {isOpen && (
                      <div className="sync-issue-detail">
                        <p className="sync-issue-tries">
                          {t('syncIssues.tries', {
                            count: entry.record.attempts, time: new Date(entry.record.last_try).toLocaleString(),
                          })}
                        </p>
                        <div className="sync-issue-actions">
                          {decisions(entry.record).map(([label, run]) => (
                            <button key={label} type="button" className="project-action-btn" disabled={busy === key}
                              onClick={() => void act(entry, () => run(entry.projectId, entry.record.item))}>
                              {t(label)}
                            </button>
                          ))}
                        </div>
                        {entry.record.kind === 'script' && <p className="device-sync-note">{t('sync.resolveNote')}</p>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </aside>
    </ModalOverlay>
  );
}

type DecisionLabel = 'syncIssues.retry' | 'syncIssues.keepHere' | 'syncIssues.dontFetch' | 'syncIssues.titleDevice'
  | 'syncIssues.titleCloud' | 'syncIssues.partDevice' | 'syncIssues.partCloud' | 'sync.keepDevice' | 'sync.keepCloud';
type Decision = [DecisionLabel, (projectId: string, item: string) => Promise<void>];

/** The ways out of each kind of item, "Retry now" first. */
function decisions(record: SyncAttempt): Decision[] {
  const retry: Decision = ['syncIssues.retry', retrySyncItem];
  const keep = (side: 'device' | 'cloud', label: DecisionLabel): Decision => [label, (p, i) => keepSyncItemSide(p, i, side)];
  switch (record.kind) {
    case 'upload': return [retry, ['syncIssues.keepHere', leaveOutSyncItem]];
    case 'download': return [retry, ['syncIssues.dontFetch', leaveOutSyncItem]];
    case 'title': return [retry, keep('device', 'syncIssues.titleDevice'), keep('cloud', 'syncIssues.titleCloud')];
    case 'script': return [retry, keep('device', 'sync.keepDevice'), keep('cloud', 'sync.keepCloud')];
    default: return [retry, keep('device', 'syncIssues.partDevice'), keep('cloud', 'syncIssues.partCloud')];
  }
}

function itemName(record: SyncAttempt, t: TFunction<['projects', 'common']>) {
  if (record.kind === 'details') return t('syncIssues.details');
  if (record.kind === 'locations') return t('syncIssues.locations');
  if (record.kind === 'title') return t('syncIssues.titleOf', { title: record.label });
  return record.label;
}

/** The project view's line about items that need the writer, with the way in. */
export function SyncIssuesSummary({ projectId }: { projectId: string }) {
  const { t } = useTranslation('projects');
  const items = useProjectSyncItems(projectId);
  const decide = items.filter(needsDecision).length;
  const retrying = items.filter(record => !record.kept && !needsDecision(record)).length;
  const kept = items.filter(record => record.kept && record.kind === 'upload').length;
  if (!decide && !retrying && !kept) return null;
  return (
    <div className={`sync-issues-summary${decide ? ' attention' : ''}`} role="status">
      {decide > 0 && <FaExclamationTriangle aria-hidden="true" />}
      <span>
        {[
          decide > 0 && t('syncIssues.summaryDecide', { count: decide }),
          retrying > 0 && t('syncIssues.summaryRetrying', { count: retrying }),
          kept > 0 && t('syncIssues.summaryKept', { count: kept }),
        ].filter(Boolean).join(' · ')}
      </span>
      {decide > 0 && (
        <button type="button" className="project-action-btn" onClick={() => openSyncIssues({ projectId })}>
          {t('syncIssues.review')}
        </button>
      )}
    </div>
  );
}

/** The editor's notice when the screenplay it shows needs a decision to sync. */
export function DeviceSyncEditorNotice({ projectId, scriptId }: { projectId?: string; scriptId?: string }) {
  const { t } = useTranslation('projects');
  const items = useProjectSyncItems(projectId);
  const count = useSyncIssueCount();
  const stuck = items.find(record => needsDecision(record)
    && (record.item === `script:${scriptId}` || record.item === `title:${scriptId}`));
  if (!projectId || !stuck) return null;
  return (
    <div className="save-failure-banner cloud-sync-banner" role="status">
      <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
      <span className="save-failure-text">{t('syncIssues.editorNotice')}</span>
      <button type="button" className="save-failure-btn" onClick={() => openSyncIssues({ projectId, item: stuck.item })}>
        {t('syncIssues.menu', { count })}
      </button>
    </div>
  );
}
