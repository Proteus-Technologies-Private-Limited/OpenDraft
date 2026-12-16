import { api } from '../services/api';
import { isTauri } from '../services/platform';
import { fetchPictureObjectUrl } from './imageAsset';

/**
 * A URL the page can load a project asset from. The desktop and mobile apps
 * serve it directly; on the web the asset endpoint needs the bearer token that
 * a bare `src` cannot send, so the bytes are fetched with auth into a blob URL.
 * Null when the file could not be fetched.
 */
export async function loadAssetUrl(
  projectId: string, assetId: string, filename?: string,
): Promise<{ url: string; revoke: () => void } | null> {
  const url = api.getAssetUrl(projectId, assetId, filename);
  if (isTauri()) return { url, revoke: () => {} };
  return fetchPictureObjectUrl(url, 'assets');
}
