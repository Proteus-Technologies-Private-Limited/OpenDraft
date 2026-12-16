/**
 * Pictures of a project opened from OpenDraft Cloud, in the desktop and mobile
 * apps (found testing #406 from a second device).
 *
 * The apps keep a device project's files on disk and name them with a local
 * URL. A project opened from the cloud keeps its files on the server, but the
 * same local URL was built for it, naming a file this device never had: every
 * Beat Board photo and script image of a cloud project came out empty. Those
 * pictures now come from the cloud's asset route, fetched with sign-in; a
 * device project's are unchanged.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../services/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/platform')>()),
  isTauri: () => true,
}));
vi.mock('../services/api', () => ({
  api: { getAssetUrl: (p: string, a: string, f?: string) => `asset://localhost/data/assets/${p}/${f ?? a}` },
}));
vi.mock('../services/cloudApi', () => ({
  cloudApi: { getAssetUrl: (p: string, a: string) => `https://cloud.test/api/projects/${p}/assets/${a}` },
}));

const { assetInCloud, assetPictureUrl, resolveImageUrl } = await import('./imageAsset');
const { useProjectStore } = await import('../stores/projectStore');

describe('pictures of a cloud project in the apps', () => {
  beforeEach(() => {
    useProjectStore.setState({ cloudProjects: { cloudP: true } });
  });

  it('come from the cloud, not from a file this device never had', () => {
    expect(assetInCloud('cloudP')).toBe(true);
    expect(assetPictureUrl('cloudP', 'a1', 'a1.jpg')).toBe('https://cloud.test/api/projects/cloudP/assets/a1');
    // The exporters take the same route, so a PDF or Word copy gets the picture too.
    expect(resolveImageUrl({ assetId: 'a1', projectId: 'cloudP', filename: 'a1.jpg' }))
      .toBe('https://cloud.test/api/projects/cloudP/assets/a1');
  });

  it("keep a device project's pictures on this device", () => {
    expect(assetInCloud('deviceP')).toBe(false);
    expect(assetPictureUrl('deviceP', 'a1', 'a1.jpg')).toBe('asset://localhost/data/assets/deviceP/a1.jpg');
  });
});
