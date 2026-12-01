import { beforeEach, describe, expect, it, vi } from 'vitest';

const joinLiveScript = vi.fn();
const createScript = vi.fn();
vi.mock('./cloudApi', () => ({ cloudApi: {
  joinLiveScript: (...args: unknown[]) => joinLiveScript(...args),
  createScript: (...args: unknown[]) => createScript(...args),
} }));
const showToast = vi.fn();
vi.mock('../components/Toast', () => ({ showToast: (...args: unknown[]) => showToast(...args) }));

import { ApiError } from './api';
import { errorText, forgetLiveMoves, isMovingToLive, isScriptLiveError, moveToLiveSession, openLiveScript, opensLive } from './liveScripts';

describe('live scripts', () => {
  beforeEach(() => {
    joinLiveScript.mockReset();
    createScript.mockReset();
    showToast.mockReset();
    forgetLiveMoves();
    vi.useRealTimers();
  });

  it('opens scripts in shared projects and scripts marked live through their session', () => {
    expect(opensLive('~k1', { live: false })).toBe(true);
    expect(opensLive('~k1', null)).toBe(true);
    expect(opensLive('film', { live: true })).toBe(true);
    expect(opensLive('film', { live: false })).toBe(false);
    expect(opensLive('film', undefined)).toBe(false);
    expect(opensLive(null, undefined)).toBe(false);
  });

  it('joins the session and goes to it', async () => {
    joinLiveScript.mockResolvedValue({ collab_token: 'abc/def' });
    const navigate = vi.fn();
    await expect(openLiveScript('~k1', 's1', navigate, { replace: true })).resolves.toBe(true);
    expect(joinLiveScript).toHaveBeenCalledWith('~k1', 's1');
    expect(navigate).toHaveBeenCalledWith('/collab/abc%2Fdef', { replace: true });
    expect(showToast).not.toHaveBeenCalled();
  });

  it('says why when the session cannot be joined', async () => {
    joinLiveScript.mockRejectedValue(new Error('offline'));
    const navigate = vi.fn();
    await expect(openLiveScript('~k1', 's1', navigate)).resolves.toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });

  it('reads the server message and recognises a script that went live', () => {
    const live = new ApiError(409, { detail: { error: 'script_is_live', message: 'Reopen it.' } }, 'Cloud API error 409');
    expect(isScriptLiveError(live)).toBe(true);
    expect(errorText(live)).toBe('Reopen it.');
    expect(isScriptLiveError(new ApiError(409, { detail: 'Empty body' }, 'x'))).toBe(false);
    expect(isScriptLiveError(new Error('x'))).toBe(false);
    expect(errorText(new ApiError(403, { detail: 'Not yours' }, 'Cloud API error 403'))).toBe('Not yours');
    expect(errorText(new Error('plain'))).toBe('plain');
  });

  it('keeps refused edits as a copy before moving to the live session', async () => {
    createScript.mockResolvedValue({ meta: { id: 'copy' } });
    joinLiveScript.mockResolvedValue({ collab_token: 't' });
    const navigate = vi.fn();
    const content = { type: 'doc', content: [] };
    await expect(moveToLiveSession('film', 's1', 'Pilot', content, navigate)).resolves.toBe(true);
    expect(createScript).toHaveBeenCalledWith('film', { title: 'Pilot (device copy)', content, format: 'json' });
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'info');
    expect(navigate).toHaveBeenCalledWith('/collab/t', { replace: true });
  });

  it('stays put when the edits cannot be kept', async () => {
    createScript.mockRejectedValue(new Error('quota'));
    const navigate = vi.fn();
    await expect(moveToLiveSession('film', 's1', 'Pilot', { type: 'doc' }, navigate)).resolves.toBe(false);
    expect(joinLiveScript).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });

  it('keeps one copy per script while the live session cannot be joined', async () => {
    createScript.mockResolvedValue({ meta: { id: 'copy' } });
    joinLiveScript.mockRejectedValue(new Error('not live'));
    const navigate = vi.fn();
    await expect(moveToLiveSession('film', 's9', 'Pilot', { type: 'doc' }, navigate)).resolves.toBe(false);
    expect(isMovingToLive('film', 's9')).toBe(true);
    await expect(moveToLiveSession('film', 's9', 'Pilot', { type: 'doc' }, navigate)).resolves.toBe(false);
    expect(createScript).toHaveBeenCalledOnce();
  });

  it('tries a copy that could not be kept again later, and never blocks saves after it fails', async () => {
    vi.useFakeTimers();
    createScript.mockRejectedValueOnce(new Error('quota'));
    const navigate = vi.fn();
    await expect(moveToLiveSession('film', 's7', 'Pilot', { type: 'doc' }, navigate)).resolves.toBe(false);
    expect(isMovingToLive('film', 's7')).toBe(false);
    // Straight away: no second copy attempt (no repeated limit dialog).
    await moveToLiveSession('film', 's7', 'Pilot', { type: 'doc' }, navigate);
    expect(createScript).toHaveBeenCalledOnce();
    // A minute later, after room was made, the copy is kept.
    vi.advanceTimersByTime(61_000);
    createScript.mockResolvedValueOnce({ meta: { id: 'copy' } });
    joinLiveScript.mockResolvedValue({ collab_token: 't' });
    await expect(moveToLiveSession('film', 's7', 'Pilot', { type: 'doc' }, navigate)).resolves.toBe(true);
    expect(createScript).toHaveBeenCalledTimes(2);
  });

  it('lets saves resume when the script is opened again after a failed move', async () => {
    createScript.mockResolvedValue({ meta: { id: 'copy' } });
    joinLiveScript.mockRejectedValue(new Error('not live'));
    await moveToLiveSession('film', 's8', 'Pilot', { type: 'doc' }, vi.fn());
    expect(isMovingToLive('film', 's8')).toBe(true);
    forgetLiveMoves();
    expect(isMovingToLive('film', 's8')).toBe(false);
  });
});
