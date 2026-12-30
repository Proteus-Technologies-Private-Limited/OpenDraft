/** Reading a script for its notes must not sync or settle it, as opening it does. */
import { beforeEach, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ refresh: vi.fn(async () => {}), device: vi.fn(async () => ({})), cloud: vi.fn(async () => ({})), isCloud: false }));
vi.mock('./api', () => ({ api: { getScript: calls.device } }));
vi.mock('./cloudApi', () => ({ cloudApi: {} }));
vi.mock('./offlineCloud', () => ({ offlineCloud: { getScript: calls.cloud } }));
vi.mock('./deviceProjectSync', () => ({ refreshDeviceScript: calls.refresh, wakeDeviceProjectSync: vi.fn() }));
vi.mock('./lastSession', () => ({ forgetLastSessionFor: vi.fn() }));
vi.mock('../stores/projectStore', () => ({ useProjectStore: { getState: () => ({ isCloudScript: () => calls.isCloud }) } }));
const { scriptApi } = await import('./scriptApi');

beforeEach(() => { vi.clearAllMocks(); calls.isCloud = false; });

it('syncs a device script when it is opened, not when it is only read', async () => {
  await scriptApi.getScript('p', 's', { checkLive: false });
  expect(calls.device).toHaveBeenCalledOnce();
  expect(calls.refresh).not.toHaveBeenCalled();
  await scriptApi.getScript('p', 's');
  expect(calls.refresh).toHaveBeenCalledOnce();
});

it('passes on to a cloud script that it is only read', async () => {
  calls.isCloud = true;
  await scriptApi.getScript('p', 's', { checkLive: false });
  expect(calls.cloud).toHaveBeenCalledWith('p', 's', { checkLive: false });
});
