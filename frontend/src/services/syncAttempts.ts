/** How often a device-project sync retries one item that keeps failing, and when
 * it stops and asks the writer instead.
 *
 * Each item (a screenplay's body or title, one asset in either direction, the
 * project's details, its Location Database) counts its own consecutive
 * failures. The count is stored with the sync bases (deviceSyncStore), so a
 * restart does not start it over. Between tries the item waits longer each
 * time; at MAX_SYNC_ATTEMPTS it is no longer retried by itself and becomes a
 * sync issue the writer decides on. A failure that cannot change by retrying
 * (storage full, a file the cloud refuses, a picture gone from the cloud, a
 * screenplay whose cloud copy is edited in a live session) goes
 * straight to the limit. A brief one (the network, a server error, a rate limit)
 * never does: it holds one short of the limit and keeps being retried at the
 * longest wait, so an outage does not turn into decisions for the writer. Only
 * a refusal that keeps coming back reaches the limit by counting. */
import { ApiError, quotaKind } from './api';
import { CloudUnreachable } from './cloudApi';

/** A failure whose text is meant for the writer, unlike a network or server error. */
export class DeviceSyncMessage extends Error {}

export const MAX_SYNC_ATTEMPTS = 5;
/** The wait after the 1st, 2nd, … consecutive failure. */
export const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 240_000, 480_000] as const;

export type SyncItemKind = 'script' | 'title' | 'upload' | 'download' | 'details' | 'locations' | 'assets';
/** Why an item did not sync, in terms the writer can act on. */
export type SyncProblem = 'quota' | 'fileLimit' | 'tooLarge' | 'fileType' | 'missing' | 'refused' | 'network'
  /** Reading or writing it on this device failed: a missing file, a full disk, unreadable stored content. */
  | 'local'
  /** The cloud copy is shared and edited in a live session, so this device's text cannot be sent to it. */
  | 'live'
  /** The account's email address is not verified yet. Verifying it, on any device, lets it through. */
  | 'unverified'
  /** A large upload that never got an answer: it keeps stopping partway, which a short outage does not explain. */
  | 'drops';

/**
 * An upload this large that never gets an answer counts to the limit, as
 * 'drops', instead of being retried quietly for ever as a network failure: a
 * connection that cannot carry it fails it every time (#406), and the writer
 * needs to know.
 */
export const LARGE_UPLOAD_BYTES = 8 * 1024 * 1024;

/** The cloud's 409 for a save to a script that is edited in a live session. */
export function isLiveRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const detail = (error.body as { detail?: { error?: unknown } } | null)?.detail;
  return !!detail && typeof detail === 'object' && detail.error === 'script_is_live';
}

/** The cloud refused because the account's email address is not verified yet.
 * Verifying it, here or on any other device, lifts the refusal, so the request
 * is waited out like an expired sign-in rather than counted to the limit. */
export function isUnverifiedRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  const detail = (error.body as { detail?: { error?: unknown } } | null)?.detail;
  return !!detail && typeof detail === 'object' && detail.error === 'email_not_verified';
}

export interface SyncAttempt {
  /** `script:<id>`, `title:<id>`, `upload:<asset id>`, `download:<asset id>`, `details`, `locations` or
   *  `assets` (reading the two lists of assets). */
  item: string;
  kind: SyncItemKind;
  /** What the writer knows the item as: a screenplay title or a file name. */
  label: string;
  attempts: number;
  last_try: number;
  /** 0 once the limit is reached: never by itself. */
  next_try: number;
  problem: SyncProblem;
  /** The writer chose to leave it out of sync (kept on this device, or not fetched). */
  kept: number;
}

export const itemKey = (kind: SyncItemKind, id?: string) => (id === undefined ? kind : `${kind}:${id}`);

/** The id an item key carries (a screenplay or asset id), or '' for a project part. */
export const itemId = (item: string) => item.slice(item.indexOf(':') + 1 || item.length);

export function problemOf(error: unknown, kind: SyncItemKind): SyncProblem {
  // Only a request that never got an answer is the network's doing (cloudApi
  // throws CloudUnreachable for those, a dropped body included); anything else
  // thrown here, a bug in this app among them, failed on this device and counts
  // to the limit.
  if (error instanceof CloudUnreachable) return 'network';
  if (!(error instanceof ApiError)) return 'local';
  if (error.status === 402) {
    // Which account limit was reached: storage ('quota'), the number of files, or one upload's size.
    const limit = quotaKind(error);
    return limit === 'files' ? 'fileLimit' : limit === 'upload' ? 'tooLarge' : 'quota';
  }
  if (isLiveRefusal(error)) return 'live';
  if (error.status === 413) return 'tooLarge';
  if (error.status === 415) return 'fileType';
  if (error.status === 404 && kind === 'download') return 'missing';
  if (isUnverifiedRefusal(error)) return 'unverified';
  if (error.status >= 500 || [401, 408, 429].includes(error.status)) return 'network';
  return 'refused';
}

/** Retrying cannot help: the same request would be refused the same way. */
export const isPermanent = (problem: SyncProblem) =>
  problem === 'quota' || problem === 'fileLimit' || problem === 'tooLarge' || problem === 'fileType' || problem === 'missing'
  || problem === 'live';

/** Trying the same thing again cannot work until something changes elsewhere, so
 * "Retry now" is not offered; keeping it on this device ("Sync it again" later) is. */
export const retryIsPointless = (problem: SyncProblem) => problem === 'live';

/** Retrying is the answer: the network, the server, a rate limit, an expired sign-in or an unverified email. */
export const isTransient = (problem: SyncProblem) => problem === 'network' || problem === 'unverified';

/** The record after one more failure. */
export function recordFailure(
  previous: SyncAttempt | undefined, item: string, kind: SyncItemKind, label: string, problem: SyncProblem, now: number,
): SyncAttempt {
  const counted = (previous?.attempts ?? 0) + 1;
  const attempts = isPermanent(problem) ? MAX_SYNC_ATTEMPTS
    : Math.min(counted, isTransient(problem) ? MAX_SYNC_ATTEMPTS - 1 : MAX_SYNC_ATTEMPTS);
  // A brief failure held below the limit waits the longest each time after that.
  const delay = RETRY_DELAYS_MS[Math.min(isTransient(problem) ? counted : attempts, RETRY_DELAYS_MS.length) - 1];
  return {
    item, kind, label, attempts, problem, last_try: now, kept: previous?.kept ?? 0,
    next_try: attempts >= MAX_SYNC_ATTEMPTS ? 0 : now + delay,
  };
}

export const needsDecision = (record: SyncAttempt | undefined) =>
  !!record && !record.kept && record.attempts >= MAX_SYNC_ATTEMPTS;

/** Whether a pass should try the item now. */
export const isDue = (record: SyncAttempt | undefined, now: number) =>
  !record || (!record.kept && record.attempts < MAX_SYNC_ATTEMPTS && now >= record.next_try);

/** What one sync pass knows about the project's failing items, and writes back. */
export class SyncAttempts {
  private readonly records: Map<string, SyncAttempt>;
  private readonly save: (record: SyncAttempt) => Promise<void>;
  private readonly remove: (item: string) => Promise<void>;
  private readonly now: () => number;

  constructor(
    records: SyncAttempt[],
    save: (record: SyncAttempt) => Promise<void>,
    remove: (item: string) => Promise<void>,
    now = () => Date.now(),
  ) {
    this.records = new Map(records.map(record => [record.item, record]));
    this.save = save;
    this.remove = remove;
    this.now = now;
  }

  get(item: string) { return this.records.get(item); }
  due(item: string) { return isDue(this.records.get(item), this.now()); }
  kept(item: string) { return !!this.records.get(item)?.kept; }
  /** Waiting for a later try, as opposed to settled or needing a decision. */
  retrying(item: string) {
    const record = this.records.get(item);
    return !!record && !record.kept && record.attempts < MAX_SYNC_ATTEMPTS;
  }

  /** `bytes`: the size of what was being sent, when it is known (LARGE_UPLOAD_BYTES). */
  async fail(item: string, kind: SyncItemKind, label: string, error: unknown | SyncProblem, bytes = 0) {
    let problem = typeof error === 'string' ? error as SyncProblem : problemOf(error, kind);
    if (problem === 'network' && error instanceof CloudUnreachable && bytes > LARGE_UPLOAD_BYTES) problem = 'drops';
    const record = recordFailure(this.records.get(item), item, kind, label, problem, this.now());
    this.records.set(item, record);
    await this.save(record);
  }

  async succeed(item: string) {
    const record = this.records.get(item);
    if (!record || record.kept) return;
    await this.forget(item);
  }

  /** Drop the record, kept or not: its screenplay or asset no longer exists. */
  async forget(item: string) {
    if (!this.records.delete(item)) return;
    await this.remove(item);
  }

  /** A file retry that is due now, so the assets are worth listing again. */
  assetRetryDue() {
    const now = this.now();
    return [...this.records.values()].some(record => (record.kind === 'upload' || record.kind === 'download')
      && isDue(record, now));
  }

  /** A file still waiting for a later try by itself. */
  assetRetrying() {
    return [...this.records.values()].some(record => (record.kind === 'upload' || record.kind === 'download')
      && this.retrying(record.item));
  }

  all() { return [...this.records.values()]; }
}
