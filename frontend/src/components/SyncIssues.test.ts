/**
 * What the writer sees of items a device-project sync stopped retrying: the
 * pill on the screenplay or asset, the project's summary line and the badge on
 * the account chip.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SyncAttempt } from '../services/syncAttempts';

const state = vi.hoisted(() => ({ items: [] as unknown[], otherAccount: false }));
vi.mock('../services/deviceProjectSync', () => ({
  deviceSyncStatus: () => ({ enabled: true, items: state.items, projectName: 'Film', lastSynced: 0 }),
  currentAccountSyncStatus: () => (state.otherAccount ? null : { enabled: true, items: state.items, projectName: 'Film', lastSynced: 0 }),
  deviceSyncVersion: () => 1,
  subscribeDeviceSync: () => () => {},
  syncItems: () => (state.items as SyncAttempt[]).map(record => ({ projectId: 'project', projectName: 'Film', record })),
  syncItemsNeedingDecision: () => (state.items as SyncAttempt[])
    .filter(record => !record.kept && record.attempts >= 5)
    .map(record => ({ projectId: 'project', projectName: 'Film', record })),
  DeviceSyncMessage: class extends Error {},
  keepSyncItemSide: vi.fn(), leaveOutSyncItem: vi.fn(), retrySyncItem: vi.fn(),
}));
await import('../i18n');
const { DeviceSyncEditorNotice, SyncDecisionStatus, SyncIssuesBadge, SyncIssuesSummary, SyncItemPill } = await import('./SyncIssues');

const record = (item: string, attempts: number, kept = 0): SyncAttempt => ({
  item, kind: item.startsWith('upload') ? 'upload' : 'script', label: 'Pilot', attempts,
  last_try: 0, next_try: attempts >= 5 ? 0 : 60_000, problem: 'network', kept,
});
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

beforeEach(() => { state.items = []; state.otherAccount = false; });

describe('sync item pill', () => {
  it('shows nothing for an item in step', () => {
    expect(html(createElement(SyncItemPill, { projectId: 'project', items: ['script:a'] }))).toBe('');
  });

  it('counts the tries while an item is retrying', () => {
    state.items = [record('script:a', 2)];
    expect(html(createElement(SyncItemPill, { projectId: 'project', items: ['script:a'] }))).toContain('Retrying (2 of 5)');
  });

  it('asks for a decision at the limit, as a button into the panel', () => {
    state.items = [record('script:a', 5)];
    const out = html(createElement(SyncItemPill, { projectId: 'project', items: ['script:a', 'title:a'] }));
    expect(out).toContain('<button');
    expect(out).toContain('Not synced · needs a decision');
  });

  it('marks a file kept on this device', () => {
    state.items = [record('upload:pic', 5, 1)];
    expect(html(createElement(SyncItemPill, { projectId: 'project', items: ['upload:pic'] }))).toContain('This device only');
  });
});

describe('project summary and account badge', () => {
  it('stay hidden while nothing failed', () => {
    expect(html(createElement(SyncIssuesSummary, { projectId: 'project' }))).toBe('');
    expect(html(createElement(SyncIssuesBadge))).toBe('');
  });

  it('count the items needing a decision, retrying and kept, with a way to review', () => {
    state.items = [record('script:a', 5), record('script:b', 1), record('upload:pic', 5, 1)];
    const summary = html(createElement(SyncIssuesSummary, { projectId: 'project' }));
    expect(summary).toContain('1 item needs a decision');
    expect(summary).toContain('1 retrying');
    expect(summary).toContain('1 kept on this device only');
    expect(summary).toContain('>Review</button>');
    expect(html(createElement(SyncIssuesBadge))).toContain('1');
  });
});

describe('the open screenplay', () => {
  it('offers the decisions in the editor banner, and no cloud copy to keep for a refused screenplay', () => {
    state.items = [{ ...record('script:a', 5), problem: 'quota' }];
    const banner = html(createElement(DeviceSyncEditorNotice, { projectId: 'project', scriptId: 'a' }));
    expect(banner).toContain('>Retry now</button>');
    expect(banner).toContain('>Keep on this device only</button>');
    expect(banner).not.toContain('cloud’s');
    expect(banner).toContain('Sync issues (1)');
  });

  it('offers no retry for a screenplay whose cloud copy is edited in a live session, only keeping it here', () => {
    state.items = [{ ...record('script:a', 5), problem: 'live' }];
    const banner = html(createElement(DeviceSyncEditorNotice, { projectId: 'project', scriptId: 'a' }));
    expect(banner).toContain('edited in a live session');
    expect(banner).toContain('>Keep on this device only</button>');
    expect(banner).not.toContain('>Retry now</button>');
  });

  it('reads as needing a decision in the status bar, as a way into the panel', () => {
    state.items = [record('script:a', 5)];
    const status = html(createElement(SyncDecisionStatus, { projectId: 'project', scriptId: 'a' }));
    expect(status).toContain('<button');
    expect(status).toContain('Not synced · needs a decision');
    expect(html(createElement(SyncDecisionStatus, { projectId: 'project', scriptId: 'b' }))).toBe('');
  });
});

describe('another account', () => {
  it('shows none of its items on rows, in the banner or in the status bar', () => {
    state.items = [record('script:a', 5)];
    state.otherAccount = true;
    expect(html(createElement(SyncItemPill, { projectId: 'project', items: ['script:a'] }))).toBe('');
    expect(html(createElement(DeviceSyncEditorNotice, { projectId: 'project', scriptId: 'a' }))).toBe('');
    expect(html(createElement(SyncDecisionStatus, { projectId: 'project', scriptId: 'a' }))).toBe('');
  });

  it('explains what a screenplay kept on this device misses', () => {
    state.items = [record('script:a', 5, 1)];
    expect(html(createElement(SyncItemPill, { projectId: 'project', items: ['script:a'] }))).toContain('Sync it again');
  });
});
