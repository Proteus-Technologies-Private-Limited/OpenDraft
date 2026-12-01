/** Where the sync-issue views read from, and how the Sync issues panel is opened. */
import { useSyncExternalStore } from 'react';
import { currentAccountSyncStatus, subscribeDeviceSync, syncItemsNeedingDecision } from '../services/deviceProjectSync';
import { needsDecision, type SyncAttempt } from '../services/syncAttempts';

export const OPEN_SYNC_ISSUES = 'opendraft:open-sync-issues';
export type OpenSyncIssues = { projectId?: string; item?: string };

export function openSyncIssues(detail: OpenSyncIssues = {}) {
  window.dispatchEvent(new CustomEvent<OpenSyncIssues>(OPEN_SYNC_ISSUES, { detail }));
}

/** How many items wait for a decision, across every project. */
export function useSyncIssueCount(): number {
  const count = () => syncItemsNeedingDecision().length;
  return useSyncExternalStore(subscribeDeviceSync, count, count);
}

/** The failing items of one project, as last published, while it syncs with the
 * account signed in now: another account's items show nowhere. */
export function useProjectSyncItems(projectId: string | undefined): SyncAttempt[] {
  const read = () => (projectId ? currentAccountSyncStatus(projectId) : null);
  const status = useSyncExternalStore(subscribeDeviceSync, read, read);
  return status?.items ?? [];
}

/** The open screenplay's item (its text or its title) that waits for a decision, if any. */
export function useStuckScriptItem(projectId: string | undefined, scriptId: string | null | undefined): SyncAttempt | undefined {
  const items = useProjectSyncItems(projectId);
  return scriptId ? items.find(record => needsDecision(record)
    && (record.item === `script:${scriptId}` || record.item === `title:${scriptId}`)) : undefined;
}
