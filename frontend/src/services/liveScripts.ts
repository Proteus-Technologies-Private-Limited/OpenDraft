/**
 * Scripts that are edited in a live session: those in a project another
 * account shared with you, and your own scripts you have shared. They open
 * through the live-session join, as an invite does, rather than directly.
 */
import type { NavigateFunction } from 'react-router-dom';
import { cloudApi } from './cloudApi';
import { ApiError, isSharedProjectId } from './api';
import { showToast } from '../components/Toast';
import { t } from '../i18n';

/** The server's own words for a failed request, when it gave any. */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    const detail = (err.body as { detail?: unknown } | null)?.detail;
    if (typeof detail === 'string' && detail) return detail;
    const message = (detail as { message?: unknown } | null)?.message;
    if (typeof message === 'string' && message) return message;
  }
  return err instanceof Error ? err.message : String(err);
}

/** A direct save refused because the script is now edited in a live session. */
export function isScriptLiveError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 409) return false;
  const detail = (err.body as { detail?: { error?: unknown } } | null)?.detail;
  return detail?.error === 'script_is_live';
}

/** Whether a script opens through its live session. */
export function opensLive(projectId: string | null | undefined, script?: { live?: boolean } | null): boolean {
  return isSharedProjectId(projectId) || !!script?.live;
}

/** Join a script's live session and go there. Returns false, after telling
 *  the writer why, when it could not be joined. */
export async function openLiveScript(
  projectId: string, scriptId: string, navigate: NavigateFunction, options?: { replace?: boolean },
): Promise<boolean> {
  try {
    const { collab_token: token } = await cloudApi.joinLiveScript(projectId, scriptId);
    navigate(`/collab/${encodeURIComponent(token)}`, { replace: options?.replace });
    return true;
  } catch (err) {
    console.error('[live] Could not join the live session:', err);
    showToast(t('projects:view.liveJoinFailed', { error: errorText(err) }), 'error');
    return false;
  }
}

/** Title for edits kept beside a script, as kept copies are named elsewhere. */
export const keptCopyTitle = (title: string) =>
  `${title || 'Untitled Screenplay' /* i18n-ignore: stored as the document title */} (device copy)` /* i18n-ignore: stored as the document title */;

/**
 * Keep edits that can no longer be saved to a script, because it went live
 * since they were made, as a screenplay of their own beside it. Returns the
 * copy's title, or null after telling the writer it could not be kept.
 */
export async function keepEditsBeside(
  projectId: string, title: string, content: Record<string, unknown>, format = 'json',
): Promise<string | null> {
  const copyTitle = keptCopyTitle(title);
  try {
    await cloudApi.createScript(projectId, { title: copyTitle, content, format });
    return copyTitle;
  } catch (err) {
    console.error('[live] Could not keep the edits beside the live script:', err);
    showToast(t('projects:view.nowLiveNotKept', { error: errorText(err) }), 'error');
    return null;
  }
}

/**
 * A save was refused because the script is now edited live. Keep the refused
 * edits as a copy, say where they went, and move to the live session. When
 * the edits cannot be kept, stay put so the writer can copy them; returns
 * false then, or when the session cannot be joined.
 */
export async function moveToLiveSession(
  projectId: string, scriptId: string, title: string, content: Record<string, unknown>, navigate: NavigateFunction,
): Promise<boolean> {
  const key = movingKey(projectId, scriptId);
  // One copy per script: while it is being made, or once it is kept and the
  // live session is still to be reached, later refused saves keep no more.
  if (moving.has(key)) return false;
  // A copy that could not be kept (say, at the file limit) is tried again,
  // but not on every keystroke: that would reopen the limit dialog each time.
  const failedAt = copyFailedAt.get(key);
  if (failedAt !== undefined && Date.now() - failedAt < COPY_RETRY_MS) return false;
  moving.add(key);
  const kept = await keepEditsBeside(projectId, title, content);
  if (!kept) {
    moving.delete(key);
    copyFailedAt.set(key, Date.now());
    return false;
  }
  copyFailedAt.delete(key);
  showToast(t('projects:view.nowLive', { title: kept }), 'info');
  const joined = await openLiveScript(projectId, scriptId, navigate, { replace: true });
  if (joined) moving.delete(key);
  return joined;
}

/** Scripts whose refused edits were kept as a copy (or are being kept) and
 *  that this window has not yet opened live. Direct saves to them are
 *  skipped, so no further copies pile up. Cleared whenever a script is
 *  opened again (forgetLiveMoves). */
const moving = new Set<string>();
const copyFailedAt = new Map<string, number>();
const COPY_RETRY_MS = 60_000;
const movingKey = (projectId: string, scriptId: string) => `${projectId}\u0000${scriptId}`;

export function isMovingToLive(projectId: string, scriptId: string): boolean {
  return moving.has(movingKey(projectId, scriptId));
}

/** Opening a script starts afresh: it opens live if it is live, and saves
 *  normally if it is not. */
export function forgetLiveMoves(): void {
  moving.clear();
  copyFailedAt.clear();
}
