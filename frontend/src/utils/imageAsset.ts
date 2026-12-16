import { api } from '../services/api';
import { authedFetch } from '../services/authedFetch';
import { cloudApi } from '../services/cloudApi';
import { PICTURE_ACCEPT, isTauri } from '../services/platform';
import { useProjectStore } from '../stores/projectStore';
import { getScratchObjectUrl } from '../services/scratchAssets';

interface ImageNodeAttrs {
  assetId?: string | null;
  projectId?: string | null;
  scratchId?: string | null;
  filename?: string | null;
  src?: string | null;
}

/**
 * Marks a URL that only `toLoadableUrl` can open, because the bytes live in the
 * scratch store rather than behind any real URL scheme.
 *
 * `resolveImageUrl` has to stay synchronous — every exporter call site depends
 * on that — so a scratch image is named here and opened during the load step
 * that always follows. That keeps all four exporter call sites unchanged.
 */
const SCRATCH_PREFIX = 'scratch:';

/**
 * Resolve an image node's attrs to a URL `loadImageData` can open.
 *
 * Note who the callers are: only the PDF and DOCX exporters, and only ever
 * through `loadImageData`/`loadImageBytes`, which hand the result to
 * `toLoadableUrl`. So a scratch image is ALWAYS named with the sentinel, never
 * with the synchronous `convertFileSrc` URL the editor's `<img>` uses.
 *
 * That URL looks loadable and is not: `toLoadableUrl` has nothing to do with a
 * custom scheme but fetch it, and on Tauri every fetch goes through the Rust
 * `http_fetch` command, which cannot resolve a WebView-internal scheme and
 * answers with a string body typed `application/json` — so `res.blob()` could
 * not produce image bytes even if it did. The sentinel instead reads the file
 * through the filesystem plugin, which is the route that works on every
 * platform. A storyboard frame added before a document had a project exported
 * as an empty slot because of this.
 */
export function resolveImageUrl(attrs: ImageNodeAttrs): string | null {
  if (attrs.assetId && attrs.projectId) {
    try { return assetPictureUrl(attrs.projectId, attrs.assetId, attrs.filename ?? undefined); } catch { /* fall through */ }
  }
  if (attrs.scratchId) return `${SCRATCH_PREFIX}${attrs.scratchId}`;
  return attrs.src ?? null;
}

/**
 * Is this project's file kept in the cloud rather than on this device?
 *
 * On the web every project's files are behind the one backend `api` talks to.
 * The desktop and mobile apps keep a device project's files on disk, where `api`
 * points, but a project opened from OpenDraft Cloud keeps them on the server:
 * `api.getAssetUrl` would name a file this device never had, and its picture
 * came out empty (a Beat Board photo or script image, seen from a second device).
 */
export function assetInCloud(projectId: string): boolean {
  return isTauri() && useProjectStore.getState().isCloudProject(projectId);
}

/** Where a project file's bytes are: on this device, or behind the cloud's
 *  authenticated asset route (fetch that one through `fetchPictureObjectUrl`). */
export function assetPictureUrl(projectId: string, assetId: string, filename?: string): string {
  return assetInCloud(projectId)
    ? cloudApi.getAssetUrl(projectId, assetId, filename)
    : api.getAssetUrl(projectId, assetId, filename);
}

/** Fetch a (possibly auth-protected) asset URL as a blob object URL. data:/blob:
 *  URLs are returned as-is. The asset endpoint requires a token, which authedFetch
 *  supplies; an <img src> alone would 401. */
export async function toLoadableUrl(url: string): Promise<{ url: string; revoke: () => void } | null> {
  if (url.startsWith('data:') || url.startsWith('blob:')) return { url, revoke: () => {} };
  if (url.startsWith(SCRATCH_PREFIX)) {
    return getScratchObjectUrl(url.slice(SCRATCH_PREFIX.length));
  }
  return fetchPictureObjectUrl(url, 'export');
}

/**
 * Fetch a picture's bytes over HTTP, with auth, as a blob object URL — the one
 * route both the editor (`useImageSrc`) and the exporters use for an asset.
 *
 * It sends {@link PICTURE_ACCEPT}, which is what gives the desktop and mobile
 * apps the long transfer budget: without it a few-MB picture on a slow link
 * gave up at 10 s, and the editor showed a broken picture and the export an
 * empty slot. Returns null on any failure, after logging why under `context`.
 */
export async function fetchPictureObjectUrl(
  url: string,
  context: string,
): Promise<{ url: string; revoke: () => void } | null> {
  try {
    const res = await authedFetch(url, { headers: { Accept: PICTURE_ACCEPT } });
    if (!res.ok) {
      console.warn(`[${context}] picture at ${url} could not be loaded: the server answered ${res.status}`);
      return null;
    }
    const blob = await res.blob();
    const obj = URL.createObjectURL(blob);
    return { url: obj, revoke: () => URL.revokeObjectURL(obj) };
  } catch (err) {
    console.warn(`[${context}] picture at ${url} could not be loaded:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Load an image URL into a PNG data URL plus natural dimensions, via a canvas.
 * Fetches with auth so protected asset URLs work; the blob is same-origin so the
 * canvas isn't tainted.
 */
export async function loadImageData(url: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const loadable = await toLoadableUrl(url);
  if (!loadable) return null;
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image load failed'));
      img.src = loadable.url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return { dataUrl: canvas.toDataURL('image/png'), width: img.naturalWidth, height: img.naturalHeight };
  } catch (err) {
    console.warn(`[export] picture at ${url} could not be decoded:`, err instanceof Error ? err.message : err);
    return null;
  } finally {
    loadable.revoke();
  }
}

/** Raw PNG bytes (for DOCX ImageRun) plus natural dimensions. */
export async function loadImageBytes(url: string): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  const d = await loadImageData(url);
  if (!d) return null;
  const b64 = d.dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { data: bytes, width: d.width, height: d.height };
}
