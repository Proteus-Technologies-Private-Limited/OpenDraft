import { uuid } from '../utils/uuid';
import { prepareReviewSave } from '../utils/reviewSave';
/**
 * Local storage implementation for Tauri (desktop + mobile).
 *
 * Mirrors every method exported by `api` in api.ts but reads/writes from
 * a local SQLite database + filesystem instead of the Python backend.
 *
 * This file is **only** imported dynamically when `isTauri()` is true,
 * so it is tree-shaken out of web builds.
 *
 * Key differences from the old mobile-storage.ts:
 * - Script content is stored in a separate `script_content` table
 * - Versioning uses delta commits (only changed scripts stored per version)
 * - Collaboration calls the remote collab server instead of throwing
 * - Link preview uses a Tauri command (Rust-side HTTP fetch)
 */

import { getDb, simpleHash } from './db';
import { isDestructiveEmptyOverwrite } from '../utils/docText';
import {
  mkdir,
  writeFile,
  readFile,
  remove,
  exists,
  BaseDirectory,
} from '@tauri-apps/plugin-fs';
import { convertFileSrc } from '@tauri-apps/api/core';
import { appDataDir } from '@tauri-apps/api/path';
import { getCollabWsUrl } from '../config';
import type {
  ProjectInfo,
  ProjectProperties,
  ScriptMeta,
  ScriptResponse,
  VersionInfo,
  DiffResponse,
  CollabSession,
  LinkPreview,
} from './api';
import { looksLikeTreatment, normalizeFormat } from '../utils/scriptFormat';
import { createLocationApi } from './localLocations';
import { cleanFirstLineIndents } from '../utils/firstLineIndent';
import { cleanLengthTarget } from '../utils/lengthTarget';
import { scriptFormatMeta } from '../utils/savedFormat';
import { parseTemplateDetails, serializeTemplateDetails } from '../utils/templateDetails';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Read the `force_break_before` column (JSON array of element ids). */
function parseForceBreakBefore(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : undefined;
  } catch {
    // Corrupt value — treat as "no forced breaks" rather than failing the load.
    return undefined;
  }
}

/** Read the `line_spacing` column: a positive number, or absent (standard). */
function parseLineSpacing(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseFloat(raw) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Line spacing for storage; NULL for standard or anything unreadable. */
function serializeLineSpacing(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value !== 1 ? value : null;
}

/** First-line indents for storage; NULL when there are none. */
function serializeFirstLineIndents(value: unknown): string | null {
  const clean = cleanFirstLineIndents(value);
  return clean ? JSON.stringify(clean) : null;
}

/** A length target for storage; NULL when there is none. */
function serializeLengthTarget(value: unknown): string | null {
  const clean = cleanLengthTarget(value);
  return clean ? JSON.stringify(clean) : null;
}

/** Serialize forced page-break element ids for storage; NULL when empty. */
function serializeForceBreakBefore(ids: unknown): string | null {
  if (!Array.isArray(ids) || ids.length === 0) return null;
  return JSON.stringify(ids.filter((x) => typeof x === 'string'));
}

function now(): string {
  return new Date().toISOString();
}

/**
 * A check-in's stored date: an ISO date at least 1 ms after the latest one, so
 * check-ins sort in the order they were written. An inherited script is looked
 * up in the check-ins strictly before its own, and a tie or an unreadable date
 * would hide it or put a check-in out of place.
 */
export function commitDate(date: string, latest?: string): string {
  const parsed = Date.parse(date);
  // An unreadable date, or one still to come (a clock set wrong where the
  // archive was made), is recorded as now: history never runs ahead of it.
  const at = Number.isNaN(parsed) ? Date.now() : Math.min(parsed, Date.now());
  const after = latest ? Date.parse(latest) + 1 : -Infinity;
  return new Date(Number.isNaN(after) ? at : Math.max(at, after)).toISOString();
}

/** A library file's name on disk: its id, and the extension of the name it came with. */
export function storedAssetName(id: string, name: string): string {
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1];
  return ext ? `${id}.${ext}` : id;
}

function shortHash(id: string): string {
  return id.slice(0, 7);
}

type Db = Awaited<ReturnType<typeof getDb>>;

/**
 * Overwrite the space that deleted rows leave behind (discussion #183).
 *
 * SQLite's DELETE only marks a row's pages as free: the text stays in the
 * database file, and in the WAL beside it, until something reuses the space.
 * `PRAGMA secure_delete` would zero them at delete time, but it is per
 * connection and the SQL plugin hands each statement to any connection in its
 * pool. VACUUM is database-wide: it rewrites every page and drops the free
 * ones, and the TRUNCATE checkpoint then copies that into the main file and
 * empties the WAL.
 *
 * Runs after the rows are already gone, so failing here does not undo the
 * delete. It is retried once (another pooled connection can briefly hold a
 * lock) and otherwise logged; the next delete erases whatever was left.
 */
async function eraseFreedSpace(db: Db, reason: string): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await db.execute('VACUUM');
      const [cp] = await db.select<Array<{ busy: number; log: number; checkpointed: number }>>(
        'PRAGMA wal_checkpoint(TRUNCATE)',
      );
      if (cp && cp.busy) {
        console.warn(`[local-storage] ${reason}: WAL still in use, it is emptied at the next checkpoint`, cp);
      }
      return;
    } catch (err) {
      if (attempt === 2) {
        console.error(`[local-storage] ${reason}: rows deleted but freed space could not be erased`, err);
        return;
      }
      console.warn(`[local-storage] ${reason}: erasing freed space failed, retrying`, err);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

const EMPTY_PROPS: ProjectProperties = {
  genre: '', logline: '', synopsis: '', author: '', contact: '',
  copyright: '', draft: '', language: 'en', format: 'screenplay',
  production_company: '', director: '', producer: '', status: '',
  target_length: '', notes: '',
  wga_registration: '', wga_registration_date: '',
  copyright_registration: '', copyright_year: '',
  agent_name: '', agent_contact: '',
  manager_name: '', manager_contact: '', comparables: '', bio: '',
  submissions: [],
};

/** Ensure the assets directory exists for a project. */
async function ensureAssetDir(projectId: string): Promise<string> {
  const dir = `assets/${projectId}`;
  if (!(await exists(dir, { baseDir: BaseDirectory.AppData }))) {
    await mkdir(dir, { baseDir: BaseDirectory.AppData, recursive: true });
  }
  return dir;
}

/**
 * Get the HTTP base URL for the collab server API.
 * Converts ws:// → http://, wss:// → https://
 */
function getCollabApiBase(): string {
  const wsUrl = getCollabWsUrl();
  return wsUrl.replace(/^ws(s?):\/\//, 'http$1://');
}

/**
 * Make an authenticated request to the collab server.
 * Uses platformFetch to bypass WebView mixed-content restrictions on Tauri.
 */
async function collabRequest<T>(path: string, options?: RequestInit): Promise<T> {
  // authedFetch attaches the access token (the collab server requires it for
  // write operations) and renews it on 401 — access tokens last minutes, so
  // an expired one is routine and must not sign the user out.
  const { authedFetch, sessionSurvivesUnauthorized } = await import('./authedFetch');
  const { useSettingsStore } = await import('../stores/settingsStore');
  const base = getCollabApiBase();
  const url = `${base}${path}`;

  console.log(`[collabRequest] ${options?.method || 'GET'} ${url}`);
  const res = await authedFetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`[collabRequest] ${url} → ${res.status}: ${detail}`);
    // Clear stale auth on 401 so the UI prompts for re-login — unless the
    // refresh failed for a transient reason and the session is still good.
    if (res.status === 401 && !sessionSurvivesUnauthorized()) {
      useSettingsStore.getState().clearCollabAuth();
    }
    throw new Error(`Collab API error ${res.status}: ${detail}`);
  }
  return res.json();
}

/**
 * Run one of the linked-file hooks (issue #135) without letting it fail the
 * write that triggered it. The library copy is already safe by the time these
 * run; a file that could not be written is recorded as pending by the hook.
 */
async function linkedFileHook(run: (lf: typeof import('./linkedFiles')) => Promise<void>): Promise<void> {
  try {
    const lf = await import('./linkedFiles');
    if (!lf.linkingSupported()) return;
    await run(lf);
  } catch (err) {
    console.error('[local-storage] linked-file update failed:', err);
  }
}

// ── Public factory ───────────────────────────────────────────────────────────

/**
 * Create the local storage object. Its shape exactly matches the `api`
 * export in api.ts so it can be used as a drop-in replacement.
 */
export async function createLocalStorage() {
  const db = await getDb();

  // Ensure the root assets directory exists
  if (!(await exists('assets', { baseDir: BaseDirectory.AppData }))) {
    await mkdir('assets', { baseDir: BaseDirectory.AppData, recursive: true });
  }

  // Resolve the app data dir once for asset URLs
  const baseDir = await appDataDir();

  // In-memory cache of asset ID → filename so getAssetUrl (sync) can resolve
  // the correct filename (with extension) even when only an asset ID is passed.
  const assetFilenameCache: Record<string, string> = {};
  const rows = await db.select<{ id: string; filename: string }[]>('SELECT id, filename FROM assets');
  for (const r of rows) assetFilenameCache[r.id] = r.filename;

  // The Location Database: one JSON list per project (see db.ts).
  const locationApi = createLocationApi({
    read: async (projectId) => {
      const found = await db.select<{ data: string }[]>(
        'SELECT data FROM project_locations WHERE project_id = $1',
        [projectId],
      );
      if (!found.length) return null;
      try {
        return JSON.parse(found[0].data);
      } catch (err) {
        // Unreadable — show an empty database rather than a panel that cannot open.
        console.warn(`[local-storage] locations for ${projectId} are unreadable:`, err);
        return null;
      }
    },
    write: async (projectId, locations) => {
      await db.execute(
        `INSERT INTO project_locations (project_id, data, updated_at) VALUES ($1, $2, $3)
         ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        [projectId, JSON.stringify(locations), now()],
      );
    },
    scriptDocs: async (projectId) => {
      const found = await db.select<{ id: string; content: string | null }[]>(
        `SELECT s.id, sc.content
         FROM scripts s
         JOIN script_content sc ON sc.script_id = s.id
         WHERE s.project_id = $1`,
        [projectId],
      );
      const docs: unknown[] = [];
      for (const r of found) {
        if (!r.content) continue;
        try {
          docs.push(JSON.parse(r.content));
        } catch (err) {
          // One unreadable script must not stop discovery in the others.
          console.warn(`[local-storage] skipping script ${r.id} in location discovery:`, err);
        }
      }
      return docs;
    },
  });

  const storage = {
    // ── Projects ───────────────────────────────────────────────────────────

    async listProjects(): Promise<ProjectInfo[]> {
      const rows = await db.select<any[]>(
        'SELECT * FROM projects ORDER BY updated_at DESC',
      );
      return rows.map(rowToProject);
    },

    async createProject(name: string): Promise<ProjectInfo> {
      const id = uuid();
      const ts = now();
      const props = JSON.stringify(EMPTY_PROPS);
      await db.execute(
        'INSERT INTO projects (id, name, properties, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)',
        [id, name, props, ts, ts],
      );
      return { id, name, created_at: ts, updated_at: ts, properties: { ...EMPTY_PROPS }, color: '', pinned: false, sort_order: 0 };
    },

    async getProject(id: string): Promise<ProjectInfo> {
      const rows = await db.select<any[]>(
        'SELECT * FROM projects WHERE id = $1',
        [id],
      );
      if (!rows.length) throw new Error(`Project not found: ${id}`);
      return rowToProject(rows[0]);
    },

    async updateProject(
      id: string,
      data: { name?: string; properties?: Partial<ProjectProperties>; color?: string; pinned?: boolean; sort_order?: number },
    ): Promise<ProjectInfo> {
      const existing = await storage.getProject(id);
      const name = data.name ?? existing.name;
      const props = data.properties
        ? { ...existing.properties, ...data.properties }
        : existing.properties;
      const color = data.color ?? existing.color;
      const pinned = data.pinned ?? existing.pinned;
      const sort_order = data.sort_order ?? existing.sort_order;
      const ts = now();
      await db.execute(
        'UPDATE projects SET name = $1, properties = $2, updated_at = $3, color = $4, pinned = $5, sort_order = $6 WHERE id = $7',
        [name, JSON.stringify(props), ts, color, pinned ? 1 : 0, sort_order, id],
      );
      return { ...existing, name, properties: props, color, pinned, sort_order, updated_at: ts };
    },

    async deleteProject(id: string): Promise<{ message: string }> {
      await db.execute('DELETE FROM script_content WHERE script_id IN (SELECT id FROM scripts WHERE project_id = $1)', [id]);
      await db.execute('DELETE FROM scripts WHERE project_id = $1', [id]);
      await db.execute('DELETE FROM version_scripts WHERE commit_id IN (SELECT id FROM version_commits WHERE project_id = $1)', [id]);
      await db.execute('DELETE FROM version_commits WHERE project_id = $1', [id]);
      await db.execute('DELETE FROM assets WHERE project_id = $1', [id]);
      await db.execute('DELETE FROM project_locations WHERE project_id = $1', [id]);
      // Its sync issues go with it: nothing left to retry or decide on.
      await db.execute('DELETE FROM device_sync_attempts WHERE project_id = $1', [id]);
      await db.execute('DELETE FROM projects WHERE id = $1', [id]);
      await linkedFileHook((lf) => lf.afterProjectDeleted(id));
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'deleted' };
    },

    async reorderProjects(
      items: Array<{ id: string; sort_order: number }>,
    ): Promise<{ message: string }> {
      for (const item of items) {
        await db.execute(
          'UPDATE projects SET sort_order = $1 WHERE id = $2',
          [item.sort_order, item.id],
        );
      }
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'ok' };
    },

    // ── Scripts ────────────────────────────────────────────────────────────

    async listScripts(projectId: string): Promise<ScriptMeta[]> {
      const rows = await db.select<any[]>(
        `SELECT id, project_id, title, page_count, size_bytes, created_at, updated_at,
                color, pinned, sort_order, format, template_id, template_for_series
         FROM scripts WHERE project_id = $1 ORDER BY created_at`,
        [projectId],
      );
      return rows.map(rowToScriptMeta);
    },

    async createScript(
      projectId: string,
      data: { title: string; content?: Record<string, unknown>; format?: string; skipFileSync?: boolean },
    ): Promise<ScriptResponse> {
      const id = uuid();
      const ts = now();
      const contentStr = data.content ? JSON.stringify(prepareReviewSave(data.content)) : null;
      const sizeBytes = contentStr ? new Blob([contentStr]).size : 0;
      const format = normalizeFormat(data.format);
      await db.execute(
        'INSERT INTO scripts (id, project_id, title, size_bytes, created_at, updated_at, format, template_id, template_for_series) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [id, projectId, data.title, sizeBytes, ts, ts, format, ...formatColumns(data.content)],
      );
      if (contentStr) {
        await db.execute(
          'INSERT INTO script_content (script_id, content) VALUES ($1, $2)',
          [id, contentStr],
        );
      }
      await db.execute('UPDATE projects SET updated_at = $1 WHERE id = $2', [ts, projectId]);
      if (!data.skipFileSync) {
        await linkedFileHook((lf) => lf.afterScriptCreated(projectId, {
          id, title: data.title, format, content: data.content ?? null,
        }));
      }
      return {
        meta: {
          id, title: data.title, author: '', format,
          created_at: ts, updated_at: ts, page_count: 0, size_bytes: sizeBytes,
          color: '', pinned: false, sort_order: 0, preview: '',
        },
        content: data.content ?? null,
      };
    },

    async getScript(projectId: string, scriptId: string): Promise<ScriptResponse> {
      const rows = await db.select<any[]>(
        `SELECT s.*, sc.content
         FROM scripts s
         LEFT JOIN script_content sc ON sc.script_id = s.id
         WHERE s.id = $1 AND s.project_id = $2`,
        [scriptId, projectId],
      );
      if (!rows.length) throw new Error(`Script not found: ${scriptId}`);
      const r = rows[0];
      return {
        meta: rowToScriptMeta(r),
        content: r.content ? JSON.parse(r.content) : null,
      };
    },

    async saveScript(
      projectId: string,
      scriptId: string,
      data: { title?: string; content?: Record<string, unknown>; color?: string; pinned?: boolean; sort_order?: number; allowEmptyBody?: boolean; skipFileSync?: boolean },
    ): Promise<ScriptResponse> {
      const existing = await storage.getScript(projectId, scriptId);
      const title = data.title ?? existing.meta.title;
      const content = prepareReviewSave(data.content ?? existing.content);

      // Data-loss guard: refuse to overwrite a script that has real (textful)
      // content with an empty/textless body. This is the last line of defence
      // against the blank-document bug, where a reset editor auto-saves an empty
      // doc over a full screenplay. Callers that intentionally clear a document
      // must pass `allowEmptyBody: true`.
      if (isDestructiveEmptyOverwrite(data.content, existing.content, data.allowEmptyBody)) {
        throw new Error(
          `Refusing to overwrite "${title}" with an empty document — the saved script has content but the ` +
          `incoming one has none. This guards against accidental data loss (the editor may have reset). ` +
          `If you really meant to clear it, delete the script instead.`,
        );
      }
      const contentStr = content ? JSON.stringify(content) : null;
      const sizeBytes = contentStr ? new Blob([contentStr]).size : 0;
      const color = data.color ?? existing.meta.color;
      const pinned = data.pinned ?? existing.meta.pinned;
      const sort_order = data.sort_order ?? existing.meta.sort_order;
      const ts = now();

      // Write content FIRST, then metadata. tauri-plugin-sql's pool means we
      // can't safely BEGIN/COMMIT across execute() calls, so we order writes
      // so a content failure leaves scripts.updated_at at the old value --
      // never a half-saved state where metadata advances but content didn't.
      const existingContent = await db.select<any[]>(
        'SELECT script_id FROM script_content WHERE script_id = $1', [scriptId]
      );
      if (existingContent.length > 0) {
        await db.execute(
          'UPDATE script_content SET content = $1 WHERE script_id = $2',
          [contentStr, scriptId],
        );
      } else if (contentStr) {
        await db.execute(
          'INSERT INTO script_content (script_id, content) VALUES ($1, $2)',
          [scriptId, contentStr],
        );
      }

      // Verify content actually persisted at the expected byte length. Catches
      // silent IPC truncation, driver-level write failures, and any other
      // class of error that returns success but doesn't land the bytes.
      // CAST AS BLOB so LENGTH() returns UTF-8 byte count, matching sizeBytes.
      if (contentStr) {
        const verify = await db.select<any[]>(
          'SELECT LENGTH(CAST(content AS BLOB)) AS bytes FROM script_content WHERE script_id = $1',
          [scriptId],
        );
        const persistedBytes = Number(verify[0]?.bytes ?? 0);
        if (persistedBytes !== sizeBytes) {
          throw new Error(
            `Save verification failed: expected ${sizeBytes} bytes in script_content, found ${persistedBytes}. ` +
            `Script "${title}" was NOT saved correctly. Try again, and if this persists please report the issue.`,
          );
        }
      }

      await db.execute(
        'UPDATE scripts SET title = $1, size_bytes = $2, updated_at = $3, color = $4, pinned = $5, sort_order = $6, template_id = $7, template_for_series = $8 WHERE id = $9',
        [title, sizeBytes, ts, color, pinned ? 1 : 0, sort_order, ...formatColumns(content), scriptId],
      );

      await db.execute('UPDATE projects SET updated_at = $1 WHERE id = $2', [ts, projectId]);

      const meta = { ...existing.meta, title, size_bytes: sizeBytes, updated_at: ts, color, pinned, sort_order, ...scriptFormatMeta(content) };
      // A pin or a colour is library-only; the file hears about the text and
      // the title (which names the file in a project folder).
      if (!data.skipFileSync && (data.content !== undefined || title !== existing.meta.title)) {
        await linkedFileHook((lf) => lf.afterScriptSaved(projectId, scriptId, {
          title,
          titleChanged: title !== existing.meta.title,
          contentChanged: data.content !== undefined,
          content: content as Record<string, unknown> | null,
          meta,
        }));
      }

      return { meta, content };
    },

    async deleteScript(
      projectId: string,
      scriptId: string,
    ): Promise<{ message: string }> {
      await db.execute('DELETE FROM script_content WHERE script_id = $1', [scriptId]);
      await db.execute('DELETE FROM scripts WHERE id = $1 AND project_id = $2', [scriptId, projectId]);
      await db.execute('UPDATE projects SET updated_at = $1 WHERE id = $2', [now(), projectId]);
      await linkedFileHook((lf) => lf.afterScriptDeleted(projectId, scriptId));
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'deleted' };
    },

    async reorderScripts(
      projectId: string,
      items: Array<{ id: string; sort_order: number }>,
    ): Promise<{ message: string }> {
      for (const item of items) {
        await db.execute(
          'UPDATE scripts SET sort_order = $1 WHERE id = $2 AND project_id = $3',
          [item.sort_order, item.id, projectId],
        );
      }
      // i18n-ignore status payload returned by the storage layer, never shown
      return { message: 'ok' };
    },

    async duplicateScript(
      projectId: string,
      scriptId: string,
    ): Promise<ScriptResponse> {
      const original = await storage.getScript(projectId, scriptId);
      const id = uuid();
      const ts = now();
      const contentStr = original.content ? JSON.stringify(original.content) : null;
      const sizeBytes = contentStr ? new Blob([contentStr]).size : 0;
      const title = `${original.meta.title} (Copy)`;

      await db.execute(
        'INSERT INTO scripts (id, project_id, title, size_bytes, created_at, updated_at, format, template_id, template_for_series) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
        [id, projectId, title, sizeBytes, ts, ts, normalizeFormat(original.meta.format), ...formatColumns(original.content)],
      );
      if (contentStr) {
        await db.execute(
          'INSERT INTO script_content (script_id, content) VALUES ($1, $2)',
          [id, contentStr],
        );
      }
      await db.execute('UPDATE projects SET updated_at = $1 WHERE id = $2', [ts, projectId]);
      await linkedFileHook((lf) => lf.afterScriptCreated(projectId, {
        id, title, format: normalizeFormat(original.meta.format),
        content: (original.content as Record<string, unknown> | null) ?? null,
      }));

      return {
        meta: {
          id, title, author: '', format: 'screenplay',
          created_at: ts, updated_at: ts, page_count: 0, size_bytes: sizeBytes,
          color: '', pinned: false, sort_order: 0, preview: '',
        },
        content: original.content,
      };
    },

    // ── Versions (delta-based) ────────────────────────────────────────────

    async checkin(projectId: string, message: string): Promise<VersionInfo> {
      const scripts = await db.select<Array<{ id: string; title: string; content: string | null }>>(
        `SELECT s.id, s.title, sc.content
         FROM scripts s
         LEFT JOIN script_content sc ON sc.script_id = s.id
         WHERE s.project_id = $1`,
        [projectId],
      );
      return storage._writeCommit(projectId, message, now(), scripts);
    },

    /**
     * Write a check-in brought in from a project archive, under its own date,
     * so the history reads as it did where it was made. Archives are written
     * oldest first, so each one is the latest when it arrives.
     */
    async importVersion(
      projectId: string,
      version: { message: string; date: string; scripts: Array<{ script_id: string; title: string; content: Record<string, unknown> | null }> },
    ): Promise<VersionInfo> {
      return storage._writeCommit(projectId, version.message, version.date, version.scripts.map((s) => ({
        id: s.script_id, title: s.title, content: s.content ? JSON.stringify(s.content) : '',
      })));
    },

    /** Every script at a check-in, as the project archive carries it. */
    async getVersionScripts(_projectId: string, hash: string) {
      return (await storage._resolveVersionScripts(hash)).map((s) => {
        let content: Record<string, unknown> | null = null;
        try { content = s.content ? JSON.parse(s.content) : null; } catch { /* invalid JSON */ }
        return { script_id: s.script_id, title: s.title, content };
      });
    },

    /**
     * Internal: record a check-in of `scripts`. A script whose text is the
     * same as at the latest check-in before it is stored as `inherited`.
     */
    async _writeCommit(
      projectId: string,
      message: string,
      ts: string,
      scripts: Array<{ id: string; title: string; content: string | null }>,
    ): Promise<VersionInfo> {
      // Get the latest commit to compare against
      const lastCommits = await db.select<any[]>(
        `SELECT id, created_at FROM version_commits WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [projectId],
      );
      const lastCommitId = lastCommits.length > 0 ? lastCommits[0].id : null;
      const date = commitDate(ts, lastCommits[0]?.created_at);

      // Get previous script hashes if there's a previous commit
      const prevHashes = new Map<string, string>();
      if (lastCommitId) {
        const prevScripts = await db.select<any[]>(
          `SELECT script_id, content_hash FROM version_scripts WHERE commit_id = $1`,
          [lastCommitId],
        );
        for (const ps of prevScripts) {
          prevHashes.set(ps.script_id, ps.content_hash);
        }
      }

      const commitId = uuid();

      await db.execute(
        'INSERT INTO version_commits (id, project_id, message, created_at) VALUES ($1, $2, $3, $4)',
        [commitId, projectId, message, date],
      );

      // No BEGIN/COMMIT across execute() calls (see saveScript): a check-in
      // missing some of its scripts is taken out again instead, its rows with it.
      try {
        for (const s of scripts) {
          const contentStr = s.content || '';
          const hash = await simpleHash(contentStr);
          const prevHash = prevHashes.get(s.id) || '';
          const inherited = (prevHash === hash && lastCommitId) ? 1 : 0;

          const vsId = uuid();
          await db.execute(
            `INSERT INTO version_scripts (id, commit_id, script_id, title, content, content_hash, inherited)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [vsId, commitId, s.id, s.title, inherited ? null : contentStr, hash, inherited],
          );
        }
      } catch (err) {
        await db.execute('DELETE FROM version_scripts WHERE commit_id = $1', [commitId]).catch(() => {});
        await db.execute('DELETE FROM version_commits WHERE id = $1', [commitId]).catch(() => {});
        throw err;
      }

      return { hash: commitId, short_hash: shortHash(commitId), message, date };
    },

    async getVersions(projectId: string, scriptId?: string): Promise<VersionInfo[]> {
      const rows = await db.select<any[]>(
        'SELECT id, message, created_at FROM version_commits WHERE project_id = $1 ORDER BY created_at DESC',
        [projectId],
      );
      const all: VersionInfo[] = rows.map((r: any) => ({
        hash: r.id,
        short_hash: shortHash(r.id),
        message: r.message,
        date: r.created_at,
      }));
      if (!scriptId) return all;
      const filtered: VersionInfo[] = [];
      for (const v of all) {
        const scripts = await storage._resolveVersionScripts(v.hash);
        if (scripts.some((s) => s.script_id === scriptId)) filtered.push(v);
      }
      return filtered;
    },

    async getVersionDiff(
      _projectId: string,
      fromHash: string,
      toHash: string,
    ): Promise<DiffResponse> {
      // Get scripts for both versions
      const [fromScripts, toScripts] = await Promise.all([
        storage._resolveVersionScripts(fromHash),
        storage._resolveVersionScripts(toHash),
      ]);

      const fromMap = new Map(fromScripts.map(s => [s.script_id, s]));
      const toMap = new Map(toScripts.map(s => [s.script_id, s]));
      const allIds = new Set([...fromMap.keys(), ...toMap.keys()]);

      const lines: string[] = [];

      for (const sid of allIds) {
        const from = fromMap.get(sid);
        const to = toMap.get(sid);
        const title = to?.title || from?.title || sid;

        if (!from && to) {
          lines.push(`+++ New script: ${title}`);
        } else if (from && !to) {
          lines.push(`--- Deleted script: ${title}`);
        } else if (from && to && from.content_hash !== to.content_hash) {
          lines.push(`--- ${title}`);
          lines.push(`+++ ${title}`);
          lines.push('@@ modified @@');

          // Only do line diff if we have content
          const fromContent = from.content || '';
          const toContent = to.content || '';
          const fLines = fromContent.split('\n');
          const tLines = toContent.split('\n');
          const maxLen = Math.max(fLines.length, tLines.length);
          for (let i = 0; i < maxLen; i++) {
            if (fLines[i] !== tLines[i]) {
              if (fLines[i]) lines.push(`-${fLines[i]}`);
              if (tLines[i]) lines.push(`+${tLines[i]}`);
            }
          }
        }
      }

      return {
        diff: lines.join('\n') || 'No differences found.',
        from_hash: fromHash,
        to_hash: toHash,
      };
    },

    async getScriptAtVersion(
      _projectId: string,
      hash: string,
      scriptId: string,
    ): Promise<ScriptResponse> {
      const scripts = await storage._resolveVersionScripts(hash);
      const found = scripts.find(s => s.script_id === scriptId);
      if (!found) throw new Error(`Script ${scriptId} not found in version ${hash}`);

      let content = null;
      if (found.content) {
        try { content = JSON.parse(found.content); } catch { /* invalid JSON */ }
      }

      return {
        meta: {
          id: found.script_id, title: found.title, author: '',
          format: looksLikeTreatment(content) ? 'treatment' : 'screenplay',
          created_at: '', updated_at: '', page_count: 0, size_bytes: 0,
          color: '', pinned: false, sort_order: 0, preview: '',
        },
        content,
      };
    },

    async restoreVersion(
      projectId: string,
      hash: string,
    ): Promise<VersionInfo> {
      // Verify the commit exists
      const commits = await db.select<any[]>(
        'SELECT * FROM version_commits WHERE id = $1 AND project_id = $2',
        [hash, projectId],
      );
      if (!commits.length) throw new Error(`Version not found: ${hash}`);

      // Resolve all scripts at this version (handles inherited content)
      const versionScripts = await storage._resolveVersionScripts(hash);
      const ts = now();

      // Versions record no format; keep each script's own across the restore.
      const formatRows = await db.select<Array<{ id: string; format: string | null }>>(
        'SELECT id, format FROM scripts WHERE project_id = $1',
        [projectId],
      );
      const formats = new Map(formatRows.map((r) => [r.id, r.format]));

      // Delete current scripts and content
      await db.execute(
        'DELETE FROM script_content WHERE script_id IN (SELECT id FROM scripts WHERE project_id = $1)',
        [projectId],
      );
      await db.execute('DELETE FROM scripts WHERE project_id = $1', [projectId]);

      // Re-insert from version
      for (const s of versionScripts) {
        const sizeBytes = s.content ? new Blob([s.content]).size : 0;
        let format = formats.get(s.script_id);
        let content: Record<string, unknown> | null = null;
        if (s.content) {
          try { content = JSON.parse(s.content); } catch { /* keep the defaults */ }
        }
        if (!format && content) format = looksLikeTreatment(content) ? 'treatment' : null;
        await db.execute(
          'INSERT INTO scripts (id, project_id, title, size_bytes, created_at, updated_at, format, template_id, template_for_series) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
          [s.script_id, projectId, s.title, sizeBytes, ts, ts, normalizeFormat(format), ...formatColumns(content)],
        );
        if (s.content) {
          await db.execute(
            'INSERT INTO script_content (script_id, content) VALUES ($1, $2)',
            [s.script_id, s.content],
          );
        }
      }

      await db.execute('UPDATE projects SET updated_at = $1 WHERE id = $2', [ts, projectId]);
      await linkedFileHook((lf) => lf.afterVersionRestored(projectId));

      return {
        hash,
        short_hash: shortHash(hash),
        message: commits[0].message,
        date: commits[0].created_at,
      };
    },

    /**
     * Delete one version checkpoint (discussion #183).
     *
     * Versions are stored as deltas: a script unchanged since the previous
     * checkpoint is saved as `inherited` and resolved by walking back to the
     * last checkpoint that holds its content. Dropping that checkpoint would
     * silently hand every later inherited row an older text, so before the
     * delete, the next checkpoint of each script whose content lives here is
     * given that content outright. The writes are ordered so that stopping
     * half way leaves every version still resolving to the right text — no
     * BEGIN/COMMIT across execute() calls here.
     */
    async deleteVersion(projectId: string, hash: string): Promise<{ message: string }> {
      const commits = await db.select<Array<{ id: string; created_at: string }>>(
        'SELECT id, created_at FROM version_commits WHERE id = $1 AND project_id = $2',
        [hash, projectId],
      );
      if (!commits.length) throw new Error(`Version not found: ${hash}`);
      const createdAt = commits[0].created_at;

      const ownRows = await db.select<Array<{ script_id: string; content: string | null; inherited: number }>>(
        'SELECT script_id, content, inherited FROM version_scripts WHERE commit_id = $1',
        [hash],
      );
      for (const row of ownRows) {
        if (row.inherited) continue; // later rows already resolve past this one
        const next = await db.select<Array<{ id: string; inherited: number }>>(
          `SELECT vs.id, vs.inherited FROM version_scripts vs
           JOIN version_commits vc ON vc.id = vs.commit_id
           WHERE vs.script_id = $1 AND vc.project_id = $2 AND vc.created_at > $3
           ORDER BY vc.created_at ASC
           LIMIT 1`,
          [row.script_id, projectId, createdAt],
        );
        if (next.length && next[0].inherited) {
          await db.execute(
            'UPDATE version_scripts SET content = $1, inherited = 0 WHERE id = $2',
            [row.content || '', next[0].id],
          );
        }
      }

      await db.execute('DELETE FROM version_scripts WHERE commit_id = $1', [hash]);
      await db.execute('DELETE FROM version_commits WHERE id = $1', [hash]);
      await eraseFreedSpace(db, `delete version ${shortHash(hash)}`);
      return { message: `Deleted version ${shortHash(hash)}` };
    },

    /**
     * Internal: resolve all scripts at a given commit, walking back through
     * inherited references to find the actual content.
     */
    async _resolveVersionScripts(commitId: string): Promise<Array<{
      script_id: string;
      title: string;
      content: string;
      content_hash: string;
    }>> {
      const vsRows = await db.select<any[]>(
        'SELECT * FROM version_scripts WHERE commit_id = $1',
        [commitId],
      );

      const result: Array<{ script_id: string; title: string; content: string; content_hash: string }> = [];

      for (const vs of vsRows) {
        if (!vs.inherited) {
          // Content stored directly
          result.push({
            script_id: vs.script_id,
            title: vs.title,
            content: vs.content || '',
            content_hash: vs.content_hash,
          });
        } else {
          // Walk backwards through commits to find the actual content
          const content = await storage._resolveInheritedContent(vs.script_id, commitId);
          result.push({
            script_id: vs.script_id,
            title: vs.title,
            content,
            content_hash: vs.content_hash,
          });
        }
      }

      return result;
    },

    /**
     * Walk backwards through version commits to find the most recent
     * non-inherited content for a script.
     */
    async _resolveInheritedContent(scriptId: string, beforeCommitId: string): Promise<string> {
      // Get the commit's created_at for ordering
      const commitRows = await db.select<any[]>(
        'SELECT project_id, created_at FROM version_commits WHERE id = $1',
        [beforeCommitId],
      );
      if (!commitRows.length) return '';

      const { project_id, created_at } = commitRows[0];

      // Find earlier commits with actual content for this script
      const rows = await db.select<any[]>(
        `SELECT vs.content FROM version_scripts vs
         JOIN version_commits vc ON vc.id = vs.commit_id
         WHERE vs.script_id = $1
           AND vc.project_id = $2
           AND vc.created_at < $3
           AND vs.inherited = 0
         ORDER BY vc.created_at DESC
         LIMIT 1`,
        [scriptId, project_id, created_at],
      );

      return rows.length > 0 ? (rows[0].content || '') : '';
    },

    // ── Collaboration (via remote collab server) ──────────────────────────

    async createCollabInvite(
      projectId: string,
      scriptId: string,
      collaboratorName: string,
      role: string = 'editor',
      expiresInHours: number = 1,
      sessionNonce: string = '',
    ): Promise<CollabSession> {
      return collabRequest<CollabSession>('/api/collab/invite', {
        method: 'POST',
        body: JSON.stringify({
          project_id: projectId,
          script_id: scriptId,
          collaborator_name: collaboratorName,
          role,
          expires_in_hours: expiresInHours,
          session_nonce: sessionNonce,
        }),
      });
    },

    async validateCollabSession(token: string): Promise<CollabSession> {
      return collabRequest<CollabSession>(`/api/collab/session/${token}`);
    },

    async listCollabSessions(projectId: string, scriptId: string): Promise<CollabSession[]> {
      return collabRequest<CollabSession[]>(`/api/collab/sessions/${projectId}/${scriptId}`);
    },

    async revokeCollabSession(token: string): Promise<{ message: string }> {
      return collabRequest<{ message: string }>(`/api/collab/session/${token}`, { method: 'DELETE' });
    },

    async revokeAllCollabSessions(projectId: string, scriptId: string): Promise<{ message: string }> {
      return collabRequest<{ message: string }>(`/api/collab/sessions/${projectId}/${scriptId}`, { method: 'DELETE' });
    },

    // ── Assets ─────────────────────────────────────────────────────────────

    async listAssets(projectId: string): Promise<any[]> {
      const rows = await db.select<any[]>(
        'SELECT * FROM assets WHERE project_id = $1 ORDER BY created_at DESC',
        [projectId],
      );
      return rows.map((r: any) => ({
        id: r.id,
        filename: r.filename,
        original_name: r.original_name,
        mime_type: r.mime_type,
        size_bytes: r.size_bytes,
        tags: JSON.parse(r.tags || '[]'),
        created_at: r.created_at,
      }));
    },

    async uploadAsset(
      projectId: string,
      file: File,
      tags: string[] = [],
    ): Promise<any> {
      const id = uuid();
      const filename = storedAssetName(id, file.name);
      const ts = now();

      const dir = await ensureAssetDir(projectId);
      const buffer = new Uint8Array(await file.arrayBuffer());
      await writeFile(`${dir}/${filename}`, buffer, {
        baseDir: BaseDirectory.AppData,
      });

      await db.execute(
        'INSERT INTO assets (id, project_id, filename, original_name, mime_type, size_bytes, tags, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [id, projectId, filename, file.name, file.type || 'application/octet-stream', file.size, JSON.stringify(tags), ts],
      );

      assetFilenameCache[id] = filename;

      return {
        id,
        filename,
        original_name: file.name,
        mime_type: file.type || 'application/octet-stream',
        size_bytes: file.size,
        tags,
        created_at: ts,
      };
    },

    /**
     * Write an asset back under its ORIGINAL id.
     *
     * Used when restoring a backup: the document refers to images by `assetId`,
     * so re-importing under a fresh id (as `uploadAsset` does) would leave every
     * image in the restored script broken. Existing rows are left alone — if
     * the asset is already present, the bytes on disk are the same ones.
     */
    async importAsset(
      projectId: string,
      asset: { id: string; filename: string; mime_type: string; bytes: Uint8Array; original_name?: string; tags?: string[] },
    ): Promise<string> {
      const existing = await db.select<any[]>(
        'SELECT filename FROM assets WHERE id = $1 AND project_id = $2',
        [asset.id, projectId],
      );
      // Named by id, as an upload is: a name from elsewhere could reach outside
      // the folder or land on another file of the same name.
      const filename: string = existing[0]?.filename ?? storedAssetName(asset.id, asset.filename);

      const dir = await ensureAssetDir(projectId);
      await writeFile(`${dir}/${filename}`, asset.bytes, {
        baseDir: BaseDirectory.AppData,
      });

      if (existing.length === 0) {
        await db.execute(
          'INSERT INTO assets (id, project_id, filename, original_name, mime_type, size_bytes, tags, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [
            asset.id, projectId, filename, asset.original_name || asset.filename,
            asset.mime_type || 'application/octet-stream',
            asset.bytes.byteLength, JSON.stringify(asset.tags ?? []), now(),
          ],
        );
      }
      assetFilenameCache[asset.id] = filename;
      return filename;
    },

    async getAssetBytes(projectId: string, assetId: string): Promise<Uint8Array> {
      const rows = await db.select<any[]>(
        'SELECT filename FROM assets WHERE id = $1 AND project_id = $2',
        [assetId, projectId],
      );
      if (!rows.length) throw new Error(`Asset not found: ${assetId}`);
      return readFile(`assets/${projectId}/${rows[0].filename}`, {
        baseDir: BaseDirectory.AppData,
      });
    },

    async updateAssetTags(
      projectId: string,
      assetId: string,
      tags: string[],
    ): Promise<void> {
      await db.execute(
        'UPDATE assets SET tags = $1 WHERE id = $2 AND project_id = $3',
        [JSON.stringify(tags), assetId, projectId],
      );
    },

    getAssetUrl: (projectId: string, assetId: string, filename?: string): string => {
      const fn = filename || assetFilenameCache[assetId] || assetId;
      const filePath = `${baseDir}/assets/${projectId}/${fn}`;
      return convertFileSrc(filePath);
    },

    async deleteAsset(projectId: string, assetId: string): Promise<void> {
      const rows = await db.select<any[]>(
        'SELECT filename FROM assets WHERE id = $1 AND project_id = $2',
        [assetId, projectId],
      );
      if (rows.length) {
        const path = `assets/${projectId}/${rows[0].filename}`;
        if (await exists(path, { baseDir: BaseDirectory.AppData })) {
          await remove(path, { baseDir: BaseDirectory.AppData });
        }
      }
      await db.execute(
        'DELETE FROM assets WHERE id = $1 AND project_id = $2',
        [assetId, projectId],
      );
      delete assetFilenameCache[assetId];
    },

    // ── Locations ─────────────────────────────────────────────────────────

    ...locationApi,

    // ── Link preview (via Tauri command) ──────────────────────────────────

    async fetchLinkPreview(url: string): Promise<LinkPreview> {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke<LinkPreview>('fetch_link_preview', { url });
      } catch {
        // Fallback: return minimal preview with just the URL
        return { url, title: '', description: '', image: '', site_name: '' };
      }
    },

    // ── Formatting templates ──────────────────────────────────────────────

    async listFormattingTemplates(): Promise<any[]> {
      const rows = await db.select<any[]>(
        `SELECT * FROM formatting_templates ORDER BY name`,
      );
      return rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        mode: r.mode,
        rules: JSON.parse(r.rules),
        forceBreakBefore: parseForceBreakBefore(r.force_break_before),
        ...(parseLineSpacing(r.line_spacing) !== undefined ? { lineSpacing: parseLineSpacing(r.line_spacing) } : {}),
        ...(cleanFirstLineIndents(r.first_line_indent) ? { firstLineIndent: cleanFirstLineIndents(r.first_line_indent) } : {}),
        ...(cleanLengthTarget(r.length_target) ? { lengthTarget: cleanLengthTarget(r.length_target) } : {}),
        ...(Number(r.scene_letters) === 1 ? { sceneLetters: true } : {}),
        ...parseTemplateDetails(r.details, JSON.parse(r.rules)),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },

    async createFormattingTemplate(template: any): Promise<void> {
      await db.execute(
        `INSERT INTO formatting_templates (id, name, description, mode, rules, force_break_before, line_spacing, first_line_indent, length_target, scene_letters, details, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          template.id,
          template.name,
          template.description,
          template.mode,
          JSON.stringify(template.rules),
          serializeForceBreakBefore(template.forceBreakBefore),
          serializeLineSpacing(template.lineSpacing),
          serializeFirstLineIndents(template.firstLineIndent),
          serializeLengthTarget(template.lengthTarget),
          template.sceneLetters === true ? 1 : null,
          serializeTemplateDetails(template),
          template.createdAt,
          template.updatedAt,
        ],
      );
    },

    async updateFormattingTemplate(id: string, template: any): Promise<void> {
      await db.execute(
        `UPDATE formatting_templates SET name = $1, description = $2, mode = $3, rules = $4, force_break_before = $5, line_spacing = $6, first_line_indent = $7, length_target = $8, scene_letters = $9, details = $10, updated_at = $11 WHERE id = $12`,
        [
          template.name,
          template.description,
          template.mode,
          JSON.stringify(template.rules),
          serializeForceBreakBefore(template.forceBreakBefore),
          serializeLineSpacing(template.lineSpacing),
          serializeFirstLineIndents(template.firstLineIndent),
          serializeLengthTarget(template.lengthTarget),
          template.sceneLetters === true ? 1 : null,
          serializeTemplateDetails(template),
          template.updatedAt,
          id,
        ],
      );
    },

    async deleteFormattingTemplate(id: string): Promise<void> {
      await db.execute(`DELETE FROM formatting_templates WHERE id = $1`, [id]);
    },

    // ── Recovery hook ─────────────────────────────────────────────────────
    // Used by file-fallback-recovery.ts to re-insert an asset row that
    // already had its file copied into place.  Not part of the public api
    // surface — flagged with `_` for that reason.
    async _registerImportedAsset(meta: {
      id: string;
      project_id: string;
      filename: string;
      original_name: string;
      mime_type: string;
      size_bytes: number;
      tags: string[];
      created_at: string;
    }): Promise<void> {
      await db.execute(
        'INSERT OR REPLACE INTO assets (id, project_id, filename, original_name, mime_type, size_bytes, tags, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [
          meta.id,
          meta.project_id,
          meta.filename,
          meta.original_name,
          meta.mime_type,
          meta.size_bytes,
          JSON.stringify(meta.tags || []),
          meta.created_at,
        ],
      );
      assetFilenameCache[meta.id] = meta.filename;
    },
  };

  return storage;
}

// ── Row mappers ──────────────────────────────────────────────────────────────

function rowToProject(r: any): ProjectInfo {
  return {
    id: r.id,
    name: r.name,
    created_at: r.created_at,
    updated_at: r.updated_at,
    properties: JSON.parse(r.properties || '{}'),
    color: r.color || '',
    pinned: !!r.pinned,
    sort_order: r.sort_order ?? 0,
  };
}

/** The `template_id` and `template_for_series` columns of a script with this content. */
function formatColumns(content: unknown): [string | null, number] {
  const { template_id, template_for_series } = scriptFormatMeta(content);
  return [template_id, template_for_series ? 1 : 0];
}

function rowToScriptMeta(r: any): ScriptMeta {
  return {
    id: r.id,
    title: r.title,
    author: '',
    format: normalizeFormat(r.format),
    created_at: r.created_at,
    updated_at: r.updated_at,
    page_count: r.page_count ?? 0,
    size_bytes: r.size_bytes ?? 0,
    color: r.color || '',
    pinned: !!r.pinned,
    sort_order: r.sort_order ?? 0,
    preview: '',
    template_id: r.template_id ?? null,
    template_for_series: !!r.template_for_series,
  };
}
