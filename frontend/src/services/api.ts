import type { AltTextMap } from '../utils/altText';
import type { BibleEntry } from '../utils/storyBible';
import type { RoomSession } from '../utils/roomNotes';
import type { SeasonItem } from '../utils/seasonBoard';
import { prepareScriptWrite } from '../utils/reviewSave';
import { getApiBase, getCollabWsUrl } from '../config';
import { useSettingsStore } from '../stores/settingsStore';
import { authedFetch, sessionSurvivesUnauthorized } from './authedFetch';
import { getDeviceId } from './deviceId';
import { t } from '../i18n';
import { sanitizeLocations } from '../utils/locationData';

/**
 * Custom events dispatched by the API client so UI components (AuthGate) can
 * react to auth/quota failures from any backend call site without each caller
 * having to handle them.
 *
 *   opendraft:auth-required    — 401 / no token (prompt login)
 *   opendraft:email-unverified — 403 email_not_verified (prompt OTP)
 *   opendraft:quota-exceeded   — 402 with the quota payload in event.detail
 */
export type QuotaErrorDetail = {
  error: 'quota_exceeded';
  message: string;
  current_plan: string;
  plan_label?: string;
  /** Which limit: files, storage, an upload's size, or reader copies shared from one script or in all. */
  kind?: 'files' | 'storage' | 'upload' | 'reader_copies_script' | 'reader_copies';
  limit: number;
  current: number;
};

/** For a 402 quota_exceeded error: which limit was reached. */
export function quotaKind(error: unknown): 'files' | 'storage' | 'upload' | null {
  if (!(error instanceof ApiError) || error.status !== 402) return null;
  const detail = (error.body as { detail?: { kind?: unknown } } | null)?.detail;
  return detail?.kind === 'storage' || detail?.kind === 'upload' ? detail.kind : 'files';
}

export class ApiError extends Error {
  status: number;
  body: unknown;
  /** True when the API client has already surfaced this error to the user via
   *  an AuthGate event (sign-in prompt, quota dialog, verify-email prompt).
   *  Call sites should NOT show an additional toast when this is true, or
   *  the user sees both the nice dialog and the raw "API error 402: ..." */
  handled: boolean;
  constructor(status: number, body: unknown, message: string, handled = false) {
    super(message);
    this.status = status;
    this.body = body;
    this.handled = handled;
  }
}

export function dispatchApiEvent(name: string, detail?: unknown): void {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    /* no-op in non-browser envs (SSR/tests) */
  }
}

/**
 * Parse a non-OK response, fire the appropriate AuthGate event, and throw
 * an ApiError carrying the status + parsed body. Shared by api.ts, cloudApi.ts,
 * and any other backend caller.
 */
export async function handleNonOkResponse(res: Response, label: string, stillCurrent?: () => boolean): Promise<never> {
  let parsedBody: unknown = null;
  const rawText = await res.text().catch(() => '');
  try {
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsedBody = rawText;
  }

  if (stillCurrent && !stillCurrent()) throw new Error('Cloud account or server changed');

  // Track whether we surface this error via a dedicated dialog so callers
  // know to suppress their own toast.
  let handled = false;

  if (res.status === 401) {
    if (sessionSurvivesUnauthorized()) {
      // The refresh failed for a transient reason (rate limit, server down)
      // and authedFetch kept the session. Signing out here would throw away
      // a refresh token that still works; let the caller report the error.
      console.warn(`[${label}] 401 after a failed session refresh; keeping the session`);
      throw new ApiError(
        res.status,
        parsedBody,
        t('messages:auth.renewFailed'),
        false,
      );
    }
    // authedFetch has already cleared auth if refresh was refused; ensure
    // it's cleared for the no-refresh-token path too.
    useSettingsStore.getState().clearCollabAuth();
    dispatchApiEvent('opendraft:auth-required');
    handled = true;
  } else if (res.status === 403) {
    const detail = (parsedBody as any)?.detail;
    if (detail && typeof detail === 'object' && detail.error === 'email_not_verified') {
      dispatchApiEvent('opendraft:email-unverified');
      handled = true;
    }
  } else if (res.status === 402) {
    const detail = (parsedBody as any)?.detail;
    if (detail && typeof detail === 'object' && detail.error === 'quota_exceeded') {
      dispatchApiEvent('opendraft:quota-exceeded', detail as QuotaErrorDetail);
      handled = true;
    }
  }

  throw new ApiError(
    res.status,
    parsedBody,
    `${label} error ${res.status}: ${rawText || res.statusText}`,
    handled,
  );
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    // Lets the server's activity log say which device made a change.
    'X-Device-Id': getDeviceId(),
    ...(options?.headers as Record<string, string>),
  };
  const res = await authedFetch(`${getApiBase()}${path}`, { ...options, headers });
  if (!res.ok) await handleNonOkResponse(res, 'API');
  return res.json();
}

/** Authenticated request to the collab server (not the Python backend). */
async function collabServerRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const base = getCollabWsUrl().replace(/^ws(s?):\/\//, 'http$1://');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options?.headers as Record<string, string>),
  };
  const res = await authedFetch(`${base}${path}`, { ...options, headers });
  if (!res.ok) await handleNonOkResponse(res, 'Collab API');
  return res.json();
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  site_name: string;
}

/** What a buyer took: the right to buy the script for a time, or the script itself. */
export type SubmissionDeal = 'option' | 'purchase';

/** A change of a submission's status, a follow-up or a deal, and the day it happened. */
export interface SubmissionUpdate {
  date: string;
  status: string;
  /** 'followUp': the writer chased it up. A deal: the one made. Both leave the status unchanged. Absent: the status changed. */
  kind?: 'followUp' | SubmissionDeal;
}

/** One of a contest's closing dates, and what it costs to enter by then. */
export interface SubmissionDeadline {
  id: string;
  /** What the contest calls it, such as Early or Late. */
  name: string;
  date: string;
  /** As the writer typed it, with its currency. */
  fee: string;
}

export interface SubmissionEntry {
  id: string;
  date: string;
  submitted_to: string;
  type: string;
  status: string;
  notes: string;
  /** Who represents the writer on it, and who would be buying. Absent in older logs. */
  agency?: string;
  management?: string;
  buyer?: string;
  /** The deal it led to; '' or absent while there is none. */
  deal?: SubmissionDeal | '';
  /** Each change of status, oldest first. Absent in logs kept before the tracker. */
  history?: SubmissionUpdate[];
  /** A contest's closing dates, in the order they were added. */
  deadlines?: SubmissionDeadline[];
  /** Days before each closing date to remind the writer; null for no reminder, absent for the usual number. */
  remind_days?: number | null;
}

/** An idea in the project's inbox, and where it is filed (utils/ideaInbox). */
export interface IdeaEntry {
  id: string;
  text: string;
  /** When it was written down (ISO). */
  created: string;
  /** The script it is filed under; '' while it is unsorted. */
  script_id: string;
  /** The scene in that script: its heading's stable id, or '' until it is known. */
  scene_uid: string;
  /** The scene's heading when last seen; '' when filed under the whole script. */
  scene_heading: string;
  /** The scene's place when last seen, from 0, to tell apart scenes with the same heading. */
  scene_index: number;
}

export interface ProjectProperties {
  genre: string;
  logline: string;
  synopsis: string;
  /** Comparable titles for a pitch: "Jaws meets Lost". */
  comparables?: string;
  /** A few lines about the writer, for a query letter or a one-page summary. */
  bio?: string;
  // The series pages of a pitch (utils/pitchDocument), shared by every episode.
  series_world?: string;
  series_tone?: string;
  series_season_one?: string;
  series_later_seasons?: string;
  // The pages a writers' guide adds to those (utils/writersGuide).
  series_format?: string;
  series_formula?: string;
  series_dos?: string;
  series_donts?: string;
  author: string;
  contact: string;
  copyright: string;
  draft: string;
  language: string;
  format: string;
  production_company: string;
  director: string;
  producer: string;
  status: string;
  target_length: string;
  notes: string;
  // Registration & Legal
  wga_registration: string;
  wga_registration_date: string;
  copyright_registration: string;
  copyright_year: string;
  agent_name: string;
  agent_contact: string;
  manager_name: string;
  manager_contact: string;
  submissions: SubmissionEntry[];
  dictionary_words?: string[];
  /** The Idea Inbox. Changed only through stores/ideaStore: anything else saving
   *  properties leaves it out (`withoutIdeas`), which keeps what is stored. */
  ideas?: IdeaEntry[];
  /** Writers' room notes, a session each (utils/roomNotes). Written only by
   *  projectApi.changeRoomNotes. Absent from a server that cannot keep them. */
  room_notes?: RoomSession[];
  /**
   * The Story Bible entries every script in the project shares (utils/seriesBible).
   * Written only by projectApi.changeStoryBible. Absent from a server that cannot keep them.
   */
  story_bible?: BibleEntry[];
  /** The Season Board (utils/seasonBoard). Written only by projectApi.changeSeasonBoard. */
  season_board?: SeasonItem[];
  /**
   * Folder on disk this project's scripts are saved to, desktop only
   * (issue #135). Absent or '' = the project lives in the library only.
   */
  folder_path?: string;
  /** Format new scripts in the linked folder are written in: odraft, fountain or fdx. */
  file_format?: string;
}

export interface ProjectInfo {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  properties: ProjectProperties;
  color: string;
  pinned: boolean;
  sort_order: number;
  /** Present when another account shared this project with you. */
  shared?: SharedProjectInfo;
}

/** How a project another account shared with you may be used. */
export interface SharedProjectInfo {
  owner_name: string;
  role: 'viewer' | 'commenter' | 'editor';
  can_create_scripts: boolean;
}

/** Projects shared with you have ids starting with "~". */
export const isSharedProjectId = (id: string | null | undefined): boolean => !!id && id.startsWith('~');

export interface ScriptMeta {
  id: string;
  title: string;
  author: string;
  format: string;
  created_at: string;
  updated_at: string;
  page_count: number;
  size_bytes: number;
  color: string;
  pinned: boolean;
  sort_order: number;
  preview: string;
  /** The formatting template it uses; null for the standard one, absent from a server too old to say. */
  template_id?: string | null;
  /** Whether the copy of that template the script carries is for a series (FormattingTemplate.forSeries). */
  template_for_series?: boolean;
  /** Edited in a live session: open it with cloudApi.joinLiveScript. */
  live?: boolean;
}

export interface ScriptResponse {
  meta: ScriptMeta;
  content: Record<string, unknown> | null;
  content_revision?: string | null;
  live?: boolean;
}

export interface VersionInfo {
  hash: string;
  short_hash: string;
  message: string;
  date: string;
  author?: string;
}

export interface DiffResponse {
  diff: string;
  from_hash: string;
  to_hash: string;
}

export interface CollabSession {
  token: string;
  project_id: string;
  script_id: string;
  collaborator_name: string;
  role: string;
  created_at: string;
  expires_at: string;
  active: boolean;
  session_nonce?: string;
}

// ── API methods ──────────────────────────────────────────────────────────────

/** A named way a location looks (Day, Night, Dressed for the party), with its reference image. */
export interface LocationLook {
  id: string;
  name: string;
  imageAssetId: string | null;
}

export interface LocationEntry {
  id: string;
  name: string;
  fullName: string;
  /** What the audience sees: size, light, materials. */
  description: string;
  type: 'interior' | 'exterior' | 'both';
  address: string;
  notes: string;
  contact: string;
  availability: string;
  tags: string[];
  imageAssetIds: string[];
  /** Alt text of those pictures, by asset id (utils/altText). Absent = none described. */
  imageAlts?: AltTextMap;
  aliases: string[];
  /** How to say the name, for Table Read ("THLAN-vire" for LLANFAIR). Absent: read as written. */
  pronunciation?: string;
  /** The looks scenes choose between; a scene with none chosen shows the one its time of day names. */
  looks: LocationLook[];
  /** A map of the area, with the places on it. Absent = none. */
  map?: LocationMap;
  created_at: string;
  updated_at: string;
}

/** A picture of an area (a town plan, a fantasy world, a floor plan) with other locations pinned on it. */
export interface LocationMap {
  /** The project asset that shows the area. '' in an update takes the map off. */
  imageAssetId: string;
  pins: LocationPin[];
  /**
   * Action sequences played out on the picture. Empty once there are none left;
   * absent on a map from an app or server that does not know them.
   */
  sequences?: MapSequence[];
}

/** One run of events across a map: a fight, a chase, an escape. */
export interface MapSequence {
  id: string;
  name: string;
  /** In the order they happen; an event's number is its place here. */
  events: MapEvent[];
}

/** Something that happens at one spot of a map, placed as a pin is. */
export interface MapEvent {
  id: string;
  /** What happens. */
  text: string;
  /** The stable id of the scene it happens in (utils/beatScenes). Absent = none chosen. */
  sceneId?: string;
  x: number;
  y: number;
}

/** Where a location is on a map, as fractions of the picture from its top left corner. */
export interface LocationPin {
  locationId: string;
  x: number;
  y: number;
}

export interface DemoInfo {
  demo: boolean;
  message: string | null;
}

export const api = {
  // Demo mode
  getDemoInfo: () => request<DemoInfo>('/demo-info'),

  // Projects
  listProjects: () =>
    request<{ projects: ProjectInfo[] }>('/projects/').then((r) => r.projects),

  createProject: (name: string) =>
    request<ProjectInfo>('/projects/', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  getProject: (id: string) => request<ProjectInfo>(`/projects/${id}`),

  updateProject: (id: string, data: { name?: string; properties?: Partial<ProjectProperties>; color?: string; pinned?: boolean; sort_order?: number }) =>
    request<ProjectInfo>(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteProject: (id: string) =>
    request<{ message: string }>(`/projects/${id}`, { method: 'DELETE' }),

  reorderProjects: (items: Array<{ id: string; sort_order: number }>) =>
    request<{ message: string }>('/projects/reorder', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  // Scripts
  listScripts: (projectId: string, includePreview: boolean = false) =>
    request<ScriptMeta[]>(`/projects/${projectId}/scripts/${includePreview ? '?include_preview=true' : ''}`),

  // skipFileSync: desktop only — the write came from a linked file, so it must
  // not be written straight back to it (services/linkedFiles). Ignored elsewhere.
  createScript: (projectId: string, data: { title: string; content?: any; format?: string; skipFileSync?: boolean }) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/`, {
      method: 'POST',
      body: JSON.stringify(prepareScriptWrite(data)),
    }),

  getScript: (projectId: string, scriptId: string) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}`),

  saveScript: (projectId: string, scriptId: string, data: { title?: string; content?: Record<string, unknown>; color?: string; pinned?: boolean; sort_order?: number; allowEmptyBody?: boolean; skipFileSync?: boolean }) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'PUT',
      body: JSON.stringify(prepareScriptWrite(data)),
    }),

  reorderScripts: (projectId: string, items: Array<{ id: string; sort_order: number }>) =>
    request<{ message: string }>(`/projects/${projectId}/scripts/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  duplicateScript: (projectId: string, scriptId: string) =>
    request<ScriptResponse>(`/projects/${projectId}/scripts/${scriptId}/duplicate`, {
      method: 'POST',
    }),

  deleteScript: (projectId: string, scriptId: string) =>
    request<{ message: string }>(`/projects/${projectId}/scripts/${scriptId}`, {
      method: 'DELETE',
    }),

  // Versions (git-based)
  checkin: (projectId: string, message: string) =>
    request<VersionInfo>(`/projects/${projectId}/versions/checkin`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  getVersions: (projectId: string, scriptId?: string) => {
    const qs = scriptId ? `?script_id=${encodeURIComponent(scriptId)}` : '';
    return request<VersionInfo[]>(`/projects/${projectId}/versions/${qs}`);
  },

  getVersionDiff: (projectId: string, fromHash: string, toHash: string) =>
    request<DiffResponse>(
      `/projects/${projectId}/versions/diff?from_hash=${encodeURIComponent(fromHash)}&to_hash=${encodeURIComponent(toHash)}`
    ),

  getScriptAtVersion: (projectId: string, hash: string, scriptId: string) =>
    request<ScriptResponse>(
      `/projects/${projectId}/versions/${encodeURIComponent(hash)}/scripts/${encodeURIComponent(scriptId)}`
    ),

  restoreVersion: (projectId: string, hash: string) =>
    request<VersionInfo>(`/projects/${projectId}/versions/restore/${hash}`, {
      method: 'POST',
    }),

  /** Remove one checkpoint from the history; the scripts themselves are untouched. */
  deleteVersion: (projectId: string, hash: string) =>
    request<{ message: string }>(`/projects/${projectId}/versions/${encodeURIComponent(hash)}`, {
      method: 'DELETE',
    }),

  // Collaboration (routed to collab server, not Python backend)
  createCollabInvite: (projectId: string, scriptId: string, collaboratorName: string, role: string = 'editor', expiresInHours: number = 1, sessionNonce: string = '') =>
    collabServerRequest<CollabSession>('/api/collab/invite', {
      method: 'POST',
      body: JSON.stringify({ project_id: projectId, script_id: scriptId, collaborator_name: collaboratorName, role, expires_in_hours: expiresInHours, session_nonce: sessionNonce }),
    }),

  validateCollabSession: (token: string) =>
    collabServerRequest<CollabSession>(`/api/collab/session/${token}`),

  listCollabSessions: (projectId: string, scriptId: string) =>
    collabServerRequest<CollabSession[]>(`/api/collab/sessions/${projectId}/${scriptId}`),

  revokeCollabSession: (token: string) =>
    collabServerRequest<{ message: string }>(`/api/collab/session/${token}`, { method: 'DELETE' }),

  revokeAllCollabSessions: (projectId: string, scriptId: string) =>
    collabServerRequest<{ message: string }>(`/api/collab/sessions/${projectId}/${scriptId}`, { method: 'DELETE' }),

  // Assets
  listAssets: async (projectId: string): Promise<any[]> => {
    const data = await request<{ assets: any[] }>(`/projects/${projectId}/assets/`);
    return data.assets || [];
  },

  uploadAsset: async (projectId: string, file: File, tags: string[] = []): Promise<any> => {
    const formData = new FormData();
    formData.append('file', file);
    if (tags.length) formData.append('tags', tags.join(','));
    // Multipart — do NOT set Content-Type; the browser adds the boundary.
    const res = await authedFetch(`${getApiBase()}/projects/${projectId}/assets/upload`, {
      method: 'POST',
      body: formData,
      headers: { 'X-Device-Id': getDeviceId() },
    });
    if (!res.ok) await handleNonOkResponse(res, 'Upload');
    return res.json();
  },

  deleteAsset: async (projectId: string, assetId: string): Promise<void> => {
    await request<{ message: string }>(`/projects/${projectId}/assets/${assetId}`, { method: 'DELETE' });
  },

  updateAssetTags: async (projectId: string, assetId: string, tags: string[]): Promise<void> => {
    await request<any>(`/projects/${projectId}/assets/${assetId}/tags`, {
      method: 'PUT',
      body: JSON.stringify(tags),
    });
  },

  getAssetUrl: (projectId: string, assetId: string, _filename?: string): string => {
    return `${getApiBase().replace(/\/api$/, '')}/api/projects/${projectId}/assets/${assetId}`;
  },

  fetchLinkPreview: async (url: string): Promise<LinkPreview> => {
    return request<LinkPreview>('/link/preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  // Locations
  listLocations: async (projectId: string): Promise<LocationEntry[]> => {
    const data = await request<{ locations: LocationEntry[] }>(`/projects/${projectId}/locations/`);
    // Records written before a field existed come back without it.
    return sanitizeLocations(data);
  },

  createLocation: (projectId: string, data: Partial<LocationEntry> & { name: string }) =>
    request<LocationEntry>(`/projects/${projectId}/locations/`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateLocation: (projectId: string, locId: string, data: Partial<LocationEntry>) =>
    request<LocationEntry>(`/projects/${projectId}/locations/${locId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteLocation: (projectId: string, locId: string) =>
    request<{ message: string }>(`/projects/${projectId}/locations/${locId}`, {
      method: 'DELETE',
    }),

  discoverLocations: (projectId: string) =>
    request<{ discovered: number; locations: LocationEntry[] }>(
      `/projects/${projectId}/locations/discover`,
      { method: 'POST' },
    ),

  // Formatting templates
  listFormattingTemplates: () =>
    request<any[]>('/formatting-templates/'),

  createFormattingTemplate: (template: any) =>
    request<any>('/formatting-templates/', {
      method: 'POST',
      body: JSON.stringify(template),
    }),

  updateFormattingTemplate: (id: string, template: any) =>
    request<any>(`/formatting-templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(template),
    }),

  deleteFormattingTemplate: (id: string) =>
    request<any>(`/formatting-templates/${id}`, { method: 'DELETE' }),
};

// ── Local storage initialisation ────────────────────────────────────────────
// On Tauri (desktop + mobile) we use a local SQLite database instead of the
// Python HTTP backend. This eliminates the sidecar process, removes the
// localhost network attack surface, and gives instant startup.
//
// On web (no Tauri) this function is a no-op — the HTTP backend is used as-is.
//
// Must be called once before the React tree renders (see main.tsx).

export async function initStorage(): Promise<void> {
  const { setCompat } = await import('./compat');
  // Dynamic imports keep the Tauri/SQLite code out of web bundles.
  const { isTauri } = await import('./platform');
  const { useStorageStatusStore } = await import('../stores/storageStatusStore');

  if (!isTauri()) {
    setCompat('storage', 'Storage', 'primary',
      'HTTP API (Python backend)', 'localStorage (browser fallback)');
    useStorageStatusStore.getState().setMode('http');
    return;                                           // ← web: nothing changes
  }

  try {
    // Race the SQLite init against a generous timeout.  The timeout only
    // fires when Tauri IPC is fundamentally broken (e.g. older macOS
    // WKWebView).  Normal first-run migrations finish well under 15 s.
    // We clear the timer on success/failure to avoid an unhandled rejection.
    const { createLocalStorage } = await import('./local-storage');
    const localApi: Awaited<ReturnType<typeof createLocalStorage>> = await new Promise(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(
            'Tauri SQLite init timed out (15 s) — IPC may not work on this macOS version'
          )),
          15_000,
        );
        createLocalStorage()
          .then((api) => { clearTimeout(timer); resolve(api); })
          .catch((err) => { clearTimeout(timer); reject(err); });
      },
    );
    // Swap every method on the existing `api` object so all call-sites pick
    // up the local implementation automatically.
    Object.assign(api, localApi);
    setCompat('storage', 'Storage', 'primary',
      'Tauri SQLite (local database)', 'File-based fallback (AppData)');
    useStorageStatusStore.getState().setMode('sqlite');

    // ── Recovery: SQLite is back, drain anything that landed in the file
    //    fallback during a previous degraded session.  Never overwrites —
    //    duplicate names get a `(recovered)` suffix.  Runs in the background
    //    so it doesn't block app startup.
    void (async () => {
      try {
        const { migrateFileFallbackToSqlite } = await import('./file-fallback-recovery');
        const result = await migrateFileFallbackToSqlite(localApi);
        if (!result) return;
        const { showToast } = await import('../components/Toast');
        const counts = [
          result.projects ? t('messages:fallbackImport.project', { count: result.projects }) : null,
          result.scripts ? t('messages:fallbackImport.script', { count: result.scripts }) : null,
          result.assets ? t('messages:fallbackImport.asset', { count: result.assets }) : null,
          result.templates ? t('messages:fallbackImport.template', { count: result.templates }) : null,
        ].filter(Boolean).join(', ');
        if (result.errors.length === 0 && counts) {
          showToast(t('messages:fallbackImport.imported', { counts }), 'success');
        } else if (result.errors.length > 0) {
          console.error('[recovery] errors:', result.errors);
          showToast(
            t('messages:fallbackImport.importedWithErrors', { counts: counts || t('messages:fallbackImport.nothing'), failed: result.errors.length }),
            'error',
          );
        }
      } catch (recoveryErr) {
        console.error('[recovery] migration crashed:', recoveryErr);
      }
    })();
  } catch (err) {
    // Tauri SQLite failed.  Drop to the file-based fallback (index in
    // localStorage, content in $APPDATA/file-fallback/) — this gives us a
    // sane degraded mode without hitting the localStorage 5 MB cap.
    const sqliteReason = err instanceof Error
      ? `${err.name}: ${err.message}`
      : String(err);
    console.error('Tauri SQLite init failed, falling back to file storage:', err);
    try {
      const { createFileFallbackStorage } = await import('./file-fallback-storage');
      const fallbackApi = await createFileFallbackStorage();
      Object.assign(api, fallbackApi);
      setCompat('storage', 'Storage', 'fallback',
        'Tauri SQLite (local database)', 'File-based fallback (AppData)',
        sqliteReason);
      useStorageStatusStore.getState().setMode('file-fallback', sqliteReason);
    } catch (fileErr) {
      // Even the file fallback couldn't initialise (fs plugin disabled,
      // app-data dir not writable).  Drop to localStorage so something
      // works, but flag it loudly via the dialog.
      console.error('File fallback init also failed, dropping to localStorage:', fileErr);
      const { createFallbackStorage } = await import('./fallback-storage');
      const fallbackApi = createFallbackStorage();
      Object.assign(api, fallbackApi);
      const reason = `${sqliteReason}\n\nFile fallback also failed: ${
        fileErr instanceof Error ? fileErr.message : String(fileErr)
      }`;
      setCompat('storage', 'Storage', 'fallback',
        'Tauri SQLite (local database)', 'localStorage (browser fallback)',
        reason);
      useStorageStatusStore.getState().setMode('localstorage-fallback', reason);
    }
  }
}
