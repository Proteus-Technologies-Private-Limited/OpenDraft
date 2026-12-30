/** Syncs everything in a device project besides its screenplays: the project's
 * details (name, colour, title-page and production properties), its Location
 * Database, and its pictures and other assets. Runs inside each device-project
 * sync pass (deviceProjectSync.ts), under the same per-project lock.
 *
 * Details and locations are three-way merged against what both sides last
 * agreed on, so a change on either side reaches the other; where both changed
 * the same field or record, this device's version wins and the cloud's is
 * replaced — there is nothing as large as a scene to lose, and asking about a
 * logline in the background would be worse. A session of the writers' room is
 * the exception: it holds pages of notes, so both sides' are kept. Assets never change once stored,
 * so they are a union: each side gets what it lacks. Like screenplays, a
 * deletion is not copied: a picture deleted on one side is left on the other,
 * where a document may still show it.
 *
 * A server that predates these routes answers 404 or 405; that part is skipped
 * and the screenplays still sync. */
import { api, ApiError, type LocationEntry, type MapSequence, type ProjectInfo, type ProjectProperties } from './api';
import { cloudApi, type CloudRequestScope } from './cloudApi';
import {
  readDeviceLocationsRaw, readProjectSyncBases, rememberProjectSyncBases, writeDeviceLocations,
  type DeviceBinding,
} from './deviceSyncStore';
import { sanitizeLocations } from '../utils/locationData';
import { DeviceSyncMessage, itemId, itemKey, type SyncAttempts } from './syncAttempts';
import { t } from '../i18n';
import { SERIES_PAGE_PROPERTY } from '../utils/seriesPitch';
import { applyMerge, mergeScripts, type ScriptMergeResult } from '../utils/scriptMerge';
import { mergeSessions, readRoomNotes } from '../utils/roomNotes';

/** Properties that describe this device's copy, not the project. */
const DEVICE_ONLY = new Set(['folder_path', 'file_format']);
/** The server's own limit for one asset (asset_service.MAX_FILE_SIZE). */
const MAX_ASSET_BYTES = 50 * 1024 * 1024;

export type ProjectExtra = 'details' | 'locations' | 'assets';

type Details = Record<string, unknown>;
/** The Idea Inbox among a project's details. */
const IDEAS = 'p.ideas';
/** The Season Board among a project's details. */
const SEASON = 'p.season_board';
/** The writers' room notes among a project's details. */
const ROOM_NOTES = 'p.room_notes';
/** Details a server may be too old to keep. */
const NEWER_DETAILS = [
  'p.story_bible', IDEAS, SEASON, ROOM_NOTES,
  ...Object.values(SERIES_PAGE_PROPERTY).map((key) => `p.${key}`),
];
type AssetMeta = { id: string; filename: string; original_name?: string; mime_type: string; size_bytes?: number };
type LocalAssets = {
  listAssets: (projectId: string) => Promise<AssetMeta[]>;
  getAssetBytes?: (projectId: string, assetId: string) => Promise<Uint8Array>;
  importAsset?: (projectId: string, asset: { id: string; filename: string; mime_type: string; bytes: Uint8Array }) => Promise<void>;
};

const unsupported = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 405);

/** The fields of a project that sync, flattened so each merges on its own. */
export function projectDetails(project: Pick<ProjectInfo, 'name' | 'color' | 'properties'>): Details {
  const details: Details = { name: project.name, color: project.color ?? '' };
  for (const [key, value] of Object.entries(project.properties ?? {})) {
    if (!DEVICE_ONLY.has(key)) details[`p.${key}`] = value;
  }
  return details;
}

function unflatten(details: Details) {
  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) if (key.startsWith('p.')) properties[key.slice(2)] = value;
  return { name: String(details.name ?? ''), color: String(details.color ?? ''), properties: properties as Partial<ProjectProperties> };
}

const blank = (value: unknown) => value === undefined || value === null || value === ''
  || (Array.isArray(value) && value.length === 0);

/** Three-way merge of flat records; where both sides changed a field, this device wins.
 * With no base (the first pass), a field set on only one side is taken from it. */
export function mergeDetails(base: Details | null, device: Details, cloud: Details): Details {
  if (!base) {
    const out: Details = { ...cloud };
    for (const [key, value] of Object.entries(device)) if (!blank(value) || !(key in cloud)) out[key] = value;
    // Ideas written down on both sides are all kept, and so are room sessions and a season planned on both.
    for (const key of [IDEAS, SEASON, ROOM_NOTES]) {
      if (!Array.isArray(device[key]) || !Array.isArray(cloud[key])) continue;
      const lists = mergeScripts(null, prefixed({ [key]: device[key] }), prefixed({ [key]: cloud[key] }));
      out[key] = applyMerge(keepBothSessions(lists, null), {})[`_d.${key}`];
    }
    return out;
  }
  const result = mergeScripts(
    { type: 'doc', content: [], ...prefixed(base) },
    { type: 'doc', content: [], ...prefixed(device) },
    { type: 'doc', content: [], ...prefixed(cloud) },
  );
  const merged = applyMerge(keepBothSessions(result, base), {}); // unchosen conflicts keep this device's side
  const out: Details = {};
  for (const [key, value] of Object.entries(merged)) if (key.startsWith('_d.')) out[key.slice(3)] = value;
  return out;
}

/** Room sessions changed on both sides, merged in place of this device's; one deleted on a side and changed on the other stays. */
function keepBothSessions(result: ScriptMergeResult, base: Details | null): ScriptMergeResult {
  const agreed = readRoomNotes(base?.[ROOM_NOTES]);
  return {
    ...result,
    conflicts: result.conflicts.map((conflict) => {
      if (conflict.kind !== 'item' || conflict.key !== `_d.${ROOM_NOTES}`) return conflict;
      const [mine] = readRoomNotes([conflict.device]);
      const [theirs] = readRoomNotes([conflict.cloud]);
      if (!mine || !theirs) return { ...conflict, device: conflict.device ?? conflict.cloud };
      return { ...conflict, device: mergeSessions(agreed.find((s) => s.id === mine.id), mine, theirs) };
    }),
  };
}

const prefixed = (details: Details) => Object.fromEntries(Object.entries(details).map(([k, v]) => [`_d.${k}`, v]));

/** Three-way merge of two location lists by id; where both changed one, this device wins. */
export function mergeLocationLists(base: LocationEntry[] | null, device: LocationEntry[], cloud: LocationEntry[]): LocationEntry[] {
  const result = mergeScripts(
    base ? { type: 'doc', content: [], _locations: base } : null,
    { type: 'doc', content: [], _locations: device },
    { type: 'doc', content: [], _locations: cloud },
  );
  const merged = applyMerge(result, {})._locations;
  return Array.isArray(merged) ? merged as LocationEntry[] : [];
}

/** A location whose map says this about its action sequences; undefined for nothing at all. */
function withSequences(location: LocationEntry, sequences: MapSequence[] | undefined): LocationEntry {
  if (!location.map) return location;
  const { imageAssetId, pins } = location.map;
  return { ...location, map: { imageAssetId, pins, ...(sequences ? { sequences } : {}) } };
}

/** The ids of the locations whose map says nothing about action sequences: it was written by something too old to keep them. */
const silentMaps = (locations: LocationEntry[]) => new Set(locations.filter(l => l.map && !l.map.sequences).map(l => l.id));

/**
 * The two lists merged, where either side may be too old to keep a map's action
 * sequences. A map that says nothing about them is not one whose sequences were
 * removed (that one says it has none):
 * - from the cloud, they are left out of the merge and stay on this device;
 * - from this device, an older version of the app wrote it, and they are put back
 *   as both sides last had them.
 * `agreed` is what both sides can hold, to remember as the base; `local` is that
 * with this device's own sequences.
 */
export function mergeSyncedLocations(base: LocationEntry[] | null, device: LocationEntry[], cloud: LocationEntry[]):
{ agreed: LocationEntry[]; local: LocationEntry[] } {
  const last = new Map(base?.map(l => [l.id, l.map?.sequences]));
  const here = device.map(l => (l.map && !l.map.sequences ? withSequences(l, last.get(l.id)) : l));
  const silent = silentMaps(cloud);
  const unsaid = (list: LocationEntry[]) => list.map(l => (silent.has(l.id) ? withSequences(l, undefined) : l));
  const agreed = mergeLocationLists(base && unsaid(base), unsaid(here), cloud);
  const own = new Map(here.map(l => [l.id, l.map?.sequences]));
  return { agreed, local: agreed.map(l => (silent.has(l.id) ? withSequences(l, own.get(l.id)) : l)) };
}

/** A list as the server says it now has it: without the action sequences it did not keep. */
function keptBy(server: LocationEntry[], sent: LocationEntry[]): LocationEntry[] {
  const silent = silentMaps(sanitizeLocations({ locations: server }));
  return sent.map(l => (silent.has(l.id) ? withSequences(l, undefined) : l));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function parse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** The details to write back to this device: the merge, with any edit made to
 * the project here while the pass ran merged over it (`read` is the copy the
 * merge was built from, `now` the project as it is). An edit here wins a clash,
 * as it would have at the start of the pass. */
export function detailsToWrite(read: Details, now: Details, merged: Details): Details {
  return same(now, read) ? merged : mergeDetails(read, now, merged);
}

/**
 * Details a server may not keep. One that predates the shared Story Bible, the
 * Idea Inbox, the Season Board, the room notes or a page about the series answers without it,
 * while one that has it always sends it, empty or not.
 * Its silence is not a deletion: that detail is left out of the merge, and out of
 * what both sides last agreed on, so it goes up whole once the server can hold it.
 */
export function heldBy(cloud: Details, details: Details): Details {
  const rest = { ...details };
  for (const key of NEWER_DETAILS) if (!(key in cloud)) delete rest[key];
  return rest;
}

/** The project's details are written whole, and neither side's update can be
 * made conditional on what was read (the project routes take no revision). So
 * each side is read again just before it is written, and an edit that landed
 * since is merged in rather than overwritten. */
async function syncDetails(binding: DeviceBinding, scope: CloudRequestScope, remoteId: string,
  baseRaw: string | null): Promise<boolean> {
  const [project, cloud] = await Promise.all([api.getProject(binding.project_id), cloudApi.getProject(remoteId, scope)]);
  const remote = projectDetails(cloud);
  const device = heldBy(remote, projectDetails(project));
  const merged = mergeDetails(parse<Details | null>(baseRaw, null), device, remote);
  if (!same(merged, remote)) {
    // Changed in the cloud since it was read: leave it, the next pass merges again.
    if (!same(projectDetails(await cloudApi.getProject(remoteId, scope)), remote)) return false;
    await cloudApi.updateProject(remoteId, unflatten(merged), scope);
  }
  // Re-read just before writing: the writer may have edited the details here
  // during the pass, and the write replaces them all.
  const current = await api.getProject(binding.project_id);
  const here = heldBy(remote, projectDetails(current));
  const local = detailsToWrite(device, here, merged);
  if (!same(local, here)) {
    const next = unflatten(local);
    // Keep this device's own properties (a linked folder) alongside the synced ones.
    const own = Object.fromEntries(Object.entries(current.properties ?? {}).filter(([key]) => DEVICE_ONLY.has(key)));
    await api.updateProject(current.id, { ...next, properties: { ...next.properties, ...own } });
  }
  // What the cloud now holds is what both sides last agreed on; an edit made
  // here during the pass differs from it and goes up on the next one.
  await rememberProjectSyncBases(binding, { details_base: JSON.stringify(merged) });
  return same(local, merged);
}

async function syncLocations(binding: DeviceBinding, scope: CloudRequestScope, remoteId: string,
  baseRaw: string | null): Promise<boolean> {
  const raw = await readDeviceLocationsRaw(binding.project_id);
  const device = sanitizeLocations(parse<unknown>(raw, []));
  let cloud: { locations: LocationEntry[]; revision: string };
  try {
    cloud = await cloudApi.readLocationList(remoteId, scope);
  } catch (error) {
    if (unsupported(error)) return true;
    throw error;
  }
  const remote = sanitizeLocations({ locations: cloud.locations });
  const { agreed, local } = mergeSyncedLocations(baseRaw ? sanitizeLocations(parse<unknown>(baseRaw, [])) : null, device, remote);
  let held = agreed;
  let revision = cloud.revision;
  if (!same(agreed, remote)) {
    try {
      const stored = await cloudApi.replaceLocationList(remoteId, local, cloud.revision, scope);
      revision = stored.revision;
      held = keptBy(stored.locations, local);
    } catch (error) {
      // Another device wrote meanwhile: not a failure, the next pass merges again.
      if (error instanceof ApiError && error.status === 412) return false;
      throw error;
    }
  }
  if (!same(local, device) && !await writeDeviceLocations(binding.project_id, raw, local)) {
    return false; // edited here during the pass: try again next time, base unchanged
  }
  await rememberProjectSyncBases(binding, { locations_base: JSON.stringify(held), locations_revision: revision });
  return true;
}

async function syncAssets(binding: DeviceBinding, scope: CloudRequestScope, remoteId: string,
  syncedRaw: string | null, attempts: SyncAttempts): Promise<boolean> {
  const local = api as unknown as LocalAssets;
  if (typeof local.getAssetBytes !== 'function' || typeof local.importAsset !== 'function') return true;
  const [mine, theirs] = await Promise.all([
    local.listAssets(binding.project_id),
    cloudApi.listAssets(remoteId, scope).catch(error => { if (unsupported(error)) return null; throw error; }),
  ]);
  if (!theirs) return true;
  const known = new Set(parse<string[]>(syncedRaw, []));
  const here = new Map(mine.map(asset => [asset.id, asset]));
  const there = new Map(theirs.map(asset => [asset.id, asset]));
  // A file deleted since it failed takes its sync issue with it, and so does one
  // now on both sides: an upload whose reply was lost had reached the cloud.
  for (const record of attempts.all()) {
    const id = itemId(record.item);
    if ((record.kind === 'upload' || record.kind === 'download') && here.has(id) && there.has(id)) {
      await attempts.forget(record.item);
    } else if ((record.kind === 'upload' && !here.has(id)) || (record.kind === 'download' && !there.has(id))) {
      await attempts.forget(record.item);
    }
  }
  const synced = new Set<string>([...here.keys()].filter(id => there.has(id)));
  let complete = true;
  let routeMissing = false;
  // An asset that failed waits for its next try, and one that needs a decision
  // or was left out by the writer is skipped: only a retry still due holds the
  // assets as pending.
  const skip = (item: string) => {
    if (attempts.due(item)) return false;
    if (attempts.retrying(item)) complete = false;
    return true;
  };
  for (const asset of mine) {
    // Known on both before and now gone from the cloud: deleted there, not re-sent.
    if (there.has(asset.id) || known.has(asset.id) || routeMissing || !scope.isCurrent()) continue;
    const item = itemKey('upload', asset.id);
    const name = asset.original_name || asset.filename;
    if (skip(item)) continue;
    if ((asset.size_bytes ?? 0) > MAX_ASSET_BYTES) {
      await attempts.fail(item, 'upload', name, 'tooLarge');
      continue;
    }
    try {
      const bytes = await local.getAssetBytes(binding.project_id, asset.id);
      await cloudApi.putDeviceAsset(remoteId, asset.id, bytes, name, asset.mime_type, scope);
      synced.add(asset.id);
      await attempts.succeed(item);
    } catch (error) {
      if (unsupported(error)) routeMissing = true;
      else {
        console.warn('[cloud] could not upload asset', asset.id, error);
        await attempts.fail(item, 'upload', name, error, asset.size_bytes ?? 0);
        if (attempts.retrying(item)) complete = false;
      }
    }
  }
  for (const asset of theirs) {
    if (here.has(asset.id) || known.has(asset.id) || !scope.isCurrent()) continue;
    const item = itemKey('download', asset.id);
    if (skip(item)) continue;
    try {
      const bytes = await cloudApi.downloadAsset(remoteId, asset.id, scope);
      await local.importAsset(binding.project_id, {
        id: asset.id, filename: asset.filename, mime_type: asset.mime_type, bytes,
      });
      synced.add(asset.id);
      await attempts.succeed(item);
    } catch (error) {
      console.warn('[cloud] could not download asset', asset.id, error);
      await attempts.fail(item, 'download', asset.original_name || asset.filename, error);
      if (attempts.retrying(item)) complete = false;
    }
  }
  // Remember what is on both sides, plus what was known before and is now on one
  // side only (a deletion), so neither is sent back.
  for (const id of known) if (here.has(id) || there.has(id)) synced.add(id);
  await rememberProjectSyncBases(binding, { assets_synced: JSON.stringify([...synced]) });
  return complete;
}

/** One pass over the project's details, locations and assets. Each part fails
 * on its own: a problem with one picture does not hold up the locations. Each
 * part counts its own failures as one item (for the assets: reading the two
 * lists), and each file counts its own besides. A part that synced less than
 * two minutes ago (`fresh`) is skipped, unless a file retry is due. Returns the
 * parts still waiting for a retry, and the parts that synced (for the assets:
 * whose lists were read). */
export async function syncProjectExtras(binding: DeviceBinding, scope: CloudRequestScope, remoteId: string,
  attempts: SyncAttempts, fresh: (part: ProjectExtra) => boolean = () => false,
): Promise<{ pending: ProjectExtra[]; synced: ProjectExtra[] }> {
  const bases = await readProjectSyncBases(binding.project_id);
  const pending: ProjectExtra[] = [];
  const synced: ProjectExtra[] = [];
  const part = async (name: ProjectExtra, task: () => Promise<boolean>) => {
    const filesWaiting = name === 'assets' && attempts.assetRetrying();
    if (fresh(name) && !(name === 'assets' && attempts.assetRetryDue())) {
      if (filesWaiting) pending.push(name);
      return;
    }
    if (!attempts.due(name)) {
      if (attempts.retrying(name) || filesWaiting) pending.push(name);
      return;
    }
    try {
      // False is not a failure: an edit landed during the pass (or a file waits
      // for its next try), and a later pass finishes it.
      const done = scope.isCurrent() && await task();
      await attempts.succeed(name);
      // The asset lists were read: a file still waiting is retried when it is due
      // (assetRetryDue), not by listing everything on every pass.
      if (done || name === 'assets') synced.push(name);
      if (!done) pending.push(name);
    } catch (error) {
      console.warn(`[cloud] could not sync the project's ${name}:`, error);
      await attempts.fail(name, name, '', error);
      if (attempts.retrying(name) || filesWaiting) pending.push(name);
    }
  };
  await part('details', () => syncDetails(binding, scope, remoteId, bases?.details_base ?? null));
  await part('locations', () => syncLocations(binding, scope, remoteId, bases?.locations_base ?? null));
  await part('assets', () => syncAssets(binding, scope, remoteId, bases?.assets_synced ?? null, attempts));
  return { pending, synced };
}

/** The writer settles the details or the locations one way: the chosen side's
 * copy is written to the other, and becomes what both agree on. */
export async function keepProjectPart(binding: DeviceBinding, scope: CloudRequestScope, remoteId: string,
  part: 'details' | 'locations', side: 'device' | 'cloud'): Promise<void> {
  if (part === 'details') {
    const [project, cloud] = await Promise.all([api.getProject(binding.project_id), cloudApi.getProject(remoteId, scope)]);
    const chosen = heldBy(projectDetails(cloud), projectDetails(side === 'device' ? project : cloud));
    if (side === 'device') await cloudApi.updateProject(remoteId, unflatten(chosen), scope);
    else {
      const next = unflatten(chosen);
      const own = Object.fromEntries(Object.entries(project.properties ?? {}).filter(([key]) => DEVICE_ONLY.has(key)));
      await api.updateProject(project.id, { ...next, properties: { ...next.properties, ...own } });
    }
    await rememberProjectSyncBases(binding, { details_base: JSON.stringify(chosen) });
    return;
  }
  const raw = await readDeviceLocationsRaw(binding.project_id);
  const device = sanitizeLocations(parse<unknown>(raw, []));
  const cloud = await cloudApi.readLocationList(remoteId, scope);
  const remote = sanitizeLocations({ locations: cloud.locations });
  let revision = cloud.revision;
  let chosen = remote;
  if (side === 'device') {
    const stored = await cloudApi.replaceLocationList(remoteId, device, cloud.revision, scope);
    revision = stored.revision;
    chosen = keptBy(stored.locations, device);
  } else {
    // The cloud's copy, with the action sequences here that it could not hold.
    const own = new Map(device.map(l => [l.id, l.map?.sequences]));
    const next = remote.map(l => (l.map && !l.map.sequences ? withSequences(l, own.get(l.id)) : l));
    if (!await writeDeviceLocations(binding.project_id, raw, next)) {
      throw new DeviceSyncMessage(t('projects:syncIssues.changedMeanwhile'));
    }
  }
  await rememberProjectSyncBases(binding, { locations_base: JSON.stringify(chosen), locations_revision: revision });
}
