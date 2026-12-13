import { prepareScriptWrite } from '../utils/reviewSave';
/**
 * cloudApi — the subset of `api` that ALWAYS talks to the remote Python
 * backend over HTTP, regardless of platform.
 *
 * On Tauri, the main `api` object is swapped to local SQLite by initStorage().
 * Cloud-origin scripts need the network path even on Tauri, so they go through
 * this module instead. Authentication uses the same collab JWT from
 * useSettingsStore — if the user is not signed in, requests return 401 and
 * the global AuthGate opens the login dialog.
 */

import { getApiBase } from '../config';
import { authedFetch } from './authedFetch';
import { getDeviceId } from './deviceId';
import { ApiError, handleNonOkResponse } from './api';
import type { LocationEntry, ProjectInfo, ProjectProperties, ScriptMeta, ScriptResponse } from './api';
import { t } from '../i18n';

const notConfigured = (): string => t('messages:cloud.notConfigured');

/** The cloud could not be reached, or its answer could not be read: a failure another try may fix. */
export class CloudUnreachable extends Error {}

/** Read a response body. A connection dropped mid-body, or a body that is not
 * what was asked for, is the network's doing, never this device's. */
async function readBody<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    throw new CloudUnreachable(t('messages:cloud.invalidResponse'));
  }
}

export interface CloudRequestScope {
  base: string;
  isCurrent: () => boolean;
}

async function request<T>(path: string, options?: RequestInit, scope?: CloudRequestScope): Promise<T> {
  const base = scope?.base ?? getApiBase();
  if (!base) throw new Error(notConfigured());
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    // Lets the server's activity log say which device made a change.
    'X-Device-Id': getDeviceId(),
    ...(options?.headers as Record<string, string>),
  };
  let res: Response;
  try {
    res = await authedFetch(`${base}${path}`, { ...options, headers }, scope?.isCurrent);
  } catch (err) {
    // fetch() throws TypeError on network failure / DNS / CORS, and WebKit
    // throws "The string did not match the expected pattern" if the URL ends
    // up malformed (e.g. opaque-origin Tauri schemes). Surface a single clean
    // message so the user sees something actionable instead of either raw text.
    const detail = err instanceof Error ? err.message : String(err);
    throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail }));
  }
  if (scope && !scope.isCurrent()) throw new CloudUnreachable('Cloud account or server changed');
  // Background uploads own their status and must not open a global login
  // prompt while the writer is editing a local script.
  if (!res.ok && (path.endsWith('/offline-content') || path.includes('/device-sync/') || path.includes('/device-scripts/')
    || path.includes('/projects/sync-'))) {
    throw new ApiError(res.status, await res.json().catch(() => null), `Cloud API: ${res.status}`);
  }
  if (!res.ok) {
    try {
      await handleNonOkResponse(res, 'Cloud API', scope?.isCurrent);
    } catch (err) {
      // Anything but the server's answer (the account changed while it was read)
      // says nothing about the request itself.
      if (err instanceof ApiError) throw err;
      throw new CloudUnreachable(err instanceof Error ? err.message : String(err));
    }
  }
  return readBody(() => res.json() as Promise<T>);
}

export const cloudApi = {
  listProjects: (scope?: CloudRequestScope): Promise<ProjectInfo[]> =>
    request<{ projects: ProjectInfo[] }>('/projects/', undefined, scope).then((r) => r.projects),

  createProject: (name: string) =>
    request<ProjectInfo>('/projects/', { method: 'POST', body: JSON.stringify({ name }) }),

  ensureDeviceProject: (bindingId: string, name: string, scope: CloudRequestScope) =>
    request<ProjectInfo>(`/projects/device-sync/${bindingId}`, {
      method: 'PUT', body: JSON.stringify({ name }),
    }, scope),

  ensureDeviceScript: (projectId: string, scriptId: string,
    data: { title: string; format: string; content: Record<string, unknown> }, scope: CloudRequestScope) =>
    request<ScriptResponse>(`/projects/${projectId}/device-scripts/${scriptId}`, {
      method: 'PUT', body: JSON.stringify(data),
    }, scope),

  getProject: (id: string, scope?: CloudRequestScope) => request<ProjectInfo>(`/projects/${id}`, undefined, scope),

  /** Join the live session a shared script is edited in. */
  joinLiveScript: (projectId: string, scriptId: string) =>
    request<{ collab_token: string }>(`/projects/${encodeURIComponent(projectId)}/scripts/${encodeURIComponent(scriptId)}/join`, {
      method: 'POST',
    }),

  updateProject: (
    id: string,
    data: { name?: string; color?: string; pinned?: boolean; sort_order?: number; properties?: Partial<ProjectProperties> },
    scope?: CloudRequestScope,
  ) => request<ProjectInfo>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }, scope),

  /** The whole location list and its revision (device project sync). */
  readLocationList: (projectId: string, scope: CloudRequestScope) =>
    request<{ locations: LocationEntry[]; revision: string }>(`/projects/${projectId}/location-list`, undefined, scope),

  /** Replace the location list if it is still at `revision`; 412 when it moved on. */
  replaceLocationList: (projectId: string, locations: LocationEntry[], revision: string | null, scope: CloudRequestScope) =>
    request<{ locations: LocationEntry[]; revision: string }>(`/projects/${projectId}/location-list`, {
      method: 'PUT', body: JSON.stringify({ locations, expected_revision: revision }),
    }, scope),

  /** The project's Location Database, for an archive of the project. */
  listLocations: (projectId: string, scope?: CloudRequestScope) =>
    request<{ locations: LocationEntry[] }>(`/projects/${projectId}/location-list`, undefined, scope).then((r) => r.locations ?? []),

  /** Replace an asset's tags. */
  updateAssetTags: (projectId: string, assetId: string, tags: string[], scope?: CloudRequestScope) =>
    request<unknown>(`/projects/${projectId}/assets/${encodeURIComponent(assetId)}/tags`, {
      method: 'PUT', body: JSON.stringify(tags),
    }, scope),

  listAssets: (projectId: string, scope?: CloudRequestScope) =>
    request<{ assets: Array<{ id: string; filename: string; original_name: string; mime_type: string; size_bytes: number; tags?: string[] }> }>(
      `/projects/${projectId}/assets/`, undefined, scope).then(r => r.assets ?? []),

  /** An asset's bytes, for bringing a picture onto the device. */
  downloadAsset: async (projectId: string, assetId: string, scope: CloudRequestScope): Promise<Uint8Array> => {
    let res: Response;
    try {
      res = await authedFetch(`${scope.base}/projects/${projectId}/assets/${assetId}`, {
        // octet-stream also gives the desktop and mobile apps the longer
        // budget a picture needs (platformFetch).
        headers: { 'X-Device-Id': getDeviceId(), Accept: 'application/octet-stream, */*' },
      }, scope.isCurrent);
    } catch (err) {
      throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail: err instanceof Error ? err.message : String(err) }));
    }
    if (!res.ok) throw new ApiError(res.status, null, `Cloud asset: ${res.status}`);
    return new Uint8Array(await readBody(() => res.arrayBuffer()));
  },

  /** Store a device asset in the cloud under the same id (idempotent). */
  putDeviceAsset: async (projectId: string, assetId: string, bytes: Uint8Array, name: string, mime: string,
    scope: CloudRequestScope) => {
    const form = new FormData();
    form.append('file', new Blob([bytes as BlobPart], { type: mime || 'application/octet-stream' }), name || assetId);
    let res: Response;
    try {
      res = await authedFetch(`${scope.base}/projects/${projectId}/device-assets/${encodeURIComponent(assetId)}`, {
        method: 'PUT', body: form, headers: { 'X-Device-Id': getDeviceId() },
      }, scope.isCurrent);
    } catch (err) {
      throw new CloudUnreachable(t('messages:cloud.cannotReach', { detail: err instanceof Error ? err.message : String(err) }));
    }
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null), `Cloud asset: ${res.status}`);
    return readBody(() => res.json() as Promise<{ id: string; filename?: string }>);
  },

  /** Whether a batch of new files fits the account's limits, before any is
   *  written. Over a limit it rejects with the usual 402 (quota dialog shown). */
  checkAdditions: (plan: { files: number; bytes: number; largest_upload_bytes: number }, scope?: CloudRequestScope) =>
    request<{ fits: true }>('/account/check-additions', { method: 'POST', body: JSON.stringify(plan) }, scope),

  deleteProject: (id: string, scope?: CloudRequestScope) =>
    request<{ message: string }>(`/projects/${id}`, { method: 'DELETE' }, scope),

  reorderProjects: (items: Array<{ id: string; sort_order: number }>) =>
    request<{ message: string }>('/projects/reorder', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  listScripts: (projectId: string, includePreview: boolean = false, scope?: CloudRequestScope) =>
    request<ScriptMeta[]>(
      `/projects/${projectId}/scripts/${includePreview ? '?include_preview=true' : ''}`, undefined, scope,
    ),

  createScript: (projectId: string, data: { title: string; content?: any; format?: string }, scope?: CloudRequestScope) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/`, {
      method: 'POST',
      body: JSON.stringify(prepareScriptWrite(data)),
    }, scope),

  getScript: (projectId: string, scriptId: string, scope?: CloudRequestScope) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}`, undefined, scope),

  uploadOfflineScript: (projectId: string, scriptId: string, content: Record<string, unknown>,
    revision: string, scope: CloudRequestScope) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}/offline-content`, {
      method: 'PUT',
      body: JSON.stringify({ content, expected_content_revision: revision }),
    }, scope),

  saveScript: (
    projectId: string,
    scriptId: string,
    data: {
      title?: string;
      content?: Record<string, unknown>;
      color?: string;
      pinned?: boolean;
      sort_order?: number;
    },
    scope?: CloudRequestScope,
  ) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'PUT',
      body: JSON.stringify(prepareScriptWrite(data)),
    }, scope),

  deleteScript: (projectId: string, scriptId: string, scope?: CloudRequestScope) =>
    request<{ message: string }>(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'DELETE',
    }, scope),

  reorderScripts: (
    projectId: string,
    items: Array<{ id: string; sort_order: number }>,
  ) =>
    request<{ message: string }>(`/projects/${projectId}/scripts/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  /**
   * Assets.
   *
   * Cloud had no asset methods at all, which only went unnoticed because a
   * project-less document carried its images as base64 inside the document and
   * they rode along with the script body. Now that images are stored by
   * reference, saving to the cloud has to be able to take the bytes with it —
   * otherwise every image in a cloud-saved script resolves on the authoring
   * machine and nowhere else.
   */
  uploadAsset: async (projectId: string, file: File, tags: string[] = []): Promise<{ id: string; filename?: string }> => {
    const base = getApiBase();
    if (!base) throw new Error(notConfigured());
    const formData = new FormData();
    formData.append('file', file);
    if (tags.length) formData.append('tags', tags.join(','));
    // Multipart — do NOT set Content-Type; the browser adds the boundary.
    const res = await authedFetch(`${base}/projects/${projectId}/assets/upload`, {
      method: 'POST',
      body: formData,
      headers: { 'X-Device-Id': getDeviceId() },
    });
    if (!res.ok) await handleNonOkResponse(res, 'Cloud upload');
    return readBody(() => res.json());
  },

  getAssetUrl: (projectId: string, assetId: string, _filename?: string): string => {
    const base = getApiBase();
    if (!base) throw new Error(notConfigured());
    return `${base}/projects/${projectId}/assets/${assetId}`;
  },
};
