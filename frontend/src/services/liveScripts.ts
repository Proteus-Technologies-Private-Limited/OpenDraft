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
  projectId: string, scriptId: string, navigate: NavigateFunction, options?: { replace?: boolean; becameLive?: boolean },
): Promise<boolean> {
  try {
    const { collab_token: token } = await cloudApi.joinLiveScript(projectId, scriptId);
    if (options?.becameLive) showToast(t('projects:view.nowLive'), 'info');
    navigate(`/collab/${encodeURIComponent(token)}`, { replace: options?.replace });
    return true;
  } catch (err) {
    console.error('[live] Could not join the live session:', err);
    showToast(t('projects:view.liveJoinFailed', { error: errorText(err) }), 'error');
    return false;
  }
}
