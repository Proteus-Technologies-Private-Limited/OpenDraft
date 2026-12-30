/**
 * Zip import — reads an archive written by buildProjectZip into a new
 * project: first what it holds (openProjectArchive, for the writer to look over),
 * then the project itself (importProjectArchive). See zipExport.ts for the layout.
 * Version 1 and 2 archives (no manifest, locations or history; version 1 also
 * no assets and no color/pinned/sort_order in the meta files) are still
 * accepted.
 */

import { remapAltMap } from './altText';
import JSZip from 'jszip';
import { api, ApiError, dispatchApiEvent } from '../services/api';
import type { LocationEntry, ProjectInfo, ProjectProperties, QuotaErrorDetail, ScriptMeta, ScriptResponse } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import type { CloudRequestScope } from '../services/cloudApi';
import { getApiBase } from '../config';
import { useSettingsStore } from '../stores/settingsStore';
import type { ArchiveManifest, AssetIndexEntry, HistoryEntry, LeftOut, VersionScript } from './zipExport';
import { remapPins, sanitizeLocations } from './locationData';
import { uuid } from './uuid';
import { t } from '../i18n';
import { remapBoardAssets } from './visualBoards';
import { withScriptIds } from './ideaInbox';
import { readRoomNotes, withNewScriptIds } from './roomNotes';
import { withSeasonScriptIds } from './seasonBoard';
import { STORYBOARD_ATTR, storyboardFramesIn } from './storyboard';
import { readVoiceNotes } from './voiceNotes';

/** The part of `api` the import writes through. */
export interface ZipImportClient {
  createProject: (name: string) => Promise<ProjectInfo>;
  updateProject: (id: string, data: { properties?: Partial<ProjectProperties> }) => Promise<ProjectInfo>;
  deleteProject: (id: string) => Promise<unknown>;
  createScript: (projectId: string, data: { title: string; content?: unknown; format?: string }) => Promise<ScriptResponse>;
  saveScript: (projectId: string, scriptId: string, data: { color?: string; pinned?: boolean; sort_order?: number }) => Promise<ScriptResponse>;
  /** Resolves to the name the file is stored under, where the storage names files itself. */
  importAsset?: (projectId: string, asset: {
    id: string; filename: string; mime_type: string; bytes: Uint8Array; original_name?: string; tags?: string[];
  }) => Promise<string | void>;
  restoreLocations?: (projectId: string, locations: LocationEntry[]) => Promise<void>;
  /** Where the storage keeps version history: write one check-in under its own date. */
  importVersion?: (projectId: string, version: { message: string; date: string; scripts: VersionScript[] }) => Promise<unknown>;
  /** Where the account has limits: reject when the archive would not fit,
   *  before anything is created. */
  checkQuota?: (plan: ArchivePlan) => Promise<void>;
}

/** What opening an archive would add. */
export interface ArchivePlan {
  /** Scripts it would create. */
  files: number;
  /** Bytes it would add: script files and images, uncompressed. */
  bytes: number;
  /** The biggest single image. */
  largestUpload: number;
}

/** Import onto this device, through whichever storage `api` is. */
export function deviceZipImportClient(): ZipImportClient {
  const local = api as unknown as Partial<Pick<ZipImportClient, 'importAsset' | 'importVersion'>>;
  return {
    createProject: (name) => api.createProject(name),
    updateProject: (id, data) => api.updateProject(id, data),
    deleteProject: (id) => api.deleteProject(id),
    createScript: (projectId, data) => api.createScript(projectId, data),
    saveScript: (projectId, scriptId, data) => api.saveScript(projectId, scriptId, data),
    ...(local.importAsset ? { importAsset: local.importAsset.bind(api) } : {}),
    ...(local.importVersion ? { importVersion: local.importVersion.bind(api) } : {}),
    restoreLocations: async (projectId, locations) => {
      // All or none: a Location Database half written would read as complete.
      const created: string[] = [];
      try {
        for (const location of locations) created.push((await api.createLocation(projectId, location)).id);
        // Each was given an id of its own, so the pins on a map are pointed at those.
        const newIds = new Map(locations.map((l, i) => [l.id, created[i]]));
        for (const { id, map } of locations) {
          if (map?.pins.length) await api.updateLocation(projectId, newIds.get(id)!, { map: remapPins(map, (pin) => newIds.get(pin)) });
        }
      } catch (err) {
        for (const id of created) await api.deleteLocation(projectId, id).catch(() => {});
        throw err;
      }
    },
  };
}

/**
 * Import into the signed-in cloud account rather than this device.
 *
 * Every request is tied to the server and account the import started on: if
 * the writer signs out or switches server part-way, the remaining requests
 * fail instead of landing in another account. Images go up under the fresh id
 * the import chose, through the same idempotent route device sync uses.
 */
export function cloudZipImportClient(): ZipImportClient {
  const base = getApiBase();
  const userId = useSettingsStore.getState().collabAuth.user?.id;
  const scope: CloudRequestScope = {
    base,
    isCurrent: () => getApiBase() === base && useSettingsStore.getState().collabAuth.user?.id === userId,
  };
  return {
    createProject: (name) => cloudApi.createProject(name),
    updateProject: (id, data) => cloudApi.updateProject(id, data, scope),
    deleteProject: (id) => cloudApi.deleteProject(id, scope),
    createScript: (projectId, data) => cloudApi.createScript(projectId, data, scope),
    saveScript: (projectId, scriptId, data) => cloudApi.saveScript(projectId, scriptId, data, scope),
    importAsset: async (projectId, asset) => {
      try {
        const stored = await cloudApi.putDeviceAsset(projectId, asset.id, asset.bytes, asset.original_name || asset.filename, asset.mime_type, scope);
        // The device-asset route takes the file alone; its tags follow it.
        // A picture that is stored stays in the import even if its tags cannot follow.
        if (asset.tags?.length) {
          await cloudApi.updateAssetTags(projectId, asset.id, asset.tags, scope)
            .catch((err) => console.warn('[zipImport] could not tag asset', asset.id, err));
        }
        return stored.filename;
      } catch (err) {
        // The device-asset route reports a quota refusal without the dialog
        // other writes get (device sync shows its own status); show it here.
        const detail = err instanceof ApiError ? (err.body as { detail?: QuotaErrorDetail } | null)?.detail : undefined;
        if (err instanceof ApiError && err.status === 402 && detail?.error === 'quota_exceeded') {
          dispatchApiEvent('opendraft:quota-exceeded', detail);
          throw new ApiError(402, err.body, err.message, true);
        }
        throw err;
      }
    },
    restoreLocations: async (projectId, locations) => {
      await cloudApi.replaceLocationList(projectId, locations, null, scope);
    },
    checkQuota: async (plan) => {
      try {
        await cloudApi.checkAdditions({
          files: plan.files, bytes: plan.bytes, largest_upload_bytes: plan.largestUpload,
        }, scope);
      } catch (err) {
        // A server from before this check has no such route. Go ahead: it
        // still checks every script and image as it is written.
        if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
          console.warn('[zipImport] this server cannot check the archive against its limits first', err);
          return;
        }
        throw err;
      }
    },
  };
}

/** Count what an archive would add, reading each entry's uncompressed size. */
export async function measureArchive(zip: JSZip, paths: string[]): Promise<ArchivePlan> {
  const files = groupScriptFiles(paths, 'scripts/').length;
  let bytes = 0;
  let largestUpload = 0;
  const sizeOf = async (path: string) => {
    const file = zip.file(path);
    return file ? (await file.async('uint8array')).byteLength : 0;
  };
  for (const path of paths) {
    if (path.startsWith('scripts/') && !path.slice('scripts/'.length).includes('/')) bytes += await sizeOf(path);
  }
  if (zip.file('assets/index.json')) {
    const index = await readJson(zip, 'assets/index.json').catch(() => []);
    for (const asset of Array.isArray(index) ? (index as AssetIndexEntry[]) : []) {
      if (typeof asset?.path !== 'string') continue;
      const size = await sizeOf(asset.path);
      bytes += size;
      largestUpload = Math.max(largestUpload, size);
    }
  }
  return { files, bytes, largestUpload };
}

/** A quota refusal: every later script would be refused the same way. */
function isQuotaRefusal(err: unknown): boolean {
  return err instanceof ApiError && err.status === 402;
}

export interface ZipImportResult {
  projectId: string;
  imported: number;
  /** Titles of the scripts that came across, in the order they were created. */
  importedTitles: string[];
  /** Titles of scripts that could not be imported. */
  failed: string[];
  assetsRestored: number;
  /** The archive was made somewhere that could not read image bytes. */
  assetsOmitted: boolean;
  /** Names of files the archive carried that could not be written here. */
  assetsFailed: string[];
  propertiesRestored: boolean;
  locationsRestored: number;
  /** The archive held locations that could not be written here. */
  locationsFailed: boolean;
  historyRestored: number;
  /** Check-ins that could not be written, or all of them where this storage keeps no history. */
  historyFailed: number;
  /** What the archive itself could not include when it was made. */
  leftOutAtExport: LeftOut[];
}

/** An archive opened for the writer to look over before anything is created. */
export interface OpenedArchive {
  zip: JSZip;
  paths: string[];
  fileName: string;
  /** The project's name, as the archive gives it. */
  name: string;
  scripts: string[];
  assets: number;
  locations: number;
  history: number;
  assetsOmitted: boolean;
  leftOut: LeftOut[];
}

interface ScriptEntry {
  name: string;
  /** The id it had where the archive was made: what the history refers to. */
  id?: string;
  /** Position in the archive — v1 archives carry no sort_order, but were
   *  written in the project's list order. */
  index: number;
  metaPath?: string;
  contentPath?: string;
}

const META_SUFFIX = '.meta.json';
const CONTENT_SUFFIX = '.json';

/**
 * Pair up `{name}.meta.json` and `{name}.json` files under `prefix`.
 *
 * Suffix matching, not a regex: the old `/(.+)\.(meta\.json|json)$/` let the
 * greedy `.+` swallow ".meta", so every meta file was read as the content of a
 * second script named "{name}.meta" — the "duplicated screenplay" users saw.
 */
export function groupScriptFiles(paths: string[], prefix: string): ScriptEntry[] {
  const byName = new Map<string, ScriptEntry>();
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    if (!rest || rest.includes('/')) continue;
    let name: string;
    let isMeta: boolean;
    if (rest.toLowerCase().endsWith(META_SUFFIX)) {
      name = rest.slice(0, -META_SUFFIX.length);
      isMeta = true;
    } else if (rest.toLowerCase().endsWith(CONTENT_SUFFIX)) {
      name = rest.slice(0, -CONTENT_SUFFIX.length);
      isMeta = false;
    } else {
      continue;
    }
    if (!name) continue;
    let entry = byName.get(name);
    if (!entry) {
      entry = { name, index: byName.size };
      byName.set(name, entry);
    }
    if (isMeta) entry.metaPath = path;
    else entry.contentPath = path;
  }
  return Array.from(byName.values());
}

/**
 * Point every reference to an imported image at its new id and the new
 * project: image nodes (`attrs.assetId` + `attrs.projectId`, and
 * `attrs.filename` where the new file is stored under another name), every
 * `imageAssetId` (costumes and the like), and character profile portraits.
 * Images are imported under fresh ids because an asset id
 * is unique across the whole local database — importing a project back into
 * the library it came from would otherwise collide with the original's rows.
 * References to images that did not come across are left as they were.
 */
export function remapAssets<T>(
  content: T,
  idMap: Map<string, string>,
  newProjectId: string,
  /** New id → the name its file is stored under, where that changed. */
  filenames: Map<string, string> = new Map(),
): T {
  if (idMap.size === 0) return content;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = walk(v);
    }
    if (typeof out.imageAssetId === 'string' && idMap.has(out.imageAssetId)) out.imageAssetId = idMap.get(out.imageAssetId);
    // A Beat Board photo also keeps the name its file is stored under (utils/beatPictures).
    if (typeof out.imageFilename === 'string' && typeof out.imageAssetId === 'string' && filenames.has(out.imageAssetId)) {
      out.imageFilename = filenames.get(out.imageAssetId);
    }
    const attrs = out.attrs as Record<string, unknown> | undefined;
    if (attrs && typeof attrs === 'object' && typeof attrs.assetId === 'string' && idMap.has(attrs.assetId)) {
      const newId = idMap.get(attrs.assetId)!;
      out.attrs = {
        ...attrs,
        assetId: newId,
        ...('projectId' in attrs ? { projectId: newProjectId } : {}),
        ...(typeof attrs.filename === 'string' && filenames.has(newId) ? { filename: filenames.get(newId) } : {}),
      };
    }
    // A scene's voice notes (utils/voiceNotes).
    if (Array.isArray(out.voiceNotes)) {
      out.voiceNotes = readVoiceNotes(out.voiceNotes).map((note) => {
        const newId = idMap.get(note.assetId);
        return newId ? { ...note, assetId: newId, projectId: newProjectId, filename: filenames.get(newId) ?? note.filename } : note;
      });
    }
    // Storyboard frames on a scene heading or shot (utils/storyboard).
    const frames = storyboardFramesIn(out.attrs as Record<string, unknown> | undefined);
    if (frames.some((f) => idMap.has(f.assetId))) {
      out.attrs = {
        ...(out.attrs as Record<string, unknown>),
        [STORYBOARD_ATTR]: frames.map((f) => {
          const newId = idMap.get(f.assetId);
          if (!newId) return f;
          return { ...f, assetId: newId, projectId: newProjectId, ...(f.filename && filenames.has(newId) ? { filename: filenames.get(newId)! } : {}) };
        }),
      };
    }
    return out;
  };
  const result = walk(content) as Record<string, unknown>;

  // Portraits: a list of ids, or of { id | assetId, … } (see snapshotAssets).
  const profiles = result && typeof result === 'object' ? result._characterProfiles : undefined;
  if (Array.isArray(profiles)) {
    result._characterProfiles = profiles.map((p) => {
      if (!p || typeof p !== 'object' || !Array.isArray((p as Record<string, unknown>).images)) return p;
      const images = ((p as Record<string, unknown>).images as unknown[]).map((img) => {
        if (typeof img === 'string') return idMap.get(img) ?? img;
        if (img && typeof img === 'object') {
          const rec = { ...(img as Record<string, unknown>) };
          for (const key of ['assetId', 'id']) {
            if (typeof rec[key] === 'string' && idMap.has(rec[key] as string)) rec[key] = idMap.get(rec[key] as string);
          }
          return rec;
        }
        return img;
      });
      const rec = p as Record<string, unknown>;
      return { ...rec, images, ...(rec.imageAlts ? { imageAlts: remapAltMap(rec.imageAlts, (id) => idMap.get(id) ?? id) } : {}) };
    });
  }
  if (result && typeof result === 'object' && '_visualBoards' in result) {
    result._visualBoards = remapBoardAssets(result._visualBoards, idMap, filenames);
  }
  return result as T;
}

async function readJson(zip: JSZip, path: string): Promise<unknown> {
  const file = zip.file(path);
  if (!file) throw new Error(`missing ${path}`);
  const text = await file.async('string');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${path} is not valid JSON`);
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A list from the archive, or nothing when it is missing or unreadable. */
/** A list the manifest points at. A path that is not a string is ignored, never handed to JSZip. */
async function readList<T>(zip: JSZip, path: unknown): Promise<T[]> {
  if (typeof path !== 'string' || !path || !zip.file(path)) return [];
  const raw = await readJson(zip, path).catch(() => []);
  return Array.isArray(raw) ? (raw as T[]) : [];
}

async function readManifest(zip: JSZip): Promise<ArchiveManifest | null> {
  const raw = zip.file('manifest.json') ? await readJson(zip, 'manifest.json').catch(() => null) : null;
  return isRecord(raw) && Array.isArray(raw.scripts) ? (raw as unknown as ArchiveManifest) : null;
}

/** The archive's scripts: by the manifest where there is one, else by pairing file names. */
function scriptEntries(manifest: ArchiveManifest | null, paths: string[]): ScriptEntry[] {
  if (!manifest) return groupScriptFiles(paths, 'scripts/');
  return manifest.scripts
    .filter((s) => isRecord(s) && typeof s.content === 'string')
    .map((s, index) => ({
      name: typeof s.title === 'string' && s.title ? s.title : s.content.replace(/^scripts\//, '').replace(/\.json$/i, ''),
      id: typeof s.id === 'string' ? s.id : undefined,
      index,
      metaPath: typeof s.meta === 'string' ? s.meta : undefined,
      contentPath: s.content,
    }));
}

/** Open an archive and read what it would bring in, without creating anything. */
export async function openProjectArchive(input: File | ArrayBuffer, fileName = ''): Promise<OpenedArchive> {
  const isFile = typeof File !== 'undefined' && input instanceof File;
  const buf = isFile ? await (input as File).arrayBuffer() : (input as ArrayBuffer);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch (err) {
    console.error('[zipImport] not a readable zip', err);
    throw new Error(t('messages:import.zipInvalid'));
  }

  const paths: string[] = [];
  zip.forEach((path, entry) => { if (!entry.dir) paths.push(path); });

  if (!zip.file('project.json')) {
    // A single-script archive puts its pair at the root. Say so, rather than
    // the bare "missing project.json" that told the writer nothing.
    if (groupScriptFiles(paths, '').length > 0) {
      throw new Error(t('messages:import.zipSingleScript'));
    }
    throw new Error(t('messages:import.zipNoProject'));
  }

  const projectRaw = await readJson(zip, 'project.json');
  const projectData = isRecord(projectRaw) ? projectRaw : {};
  const manifest = await readManifest(zip);
  const archiveName = (isFile ? (input as File).name : fileName).replace(/\.zip$/i, '');
  return {
    zip,
    paths,
    fileName: archiveName,
    name: (typeof projectData.name === 'string' && projectData.name.trim()) || archiveName || 'Imported Project',
    scripts: scriptEntries(manifest, paths).map((e) => e.name),
    assets: (await readList<AssetIndexEntry>(zip, 'assets/index.json')).length,
    locations: (await readList<LocationEntry>(zip, manifest?.locations)).length,
    history: (await readList<HistoryEntry>(zip, manifest?.history)).length,
    assetsOmitted: projectData.assets_omitted === true,
    leftOut: Array.isArray(manifest?.left_out) ? manifest.left_out.filter(isRecord) as unknown as LeftOut[] : [],
  };
}

/** Point a location's pictures at the files' new ids. */
function remapLocation(location: LocationEntry, idMap: Map<string, string>): LocationEntry {
  const to = (id: string) => idMap.get(id) ?? id;
  return {
    ...location,
    imageAssetIds: location.imageAssetIds.map(to),
    ...(location.imageAlts ? { imageAlts: remapAltMap(location.imageAlts, to) } : {}),
    looks: location.looks.map((look) => (look.imageAssetId ? { ...look, imageAssetId: to(look.imageAssetId) } : look)),
    ...(location.map ? { map: { ...location.map, imageAssetId: to(location.map.imageAssetId) } } : {}),
  };
}

/** Bring an opened archive in as a new project. */
export async function importProjectArchive(
  archive: OpenedArchive,
  client: ZipImportClient = deviceZipImportClient(),
): Promise<ZipImportResult> {
  const { zip, paths } = archive;

  // Turn the whole archive away up front when the account has no room for
  // it, rather than create a project and stop part-way through.
  if (typeof client.checkQuota === 'function') {
    await client.checkQuota(await measureArchive(zip, paths));
  }

  const projectRaw = await readJson(zip, 'project.json');
  const projectData = isRecord(projectRaw) ? projectRaw : {};
  const manifest = await readManifest(zip);

  let project: ProjectInfo;
  try {
    project = await client.createProject(archive.name);
  } catch (err) {
    // Only a name clash (the web backend's project ids are name slugs) is
    // worth a retry; anything else is a real failure the writer should see.
    if (!(err instanceof ApiError && err.status === 409)) throw err;
    project = await client.createProject(`${archive.name} (${new Date().toLocaleString()})`);
  }

  try {
    // ── Properties ── logline, author, WGA, the project dictionary…
    let propertiesRestored = true;
    if (isRecord(projectData.properties)) {
      try {
        await client.updateProject(project.id, { properties: projectData.properties as Partial<ProjectProperties> });
      } catch (err) {
        console.error('[zipImport] could not restore project properties', err);
        propertiesRestored = false;
      }
    }

    // ── Assets ── under fresh ids; the scripts are rewritten to match below.
    const idMap = new Map<string, string>();
    const filenames = new Map<string, string>();
    const assetsFailed: string[] = [];
    for (const asset of await readList<AssetIndexEntry>(zip, 'assets/index.json')) {
      const name = (typeof asset?.original_name === 'string' && asset.original_name)
        || (typeof asset?.filename === 'string' ? asset.filename : '');
      const file = typeof asset?.path === 'string' ? zip.file(asset.path) : null;
      if (!file || typeof asset.id !== 'string' || typeof asset.filename !== 'string' || typeof client.importAsset !== 'function') {
        assetsFailed.push(name);
        continue;
      }
      try {
        const newId = uuid();
        const stored = await client.importAsset(project.id, {
          id: newId,
          filename: asset.filename,
          mime_type: asset.mime_type || 'application/octet-stream',
          bytes: await file.async('uint8array'),
          ...(asset.original_name ? { original_name: asset.original_name } : {}),
          ...(Array.isArray(asset.tags) ? { tags: asset.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim() !== '') } : {}),
        });
        idMap.set(asset.id, newId);
        if (typeof stored === 'string' && stored) filenames.set(newId, stored);
      } catch (err) {
        console.warn('[zipImport] could not restore asset', asset.id, err);
        // Out of storage, or an image over the upload limit: stop the
        // import rather than bring the project across without its images.
        if (isQuotaRefusal(err)) throw err;
        assetsFailed.push(name);
      }
    }

    // ── Scripts ── read every pair first, so order can be settled before any
    // is created; then create one at a time, which keeps that order.
    const failed: string[] = [];
    const prepared: Array<{ id?: string; title: string; meta: Partial<ScriptMeta>; content: Record<string, unknown>; sortOrder: number; index: number }> = [];
    for (const entry of scriptEntries(manifest, paths)) {
      try {
        const metaRaw = entry.metaPath ? await readJson(zip, entry.metaPath) : {};
        const meta = (isRecord(metaRaw) ? metaRaw : {}) as Partial<ScriptMeta>;
        const contentRaw = entry.contentPath ? await readJson(zip, entry.contentPath) : {};
        prepared.push({
          id: entry.id,
          title: (typeof meta.title === 'string' && meta.title) || entry.name,
          meta,
          content: remapAssets(isRecord(contentRaw) ? contentRaw : {}, idMap, project.id, filenames),
          sortOrder: typeof meta.sort_order === 'number' ? meta.sort_order : Number.MAX_SAFE_INTEGER,
          index: entry.index,
        });
      } catch (err) {
        console.error('[zipImport] could not read script', entry.name, err);
        failed.push(entry.name);
      }
    }
    prepared.sort((a, b) => a.sortOrder - b.sortOrder || a.index - b.index);

    /** The archive's script ids, and the ids the same scripts have here. */
    const scriptIds = new Map<string, string>();
    const importedTitles: string[] = [];
    for (let i = 0; i < prepared.length; i++) {
      const s = prepared[i];
      try {
        const created = await client.createScript(project.id, {
          title: s.title,
          content: s.content,
          ...(typeof s.meta.format === 'string' ? { format: s.meta.format } : {}),
        });
        importedTitles.push(s.title);
        if (s.id) scriptIds.set(s.id, created.meta.id);
        // createScript takes none of these. sort_order is renumbered rather
        // than copied: scripts that were never reordered all carry 0, and
        // creation order alone is not a stable sort key.
        try {
          await client.saveScript(project.id, created.meta.id, {
            sort_order: i,
            ...(typeof s.meta.color === 'string' ? { color: s.meta.color } : {}),
            ...(typeof s.meta.pinned === 'boolean' ? { pinned: s.meta.pinned } : {}),
          });
        } catch (err) {
          console.warn('[zipImport] could not restore color/pin/order for', s.title, err);
        }
      } catch (err) {
        console.error('[zipImport] could not create script', s.title, err);
        // Over the account's quota: stop, and let the caller show why, rather
        // than leave a project missing every script past the limit.
        if (isQuotaRefusal(err)) throw err;
        failed.push(s.title);
      }
    }

    if (importedTitles.length === 0 && failed.length > 0) {
      throw new Error(t('messages:import.zipNoneImported', { count: failed.length }));
    }

    // ── Ideas, the Season Board and room notes ── filed under the scripts' new ids.
    const properties = isRecord(projectData.properties) ? projectData.properties as Partial<ProjectProperties> : {};
    const filed: Partial<ProjectProperties> = {};
    if (Array.isArray(properties.ideas) && properties.ideas.some((i) => i?.script_id)) filed.ideas = withScriptIds(properties.ideas, scriptIds);
    if (Array.isArray(properties.season_board)) filed.season_board = withSeasonScriptIds(properties.season_board, scriptIds);
    const room = readRoomNotes(properties.room_notes);
    if (room.length) filed.room_notes = withNewScriptIds(room, scriptIds);
    if (propertiesRestored && Object.keys(filed).length > 0) {
      try {
        await client.updateProject(project.id, { properties: { ...properties, ...filed } });
      } catch (err) {
        console.warn('[zipImport] could not file the ideas, episodes and room notes under the new scripts', err);
        propertiesRestored = false;
      }
    }

    // ── Locations ──
    const locations = sanitizeLocations(await readList<LocationEntry>(zip, manifest?.locations));
    let locationsRestored = 0;
    let locationsFailed = false;
    if (locations.length > 0) {
      try {
        if (!client.restoreLocations) throw new Error('this storage cannot hold locations');
        await client.restoreLocations(project.id, locations.map((l) => remapLocation(l, idMap)));
        locationsRestored = locations.length;
      } catch (err) {
        console.warn('[zipImport] could not restore the Location Database', err);
        locationsFailed = true;
      }
    }

    // ── History ── oldest first. A script deleted before the export still has
    // its check-ins: it gets an id of its own here, the same in each one.
    const history = await readList<HistoryEntry>(zip, manifest?.history);
    let historyRestored = 0;
    if (history.length > 0 && client.importVersion) {
      const idFor = (id: string) => {
        if (!scriptIds.has(id)) scriptIds.set(id, uuid());
        return scriptIds.get(id)!;
      };
      for (const version of history) {
        try {
          const scripts: VersionScript[] = [];
          for (const s of version.scripts) {
            const content = await readJson(zip, s.path);
            scripts.push({
              script_id: idFor(s.id),
              title: s.title,
              content: isRecord(content) ? remapAssets(content, idMap, project.id, filenames) : null,
            });
          }
          await client.importVersion(project.id, { message: version.message, date: version.date, scripts });
          historyRestored++;
        } catch (err) {
          console.warn('[zipImport] could not restore check-in', version.message, err);
        }
      }
    }

    return {
      projectId: project.id,
      imported: importedTitles.length,
      importedTitles,
      failed,
      assetsRestored: idMap.size,
      assetsOmitted: projectData.assets_omitted === true,
      assetsFailed,
      propertiesRestored,
      locationsRestored,
      locationsFailed,
      historyRestored,
      historyFailed: history.length - historyRestored,
      leftOutAtExport: archive.leftOut,
    };
  } catch (err) {
    // Don't leave an empty husk of a project behind a failed import.
    try {
      await client.deleteProject(project.id);
    } catch (cleanupErr) {
      console.warn('[zipImport] could not remove the half-imported project', cleanupErr);
    }
    throw err;
  }
}
