/** Syncs screenplay content between a native library project and its cloud
 * counterpart. SQLite remains the writer's local authority. No device save
 * waits for the network, and a pull never writes into an open editor. */
import { t } from '../i18n';
import { useSettingsStore } from '../stores/settingsStore';
import { useStorageStatusStore } from '../stores/storageStatusStore';
import { prepareReviewSave } from '../utils/reviewSave';
import { autoMerge, withMergeCopies } from '../utils/scriptMerge';
import { sha256Hex } from '../utils/sha256';
import { uuid } from '../utils/uuid';
import { ApiError, api, type ScriptMeta, type ScriptResponse } from './api';
import { cloudApi } from './cloudApi';
import { scopeForCloud } from './offlineCloud';
import { keepProjectPart, syncProjectExtras, type ProjectExtra } from './deviceProjectExtras';
import {
  DeviceSyncMessage, isUnverifiedRefusal, itemId, itemKey, needsDecision, SyncAttempts, type SyncAttempt,
} from './syncAttempts';
import { documentKey, findWindowWithDocument, scriptOpenAnywhere, scriptShowingNow } from './openDocuments';
import { isTauri } from './platform';
import {
  activeBindings, clearSyncAttempt, disableBinding, enableBinding, forgetScriptBase, noteUploadHash,
  projectHasLinkedScripts, pullDeviceContent, readBinding, readDeviceContent, readScriptBaseContent, readScriptBases,
  readSyncAttempts, rememberBaseTitle, rememberScriptBase, restartBinding, writeSyncAttempt,
  tombstoneScript, updateBinding, type DeviceBinding, type ScriptBase,
} from './deviceSyncStore';
import {
  classifyPresence, effectiveBase, isRealBase, projectState, rememberFor, reusable,
  type DeviceSyncIssue, type Remembered, type Verdict,
} from './deviceSyncLogic';

type Scope = NonNullable<ReturnType<typeof scopeForCloud>>;
type State = 'off' | 'pending' | 'syncing' | 'synced' | 'conflict' | 'problem';
/** A project-level matter the writer has to act on: the project syncs with another
 * account, its cloud counterpart is gone, it has linked files, which cannot sync,
 * or the account's email address is not verified yet, so the cloud takes nothing. */
export type DeviceSyncAttention = 'account' | 'missing' | 'linked' | 'unverified' | null;
export type DeviceSyncStatus = {
  state: State; lastSynced: number; enabled: boolean;
  /** The screenplays that did not sync, and why. */
  issues: DeviceSyncIssue[];
  /** Some screenplays hold a newer cloud copy that arrives when they are opened. */
  onOpen: boolean;
  pendingExtras: ProjectExtra[];
  attention: DeviceSyncAttention;
  /** Items that failed: retrying, waiting for the writer's decision, or left out by the writer. */
  items: SyncAttempt[];
  projectName: string;
  /** The cloud account the project syncs with; only the signed-in account's items count. */
  scope: string;
};
export type { DeviceSyncIssue } from './deviceSyncLogic';
const statuses = new Map<string, DeviceSyncStatus>();
const listeners = new Set<() => void>();
const locks = new Map<string, Promise<unknown>>();
// What the last pass concluded about a screenplay, so one that has not changed
// on either side is not downloaded again every 30 seconds.
const remembered = new Map<string, Remembered>();
// When each of the project's details, locations and assets last synced, per
// project: a part is checked again after two minutes, not on every pass.
const extrasSynced = new Map<string, { generation: string; parts: Partial<Record<ProjectExtra, number>> }>();
const EXTRAS_FRESH_MS = 120_000;
// What each open merge dialog was built on, by `projectId:scriptId`: the cloud
// revision and this device's body. A merge is saved only over those exact
// copies; a change to either meanwhile is merged in first.
const mergedAgainst = new Map<string, { revision: string; device: string }>();
const blank = () => ({
  issues: [] as DeviceSyncIssue[], pendingExtras: [] as ProjectExtra[], onOpen: false, attention: null as DeviceSyncAttention,
  items: [] as SyncAttempt[], projectName: '', scope: '',
});

export { DeviceSyncMessage };

export const supportsDeviceSync = () => isTauri() && useStorageStatusStore.getState().mode === 'sqlite';
const cloudProject = (binding: DeviceBinding) => `sync-${binding.binding_id}`;

function publish(projectId: string, status: DeviceSyncStatus) {
  const prev = statuses.get(projectId);
  if (prev && prev.state === status.state && prev.enabled === status.enabled && prev.lastSynced === status.lastSynced
    && prev.onOpen === status.onOpen && prev.attention === status.attention
    && prev.projectName === status.projectName && prev.scope === status.scope
    && JSON.stringify(prev.pendingExtras) === JSON.stringify(status.pendingExtras)
    && JSON.stringify(prev.items) === JSON.stringify(status.items)
    && JSON.stringify(prev.issues) === JSON.stringify(status.issues)) return;
  statuses.set(projectId, status);
  notifyAll();
}

function notifyAll() {
  version += 1;
  for (const notify of listeners) notify();
}

/** A deleted project's sync status goes with it: no pill, badge or panel entry is left behind. */
export function forgetDeviceSyncStatus(projectId: string) {
  if (!statuses.delete(projectId)) return;
  extrasSynced.delete(projectId);
  for (const key of [...remembered.keys()]) if (key.startsWith(`${projectId}:`)) remembered.delete(key);
  notifyAll();
}

let version = 0;
/** Changes with every published status: a snapshot key for views that list across projects. */
export const deviceSyncVersion = () => version;

export function subscribeDeviceSync(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function deviceSyncStatus(projectId: string) {
  return statuses.get(projectId) ?? null;
}

/** The project's status when it syncs with the account signed in now; null otherwise,
 * so another account's items show nowhere. */
export function currentAccountSyncStatus(projectId: string) {
  const status = statuses.get(projectId);
  return status?.enabled && status.scope === scopeForCloud()?.key ? status : null;
}

export async function readDeviceSyncStatus(projectId: string) {
  if (!supportsDeviceSync()) return;
  const binding = await readBinding(projectId);
  if (!binding?.enabled) {
    publish(projectId, { enabled: false, state: 'off', lastSynced: 0, ...blank() });
    return;
  }
  const bound = { scope: binding.scope };
  const scope = scopeForCloud();
  const other = !!scope && binding.scope !== scope.key;
  if (other || !scope || !navigator.onLine || !statuses.has(projectId) || statuses.get(projectId)?.attention === 'account') {
    publish(projectId, {
      ...(statuses.get(projectId) ?? blank()), enabled: true, state: 'pending', lastSynced: binding.last_synced,
      attention: other ? 'account' : null, ...bound,
    });
  }
}

async function serialize<T>(projectId: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(projectId);
  const relay = async () => {
    if (navigator.locks?.request) return navigator.locks.request(`opendraft:device-project:${projectId}`, task);
    return task();
  };
  const next = (previous ?? Promise.resolve()).then(relay, relay);
  locks.set(projectId, next);
  try {
    return await next;
  } finally {
    if (locks.get(projectId) === next) locks.delete(projectId);
  }
}

export async function setDeviceProjectSync(projectId: string, enabled: boolean): Promise<'ok' | 'account' | 'linked' | 'problem'> {
  if (!supportsDeviceSync()) return 'problem';
  if (!enabled) {
    await disableBinding(projectId, uuid());
    await readDeviceSyncStatus(projectId);
    return 'ok';
  }
  return serialize(projectId, async () => {
    const scope = scopeForCloud();
    if (!scope) return 'account';
    const project = await api.getProject(projectId);
    if (project.properties.folder_path || await projectHasLinkedScripts(projectId)) return 'linked';
    if (!scope.isCurrent() || !await enableBinding(projectId, scope.key, uuid(), uuid())) return 'account';
    publish(projectId, { enabled: true, state: 'pending', lastSynced: 0, ...blank(), scope: scope.key });
    wakeDeviceProjectSync();
    return 'ok';
  });
}

/** Linked files cannot sync, so linking is refused while a project does. */
export async function deviceSyncEnabled(projectId: string): Promise<boolean> {
  if (!supportsDeviceSync()) return false;
  return !!(await readBinding(projectId))?.enabled;
}

/** The cloud project a device project syncs to, for the signed-in account
 * (its scripts keep their ids there); null when it does not sync with it. */
export async function cloudCounterpart(projectId: string): Promise<string | null> {
  const scope = scopeForCloud();
  if (!scope || !supportsDeviceSync()) return null;
  const binding = await readBinding(projectId);
  return binding?.enabled && binding.scope === scope.key ? cloudProject(binding) : null;
}

export async function activeCloudCounterparts(): Promise<Set<string>> {
  const scope = scopeForCloud();
  if (!scope || !supportsDeviceSync()) return new Set();
  return new Set((await activeBindings(scope.key)).map(cloudProject));
}

function digest(content: ScriptResponse['content']): string {
  const stored = prepareReviewSave(content ?? {});
  return sha256Hex(JSON.stringify(stored, (_key, value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  }));
}

async function bindingStillActive(binding: DeviceBinding, scope: Scope) {
  const current = await readBinding(binding.project_id);
  return scope.isCurrent() && current?.enabled && current.generation === binding.generation;
}

async function reconcileScript(
  binding: DeviceBinding, scope: Scope, id: string, device: ScriptMeta | undefined, cloud: ScriptMeta | undefined,
  recorded: ScriptBase | undefined, canPull: boolean, stillOpening = () => true, knownRemote?: ScriptResponse,
): Promise<Verdict> {
  // A screenplay deleted on one side is not deleted on the other. Remember that,
  // so what is left is settled and not a permanent conflict.
  const presence = classifyPresence(recorded, !!device, !!cloud);
  if (presence.action === 'settled') return 'synced';
  if (presence.action === 'forget') {
    await forgetScriptBase(binding, id);
    return 'synced';
  }
  if (presence.action === 'tombstone') {
    await tombstoneScript(binding, id, presence.side);
    return 'synced';
  }
  if (presence.forget) await forgetScriptBase(binding, id);
  const known = presence.base;
  const real = isRealBase(known) ? known : undefined;
  if (real && device?.updated_at === real.device_updated && cloud?.updated_at === real.cloud_updated && !canPull) return 'synced';
  if (!await bindingStillActive(binding, scope)) return 'pending';
  const local = await readDeviceContent(binding.project_id, id);
  // A script that disappeared after listing must not be recreated.
  if (device && !local) return 'conflict';
  const remoteId = cloudProject(binding);
  const localHash = local && digest(local.content);
  let remote: ScriptResponse;
  if (cloud) {
    remote = knownRemote ?? await cloudApi.getScript(remoteId, id, scope);
  } else if (device && local) {
    if (!await bindingStillActive(binding, scope)) return 'pending';
    // Note what is being sent first: if the reply is lost, the cloud's copy is
    // recognised as this device's own text and not as another device's change.
    await noteUploadHash(binding, id, localHash!);
    remote = await cloudApi.ensureDeviceScript(remoteId, id, {
      title: device.title, format: device.format, content: prepareReviewSave(local.content ?? {}),
    }, scope);
  } else {
    return 'pending';
  }
  if (!remote.content_revision) return 'problem';
  const remoteHash = digest(remote.content);
  const base = effectiveBase(known, {
    hash: remoteHash, revision: remote.content_revision, updated: remote.meta.updated_at,
  }, local?.updated_at ?? '');
  if (local && localHash !== remoteHash) {
    if (!base) return 'conflict';
    if (localHash === base.content_hash) {
      // Read-only during background reconciliation. Pull a newer cloud copy
      // only before an editor mounts it, so a running editor cannot undo it.
      if (!canPull) return 'open';
      if (!stillOpening()) return 'pending';
    } else {
      // Changed here and in the cloud: merge when the changes do not overlap.
      if (remote.content_revision !== base.cloud_revision) return mergeBothSides(binding, scope, id, local, remote);
      if (!await bindingStillActive(binding, scope)) return 'pending';
      await noteUploadHash(binding, id, localHash!);
      remote = await cloudApi.uploadOfflineScript(remoteId, id, prepareReviewSave(local.content ?? {}), base.cloud_revision, scope);
      if (!remote.content_revision) return 'problem';
    }
  }
  return acknowledge(binding, scope, id, local, localHash, base, remote, canPull, stillOpening);
}

/** Record what the cloud now holds, first bringing it onto the device when this
 * device has not changed the screenplay and the cloud has. */
async function acknowledge(
  binding: DeviceBinding, scope: Scope, id: string, local: Awaited<ReturnType<typeof readDeviceContent>>,
  localHash: string | undefined, base: ScriptBase | undefined, remote: ScriptResponse, canPull: boolean,
  stillOpening: () => boolean,
): Promise<Verdict> {
  const sentHash = digest(remote.content);
  let deviceUpdated = local?.updated_at;
  if (!local || (localHash !== sentHash && canPull && localHash === base?.content_hash)) {
    if (!scope.isCurrent() || !await pullDeviceContent(binding, remote.meta, remote.content, local, stillOpening)) return 'conflict';
    const pulled = await readDeviceContent(binding.project_id, id);
    if (!pulled || digest(pulled.content) !== sentHash) return 'pending';
    deviceUpdated = pulled.updated_at;
  }
  if (!deviceUpdated || !remote.content_revision || !scope.isCurrent()) return 'pending';
  await rememberScriptBase(binding, {
    script_id: id, content_hash: sentHash, cloud_revision: remote.content_revision,
    device_updated: deviceUpdated, cloud_updated: remote.meta.updated_at,
  }, remote.content);
  return 'synced';
}

/** Three-way merge of a screenplay changed on this device and in the cloud,
 * against the body both last agreed on. Done only when nothing overlaps and no
 * editor has the screenplay open; otherwise the writer settles it. The merge is
 * written to the device first (only over the exact body that was read), then
 * uploaded on the cloud's revision, so neither side's changes are lost. */
async function mergeBothSides(
  binding: DeviceBinding, scope: Scope, id: string, local: NonNullable<Awaited<ReturnType<typeof readDeviceContent>>>,
  remote: ScriptResponse,
): Promise<Verdict> {
  // Settings → Saving: the writer can ask to review every two-sided change.
  if (!useSettingsStore.getState().autoMergeEdits) return 'conflict';
  const base = await readScriptBaseContent(binding.project_id, id);
  if (!base || !local.content || !remote.content || !remote.content_revision) return 'conflict';
  const merged = autoMerge(base, local.content, remote.content);
  if (!merged) return 'conflict';
  if (await scriptOpenAnywhere(binding.project_id, id)) return 'conflict';
  if (!await bindingStillActive(binding, scope)) return 'pending';
  // Checked again at the write: an editor opened since would hold the text from
  // before the merge, and its next autosave would undo it.
  if (!await pullDeviceContent(binding, remote.meta, prepareReviewSave(merged), local,
    () => !scriptShowingNow(binding.project_id, id))) return 'conflict';
  const written = await readDeviceContent(binding.project_id, id);
  if (!written?.content) return 'pending';
  const body = prepareReviewSave(written.content);
  await noteUploadHash(binding, id, digest(written.content));
  const sent = await cloudApi.uploadOfflineScript(cloudProject(binding), id, body, remote.content_revision, scope);
  if (!sent.content_revision) return 'problem';
  await rememberScriptBase(binding, {
    script_id: id, content_hash: digest(sent.content), cloud_revision: sent.content_revision,
    device_updated: written.updated_at, cloud_updated: sent.meta.updated_at,
  }, sent.content);
  console.info('[cloud] merged both sides of', id);
  return 'synced';
}

/** A rename on one side follows to the other. Renamed on both, this device's
 * title wins. Without a recorded title (synced before renames were), the two
 * are only remembered once they agree. */
async function syncTitle(binding: DeviceBinding, scope: Scope, device: ScriptMeta, cloud: ScriptMeta, base?: ScriptBase) {
  if (!isRealBase(base)) return;
  if (device.title === cloud.title) {
    if (base.base_title !== device.title) await rememberBaseTitle(binding, device.id, device.title);
    return;
  }
  if (base.base_title == null || !await bindingStillActive(binding, scope)) return;
  if (base.base_title === device.title) {
    await api.saveScript(binding.project_id, device.id, { title: cloud.title, skipFileSync: true });
    await rememberBaseTitle(binding, device.id, cloud.title);
  } else {
    await cloudApi.saveScript(cloudProject(binding), device.id, { title: device.title }, scope);
    await rememberBaseTitle(binding, device.id, device.title);
  }
}

/** How a failed screenplay reads for this pass. Every refusal, a full account
 * included, is then counted as an item (`problemOf` names which limit), so none
 * of these becomes a project-level issue. */
function failureState(error: unknown): Verdict {
  if (error instanceof ApiError && error.status === 402) return 'quota';
  if (!(error instanceof ApiError) || error.status >= 500 || [401, 408, 429].includes(error.status)) return 'pending';
  // Waiting for the account's email to be verified, which no change here can settle.
  if (isUnverifiedRefusal(error)) return 'pending';
  return error.status === 412 ? 'conflict' : 'problem';
}

async function syncProject(binding: DeviceBinding, scope: Scope): Promise<void> {
  const projectId = binding.project_id;
  if (!await bindingStillActive(binding, scope)) return;
  const before = statuses.get(projectId) ?? { ...blank(), enabled: true, state: 'pending' as const, lastSynced: binding.last_synced };
  const set = (state: State, lastSynced = binding.last_synced, extra: Partial<DeviceSyncStatus> = {}) =>
    publish(projectId, { ...before, state, enabled: true, lastSynced, scope: binding.scope, ...extra });
  set('syncing');
  try {
    const project = await api.getProject(projectId);
    if (project.properties.folder_path || await projectHasLinkedScripts(projectId)) {
      set('problem', binding.last_synced, { issues: [], onOpen: false, attention: 'linked' });
      return;
    }
    const remoteId = cloudProject(binding);
    if (!binding.published) {
      if (!await bindingStillActive(binding, scope)) return;
      await cloudApi.ensureDeviceProject(binding.binding_id, project.name, scope);
      await updateBinding(binding);
    }
    const [deviceScripts, cloudScripts, bases] = await Promise.all([
      api.listScripts(projectId), cloudApi.listScripts(remoteId, false, scope), readScriptBases(projectId),
    ]);
    const device = new Map(deviceScripts.map(meta => [meta.id, meta]));
    const cloud = new Map(cloudScripts.map(meta => [meta.id, meta]));
    const last = new Map(bases.map(base => [base.script_id, base]));
    const attempts = new SyncAttempts(await readSyncAttempts(projectId),
      record => writeSyncAttempt(projectId, record), item => clearSyncAttempt(projectId, item));
    // An item waiting for its next try is pending; one at the limit needs the writer;
    // one the writer chose to keep on this device is settled as far as the pass goes.
    const waiting = (item: string): Verdict => (attempts.kept(item) ? 'synced' : attempts.retrying(item) ? 'pending' : 'problem');
    const verdicts: Verdict[] = [];
    const issues: DeviceSyncIssue[] = [];
    for (const id of new Set([...device.keys(), ...cloud.keys(), ...last.keys()])) {
      if (!await bindingStillActive(binding, scope)) return;
      const key = `${projectId}:${id}`;
      const title = device.get(id)?.title ?? cloud.get(id)?.title ?? '';
      const body = itemKey('script', id);
      const deviceStamp = device.get(id)?.updated_at;
      const cloudStamp = cloud.get(id)?.updated_at;
      let verdict: Verdict | null = attempts.due(body) ? reusable(remembered.get(key), deviceStamp, cloudStamp, Date.now()) : waiting(body);
      if (verdict === null) {
        let failure: unknown;
        try {
          verdict = await reconcileScript(binding, scope, id, device.get(id), cloud.get(id), last.get(id), false);
        } catch (error) {
          failure = error;
          verdict = failureState(error);
        }
        // A refusal or a failed request counts towards the limit; a conflict is the writer's already.
        if (verdict === 'problem' || verdict === 'quota' || (failure !== undefined && verdict === 'pending')) {
          await attempts.fail(body, 'script', title, failure ?? 'refused');
          verdict = waiting(body);
        } else if (verdict === 'synced') {
          await attempts.succeed(body);
        }
        const until = rememberFor(verdict, Date.now());
        if (until === null) remembered.delete(key);
        else remembered.set(key, { device: deviceStamp ?? '', cloud: cloudStamp ?? '', verdict, until });
      }
      const pair = [device.get(id), cloud.get(id)] as const;
      const titled = itemKey('title', id);
      if (verdict === 'synced' && pair[0] && pair[1] && !attempts.kept(body)) {
        if (!attempts.due(titled)) verdict = waiting(titled);
        else {
          try {
            await syncTitle(binding, scope, pair[0], pair[1], last.get(id));
            await attempts.succeed(titled);
          } catch (error) {
            // A title is retried separately from the screenplay body.
            console.warn('[cloud] could not sync the title of', id, error);
            await attempts.fail(titled, 'title', title, error);
            verdict = waiting(titled);
          }
        }
      }
      verdicts.push(verdict);
      if (verdict === 'conflict') issues.push({ id, title, kind: verdict });
    }
    // Issues that outlive their screenplay are dropped: a title needs both copies
    // to settle, and a body deleted on this device has nothing left to send
    // (deleting does not cross over, so the other copy simply stays). A body
    // only in the cloud that never reached this device is still coming down:
    // it keeps its count, so a pull that keeps failing reaches the limit.
    for (const record of attempts.all()) {
      const id = itemId(record.item);
      const deletedHere = !device.has(id) && (last.has(id) || !cloud.has(id));
      if ((record.kind === 'title' && (!device.has(id) || !cloud.has(id)))
        || (record.kind === 'script' && deletedHere)) {
        await attempts.forget(record.item);
      }
    }
    if (!await bindingStillActive(binding, scope)) return;
    // Each part of the extras is checked again two minutes after it last
    // synced; one that failed waits out its own back-off inside.
    const checked = extrasSynced.get(projectId);
    const parts = checked?.generation === binding.generation ? checked.parts : {};
    const fresh = (part: ProjectExtra) => Date.now() - (parts[part] ?? 0) < EXTRAS_FRESH_MS;
    const { pending: pendingExtras, synced } = await syncProjectExtras(binding, scope, remoteId, attempts, fresh);
    if (!await bindingStillActive(binding, scope)) return;
    const now = Date.now();
    extrasSynced.set(projectId, {
      generation: binding.generation,
      parts: { ...parts, ...Object.fromEntries(synced.map(part => [part, now])) },
    });
    if (pendingExtras.length) verdicts.push('pending');
    // Items left at the limit keep the project from reading as synced until the writer decides.
    const items = attempts.all();
    if (items.some(needsDecision)) verdicts.push('problem');
    const state = projectState(verdicts);
    const lastSynced = state === 'synced' ? Date.now() : binding.last_synced;
    if (state === 'synced') await updateBinding(binding, lastSynced);
    if (await bindingStillActive(binding, scope)) {
      const unverified = items.some(record => !record.kept && record.problem === 'unverified');
      set(state, lastSynced, {
        issues, pendingExtras, onOpen: verdicts.includes('open'), attention: unverified ? 'unverified' : null,
        items, projectName: project.name,
      });
    }
  } catch (error) {
    if (!await bindingStillActive(binding, scope)) return;
    // The cloud counterpart is gone, for instance deleted from another device.
    if (error instanceof ApiError && error.status === 404 && binding.published) {
      set('problem', binding.last_synced, { issues: [], onOpen: false, attention: 'missing' });
    } else if (isUnverifiedRefusal(error)) {
      set('pending', binding.last_synced, { attention: 'unverified' });
    } else {
      set(projectState([failureState(error)]));
    }
  }
}

/** Attempt to pull a clean device script immediately before it is loaded. */
export async function refreshDeviceScript(projectId: string, scriptId: string): Promise<void> {
  const scope = scopeForCloud();
  if (!scope || !supportsDeviceSync() || !navigator.onLine) return;
  const binding = await readBinding(projectId);
  if (!binding?.enabled || !binding.published || binding.scope !== scope.key) return;
  let opening = true;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>(resolve => { deadline = setTimeout(() => { opening = false; resolve(); }, 3500); });
  const work = serialize(projectId, async () => {
    try {
      if (!opening) return;
      // Kept on this device, or waiting for the writer: opening it must not sync it behind their back.
      const record = (await readSyncAttempts(projectId)).find(value => value.item === itemKey('script', scriptId));
      if (record && (record.kept || needsDecision(record))) return;
      const base = (await readScriptBases(projectId)).find(value => value.script_id === scriptId);
      if (!base || !await bindingStillActive(binding, scope) || await projectHasLinkedScripts(projectId)) return;
      if ((await api.getProject(projectId)).properties.folder_path) return;
      const device = (await api.listScripts(projectId)).find(value => value.id === scriptId);
      if (!device) return;
      // Another window already has this script open and may be editing it.
      // Replacing its text underneath that editor would be undone by its next
      // autosave, which would then upload the older text over the cloud's.
      const elsewhere = await findWindowWithDocument(documentKey(projectId, scriptId, null) ?? '').catch(() => null);
      const remote = await cloudApi.getScript(cloudProject(binding), scriptId, scope);
      await reconcileScript(binding, scope, scriptId, device, remote.meta, base, !elsewhere, () => {
        if (opening) clearTimeout(deadline);
        return opening;
      }, remote);
      remembered.delete(`${projectId}:${scriptId}`);
      wakeDeviceProjectSync();
    } catch {
      // Opening the existing local script must work if the network is down.
      wakeDeviceProjectSync();
    }
  });
  try {
    await Promise.race([work, limit]);
  } finally {
    clearTimeout(deadline);
  }
}

/** The three copies the merge dialog compares: last synced, this device's and
 * the cloud's, and the cloud revision the merge is built on. */
export async function readDeviceSyncMerge(projectId: string, scriptId: string): Promise<{
  base: Record<string, unknown> | null; device: Record<string, unknown>; cloud: Record<string, unknown>; title: string;
  cloudRevision: string; treatment: boolean;
}> {
  const scope = scopeForCloud();
  if (!scope || !supportsDeviceSync()) throw new DeviceSyncMessage(t('toolbar:status.save.cloudSignIn'));
  const binding = await readBinding(projectId);
  if (!binding?.enabled || binding.scope !== scope.key) throw new DeviceSyncMessage(t('projects:sync.account'));
  const [local, remote, base] = await Promise.all([
    readDeviceContent(projectId, scriptId),
    cloudApi.getScript(cloudProject(binding), scriptId, scope),
    readScriptBaseContent(projectId, scriptId),
  ]);
  if (!local?.content || !remote.content || !remote.content_revision) {
    throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
  }
  mergedAgainst.set(`${projectId}:${scriptId}`, { revision: remote.content_revision, device: digest(local.content) });
  return {
    base, device: local.content, cloud: remote.content, title: remote.meta.title,
    cloudRevision: remote.content_revision, treatment: remote.meta.format === 'treatment',
  };
}

/** A way out of a conflict or a refused screenplay. Keeping one side first saves
 * the other as a new screenplay, so no text is discarded. `merged` writes the
 * writer's merge of the two to this device and uploads it — only over the
 * copies it was built from (`readDeviceSyncMerge`): if either changed while the
 * writer was merging, nothing is saved and the error carries the new copies
 * (`outdatedMergeCopies`) for the dialog to build the merge again. */
export async function resolveDeviceSyncIssue(
  projectId: string, scriptId: string, keep: 'device' | 'cloud' | 'merged', merged?: Record<string, unknown>,
  mergedRevision?: string,
): Promise<void> {
  const scope = scopeForCloud();
  if (!scope || !supportsDeviceSync()) throw new DeviceSyncMessage(t('toolbar:status.save.cloudSignIn'));
  await serialize(projectId, async () => {
    const binding = await readBinding(projectId);
    if (!binding?.enabled || binding.scope !== scope.key || !await bindingStillActive(binding, scope)) {
      throw new DeviceSyncMessage(t('projects:sync.account'));
    }
    const remoteId = cloudProject(binding);
    const mergeKey = `${projectId}:${scriptId}`;
    const device = (await api.listScripts(projectId)).find(value => value.id === scriptId);
    const local = device && await readDeviceContent(projectId, scriptId);
    let remote: ScriptResponse | undefined;
    try {
      remote = await cloudApi.getScript(remoteId, scriptId, scope);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
    }
    // A treatment's messages do not call it a screenplay.
    const context = remote?.meta.format === 'treatment' ? 'treatment' : undefined;
    const sameText = !!local && !!remote && digest(local.content) === digest(remote.content);
    const saveCopy = async (title: string, content: ScriptResponse['content'], format: string) => {
      await api.createScript(projectId, { title, content: prepareReviewSave(content ?? {}), format });
    };

    if (keep === 'merged') {
      if (!merged || !device || !local || !remote?.content_revision) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      // Writing replaces the text; an editor holding the old text would undo it.
      if (await findWindowWithDocument(documentKey(projectId, scriptId, null) ?? '').catch(() => null)) {
        throw new DeviceSyncMessage(t('projects:sync.openElsewhere'));
      }
      const against = mergedAgainst.get(mergeKey);
      const revision = mergedRevision ?? against?.revision;
      if (revision !== remote.content_revision || against?.device !== digest(local.content)) {
        // Another device saved, or this one did, while the dialog was open:
        // saving now would drop that change, so build the merge again with it.
        if (!local.content || !remote.content) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
        const base = await readScriptBaseContent(projectId, scriptId);
        mergedAgainst.set(mergeKey, { revision: remote.content_revision, device: digest(local.content) });
        console.info('[cloud] a copy changed during the merge of', scriptId, { revision, now: remote.content_revision });
        throw withMergeCopies(new DeviceSyncMessage(t('toolbar:status.save.cloudChangedDuringMerge', { context })), {
          base, device: local.content, cloud: remote.content, cloudRevision: remote.content_revision,
        });
      }
      const body = prepareReviewSave(merged);
      if (!await pullDeviceContent(binding, { ...remote.meta, title: device.title, format: device.format }, body, local)) {
        throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      }
      const written = await readDeviceContent(projectId, scriptId);
      if (!written?.content) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      await noteUploadHash(binding, scriptId, digest(written.content));
      let sent: ScriptResponse;
      try {
        sent = await cloudApi.uploadOfflineScript(remoteId, scriptId, prepareReviewSave(written.content),
          remote.content_revision, scope);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 412) throw error;
        // The cloud moved on in the moment since it was read. The merge is kept
        // on this device; build it again against the cloud's newer copy.
        const fresh = await cloudApi.getScript(remoteId, scriptId, scope);
        if (!fresh.content || !fresh.content_revision) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
        mergedAgainst.set(mergeKey, { revision: fresh.content_revision, device: digest(written.content) });
        throw withMergeCopies(new DeviceSyncMessage(t('toolbar:status.save.cloudChangedDuringMerge', { context })), {
          base: await readScriptBaseContent(projectId, scriptId), device: written.content, cloud: fresh.content,
          cloudRevision: fresh.content_revision,
        });
      }
      if (!sent.content_revision) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      await rememberScriptBase(binding, {
        script_id: scriptId, content_hash: digest(sent.content), cloud_revision: sent.content_revision,
        device_updated: written.updated_at, cloud_updated: sent.meta.updated_at,
      }, sent.content);
    } else if (keep === 'device') {
      if (!device || !local) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      const body = prepareReviewSave(local.content ?? {});
      await noteUploadHash(binding, scriptId, digest(local.content));
      const sent = remote
        ? await cloudApi.uploadOfflineScript(remoteId, scriptId, body, remote.content_revision ?? '', scope)
        : await cloudApi.ensureDeviceScript(remoteId, scriptId, { title: device.title, format: device.format, content: body }, scope);
      if (!sent.content_revision) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      await rememberScriptBase(binding, {
        script_id: scriptId, content_hash: digest(sent.content), cloud_revision: sent.content_revision,
        device_updated: local.updated_at, cloud_updated: sent.meta.updated_at,
      }, sent.content);
      // The cloud's text is kept as a screenplay of its own only once this
      // device's has replaced it: a refused upload leaves nothing to save.
      if (remote && !sameText) {
        // i18n-ignore: stored as the new screenplay's title.
        await saveCopy(`${remote.meta.title} (cloud copy)`, remote.content, remote.meta.format);
      }
    } else {
      if (!remote?.content_revision) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      if (device && local) {
        // Pulling replaces the text; an editor holding the old text would undo it.
        if (await findWindowWithDocument(documentKey(projectId, scriptId, null) ?? '').catch(() => null)) {
          throw new DeviceSyncMessage(t('projects:sync.openElsewhere'));
        }
        // i18n-ignore: stored as the new screenplay's title.
        if (!sameText) await saveCopy(`${device.title} (device copy)`, local.content, device.format);
      }
      if (!await pullDeviceContent(binding, remote.meta, remote.content, local || undefined)) {
        throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      }
      const pulled = await readDeviceContent(projectId, scriptId);
      if (!pulled) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      await rememberScriptBase(binding, {
        script_id: scriptId, content_hash: digest(remote.content), cloud_revision: remote.content_revision,
        device_updated: pulled.updated_at, cloud_updated: remote.meta.updated_at,
      }, remote.content);
    }
    remembered.delete(mergeKey);
    mergedAgainst.delete(mergeKey);
  });
  wakeDeviceProjectSync();
}

export type SyncItemEntry = { projectId: string; projectName: string; record: SyncAttempt };

/** Every failing item across the signed-in account's projects: retrying, waiting
 * for a decision, or kept on this device. Another account's projects do not count. */
export function syncItems(): SyncItemEntry[] {
  const current = scopeForCloud()?.key;
  const out: SyncItemEntry[] = [];
  if (!current) return out;
  for (const [projectId, status] of statuses) {
    if (!status.enabled || status.scope !== current) continue;
    for (const record of status.items) out.push({ projectId, projectName: status.projectName, record });
  }
  return out;
}

/** Every item across the signed-in account's projects that waits for the writer's decision. */
export const syncItemsNeedingDecision = () => syncItems().filter(entry => needsDecision(entry.record));

/** Drop the item from the project's published status at once, so the panel
 * answers the click before the next pass confirms it. */
function settleLocally(projectId: string, item: string, kept?: SyncAttempt) {
  const status = statuses.get(projectId);
  if (!status) return;
  const items = status.items.filter(record => record.item !== item);
  publish(projectId, { ...status, items: kept ? [...items, kept] : items });
}

/** Try an item again now, with its count back at zero; for a kept item, sync it again. */
export async function retrySyncItem(projectId: string, item: string): Promise<void> {
  await serialize(projectId, () => clearSyncAttempt(projectId, item));
  remembered.delete(`${projectId}:${itemId(item)}`);
  extrasSynced.delete(projectId);
  settleLocally(projectId, item);
  wakeDeviceProjectSync();
}

/** Leave an item out of sync: kept on this device only (a screenplay or a failed
 * upload), or not fetched (a failed download). Remembered, so it no longer counts
 * as pending; Retry now ("Sync it again") clears that. Only for the account the
 * project syncs with. */
export async function leaveOutSyncItem(projectId: string, item: string): Promise<void> {
  const scope = scopeForCloud();
  const binding = await readBinding(projectId);
  if (!scope || !binding?.enabled || binding.scope !== scope.key) throw new DeviceSyncMessage(t('projects:sync.account'));
  const record = statuses.get(projectId)?.items.find(value => value.item === item)
    ?? (await readSyncAttempts(projectId)).find(value => value.item === item);
  if (!record) {
    settleLocally(projectId, item);
    throw new DeviceSyncMessage(t('projects:syncIssues.gone'));
  }
  const kept = { ...record, kept: 1 };
  await serialize(projectId, () => writeSyncAttempt(projectId, kept));
  settleLocally(projectId, item, kept);
  wakeDeviceProjectSync();
}

/** Settle a screenplay, its title, the project's details or its locations by
 * keeping one side; the other side is brought in line with it. */
export async function keepSyncItemSide(projectId: string, item: string, side: 'device' | 'cloud'): Promise<void> {
  const kind = item.split(':')[0];
  const id = itemId(item);
  if (kind === 'script') {
    await resolveDeviceSyncIssue(projectId, id, side);
  } else {
    const scope = scopeForCloud();
    if (!scope || !supportsDeviceSync()) throw new DeviceSyncMessage(t('toolbar:status.save.cloudSignIn'));
    await serialize(projectId, async () => {
      const binding = await readBinding(projectId);
      if (!binding?.enabled || binding.scope !== scope.key || !await bindingStillActive(binding, scope)) {
        throw new DeviceSyncMessage(t('projects:sync.account'));
      }
      if (kind === 'title') {
        const [here, there] = await Promise.all([api.listScripts(projectId), cloudApi.listScripts(cloudProject(binding), false, scope)]);
        const mine = here.find(value => value.id === id);
        const theirs = there.find(value => value.id === id);
        if (!mine || !theirs) throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
        const chosen = side === 'device' ? mine.title : theirs.title;
        if (side === 'device') await cloudApi.saveScript(cloudProject(binding), id, { title: chosen }, scope);
        else await api.saveScript(projectId, id, { title: chosen, skipFileSync: true });
        await rememberBaseTitle(binding, id, chosen);
      } else if (kind === 'details' || kind === 'locations') {
        await keepProjectPart(binding, scope, cloudProject(binding), kind, side);
        extrasSynced.delete(projectId);
      } else {
        throw new DeviceSyncMessage(t('toolbar:status.save.cloudProblem'));
      }
    });
  }
  await serialize(projectId, () => clearSyncAttempt(projectId, item));
  remembered.delete(`${projectId}:${id}`);
  settleLocally(projectId, item);
  wakeDeviceProjectSync();
}

/** The signed-in account's email was just verified. Items the cloud refused
 * meanwhile, or that are waiting out a retry, are tried again now with their
 * count back at zero; an item kept on this device stays kept. */
export async function retryAfterVerification(): Promise<void> {
  if (!supportsDeviceSync()) return;
  const scope = scopeForCloud();
  if (!scope) return;
  for (const binding of await activeBindings(scope.key)) {
    if (!scope.isCurrent()) return;
    const projectId = binding.project_id;
    const cleared = await serialize(projectId, async () => {
      const items: string[] = [];
      for (const record of await readSyncAttempts(projectId)) {
        if (record.kept || !['refused', 'network', 'unverified'].includes(record.problem)) continue;
        await clearSyncAttempt(projectId, record.item);
        items.push(record.item);
      }
      return items;
    });
    for (const item of cleared) {
      remembered.delete(`${projectId}:${itemId(item)}`);
      settleLocally(projectId, item);
    }
    if (cleared.length) extrasSynced.delete(projectId);
  }
  wakeDeviceProjectSync();
}

/** Sync with the account that is signed in now: a new cloud counterpart, with
 * every screenplay on this device uploaded to it. Used when the project was
 * syncing with another account, or its cloud copy was deleted. */
export async function restartDeviceProjectSync(projectId: string): Promise<'ok' | 'account' | 'linked' | 'problem'> {
  if (!supportsDeviceSync()) return 'problem';
  return serialize(projectId, async () => {
    const scope = scopeForCloud();
    if (!scope) return 'account';
    const project = await api.getProject(projectId);
    if (project.properties.folder_path || await projectHasLinkedScripts(projectId)) return 'linked';
    if (!scope.isCurrent() || !await restartBinding(projectId, scope.key, uuid(), uuid())) return 'problem';
    for (const key of [...remembered.keys()]) if (key.startsWith(`${projectId}:`)) remembered.delete(key);
    publish(projectId, { ...blank(), enabled: true, state: 'pending', lastSynced: 0, scope: scope.key });
    wakeDeviceProjectSync();
    return 'ok';
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let requested = false;

export function wakeDeviceProjectSync(projectId?: string) {
  if (!supportsDeviceSync() || (projectId && !statuses.get(projectId)?.enabled)) return;
  if (running) { requested = true; return; }
  clearTimeout(timer);
  timer = setTimeout(() => { void drain(); }, 750);
}

async function drain() {
  const scope = scopeForCloud();
  if (!scope || !navigator.onLine) return;
  running = true;
  requested = false;
  let repeat = false;
  try {
    const bindings = await activeBindings(scope.key);
    repeat = bindings.length > 0;
    for (const binding of bindings) {
      if (!scope.isCurrent()) break;
      await serialize(binding.project_id, () => syncProject(binding, scope));
    }
  } catch (error) {
    console.warn('[cloud] could not check device project sync:', error);
    repeat = true;
  } finally {
    running = false;
    if (requested) wakeDeviceProjectSync();
    else if (repeat && scope.isCurrent()) timer = setTimeout(() => { void drain(); }, 30_000);
  }
}

export function startDeviceProjectSync() {
  if (!supportsDeviceSync()) return;
  // Coming back to the app (or online) is when a full pass is worth it,
  // including the project's details, locations and pictures.
  const wake = () => { extrasSynced.clear(); wakeDeviceProjectSync(); };
  window.addEventListener('online', wake);
  window.addEventListener('focus', wake);
  window.addEventListener('offline', () => {
    for (const [id, status] of statuses) if (status.enabled) publish(id, { ...status, state: 'pending' });
  });
  useSettingsStore.subscribe((state, previous) => {
    if (state.collabAuth === previous.collabAuth) return;
    // The counts follow the account that is signed in now, at once.
    notifyAll();
    const now = state.collabAuth.user;
    const before = previous.collabAuth.user;
    if (now && before && now.id === before.id && now.emailVerified && !before.emailVerified) {
      // Uploads refused while the email was unverified go through now.
      extrasSynced.clear();
      retryAfterVerification().catch(error => {
        console.warn('[cloud] could not retry items after the email was verified:', error);
        wake();
      });
      return;
    }
    wake();
  });
  wake();
}
