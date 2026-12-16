import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({ tauri: false, fetched: [] as string[] }));
vi.mock('../services/api', () => ({
  api: { getAssetUrl: (p: string, a: string) => `http://localhost/api/projects/${p}/assets/${a}` },
}));
vi.mock('../services/platform', async (orig) => ({ ...(await orig<object>()), isTauri: () => mocks.tauri }));
vi.mock('../utils/imageAsset', () => ({
  fetchPictureObjectUrl: async (url: string) => {
    mocks.fetched.push(url);
    return url.endsWith('/missing') ? null : { url: 'blob:http://localhost/1', revoke: () => {} };
  },
}));
await import('../i18n');
const { AssetContent } = await import('./AssetViewer');
const { loadAssetUrl } = await import('../utils/assetUrl');
const { useEditorStore } = await import('../stores/editorStore');
const { companionView } = await import('../utils/foldCompanion');

const asset = (mime_type: string) => ({
  id: 'a1', filename: 'a1.bin', original_name: 'clip', mime_type, size_bytes: 10, tags: [], created_at: '',
});
const html = (mime: string, url = 'http://localhost/api/projects/p1/assets/a1') =>
  renderToStaticMarkup(createElement(AssetContent, { asset: asset(mime), assetUrl: url }));

beforeEach(() => { mocks.tauri = false; mocks.fetched = []; });

describe('loadAssetUrl', () => {
  it('fetches the file with auth on the web, where a bare src cannot send the token', async () => {
    const got = await loadAssetUrl('p1', 'a1');
    expect(mocks.fetched).toEqual(['http://localhost/api/projects/p1/assets/a1']);
    expect(got?.url).toBe('blob:http://localhost/1');
    expect(await loadAssetUrl('p1', 'missing')).toBeNull();
  });

  it('uses the served URL directly in the desktop and mobile apps', async () => {
    mocks.tauri = true;
    expect((await loadAssetUrl('p1', 'a1'))?.url).toBe('http://localhost/api/projects/p1/assets/a1');
    expect(mocks.fetched).toEqual([]);
  });
});

describe('AssetContent', () => {
  it('shows a saved web page in a sandbox that runs none of its scripts', () => {
    const out = html('text/html', 'blob:http://localhost/1');
    expect(out).toContain('<iframe');
    expect(out).toContain('sandbox=""');
    expect(out).toContain('src="blob:http://localhost/1"');
  });

  it('asks the server for a PDF inline, and shows images directly', () => {
    expect(html('application/pdf')).toContain('/assets/a1?disposition=inline');
    expect(html('image/png')).toMatch(/<img[^>]+src="http:\/\/localhost\/api\/projects\/p1\/assets\/a1"/);
  });

  it('leaves the desktop app\'s own file URLs as they are, on every platform', () => {
    for (const url of ['asset://localhost/x.pdf', 'https://asset.localhost/x.pdf', 'http://asset.localhost/x.pdf']) {
      expect(html('application/pdf', url)).toContain(`src="${url}"`);
    }
  });

  it('lets the desktop app frame those URLs', async () => {
    const { readFileSync } = await import('node:fs');
    const conf = JSON.parse(readFileSync(new URL('../../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
    const frameSrc = (conf.app.security.csp as string).split(';').find((d) => d.trim().startsWith('frame-src'))!.split(/\s+/);
    expect(frameSrc).toEqual(expect.arrayContaining(['asset://localhost', 'https://asset.localhost', 'http://asset.localhost']));
  });
});

describe('openResearch', () => {
  it('opens the Research pane beside the script on the chosen file', () => {
    useEditorStore.setState({ outlineOpen: true, splitScreenOpen: false });
    useEditorStore.getState().openResearch('a1');
    const s = useEditorStore.getState();
    expect(s.researchAssetId).toBe('a1');
    expect(companionView(s, false)).toEqual({ pane: 'research', main: false });
  });

  it('switches files without closing the pane', () => {
    useEditorStore.getState().openResearch('a2');
    const s = useEditorStore.getState();
    expect(s.researchAssetId).toBe('a2');
    expect(s.splitScreenOpen && s.splitScreenPane).toBe('research');
  });
});
