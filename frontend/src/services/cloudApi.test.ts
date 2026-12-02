/** Which cloud failures read as the network's doing (CloudUnreachable), so device
 * sync retries them, and which are the server's answer (ApiError). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('./authedFetch', () => ({ authedFetch: fetchMock, sessionSurvivesUnauthorized: () => false }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('./deviceId', () => ({ getDeviceId: () => 'device' }));

const { cloudApi, CloudUnreachable } = await import('./cloudApi');
const { ApiError } = await import('./api');

const scope = { base: 'https://cloud.example.invalid', isCurrent: () => true };
/** A response whose headers arrived but whose body did not. */
const droppedBody = (status = 200) => ({
  ok: status < 400, status, statusText: '',
  json: () => Promise.reject(new TypeError('network connection was lost')),
  text: () => Promise.reject(new TypeError('network connection was lost')),
  arrayBuffer: () => Promise.reject(new TypeError('network connection was lost')),
});

beforeEach(() => { fetchMock.mockReset(); });

describe('cloud failures', () => {
  it('reads a request that never got an answer as unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(cloudApi.listAssets('p', scope)).rejects.toBeInstanceOf(CloudUnreachable);
    await expect(cloudApi.downloadAsset('p', 'a', scope)).rejects.toBeInstanceOf(CloudUnreachable);
  });

  it('reads a body dropped on the way as unreachable, never as a failure on this device', async () => {
    fetchMock.mockResolvedValue(droppedBody());
    await expect(cloudApi.listAssets('p', scope)).rejects.toBeInstanceOf(CloudUnreachable);
    await expect(cloudApi.downloadAsset('p', 'a', scope)).rejects.toBeInstanceOf(CloudUnreachable);
    await expect(cloudApi.putDeviceAsset('p', 'a', new Uint8Array([1]), 'a.png', 'image/png', scope))
      .rejects.toBeInstanceOf(CloudUnreachable);
  });

  it('keeps the server\'s answer an ApiError, with its body', async () => {
    fetchMock.mockResolvedValue({
      ok: false, status: 409, statusText: '',
      json: async () => ({ detail: { error: 'script_is_live' } }),
      text: async () => JSON.stringify({ detail: { error: 'script_is_live' } }),
    });
    const refused = await cloudApi.uploadOfflineScript('p', 's', {}, 'r1', scope).catch(error => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 409, body: { detail: { error: 'script_is_live' } } });
  });

  it('reads the account changing while an error was read as unreachable', async () => {
    let current = true;
    fetchMock.mockResolvedValue({
      ok: false, status: 403, statusText: '',
      text: async () => { current = false; return ''; },
    });
    await expect(cloudApi.listAssets('p', { ...scope, isCurrent: () => current })).rejects.toBeInstanceOf(CloudUnreachable);
  });
});
