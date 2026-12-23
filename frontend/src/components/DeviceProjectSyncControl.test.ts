/**
 * The project's sync chip while the cloud waits for the account's email to be
 * verified: it says so, rather than reading as an ordinary wait.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const state = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../services/deviceProjectSync', () => ({
  deviceSyncStatus: () => state.status,
  readDeviceSyncStatus: vi.fn(async () => state.status),
  subscribeDeviceSync: () => () => {},
  deviceSyncVersion: () => 1,
  syncItems: () => [],
  syncItemsNeedingDecision: () => [],
  currentAccountSyncStatus: () => state.status,
  DeviceSyncMessage: class extends Error {},
  readDeviceSyncMerge: vi.fn(), resolveDeviceSyncIssue: vi.fn(), restartDeviceProjectSync: vi.fn(),
  setDeviceProjectSync: vi.fn(), keepSyncItemSide: vi.fn(), leaveOutSyncItem: vi.fn(), retrySyncItem: vi.fn(),
}));
await import('../i18n');
const { DeviceProjectSyncControl } = await import('./DeviceProjectSyncControl');

const status = (extra: Record<string, unknown>) => ({
  enabled: true, state: 'pending', lastSynced: 0, issues: [], onOpen: false, pendingExtras: [], attention: null,
  items: [], projectName: 'Film', scope: 'scope', ...extra,
});
const chip = () => renderToStaticMarkup(createElement(DeviceProjectSyncControl, { projectId: 'project', onSync: () => {} }));

beforeEach(() => { state.status = null; });

describe('the sync chip', () => {
  it('asks the writer to verify their email while the cloud refuses an unverified account', () => {
    state.status = status({ attention: 'unverified' });
    const html = chip();
    expect(html).toContain('Verify email to sync');
    expect(html).toContain('Verify your email address to sync this project.');
    expect(html).toContain('attention');
  });

  it('reads as an ordinary wait otherwise', () => {
    state.status = status({});
    const html = chip();
    expect(html).toContain('Waiting for cloud sync');
    expect(html).not.toContain('Verify email');
  });
});
