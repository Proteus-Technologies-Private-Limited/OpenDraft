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
  deviceSyncStatus, deviceSyncVersion, DeviceSyncMessage, keepSyncItemSide, leaveOutSyncItem, retrySyncItem,
  subscribeDeviceSync, syncItems, type SyncItemEntry,
} from '../services/deviceProjectSync';
import { MAX_SYNC_ATTEMPTS, needsDecision, retryIsPointless, type SyncAttempt } from '../services/syncAttempts';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import {
  OPEN_SYNC_ISSUES, openSyncIssues, useProjectSyncItems, useStuckScriptItem, useSyncIssueCount, type OpenSyncIssues,
} from '../hooks/useSyncIssues';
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
  const kept = records.find(record => record.kept && (record.kind === 'upload' || record.kind === 'script'));
  if (kept) {
    return (
      <span className="sync-item-pill sync-item-pill--kept"
        title={t(kept.kind === 'script' ? 'syncIssues.keptScriptTitle' : 'syncIssues.keptFileTitle')}>
        {t('syncIssues.pillKept')}
      </span>
    );
  }
  return null;
}

type Entry = SyncItemEntry;
type ProjectsT = TFunction<['projects', 'common']>;

/** What failed, in the writer's language: the item's own message, or one for its kind. */
function failureText(failure: unknown, record: SyncAttempt, t: ProjectsT) {
  console.error('[cloud] could not settle a sync issue:', failure);
  return failure instanceof DeviceSyncMessage ? failure.message : t(`syncIssues.failed.${record.kind}`);
}

/** Run one of the writer's decisions on an item, reporting a failure in their language. */
async function decide(entry: Entry, run: Decision[1], t: ProjectsT): Promise<string | null> {
  try {
    await run(entry.projectId, entry.record.item);
    return null;
  } catch (failure) {
    return failureText(failure, entry.record, t);
  }
}

export function SyncIssuesPanel() {
  const { t } = useTranslation(['projects', 'common']);
  const [open, setOpen] = useState<OpenSyncIssues | null>(null);
  const [scope, setScope] = useState<'project' | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = useSyncExternalStore(subscribeDeviceSync, deviceSyncVersion, deviceSyncVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the published statuses
  const all = useMemo(() => syncItems(), [version]);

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
  const inScope = scope === 'project' && open.projectId ? all.filter(entry => entry.projectId === open.projectId) : all;
  const shown = inScope.filter(entry => needsDecision(entry.record));
  const retrying = inScope.filter(entry => !entry.record.kept && !needsDecision(entry.record));
  const kept = inScope.filter(entry => entry.record.kept);
  const groups = new Map<string, Entry[]>();
  for (const entry of shown) groups.set(entry.projectId, [...(groups.get(entry.projectId) ?? []), entry]);

  const act = async (entry: Entry, run: Decision[1]) => {
    setBusy(`${entry.projectId}|${entry.record.item}`);
    setError(null);
    setError(await decide(entry, run, t));
    setBusy(null);
  };
  /** A one-line row for an item that needs no decision: still retrying, or kept here. */
  const row = (entry: Entry, note: string, label: 'syncIssues.retry' | 'syncIssues.syncAgain') => {
    const key = `${entry.projectId}|${entry.record.item}`;
    return (
      <li key={key} className="sync-issue sync-issue--quiet">
        <span className="sync-issue-name">{itemName(entry.record, t)}</span>
        {scope === 'all' && <span className="sync-issue-project">{entry.projectName}</span>}
        <span className="sync-issue-problem">{note}</span>
        <button type="button" className="project-action-btn" disabled={busy === key}
          onClick={() => void act(entry, retrySyncItem)}>{t(label)}</button>
      </li>
    );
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
        {!shown.length && !retrying.length && !kept.length && <p className="sync-issues-empty">{t('syncIssues.empty')}</p>}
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
                              onClick={() => void act(entry, run)}>
                              {t(label)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {retrying.length > 0 && (
          <section className="sync-issues-group">
            <h3>{t('syncIssues.retryingHeading')}</h3>
            <ul>
              {retrying.map(entry => row(entry, entry.record.problem === 'unverified'
                // Retrying cannot help until the email is verified, so say what it waits for.
                ? t('syncIssues.problem.unverified')
                : `${t('syncIssues.pillRetrying', { attempt: entry.record.attempts, max: MAX_SYNC_ATTEMPTS })} · ${
                  t('syncIssues.nextTry', { time: new Date(entry.record.next_try).toLocaleTimeString() })}`, 'syncIssues.retry'))}
            </ul>
          </section>
        )}
        {kept.length > 0 && (
          <section className="sync-issues-group">
            <h3>{t('syncIssues.keptHeading')}</h3>
            <ul>{kept.map(entry => row(entry, t('syncIssues.pillKept'), 'syncIssues.syncAgain'))}</ul>
          </section>
        )}
      </aside>
    </ModalOverlay>
  );
}

type DecisionLabel = 'syncIssues.retry' | 'syncIssues.keepHere' | 'syncIssues.dontFetch' | 'syncIssues.titleDevice'
  | 'syncIssues.titleCloud' | 'syncIssues.partDevice' | 'syncIssues.partCloud';
type Decision = [DecisionLabel, (projectId: string, item: string) => Promise<void>];

/**
 * The ways out of each kind of item, "Retry now" first. A screenplay here was
 * refused or could not be sent, not changed on both sides (that is a conflict,
 * settled in the merge dialog), so there is no other side to keep: it can be
 * tried again or kept on this device. A title, the details and the locations
 * exist on both sides, so either can be kept. A screenplay whose cloud copy is
 * edited in a live session would only be refused again: it can be kept on this
 * device, and synced again from there once that changes.
 */
function decisions(record: SyncAttempt): Decision[] {
  const retry: Decision = ['syncIssues.retry', retrySyncItem];
  const keep = (side: 'device' | 'cloud', label: DecisionLabel): Decision => [label, (p, i) => keepSyncItemSide(p, i, side)];
  if (retryIsPointless(record.problem) && (record.kind === 'script' || record.kind === 'upload')) {
    return [['syncIssues.keepHere', leaveOutSyncItem]];
  }
  switch (record.kind) {
    case 'upload': case 'script': return [retry, ['syncIssues.keepHere', leaveOutSyncItem]];
    case 'download': return [retry, ['syncIssues.dontFetch', leaveOutSyncItem]];
    case 'title': return [retry, keep('device', 'syncIssues.titleDevice'), keep('cloud', 'syncIssues.titleCloud')];
    case 'details': case 'locations': return [retry, keep('device', 'syncIssues.partDevice'), keep('cloud', 'syncIssues.partCloud')];
    default: return [retry];
  }
}

function itemName(record: SyncAttempt, t: ProjectsT) {
  if (record.kind === 'details') return t('syncIssues.details');
  if (record.kind === 'locations') return t('syncIssues.locations');
  if (record.kind === 'assets') return t('syncIssues.assets');
  if (record.kind === 'title') return t('syncIssues.titleOf', { title: record.label });
  return record.label;
}

/** The project view's line about items that need the writer, with the way in. */
export function SyncIssuesSummary({ projectId }: { projectId: string }) {
  const { t } = useTranslation(['projects', 'toolbar']);
  const items = useProjectSyncItems(projectId);
  const readLastSynced = () => deviceSyncStatus(projectId)?.lastSynced ?? 0;
  const lastSynced = useSyncExternalStore(subscribeDeviceSync, readLastSynced, readLastSynced);
  const deciding = items.filter(needsDecision).length;
  const retrying = items.filter(record => !record.kept && !needsDecision(record)).length;
  const kept = items.filter(record => record.kept).length;
  if (!deciding && !retrying && !kept) return null;
  return (
    <div className={`sync-issues-summary${deciding ? ' attention' : ''}`} role="status">
      {deciding > 0 && <FaExclamationTriangle aria-hidden="true" />}
      <span>
        {[
          deciding > 0 && t('syncIssues.summaryDecide', { count: deciding }),
          retrying > 0 && t('syncIssues.summaryRetrying', { count: retrying }),
          kept > 0 && t('syncIssues.summaryKeptAll', { count: kept }),
          lastSynced > 0 && t('toolbar:status.save.cloudLastSync', { time: new Date(lastSynced).toLocaleString() }),
        ].filter(Boolean).join(' · ')}
      </span>
      <button type="button" className="project-action-btn" onClick={() => openSyncIssues({ projectId })}>
        {t('syncIssues.review')}
      </button>
    </div>
  );
}

/** The editor's notice when the screenplay it shows needs a decision to sync:
 * the decisions themselves, and the way to every other item. */
export function DeviceSyncEditorNotice({ projectId, scriptId }: { projectId?: string; scriptId?: string }) {
  const { t } = useTranslation(['projects', 'common']);
  const stuck = useStuckScriptItem(projectId, scriptId);
  const count = useSyncIssueCount();
  const [busy, setBusy] = useState(false);
  if (!projectId || !stuck) return null;
  const entry: Entry = { projectId, projectName: '', record: stuck };
  const run = async (action: Decision[1]) => {
    setBusy(true);
    const failed = await decide(entry, action, t);
    setBusy(false);
    if (failed) showToast(failed, 'error');
  };
  return (
    <div className="save-failure-banner cloud-sync-banner" role="status">
      <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
      <span className="save-failure-text">
        {t('syncIssues.editorNotice')} {t(`syncIssues.problem.${stuck.problem}`)}
      </span>
      {decisions(stuck).map(([label, action]) => (
        <button key={label} type="button" className="save-failure-btn" disabled={busy} onClick={() => void run(action)}>
          {t(label)}
        </button>
      ))}
      <button type="button" className="save-failure-btn" onClick={() => openSyncIssues({ projectId, item: stuck.item })}>
        {t('syncIssues.menu', { count })}
      </button>
    </div>
  );
}

/** The status bar's cloud line when the open screenplay needs a decision; opens the panel. */
export function SyncDecisionStatus({ projectId, scriptId }: { projectId?: string; scriptId?: string | null }) {
  const { t } = useTranslation('projects');
  const stuck = useStuckScriptItem(projectId, scriptId);
  if (!projectId || !stuck) return null;
  return (
    <button type="button" className="status-item status-save-error sync-status-decision"
      onClick={() => openSyncIssues({ projectId, item: stuck.item })}>
      <FaExclamationTriangle aria-hidden="true" /> {t('syncIssues.pillDecision')}
    </button>
  );
}
