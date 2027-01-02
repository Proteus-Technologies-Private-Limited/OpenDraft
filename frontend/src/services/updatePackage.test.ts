import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkForUpdate, setBetaUpdatesEnabled } from './updateCheck';
import { forInstallation } from './updatePackage';

const bundle = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/app', () => ({ getBundleType: bundle }));
vi.mock('./platform', () => ({ isWeb: () => false, getOS: () => 'linux' }));
vi.mock('./appVersion', () => ({ readAppVersion: async () => '2.0.0' }));
const entry = {
  version: '2.1.0', url: 'https://example.org/download',
  beta: { version: '2.2.0-beta.1', url: 'https://example.org/beta' },
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true, json: async () => ({ channels: { win: entry, linux: entry } }),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  bundle.mockReset();
  localStorage.clear();
});

it.each([
  ['win', 'nsis', 'EXE', 'OpenDraft_2.1.0_x64-setup.exe'],
  ['win', 'msi', 'MSI', 'OpenDraft_2.1.0_x64_en-US.msi'],
  ['linux', 'appimage', 'AppImage', 'OpenDraft_2.1.0_amd64.AppImage'],
  ['linux', 'deb', 'DEB', 'OpenDraft_2.1.0_amd64.deb'],
  ['linux', 'rpm', 'RPM', 'OpenDraft-2.1.0-1.x86_64.rpm'],
])('matches %s %s to the installed format', async (channel, type, format, file) => {
  vi.stubEnv('VITE_OPENDRAFT_CHANNEL', channel);
  bundle.mockResolvedValue(type);
  expect(await checkForUpdate()).toMatchObject({
    status: 'available', update: { format, url: expect.stringContaining('/v2.1.0/' + file) },
  });
});

it.each([['win', 'nsis', 'msi'], ['linux', 'appimage', 'deb']])(
  'discards a cached %s beta when the new installation lacks a beta package',
  async (channel, first, second) => {
    vi.stubEnv('VITE_OPENDRAFT_CHANNEL', channel);
    setBetaUpdatesEnabled(true);
    bundle.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    expect(await checkForUpdate()).toMatchObject({ update: { version: entry.beta.version } });
    expect(await checkForUpdate()).toMatchObject({ update: { version: entry.version } });
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

it('resolves cached notices again and never guesses an unknown package', async () => {
  bundle.mockResolvedValueOnce('appimage').mockRejectedValueOnce(new Error('unknown'));
  await checkForUpdate();
  expect(await checkForUpdate()).toMatchObject({ update: { url: expect.stringMatching(/\/tag\/v2\.1\.0$/) } });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(forInstallation({ ...entry, version: '../latest' }, 'linux', 'AppImage').url).toMatch(/\/releases$/);
});
