/**
 * In-app update notice (issue #106).
 *
 * Tells a writer once that a newer OpenDraft exists, and then leaves them
 * alone. The whole point of the feature is restraint, so the rules are:
 *
 *   Update        — opens the right store or download page for this build.
 *                   Deliberately does NOT record a dismissal: someone who
 *                   lands on the store page and backs out without installing
 *                   must still be reminded, or they sit on the old build
 *                   believing they updated.
 *   Remind later  — hidden until `SNOOZE_MS` has passed. Timestamped, so it
 *                   returns on its own; a mobile web view that never restarts
 *                   would otherwise swallow the reminder for weeks.
 *   Dismiss       — silent for that version and no other. Stored as the
 *                   version string rather than a flag, so a later release
 *                   speaks up again exactly once.
 *
 * ── Cost ────────────────────────────────────────────────────────────────────
 * This runs on every launch, so it is built to do as close to nothing as it
 * can get away with:
 *
 *   - Browsers never check at all. A reload already serves the newest build.
 *   - At most one network request per `CHECK_INTERVAL_MS`, across launches —
 *     opening the app ten times in a day costs one request, not ten.
 *   - No request at all while snoozed. The notice could not be shown either
 *     way, so the answer is not worth asking for.
 *   - No timer, no polling, no interval. One deferred check per launch, then
 *     the module is inert until something is clicked.
 *   - Deferred to idle so it never competes with opening a script.
 *   - The manifest is a few hundred bytes. `releases/latest` on the GitHub API
 *     is ~24 KB of asset metadata for the one field we want.
 *
 * The decision itself is a pure function of stored state, so the "shows once"
 * guarantee is proven in updateCheck.test.ts rather than asserted here.
 */

import { getOS, isWeb, openExternal } from './platform';
import { readAppVersion } from './appVersion';

/**
 * The manifest, on a branch the store watch owns.
 *
 * Not the Pages site, and not for want of trying: the branch ruleset requires
 * a pull request for main, and GitHub refuses to make the Actions app a bypass
 * actor on a repository ruleset ("must be part of the ruleset source or owner
 * organization"), so the watch cannot commit there. Release assets were the
 * other candidate and serve no access-control-allow-origin at all, which a web
 * view will not read.
 *
 * raw.githubusercontent does send it, and the in-app user manual has been
 * fetching from that host in released builds for some time, so it is known to
 * work from inside the Tauri web views. The branch is written only by the
 * store watch; main stays the human-owned source it composes from.
 */
const MANIFEST_URL =
  'https://raw.githubusercontent.com/Proteus-Technologies-Private-Limited/OpenDraft/manifest/landing/updates.json';

const KEY_LAST_CHECK = 'opendraft:updateLastCheck';
const KEY_LATEST = 'opendraft:updateLatestSeen';
const KEY_DISMISSED = 'opendraft:updateDismissedVersion';
const KEY_SNOOZED = 'opendraft:updateSnoozedUntil';
const KEY_BETA = 'opendraft:updateBetaOptIn';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Longest a stored "latest version" is trusted before asking again. */
export const CHECK_INTERVAL_MS = DAY_MS;
/** How long "Remind me later" keeps the notice down. */
export const SNOOZE_MS = DAY_MS;
/** A check that cannot answer promptly is not worth holding a socket for. */
const FETCH_TIMEOUT_MS = 8000;

/**
 * Which download or store page this build should send someone to.
 *
 * Set at build time per CI job, because it cannot be told from the running
 * app: the Mac App Store build and the .dmg are the same binary on the same
 * OS, and pointing an App Store copy at a .dmg is both wrong and something
 * Apple objects to. The OS fallback is only for local and unset builds.
 */
export type UpdateChannel =
  | 'dmg' | 'mas' | 'ios' | 'play' | 'apk' | 'win' | 'linux' | 'web';

export interface AvailableUpdate {
  version: string;
  /** Where Update sends them — a store listing or a direct download. */
  url: string;
}

// ── Pure logic ───────────────────────────────────────────────────────────────

/** Splits "2.18.0-beta.1+meta" into its numeric core and prerelease part. */
function splitVersion(v: string): { core: string[]; pre: string[] } {
  const noBuild = String(v).split('+')[0];
  const dash = noBuild.indexOf('-');
  const core = (dash < 0 ? noBuild : noBuild.slice(0, dash)).split('.');
  const pre = dash < 0 ? [] : noBuild.slice(dash + 1).split('.').filter(Boolean);
  return { core, pre };
}

/** Whether a version is an experimental (prerelease) build, e.g. 2.18.0-beta.1. */
export function isPrerelease(v: string): boolean {
  return splitVersion(v).pre.length > 0;
}

/**
 * Compares versions the semver way. Returns >0 when `a` is newer.
 *
 * Missing components count as zero so "2.0" and "2.0.0" are equal, and any
 * non-numeric component is treated as zero rather than throwing — a malformed
 * manifest should mean "no notice", never a crash on startup.
 *
 * A prerelease sorts before its release: 2.18.0-beta.2 is newer than
 * 2.18.0-beta.1 and older than 2.18.0, so someone on a beta is offered the
 * stable release once it ships.
 */
export function compareVersions(a: string, b: string): number {
  const va = splitVersion(a);
  const vb = splitVersion(b);
  const len = Math.max(va.core.length, vb.core.length);
  for (let i = 0; i < len; i++) {
    const na = parseInt(va.core[i] ?? '0', 10) || 0;
    const nb = parseInt(vb.core[i] ?? '0', 10) || 0;
    if (na !== nb) return na - nb;
  }
  // Same release: no prerelease outranks any prerelease.
  if (!va.pre.length || !vb.pre.length) return vb.pre.length - va.pre.length;
  const plen = Math.max(va.pre.length, vb.pre.length);
  for (let i = 0; i < plen; i++) {
    const ia = va.pre[i];
    const ib = vb.pre[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const numA = /^\d+$/.test(ia);
    const numB = /^\d+$/.test(ib);
    if (numA && numB) {
      const d = Number(ia) - Number(ib);
      if (d !== 0) return d;
    } else if (numA !== numB) {
      return numA ? -1 : 1;
    } else if (ia !== ib) {
      return ia < ib ? -1 : 1;
    }
  }
  return 0;
}

export interface NoticeState {
  currentVersion: string;
  /** Newest version known, from cache or a fresh check. */
  latestVersion: string | null;
  /** The version Dismiss silenced, if any. */
  dismissedVersion: string | null;
  /** Epoch ms until which Remind me later applies. */
  snoozedUntil: number | null;
  now: number;
}

export type NoticeDecision =
  | { show: true; version: string }
  | { show: false; reason: 'unknown' | 'up-to-date' | 'dismissed' | 'snoozed' };

/**
 * Whether the notice should be on screen. The order matters: "dismissed" is
 * checked against the specific version so a newer release escapes it, while
 * the snooze is a blanket hold that any version waits out.
 */
export function decideNotice(s: NoticeState): NoticeDecision {
  if (!s.latestVersion) return { show: false, reason: 'unknown' };
  if (compareVersions(s.latestVersion, s.currentVersion) <= 0) {
    return { show: false, reason: 'up-to-date' };
  }
  if (s.dismissedVersion && compareVersions(s.latestVersion, s.dismissedVersion) <= 0) {
    return { show: false, reason: 'dismissed' };
  }
  if (s.snoozedUntil !== null && s.now < s.snoozedUntil) {
    return { show: false, reason: 'snoozed' };
  }
  return { show: true, version: s.latestVersion };
}

/**
 * Whether to spend a network request now.
 *
 * Nothing is asked while the notice is snoozed — the answer could not be
 * shown — and nothing is asked again inside the throttle window, which is what
 * keeps repeated launches free.
 */
export function shouldFetch(
  lastCheck: number | null,
  snoozedUntil: number | null,
  now: number,
): boolean {
  if (snoozedUntil !== null && now < snoozedUntil) return false;
  if (lastCheck === null) return true;
  return now - lastCheck >= CHECK_INTERVAL_MS;
}

// ── Stored state ─────────────────────────────────────────────────────────────

/** localStorage throws outright in some private-browsing modes. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* A notice that cannot remember its state is still better than a crash. */
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Nothing stored is nothing to forget. */
  }
}

function readNumber(key: string): number | null {
  const raw = read(key);
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// ── Channel and manifest ─────────────────────────────────────────────────────

export function resolveChannel(): UpdateChannel {
  const declared = String(import.meta.env.VITE_OPENDRAFT_CHANNEL || '').trim();
  if (declared) return declared as UpdateChannel;

  if (isWeb()) return 'web';
  switch (getOS()) {
    case 'ios': return 'ios';
    // Sideloaded APKs cannot be told from Play installs without asking
    // Android, and the Play listing is the harmless answer for both.
    case 'android': return 'play';
    case 'windows': return 'win';
    case 'linux': return 'linux';
    case 'macos': return 'dmg';
    default: return 'web';
  }
}

interface ManifestEntry {
  version?: string;
  url?: string;
  /** The newest experimental release, when it is newer than `version`. */
  beta?: { version?: string; url?: string };
}

interface Manifest {
  channels?: Record<string, ManifestEntry | undefined>;
}

// ── Experimental releases ────────────────────────────────────────────────────

/**
 * Channels whose experimental builds are announced by this notice: the ones
 * downloaded from GitHub. Store builds get theirs from TestFlight and the Play
 * testing track, which tell their testers themselves.
 */
const BETA_CHANNELS: ReadonlySet<UpdateChannel> = new Set(['dmg', 'win', 'linux']);

/** Whether this build can be told about experimental releases at all. */
export function betaUpdatesAvailableHere(): boolean {
  return BETA_CHANNELS.has(resolveChannel());
}

/** Help → Experimental Updates. Off unless the writer turns it on. */
export function getBetaUpdatesEnabled(): boolean {
  return read(KEY_BETA) === '1';
}

/**
 * Turns experimental update notices on or off. Forgets the cached answer, so
 * the next check asks again instead of repeating what the old setting found.
 */
export function setBetaUpdatesEnabled(on: boolean): void {
  if (on) write(KEY_BETA, '1');
  else remove(KEY_BETA);
  remove(KEY_LATEST);
  remove(KEY_LAST_CHECK);
}

/**
 * The release a channel's entry offers. Someone running an experimental build
 * already chose that track, so they are offered the next one without having
 * to find the setting; everyone else only when they turned it on. A beta is
 * offered only while it is newer than the stable release.
 */
export function pickManifestEntry(
  entry: ManifestEntry | undefined,
  wantBeta: boolean,
): AvailableUpdate | null {
  if (!entry) return null;
  const stable = entry.version && entry.url ? { version: entry.version, url: entry.url } : null;
  const beta = entry.beta?.version && entry.beta?.url
    ? { version: entry.beta.version, url: entry.beta.url }
    : null;
  if (wantBeta && beta && (!stable || compareVersions(beta.version, stable.version) > 0)) {
    return beta;
  }
  return stable;
}

/**
 * Reads the published manifest. Resolves to null on any failure — offline,
 * blocked, malformed, slow — because a failed update check is not something a
 * writer should ever be told about.
 */
async function fetchManifest(
  channel: UpdateChannel,
  wantBeta: boolean,
): Promise<AvailableUpdate | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(MANIFEST_URL, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as Manifest;
    return pickManifestEntry(data.channels?.[channel], wantBeta);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Actions ──────────────────────────────────────────────────────────────────

/** Remind me later: timestamped, so it comes back without a relaunch. */
export function snoozeUpdate(now: number = Date.now()): void {
  write(KEY_SNOOZED, String(now + SNOOZE_MS));
}

/** Dismiss: silent for this version, and only this one. */
export function dismissUpdate(version: string): void {
  write(KEY_DISMISSED, version);
}

// WebKit can report an Intel user agent on Apple Silicon. The release job
// knows which app it built, including the two different x86_64 targets.
// Resolve on click because another build can have populated the shared cache.
export function updatePageUrl(update: AvailableUpdate, channel: UpdateChannel, target?: string): string {
  if (channel !== 'dmg') return update.url;
  const base = 'https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/releases';
  const v = update.version;
  if (!/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(v)) return base;
  if (target !== 'aarch64' && target !== 'x64' && target !== 'x86_64-legacy') {
    return `${base}/tag/v${v}`;
  }
  return `${base}/download/v${v}/OpenDraft_${v}_${target}.dmg`;
}

/**
 * Update: open the page, then snooze rather than dismiss. They may not go
 * through with it, and the store cannot tell us whether they did.
 */
export async function openUpdatePage(update: AvailableUpdate): Promise<void> {
  snoozeUpdate();
  try {
    await openExternal(updatePageUrl(update, resolveChannel(), import.meta.env.VITE_OPENDRAFT_MAC_TARGET));
  } catch (err) {
    console.warn('[updateCheck] could not open the update page:', err);
  }
}

// ── Entry point ─────────────────────────────────────────────────────────────

/** StrictMode mounts effects twice in development; one check per launch. */
let started = false;

/** Same publish/subscribe shape as Toast, so the banner can be told from
 *  anywhere — the launch check, or Help → Check for Updates. */
const listeners: Array<(u: AvailableUpdate) => void> = [];

export function onUpdateAvailable(fn: (u: AvailableUpdate) => void): () => void {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

function announce(update: AvailableUpdate): void {
  listeners.forEach((fn) => fn(update));
}

function cachedLatest(): AvailableUpdate | null {
  const raw = read(KEY_LATEST);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AvailableUpdate;
    return parsed?.version && parsed?.url ? parsed : null;
  } catch {
    return null;
  }
}

export type CheckOutcome =
  /** Newer version found; the banner has been told. */
  | { status: 'available'; update: AvailableUpdate }
  | { status: 'up-to-date'; version: string }
  /** Offline, blocked, or the manifest was unreadable. */
  | { status: 'unreachable' };

/**
 * Runs a check and reports what came of it.
 *
 * `force` is the Help menu's manual check: it ignores the throttle, the
 * snooze and any dismissal, because someone who asks deserves an answer — and
 * unlike the silent launch check it must be able to say when it could not
 * reach the manifest, rather than leaving the menu looking broken.
 */
export async function checkForUpdate(force = false): Promise<CheckOutcome> {
  const current = await readAppVersion();
  if (isWeb() && !force) return { status: 'up-to-date', version: current };

  const now = Date.now();
  let latest = cachedLatest();
  let reached = latest !== null;

  if (force || shouldFetch(readNumber(KEY_LAST_CHECK), readNumber(KEY_SNOOZED), now)) {
    const channel = resolveChannel();
    const wantBeta = BETA_CHANNELS.has(channel)
      && (getBetaUpdatesEnabled() || isPrerelease(current));
    const fetched = await fetchManifest(channel, wantBeta);
    // Only a successful check advances the throttle, so a spell offline does
    // not buy the next attempt another day of silence.
    if (fetched) {
      latest = fetched;
      reached = true;
      write(KEY_LAST_CHECK, String(now));
      write(KEY_LATEST, JSON.stringify(fetched));
    } else if (force) {
      // A manual check has nothing useful to say from a stale cache.
      reached = false;
    }
  }

  if (!reached || !latest) return { status: 'unreachable' };

  const decision = decideNotice({
    currentVersion: current,
    latestVersion: latest.version,
    dismissedVersion: force ? null : read(KEY_DISMISSED),
    snoozedUntil: force ? null : readNumber(KEY_SNOOZED),
    now,
  });

  if (decision.show) {
    announce(latest);
    return { status: 'available', update: latest };
  }
  return { status: 'up-to-date', version: current };
}

/**
 * Schedules the launch check for when the app is otherwise idle, so it never
 * competes with opening a script. Safe to call more than once.
 */
export function scheduleUpdateCheck(): void {
  if (started || isWeb()) return;
  started = true;

  const run = () => {
    checkForUpdate().catch((err) =>
      console.warn('[updateCheck] check failed:', err));
  };

  const idle = (window as any).requestIdleCallback;
  if (typeof idle === 'function') idle(run, { timeout: 10000 });
  else setTimeout(run, 3000);
}

/** Test seam — resets the once-per-launch guard. */
export function __resetForTests(): void {
  started = false;
  listeners.length = 0;
}
