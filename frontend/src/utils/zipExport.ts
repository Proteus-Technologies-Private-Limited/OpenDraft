/**
 * Zip export for a whole project: a complete archive that moves it to another
 * machine (discussion #332).
 *
 * Layout (zip_version 3):
 *   manifest.json            what the archive holds, by unique id (ArchiveManifest)
 *   project.json             project name, properties, zip_version, assets_omitted?
 *   scripts/{name}.meta.json title, format, color, pinned, sort_order, …
 *   scripts/{name}.json      the full save payload (document + _notes, _tags, …)
 *   assets/index.json        [{ id, filename, mime_type, path, original_name?, tags? }]
 *   assets/{id}__{filename}  raw bytes: every file in the project's library
 *   locations.json           the Location Database
 *   history/index.json       optional: every check-in, oldest first (HistoryEntry[])
 *   history/{n}.json         one script's text at one or more check-ins
 *
 * The manifest names each script by the id it had, so two scripts with the
 * same title, and the history that refers to them, restore to the right one.
 * The rest keeps the version 2 layout, so an older OpenDraft still opens the
 * scripts and pictures of a version 3 archive. Version 1 archives had no
 * zip_version, no assets, and stripped color, pinned and sort_order from the
 * meta files; zipImport still reads both.
 */

import JSZip from 'jszip';
import { api } from '../services/api';
import type { LocationEntry, ProjectInfo, ScriptMeta, ScriptResponse, VersionInfo } from '../services/api';
import { keepsBudgetPrivate, withoutPrivateBudget } from './budget';
import { assetBytesReader, collectAssetRefs, mimeFor } from '../services/snapshotAssets';

export const ZIP_VERSION = 3;

/** A file in a project's library, as `listAssets` describes it. */
export interface AssetMeta {
  id: string;
  filename: string;
  original_name?: string;
  mime_type?: string;
  tags?: string[];
}

/** One script's text at a check-in, as a storage that keeps history reads it back. */
export interface VersionScript {
  script_id: string;
  title: string;
  content: Record<string, unknown> | null;
}

/** The part of `api` / `cloudApi` the export reads from. What a storage lacks is left out. */
export interface ZipExportClient {
  getProject: (id: string) => Promise<ProjectInfo>;
  listScripts: (projectId: string) => Promise<ScriptMeta[]>;
  getScript: (projectId: string, scriptId: string) => Promise<ScriptResponse>;
  listAssets?: (projectId: string) => Promise<AssetMeta[]>;
  listLocations?: (projectId: string) => Promise<LocationEntry[]>;
  getVersions?: (projectId: string) => Promise<VersionInfo[]>;
  getScriptAtVersion?: (projectId: string, hash: string, scriptId: string) => Promise<ScriptResponse>;
  /** Every script at a check-in, deleted ones too. Without it, each current script is asked for. */
  getVersionScripts?: (projectId: string, hash: string) => Promise<VersionScript[]>;
}

export interface AssetIndexEntry {
  id: string;
  filename: string;
  mime_type: string;
  path: string;
  original_name?: string;
  tags?: string[];
}

/** Something the archive could not include, named so the writer can see what. */
export interface LeftOut {
  kind: 'script' | 'asset' | 'locations' | 'history';
  name: string;
}

export interface HistoryEntry {
  message: string;
  date: string;
  scripts: Array<{ id: string; title: string; path: string }>;
}

export interface ArchiveManifest {
  zip_version: number;
  scripts: Array<{ id: string; title: string; meta: string; content: string }>;
  assets: AssetIndexEntry[];
  locations: string | null;
  history: string | null;
  left_out: LeftOut[];
}

/** Everything a project holds, read and ready to write — what the export dialog shows. */
export interface ProjectScan {
  projectId: string;
  project: ProjectInfo;
  scripts: ScriptResponse[];
  /** The library's files. Their bytes are read when the archive is written, not held while the dialog is open. */
  assets: AssetMeta[];
  /** The project has files, but this storage cannot hand back their bytes. */
  assetsOmitted: boolean;
  locations: LocationEntry[];
  /** Check-ins, newest first, as getVersions lists them; empty where there is no history. */
  versions: VersionInfo[];
  /** This storage could not list the version history, so none goes in (not the same as having none). */
  historyUnread: boolean;
  leftOut: LeftOut[];
}

/** Sanitize a string for use as a filename. */
export function sanitizeFilename(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, '-').trim() || 'untitled';
}

function omit<T extends object, K extends keyof T>(obj: T, keys: K[]): Omit<T, K> {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}

/**
 * Script file names, unique ignoring case, made so by adding (2), (3)… Each
 * name writes `{name}.json` and `{name}.meta.json`, so a name is free only
 * when neither path is in use: a script called "Pilot.meta" must not write
 * over Pilot's metadata, and none is given out twice, even "Pilot (2)".
 */
export function dedup(names: string[]): string[] {
  const used = new Set<string>();
  const paths = (name: string) => [`${name}.json`, `${name}.meta.json`].map((p) => p.toLowerCase());
  // A body at `X.meta.json` is read as X's metadata by versions without the
  // manifest, so no script name may end in `.meta`.
  const taken = (name: string) => name.toLowerCase().endsWith('.meta') || paths(name).some((p) => used.has(p));
  return names.map((n) => {
    let name = n;
    for (let i = 2; taken(name); i++) name = `${n} (${i})`;
    paths(name).forEach((p) => used.add(p));
    return name;
  });
}

const fileName = (asset: AssetMeta) => asset.original_name || asset.filename;

/**
 * Read everything the project holds. Nothing that fails to read stops the
 * scan: it is listed in `leftOut`, for the writer to see before saving.
 */
export async function scanProject(projectId: string, client: ZipExportClient = api): Promise<ProjectScan> {
  const project = await client.getProject(projectId);
  const scriptMetas = await client.listScripts(projectId);
  const leftOut: LeftOut[] = [];

  const results = await Promise.allSettled(scriptMetas.map((m) => client.getScript(projectId, m.id)));
  const scripts: ScriptResponse[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') scripts.push(r.value);
    else {
      console.error('[zipExport] could not read script', scriptMetas[i].id, r.reason);
      leftOut.push({ kind: 'script', name: scriptMetas[i].title || 'Untitled' });
    }
  });

  // The whole library, and anything a script shows that the library does not list.
  const library = new Map<string, AssetMeta>();
  if (client.listAssets) {
    try {
      for (const asset of await client.listAssets(projectId)) library.set(asset.id, asset);
    } catch (err) {
      console.warn('[zipExport] could not list the project’s files', err);
    }
  }
  for (const s of scripts) {
    for (const ref of collectAssetRefs(s.content)) if (!library.has(ref.id)) library.set(ref.id, ref);
  }
  const readable = !!assetBytesReader(client);

  let locations: LocationEntry[] = [];
  if (client.listLocations) {
    try {
      locations = await client.listLocations(projectId);
    } catch (err) {
      console.warn('[zipExport] could not read the Location Database', err);
      leftOut.push({ kind: 'locations', name: '' });
    }
  }

  let versions: VersionInfo[] = [];
  let historyUnread = !(client.getVersions && (client.getVersionScripts || client.getScriptAtVersion));
  if (!historyUnread) {
    try {
      versions = await client.getVersions!(projectId);
    } catch (err) {
      console.warn('[zipExport] could not list the version history', err);
      historyUnread = true;
    }
  }

  return {
    projectId, project, scripts, assets: readable ? [...library.values()] : [], assetsOmitted: library.size > 0 && !readable, locations, versions, historyUnread, leftOut,
  };
}

/**
 * What a script's text is known by while the history is written: its SHA-256,
 * so a long history is not held twice. Without SubtleCrypto (a web page served
 * over plain HTTP), the text itself.
 */
async function textKey(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return text;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Every script at one check-in. */
async function versionScripts(scan: ProjectScan, client: ZipExportClient, hash: string): Promise<VersionScript[]> {
  if (client.getVersionScripts) return client.getVersionScripts(scan.projectId, hash);
  const found = await Promise.allSettled(
    scan.scripts.map((s) => client.getScriptAtVersion!(scan.projectId, hash, s.meta.id)),
  );
  // A script added after this check-in is simply not in it (404). Any other
  // failure loses that script's text, so the check-in counts as left out.
  const failed = found.find((r): r is PromiseRejectedResult => r.status === 'rejected'
    && (r.reason as { status?: number } | null)?.status !== 404);
  if (failed) throw failed.reason;
  return found.flatMap((r, i) => (r.status === 'fulfilled'
    ? [{ script_id: scan.scripts[i].meta.id, title: r.value.meta.title, content: r.value.content as Record<string, unknown> | null }]
    : []));
}

/**
 * Write the archive. With `history`, every check-in goes in too; a script's
 * text that did not change between check-ins is stored once.
 */
export interface ArchiveOptions {
  history?: boolean;
  /** Each check-in read so far: on the web it is a request per script, so a long history takes a while. */
  onHistory?: (done: number, total: number) => void;
}

export async function buildProjectZip(
  scan: ProjectScan,
  options: ArchiveOptions = {},
  client: ZipExportClient = api,
): Promise<{ data: Uint8Array; projectName: string; leftOut: LeftOut[] }> {
  const zip = new JSZip();
  const leftOut = [...scan.leftOut];

  // ── Assets ── read one at a time, straight into the archive.
  const readBytes = assetBytesReader(client);
  const assetIndex: AssetIndexEntry[] = [];
  for (const meta of readBytes ? scan.assets : []) {
    const path = `assets/${meta.id}__${sanitizeFilename(meta.filename)}`;
    try {
      // Pictures are compressed already; squeezing them again only costs time.
      zip.file(path, await readBytes!(scan.projectId, meta.id), { compression: 'STORE' });
    } catch (err) {
      console.warn('[zipExport] could not read asset', meta.id, err);
      leftOut.push({ kind: 'asset', name: fileName(meta) });
      continue;
    }
    assetIndex.push({
      id: meta.id,
      filename: meta.filename,
      mime_type: meta.mime_type || mimeFor(meta.filename),
      path,
      ...(meta.original_name ? { original_name: meta.original_name } : {}),
      ...(meta.tags?.length ? { tags: meta.tags } : {}),
    });
  }
  if (assetIndex.length > 0) zip.file('assets/index.json', JSON.stringify(assetIndex, null, 2));

  // ── Project ── color/pinned/sort_order are about this machine's project list.
  zip.file('project.json', JSON.stringify({
    ...omit(scan.project, ['color', 'pinned', 'sort_order']),
    zip_version: ZIP_VERSION,
    ...(scan.assetsOmitted ? { assets_omitted: true } : {}),
  }, null, 2));

  // ── Scripts ──
  const names = dedup(scan.scripts.map((s) => sanitizeFilename(s.meta.title || 'Untitled')));
  const scriptEntries = scan.scripts.map((resp, i) => {
    const entry = {
      id: resp.meta.id,
      title: resp.meta.title,
      meta: `scripts/${names[i]}.meta.json`,
      content: `scripts/${names[i]}.json`,
    };
    // The size is recomputed on save.
    zip.file(entry.meta, JSON.stringify(omit(resp.meta, ['id', 'size_bytes']), null, 2));
    zip.file(entry.content, JSON.stringify(withoutPrivateBudget(resp.content || {}), null, 2));
    return entry;
  });

  // ── Locations ──
  if (scan.locations.length > 0) zip.file('locations.json', JSON.stringify(scan.locations, null, 2));

  // ── History ── oldest first, the order it is written back in.
  const history: HistoryEntry[] = [];
  if (options.history) {
    // A budget left out of a script stays out of its older check-ins too.
    const privateIds = new Set(scan.scripts.filter((s) => keepsBudgetPrivate(s.content)).map((s) => s.meta.id));
    const stored = new Map<string, string>();
    let done = 0;
    for (const version of [...scan.versions].reverse()) {
      options.onHistory?.(++done, scan.versions.length);
      try {
        const scripts = [];
        for (const s of await versionScripts(scan, client, version.hash)) {
          const content = s.content ?? {};
          const text = JSON.stringify(withoutPrivateBudget(content, privateIds.has(s.script_id) || keepsBudgetPrivate(content)));
          const key = await textKey(text);
          let path = stored.get(key);
          if (!path) {
            path = `history/${stored.size + 1}.json`;
            stored.set(key, path);
            zip.file(path, text);
          }
          scripts.push({ id: s.script_id, title: s.title, path });
        }
        history.push({ message: version.message, date: version.date, scripts });
      } catch (err) {
        console.warn('[zipExport] could not read check-in', version.hash, err);
        leftOut.push({ kind: 'history', name: version.message });
      }
    }
    if (history.length > 0) zip.file('history/index.json', JSON.stringify(history, null, 2));
  }

  const manifest: ArchiveManifest = {
    zip_version: ZIP_VERSION,
    scripts: scriptEntries,
    assets: assetIndex,
    locations: scan.locations.length > 0 ? 'locations.json' : null,
    history: history.length > 0 ? 'history/index.json' : null,
    left_out: leftOut,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  // The scripts and history are JSON, which shrinks to a fraction: a
  // project's history would otherwise be written out at full size.
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { data, projectName: sanitizeFilename(scan.project.name || 'project'), leftOut };
}

/**
 * Write the archive and hand it to the save dialog.
 * `saved` is false when the user cancelled the save dialog.
 */
export async function saveProjectZip(
  scan: ProjectScan,
  options: ArchiveOptions = {},
  client: ZipExportClient = api,
): Promise<{ saved: boolean; leftOut: LeftOut[] }> {
  const { data, projectName, leftOut } = await buildProjectZip(scan, options, client);
  const { saveFile } = await import('./fileOps');
  const saved = await saveFile(data, `${projectName}.zip`, [{ name: 'ZIP Archive', extensions: ['zip'] }]);
  return { saved, leftOut };
}
