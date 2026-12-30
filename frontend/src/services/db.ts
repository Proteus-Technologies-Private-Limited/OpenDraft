/**
 * Local SQLite database for Tauri (desktop + mobile).
 *
 * Provides the same data model as the Python backend but backed by a
 * single SQLite file stored in the app's data directory.
 *
 * This module is only imported dynamically on Tauri platforms — the web
 * build never loads it.
 */

import Database from '@tauri-apps/plugin-sql';
import { looksLikeTreatment } from '../utils/scriptFormat';

let _db: Database | null = null;

/** Open (or create) the local SQLite database and run migrations. */
export async function getDb(): Promise<Database> {
  if (_db) return _db;
  _db = await Database.load('sqlite:opendraft.db');
  await applyPragmas(_db);
  await migrate(_db);
  return _db;
}

/**
 * Apply SQLite PRAGMAs that improve durability and concurrency, especially
 * on Windows where the default rollback journal can be corrupted by AV
 * scanners or cloud-sync (OneDrive) touching the .db-journal file mid-write.
 *
 * journal_mode and synchronous persist on the database file itself, so even
 * if a later pool connection skips this call, WAL mode still applies. The
 * busy_timeout is connection-local but harmless if not propagated.
 */
async function applyPragmas(db: Database): Promise<void> {
  try {
    await db.execute('PRAGMA journal_mode = WAL');
    await db.execute('PRAGMA synchronous = NORMAL');
    await db.execute('PRAGMA busy_timeout = 5000');
    await db.execute('PRAGMA foreign_keys = ON');
  } catch (err) {
    // Don't block startup if a PRAGMA fails; log so we can see it in devtools.
    console.warn('[db] PRAGMA configuration failed:', err);
  }
}

async function migrate(db: Database): Promise<void> {
  // ── Core tables ───────────────────────────────────────────────────────────

  await db.execute(`
    CREATE TABLE IF NOT EXISTS projects (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      properties    TEXT NOT NULL DEFAULT '{}',
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL,
      color         TEXT NOT NULL DEFAULT '',
      pinned        INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL DEFAULT 0
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS scripts (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title         TEXT NOT NULL,
      page_count    INTEGER NOT NULL DEFAULT 0,
      size_bytes    INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL,
      color         TEXT NOT NULL DEFAULT '',
      pinned        INTEGER NOT NULL DEFAULT 0,
      sort_order    INTEGER NOT NULL DEFAULT 0
    );
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_scripts_project ON scripts(project_id);
  `);

  // Script content stored separately so list queries stay fast.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS script_content (
      script_id     TEXT PRIMARY KEY REFERENCES scripts(id) ON DELETE CASCADE,
      content       TEXT
    );
  `);

  // Keep the device project and its cloud counterpart distinct. Stopping sync
  // disables the relationship while retaining its last acknowledged bases.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_project_sync (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      binding_id TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      generation TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0,
      last_synced INTEGER NOT NULL DEFAULT 0
    );
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_script_sync (
      project_id TEXT NOT NULL REFERENCES device_project_sync(project_id) ON DELETE CASCADE,
      script_id TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      cloud_revision TEXT NOT NULL,
      device_updated TEXT NOT NULL,
      cloud_updated TEXT NOT NULL,
      deleted TEXT NOT NULL DEFAULT '',
      sending_hash TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (project_id, script_id)
    );
  `);
  // A tombstone ('device' or 'cloud') records a screenplay deleted on one side
  // and deliberately not propagated, so it settles instead of reading as a
  // conflict. sending_hash is the body of an upload that may have been applied
  // without its reply arriving.
  const baseCols = await db.select<{ name: string }[]>(`PRAGMA table_info(device_script_sync)`);
  for (const column of ['deleted', 'sending_hash']) {
    if (!baseCols.some(c => c.name === column)) {
      await db.execute(`ALTER TABLE device_script_sync ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  }
  // The acknowledged body itself (JSON), the common ancestor for a three-way
  // merge when the screenplay then changes on both sides. NULL on rows written
  // before merging existed; those fall back to asking about every difference.
  for (const column of ['base_content', 'base_title']) {
    if (!baseCols.some(c => c.name === column)) {
      await db.execute(`ALTER TABLE device_script_sync ADD COLUMN ${column} TEXT`);
    }
  }
  // Project-level sync (details, locations, pictures): what was last agreed
  // with the cloud, as JSON, for the same three-way merge.
  const projectSyncCols = await db.select<{ name: string }[]>(`PRAGMA table_info(device_project_sync)`);
  for (const column of ['details_base', 'locations_base', 'locations_revision', 'assets_synced']) {
    if (!projectSyncCols.some(c => c.name === column)) {
      await db.execute(`ALTER TABLE device_project_sync ADD COLUMN ${column} TEXT`);
    }
  }

  // One row per item that failed to sync and is waiting for another try, or for
  // the writer's decision (services/syncAttempts). Kept with the sync bases so a
  // restart does not reset the count.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_sync_attempts (
      project_id TEXT NOT NULL REFERENCES device_project_sync(project_id) ON DELETE CASCADE,
      item TEXT NOT NULL,
      kind TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_try INTEGER NOT NULL DEFAULT 0,
      next_try INTEGER NOT NULL DEFAULT 0,
      problem TEXT NOT NULL DEFAULT '',
      kept INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (project_id, item)
    );
  `);

  // ── Delta versioning ──────────────────────────────────────────────────────
  // Each commit only stores scripts that changed. Unchanged scripts are
  // referenced by setting inherited=1 (content is NULL).

  await db.execute(`
    CREATE TABLE IF NOT EXISTS version_commits (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      message       TEXT NOT NULL,
      created_at    TEXT NOT NULL
    );
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_version_commits_project
      ON version_commits(project_id, created_at DESC);
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS version_scripts (
      id            TEXT PRIMARY KEY,
      commit_id     TEXT NOT NULL REFERENCES version_commits(id) ON DELETE CASCADE,
      script_id     TEXT NOT NULL,
      title         TEXT NOT NULL,
      content       TEXT,
      content_hash  TEXT NOT NULL DEFAULT '',
      inherited     INTEGER NOT NULL DEFAULT 0
    );
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_version_scripts_commit
      ON version_scripts(commit_id);
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_version_scripts_script
      ON version_scripts(script_id, commit_id);
  `);

  // ── Assets ────────────────────────────────────────────────────────────────

  await db.execute(`
    CREATE TABLE IF NOT EXISTS assets (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      filename      TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type     TEXT NOT NULL DEFAULT 'application/octet-stream',
      size_bytes    INTEGER NOT NULL DEFAULT 0,
      tags          TEXT NOT NULL DEFAULT '[]',
      created_at    TEXT NOT NULL
    );
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_assets_project ON assets(project_id);
  `);

  // ── Formatting templates ───────────────────────────────────────────────────

  await db.execute(`
    CREATE TABLE IF NOT EXISTS formatting_templates (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      description   TEXT NOT NULL DEFAULT '',
      mode          TEXT NOT NULL DEFAULT 'enforce',
      rules         TEXT NOT NULL,
      -- JSON array of element ids that must start on a new page (may be NULL)
      force_break_before TEXT DEFAULT NULL,
      -- Script-wide line spacing (1 = standard; NULL = standard)
      line_spacing  REAL DEFAULT NULL,
      -- JSON object: element id -> first-line indent in inches (NULL = none)
      first_line_indent TEXT DEFAULT NULL,
      -- 1 when scenes are lettered A, B, C (FormattingTemplate.sceneLetters; NULL = numbered)
      scene_letters INTEGER DEFAULT NULL,
      -- JSON object: the length check {minPages, maxPages, enabled} (NULL = none)
      length_target TEXT DEFAULT NULL,
      -- JSON object: starting outline, page settings and the rest (utils/templateDetails; NULL = none)
      details       TEXT DEFAULT NULL,
      created_at    TEXT NOT NULL,
      updated_at    TEXT NOT NULL
    );
  `);

  // ── Files on disk linked to scripts (issue #135) ──────────────────────────
  // A script can be linked to a file the writer keeps outside the app — on its
  // own, or because its project is linked to a folder. The library row stays
  // the working copy; this records where the file is and what was last written
  // to or read from it, so a change made by something else can be noticed.
  //
  // Deliberately no foreign key to scripts: restoring a version deletes and
  // re-inserts every script in the project, and a cascading delete would drop
  // the links with them. Links are cleaned up explicitly instead.

  await db.execute(`
    CREATE TABLE IF NOT EXISTS script_files (
      script_id     TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL,
      path          TEXT NOT NULL,
      format        TEXT NOT NULL,
      -- SHA-256 of the file's text as last written or read; '' = unknown
      synced_hash   TEXT NOT NULL DEFAULT '',
      -- the file's modification time at that moment (ms since the epoch)
      synced_mtime  INTEGER NOT NULL DEFAULT 0,
      -- 1 = the library holds changes the file has not received yet
      pending       INTEGER NOT NULL DEFAULT 0,
      last_error    TEXT NOT NULL DEFAULT ''
    );
  `);

  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_script_files_project ON script_files(project_id);
  `);

  // Files in a linked folder the writer removed from the project but kept on
  // disk. Without this, the next scan of the folder would add them right back.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS project_folder_ignores (
      project_id    TEXT NOT NULL,
      name          TEXT NOT NULL,
      PRIMARY KEY (project_id, name)
    );
  `);

  // ── Location Database ─────────────────────────────────────────────────────
  // One row per project holding its whole list as JSON — the same shape as the
  // backend's locations.json, and a list is always read and written whole.
  // Photos are not in here: a location refers to project assets by id.
  //
  // No foreign key to projects: a project opened from the cloud has no local
  // row, and its locations are still kept on this device. deleteProject clears
  // the row explicitly.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS project_locations (
      project_id    TEXT PRIMARY KEY,
      data          TEXT NOT NULL DEFAULT '[]',
      updated_at    TEXT NOT NULL
    );
  `);

  // One transaction publishes a newly downloaded screenplay and its body.
  // The SQL plugin can use a different connection for each execute() call.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS device_script_import (
      script_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      generation TEXT NOT NULL,
      title TEXT NOT NULL,
      format TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      body TEXT NOT NULL
    );
  `);
  await db.execute(`
    CREATE TRIGGER IF NOT EXISTS import_device_script AFTER INSERT ON device_script_import
    BEGIN
      INSERT INTO scripts (id, project_id, title, format, created_at, updated_at, size_bytes)
      SELECT NEW.script_id, NEW.project_id, NEW.title, NEW.format, NEW.created_at, NEW.updated_at, NEW.size_bytes
      FROM device_project_sync
      WHERE project_id = NEW.project_id AND generation = NEW.generation AND enabled = 1
      ON CONFLICT(id) DO NOTHING;
      INSERT INTO script_content (script_id, content)
      SELECT NEW.script_id, NEW.body WHERE changes() = 1;
      DELETE FROM device_script_import WHERE script_id = NEW.script_id;
    END;
  `);

  // ── Migration from old schema ─────────────────────────────────────────────
  // If the old `versions` table (full-snapshot) exists, migrate data.
  // If the old `scripts` table has a `content` column, migrate it.

  await migrateFromOldSchema(db);
}

/**
 * Handle migration from the previous schema (v1) to the new one.
 * - Old `scripts` table had an inline `content` column
 * - Old `versions` table stored full JSON snapshots
 */
async function migrateFromOldSchema(db: Database): Promise<void> {
  // Check if old `scripts.content` column exists
  const scriptCols = await db.select<any[]>(`PRAGMA table_info(scripts)`);
  const hasContentCol = scriptCols.some((c: any) => c.name === 'content');

  if (hasContentCol) {
    // Migrate content from scripts to script_content
    await db.execute(`
      INSERT OR IGNORE INTO script_content (script_id, content)
      SELECT id, content FROM scripts WHERE content IS NOT NULL
    `);

    // SQLite doesn't support DROP COLUMN before 3.35.0, so we recreate the table.
    // But to be safe and avoid data loss, we leave the old column in place.
    // New code will only read from script_content.
  }

  // Check if old `versions` table exists (full-snapshot format)
  const tables = await db.select<any[]>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='versions'`
  );

  if (tables.length > 0) {
    // Migrate old snapshots to delta versioning
    const oldVersions = await db.select<any[]>(
      `SELECT id, project_id, message, snapshot, created_at FROM versions ORDER BY created_at ASC`
    );

    // Track previous content hashes per script for delta detection
    const prevHashes = new Map<string, string>();

    for (const v of oldVersions) {
      // Skip if already migrated
      const existing = await db.select<any[]>(
        `SELECT id FROM version_commits WHERE id = $1`, [v.id]
      );
      if (existing.length > 0) continue;

      await db.execute(
        `INSERT INTO version_commits (id, project_id, message, created_at) VALUES ($1, $2, $3, $4)`,
        [v.id, v.project_id, v.message, v.created_at]
      );

      let scripts: any[] = [];
      try { scripts = JSON.parse(v.snapshot || '[]'); } catch { /* skip bad data */ }

      for (const s of scripts) {
        const contentStr = s.content ? JSON.stringify(s.content) : '';
        const hash = await simpleHash(contentStr);
        const prevHash = prevHashes.get(s.id) || '';
        const inherited = prevHash === hash ? 1 : 0;

        const vsId = crypto.randomUUID ? crypto.randomUUID() : `${v.id}-${s.id}`;
        await db.execute(
          `INSERT INTO version_scripts (id, commit_id, script_id, title, content, content_hash, inherited)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [vsId, v.id, s.id, s.title, inherited ? null : contentStr, hash, inherited]
        );

        prevHashes.set(s.id, hash);
      }
    }

    // Drop the old versions table after successful migration
    if (oldVersions.length > 0) {
      await db.execute(`DROP TABLE IF EXISTS versions`);
    } else {
      // Empty table — just drop it
      await db.execute(`DROP TABLE IF EXISTS versions`);
    }
  }

  // Add missing columns to projects if upgrading from old schema
  const projCols = await db.select<any[]>(`PRAGMA table_info(projects)`);
  const projColNames = new Set(projCols.map((c: any) => c.name));

  if (!projColNames.has('color')) {
    await db.execute(`ALTER TABLE projects ADD COLUMN color TEXT NOT NULL DEFAULT ''`);
  }
  if (!projColNames.has('pinned')) {
    await db.execute(`ALTER TABLE projects ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`);
  }
  if (!projColNames.has('sort_order')) {
    await db.execute(`ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
  }

  // Add missing columns to scripts if upgrading from old schema
  const scriptColNames = new Set(scriptCols.map((c: any) => c.name));
  if (!scriptColNames.has('color')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN color TEXT NOT NULL DEFAULT ''`);
  }
  if (!scriptColNames.has('pinned')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0`);
  }
  if (!scriptColNames.has('sort_order')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
  }
  if (!scriptColNames.has('template_id')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN template_id TEXT DEFAULT NULL`);
  }
  // Whether the script's own copy of its format is for a series (utils/savedFormat).
  // `template_id` was never written before this column, so scripts already saved get theirs once, here.
  if (!scriptColNames.has('template_for_series')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN template_for_series INTEGER NOT NULL DEFAULT 0`);
    try {
      await db.execute(
        `UPDATE scripts SET template_id = (
           SELECT COALESCE(json_extract(content, '$._templateId'), json_extract(content, '$._templateSnapshot.id'))
           FROM script_content WHERE script_id = scripts.id AND json_valid(content))`,
      );
    } catch (err) {
      console.warn('[db] could not note the format of the scripts already saved', err);
    }
  }
  // A script's format (screenplay / treatment). Before this column a treatment
  // written on this device reopened in the screenplay editor; the ones already
  // saved are recognised by their content, once, as the column is added.
  if (!scriptColNames.has('format')) {
    await db.execute(`ALTER TABLE scripts ADD COLUMN format TEXT NOT NULL DEFAULT 'screenplay'`);
    try {
      const rows = await db.select<Array<{ script_id: string; content: string | null }>>(
        // A loose prefilter — only a parse can say — that also matches JSON
        // written with spaces after the colons.
        `SELECT script_id, content FROM script_content WHERE content LIKE '%"paragraph"%' OR content LIKE '%"heading"%'`,
      );
      for (const row of rows) {
        let parsed: unknown = null;
        try { parsed = row.content ? JSON.parse(row.content) : null; } catch { /* not JSON — leave it */ }
        if (looksLikeTreatment(parsed)) {
          await db.execute(`UPDATE scripts SET format = 'treatment' WHERE id = $1`, [row.script_id]);
        }
      }
    } catch (err) {
      // The column is in place either way; a missed backfill only means an old
      // treatment still opens as a screenplay, as it did before.
      console.error('[db] could not recognise existing treatments', err);
    }
  }

  // Formatting templates gained per-element page-break rules (JSON array of
  // element ids that must start a new page).
  const tplCols = await db.select<any[]>(`PRAGMA table_info(formatting_templates)`);
  const tplColNames = new Set(tplCols.map((c: any) => c.name));
  if (!tplColNames.has('force_break_before')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN force_break_before TEXT DEFAULT NULL`);
  }
  // ...and a script-wide line spacing (utils/lineSpacing). NULL is standard.
  if (!tplColNames.has('line_spacing')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN line_spacing REAL DEFAULT NULL`);
  }
  // ...and first-line indents per element (utils/firstLineIndent). NULL is none.
  if (!tplColNames.has('first_line_indent')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN first_line_indent TEXT DEFAULT NULL`);
  }
  // ...and lettered scenes (FormattingTemplate.sceneLetters). NULL is numbered.
  if (!tplColNames.has('scene_letters')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN scene_letters INTEGER DEFAULT NULL`);
  }
  // ...and the length check (utils/lengthTarget), as JSON. NULL is none.
  if (!tplColNames.has('length_target')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN length_target TEXT DEFAULT NULL`);
  }
  // ...and the starting outline, page settings and the rest (utils/templateDetails), as JSON.
  if (!tplColNames.has('details')) {
    await db.execute(`ALTER TABLE formatting_templates ADD COLUMN details TEXT DEFAULT NULL`);
  }
}

/** Simple string hash for content comparison. */
async function simpleHash(str: string): Promise<string> {
  if (!str) return '';
  // Use SubtleCrypto if available, else a simple DJB2 hash
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const data = new TextEncoder().encode(str);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch { /* fall through */ }
  }
  // DJB2 fallback
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) & 0xffffffff;
  }
  return hash.toString(16);
}

export { simpleHash };
