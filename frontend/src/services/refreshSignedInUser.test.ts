import { beforeEach, describe, expect, it, vi } from 'vitest';

type User = { id: string; email: string; displayName: string; emailVerified: boolean; twoFactorEnabled?: boolean };
type Auth = { accessToken: string | null; refreshToken: string | null; user: User | null };

const mocks = vi.hoisted(() => {
  const state = {
    collabAuth: { accessToken: null, refreshToken: null, user: null } as Auth,
    authVerified: true,
    setCollabAuth: vi.fn((auth: Auth) => { state.collabAuth = auth; }),
  };
  return { state, fetch: vi.fn() };
});

vi.mock('../stores/settingsStore', () => ({ useSettingsStore: { getState: () => mocks.state } }));
vi.mock('../config', () => ({ getApiBase: () => 'https://cloud.example.invalid/api' }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('./authedFetch', () => ({
  authedFetch: mocks.fetch, accessTokenExpired: () => false, refreshAccessToken: vi.fn(),
}));
vi.mock('./platform', () => ({ platformFetch: vi.fn() }));
vi.mock('./deviceId', () => ({ getDeviceId: () => 'device', getDeviceInfo: () => ({}) }));

const { refreshSignedInUser } = await import('./collabAuth');

const unverified: User = { id: 'u1', email: 'writer@example.invalid', displayName: 'Writer', emailVerified: false, twoFactorEnabled: true };
const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });

beforeEach(() => {
  mocks.state.collabAuth = { accessToken: 'token', refreshToken: 'refresh', user: { ...unverified } };
  mocks.state.setCollabAuth.mockClear();
  mocks.fetch.mockReset();
});

describe('re-reading the signed-in account', () => {
  it('picks up an email verified elsewhere, keeping what only the sign-in knew', async () => {
    mocks.fetch.mockResolvedValue(answer({ id: 'u1', email: unverified.email, displayName: 'Writer', emailVerified: true }));
    const user = await refreshSignedInUser();
    expect(user).toMatchObject({ emailVerified: true, twoFactorEnabled: true });
    expect(mocks.state.setCollabAuth).toHaveBeenCalledTimes(1);
    expect(mocks.state.collabAuth).toMatchObject({ accessToken: 'token', user: { emailVerified: true, twoFactorEnabled: true } });
  });

  it('stores nothing when nothing changed', async () => {
    mocks.fetch.mockResolvedValue(answer({ id: 'u1', email: unverified.email, displayName: 'Writer', emailVerified: false }));
    expect(await refreshSignedInUser()).toMatchObject({ emailVerified: false });
    expect(mocks.state.setCollabAuth).not.toHaveBeenCalled();
  });

  it('leaves the session as it was when the server cannot be reached', async () => {
    mocks.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await refreshSignedInUser()).toBeNull();
    expect(mocks.state.setCollabAuth).not.toHaveBeenCalled();
    expect(mocks.state.collabAuth.user).toMatchObject({ emailVerified: false });
  });

  it('drops the answer when the writer switched account while it was on its way', async () => {
    mocks.fetch.mockImplementation(async () => {
      mocks.state.collabAuth = { accessToken: 'other', refreshToken: 'r2', user: { ...unverified, id: 'u2' } };
      return answer({ id: 'u1', email: unverified.email, displayName: 'Writer', emailVerified: true });
    });
    expect(await refreshSignedInUser()).toBeNull();
    expect(mocks.state.collabAuth.user).toMatchObject({ id: 'u2', emailVerified: false });
  });

  it('does nothing when no one is signed in', async () => {
    mocks.state.collabAuth = { accessToken: null, refreshToken: null, user: null };
    expect(await refreshSignedInUser()).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
