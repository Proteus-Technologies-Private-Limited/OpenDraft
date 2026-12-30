/**
 * Deleting a version from the app's SQLite store (discussion #183).
 *
 * The store keeps versions as deltas: a script unchanged since the previous
 * checkpoint is an `inherited` row with no content. These tests run the real
 * `createLocalStorage()` against Node's built-in SQLite, so the schema is the
 * one `db.ts` migrates and the SQL is the SQL the app runs.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type SqliteDatabase = import('node:sqlite').DatabaseSync;
type SqliteConstructor = new (path: string) => SqliteDatabase;

/**
 * Node's built-in SQLite arrived in 22.5. The CI runner is Node 20, where the
 * module does not exist; loading it through `require` in a try keeps the suite
 * skippable there instead of failing the whole run at collection time.
 */
const require = createRequire(import.meta.url);
let DatabaseSync: SqliteConstructor | null = null;
try {
  DatabaseSync = (require('node:sqlite') as { DatabaseSync: SqliteConstructor }).DatabaseSync;
} catch {
  DatabaseSync = null;
}
const describeSqlite = DatabaseSync ? describe : describe.skip;

let sqlite: SqliteDatabase;

/** The slice of @tauri-apps/plugin-sql the store uses, over node:sqlite. */
function adapter(conn: SqliteDatabase) {
  // node:sqlite binds plain `?` by position; Tauri's `$n` may repeat or come
  // out of order, so each `$n` becomes a `?` with its value at that place.
  const bind = (sql: string, params: unknown[]) => {
    const values: unknown[] = [];
    const text = sql.replace(/\$(\d+)/g, (_m, n: string) => { values.push(params[Number(n) - 1]); return '?'; });
    return { stmt: conn.prepare(text), values: values as never[] };
  };
  return {
    execute: async (sql: string, params: unknown[] = []) => {
      const { stmt, values } = bind(sql, params);
      const r = stmt.run(...values);
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
    },
    select: async <T,>(sql: string, params: unknown[] = []) => {
      const { stmt, values } = bind(sql, params);
      return stmt.all(...values) as T;
    },
  };
}

vi.mock('@tauri-apps/plugin-sql', () => ({
  default: { load: async () => adapter(sqlite) },
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  mkdir: async () => {}, writeFile: async () => {}, readFile: async () => new Uint8Array(),
  remove: async () => {}, exists: async () => true, BaseDirectory: { AppData: 0 },
}));
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (p: string) => p, invoke: async () => null }));
vi.mock('@tauri-apps/api/path', () => ({ appDataDir: async () => '/tmp/opendraft-test' }));

const PROJECT = 'p1';
let clock = Date.parse('2026-01-01T00:00:00Z');

async function setup(dbPath = ':memory:') {
  vi.resetModules();
  if (!DatabaseSync) throw new Error('node:sqlite is not available');
  sqlite = new DatabaseSync(dbPath);
  const { createLocalStorage } = await import('./local-storage');
  const storage = await createLocalStorage();
  const db = adapter(sqlite);
  const ts = new Date(clock).toISOString();
  await db.execute(
    'INSERT INTO projects (id, name, created_at, updated_at) VALUES ($1, $2, $3, $4)',
    [PROJECT, 'Test', ts, ts],
  );
  for (const id of ['a', 'b']) {
    await db.execute(
      'INSERT INTO scripts (id, project_id, title, size_bytes, created_at, updated_at) VALUES ($1, $2, $3, 0, $4, $4)',
      [id, PROJECT, id.toUpperCase(), ts],
    );
    await db.execute('INSERT INTO script_content (script_id, content) VALUES ($1, $2)', [id, '']);
  }
  const write = (id: string, text: string) =>
    db.execute('UPDATE script_content SET content = $1 WHERE script_id = $2', [JSON.stringify({ text }), id]);
  /** Each checkpoint a minute apart, so their order never rests on a tie. */
  const checkin = async (msg: string) => {
    clock += 60_000;
    vi.setSystemTime(clock);
    return storage.checkin(PROJECT, msg);
  };
  const textAt = async (hash: string, id: string) =>
    ((await storage.getScriptAtVersion(PROJECT, hash, id)).content as { text: string }).text;
  return { storage, write, checkin, textAt };
}

describeSqlite('local storage deleteVersion', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });

  it('keeps later versions that inherited content from the deleted one', async () => {
    const { storage, write, checkin, textAt } = await setup();
    await write('a', 'a1'); await write('b', 'b1');
    const v1 = await checkin('one');
    await write('a', 'a2'); // b unchanged → inherited from v1
    const v2 = await checkin('two');
    const v3 = await checkin('three'); // both inherited

    await storage.deleteVersion(PROJECT, v1.hash);

    const left = (await storage.getVersions(PROJECT)).map((v) => v.message);
    expect(left).toEqual(['three', 'two']);
    expect(await textAt(v2.hash, 'b')).toBe('b1');
    expect(await textAt(v3.hash, 'b')).toBe('b1');
    expect(await textAt(v3.hash, 'a')).toBe('a2');
  });

  it('deleting a middle version does not change its neighbours', async () => {
    const { storage, write, checkin, textAt } = await setup();
    await write('a', 'x1'); const v1 = await checkin('one');
    await write('a', 'x2'); const v2 = await checkin('two');
    const v3 = await checkin('three'); // inherits x2 from v2

    await storage.deleteVersion(PROJECT, v2.hash);

    expect(await textAt(v1.hash, 'a')).toBe('x1');
    expect(await textAt(v3.hash, 'a')).toBe('x2');
    await expect(storage.getScriptAtVersion(PROJECT, v2.hash, 'a')).rejects.toThrow();
  });

  it('erases the deleted text from the database file and its WAL', async () => {
    // A real file in WAL mode, as the app runs it: DELETE alone leaves the
    // text in free pages of opendraft.db and in opendraft.db-wal.
    const dir = mkdtempSync(join(tmpdir(), 'od-erase-'));
    const dbPath = join(dir, 'opendraft.db');
    try {
      const { storage, write, checkin, textAt } = await setup(dbPath);
      const secret = 'SECRET-SCENE-TEXT-'.repeat(50);
      await write('a', secret);
      const v1 = await checkin('one');
      await write('a', 'later');
      const v2 = await checkin('two');

      const onDisk = () => [dbPath, `${dbPath}-wal`]
        .filter((f) => existsSync(f))
        .some((f) => readFileSync(f).includes('SECRET-SCENE-TEXT'));
      expect(onDisk()).toBe(true);

      await storage.deleteVersion(PROJECT, v1.hash);

      expect(onDisk()).toBe(false);
      expect(await textAt(v2.hash, 'a')).toBe('later');
      expect((await storage.getVersions(PROJECT)).map((v) => v.message)).toEqual(['two']);
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('still deletes the version when erasing the freed space fails', async () => {
    const { storage, write, checkin } = await setup();
    await write('a', 'x1'); const v1 = await checkin('one');
    await write('a', 'x2'); await checkin('two');
    vi.useRealTimers(); // the retry waits on a real timer
    const original = sqlite.prepare.bind(sqlite);
    const prepare = vi.spyOn(sqlite, 'prepare').mockImplementation((sql: string) => {
      if (sql === 'VACUUM') throw new Error('database is locked');
      return original(sql);
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await storage.deleteVersion(PROJECT, v1.hash);
      expect((await storage.getVersions(PROJECT)).map((v) => v.message)).toEqual(['two']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('retrying'), expect.any(Error));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('could not be erased'), expect.any(Error));
    } finally {
      prepare.mockRestore(); error.mockRestore(); warn.mockRestore();
    }
  });

  it('refuses an unknown version', async () => {
    const { storage } = await setup();
    await expect(storage.deleteVersion(PROJECT, 'nope')).rejects.toThrow(/not found/i);
  });
});

describeSqlite('local storage version history from a project archive', () => {
  it('writes check-ins under their own dates, and reads every script back, deleted ones too', async () => {
    const { storage, textAt } = await setup();
    const at = (text: string) => ({ text });
    const first = await storage.importVersion(PROJECT, { message: 'First draft', date: '2025-03-01T09:00:00.000Z', scripts: [
      { script_id: 'a', title: 'A', content: at('a1') },
      { script_id: 'gone', title: 'Cut Scene', content: at('cut') },
    ] });
    const second = await storage.importVersion(PROJECT, { message: 'Second draft', date: '2025-04-01T09:00:00.000Z', scripts: [
      { script_id: 'a', title: 'A', content: at('a1') }, // unchanged: stored once, inherited here
      { script_id: 'b', title: 'B', content: at('b1') },
    ] });

    expect((await storage.getVersions(PROJECT)).map((v) => [v.message, v.date]))
      .toEqual([['Second draft', '2025-04-01T09:00:00.000Z'], ['First draft', '2025-03-01T09:00:00.000Z']]);
    expect(await textAt(second.hash, 'a')).toBe('a1');
    expect(await storage.getVersionScripts(PROJECT, first.hash)).toEqual([
      { script_id: 'a', title: 'A', content: { text: 'a1' } },
      { script_id: 'gone', title: 'Cut Scene', content: { text: 'cut' } },
    ]);
  });

  it('keeps an unchanged script readable when two check-ins share a date', async () => {
    const { storage, textAt } = await setup();
    const version = { message: 'Draft', date: '2025-03-01T09:00:00+00:00', scripts: [{ script_id: 'a', title: 'A', content: { text: 'a1' } }] };
    const first = await storage.importVersion(PROJECT, version);
    const second = await storage.importVersion(PROJECT, version);
    expect(await textAt(second.hash, 'a')).toBe('a1');
    expect(Date.parse(second.date) - Date.parse(first.date)).toBe(1);
    expect((await storage.getVersions(PROJECT)).map((v) => v.hash)).toEqual([second.hash, first.hash]);
  });

  it('dates a check-in whose date cannot be read as now, so later check-ins still come after it', async () => {
    const { storage, checkin } = await setup();
    vi.setSystemTime(clock);
    const imported = await storage.importVersion(PROJECT, { message: 'Imported', date: 'not a date', scripts: [] });
    expect(imported.date).toBe(new Date(clock).toISOString());
    const later = await checkin('Later');
    expect((await storage.getVersions(PROJECT)).map((v) => v.message)).toEqual(['Later', 'Imported']);
    expect(later.hash).not.toBe(imported.hash);
  });

  it('dates a check-in from the future as now, so the writer\'s next check-in still comes after it', async () => {
    const { storage, checkin } = await setup();
    vi.setSystemTime(clock);
    const imported = await storage.importVersion(PROJECT, { message: 'Imported', date: '2999-01-01T00:00:00.000Z', scripts: [] });
    expect(imported.date).toBe(new Date(clock).toISOString());
    await checkin('Later');
    expect((await storage.getVersions(PROJECT)).map((v) => v.message)).toEqual(['Later', 'Imported']);
  });
});

describeSqlite('local storage importAsset', () => {
  it('stores a file brought in under its id, whatever name it came with', async () => {
    const { storage } = await setup();
    const bring = (id: string, filename: string) =>
      storage.importAsset(PROJECT, { id, filename, mime_type: 'image/png', bytes: new Uint8Array([1]) });
    await bring('x1', '../../outside.png');
    await bring('x2', 'poster.png');
    await bring('x3', 'poster.png');
    await bring('x4', 'no extension');
    const names = sqlite.prepare('SELECT id, filename, original_name FROM assets ORDER BY id').all();
    expect(names).toEqual([
      { id: 'x1', filename: 'x1.png', original_name: '../../outside.png' },
      { id: 'x2', filename: 'x2.png', original_name: 'poster.png' },
      { id: 'x3', filename: 'x3.png', original_name: 'poster.png' },
      { id: 'x4', filename: 'x4', original_name: 'no extension' },
    ]);
  });
});

describeSqlite('the format each listed script uses', () => {
  const doc = (extra: object) => ({ type: 'doc', content: [{ type: 'action', content: [{ type: 'text', text: 'Rain.' }] }], ...extra });
  const own = doc({ _templateId: 'own', _templateSnapshot: { id: 'own', forSeries: true } });
  const listed = async (storage: Awaited<ReturnType<typeof setup>>['storage'], id: string) => {
    const meta = (await storage.listScripts(PROJECT)).find((s) => s.id === id);
    return [meta?.template_id, meta?.template_for_series];
  };

  it('is kept with the script as it is made, saved, copied and restored', async () => {
    const { storage, checkin } = await setup();
    const { meta } = await storage.createScript(PROJECT, { title: 'Pilot', content: own });
    expect(await listed(storage, meta.id)).toEqual(['own', true]);
    const copy = await storage.duplicateScript(PROJECT, meta.id);
    expect(await listed(storage, copy.meta.id)).toEqual(['own', true]);
    const version = await checkin('one');
    await storage.saveScript(PROJECT, meta.id, { content: doc({ _templateId: '__one_hour_drama__' }) });
    await storage.saveScript(PROJECT, meta.id, { color: 'red' });
    expect(await listed(storage, meta.id)).toEqual(['__one_hour_drama__', false]);
    await storage.restoreVersion(PROJECT, version.hash);
    expect(await listed(storage, meta.id)).toEqual(['own', true]);
  });

  it('is filled in for scripts saved before it was kept', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'od-format-'));
    const dbPath = join(dir, 'opendraft.db');
    try {
      const { storage } = await setup(dbPath);
      const { meta } = await storage.createScript(PROJECT, { title: 'Pilot', content: own });
      sqlite.exec('ALTER TABLE scripts DROP COLUMN template_for_series; UPDATE scripts SET template_id = NULL');
      sqlite.close();
      vi.resetModules();
      sqlite = new DatabaseSync!(dbPath);
      const reopened = await (await import('./local-storage')).createLocalStorage();
      expect((await reopened.listScripts(PROJECT)).find((s) => s.id === meta.id)?.template_id).toBe('own');
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
