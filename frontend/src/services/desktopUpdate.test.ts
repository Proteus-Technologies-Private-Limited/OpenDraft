import { afterEach, expect, it, vi } from 'vitest';
import { installDesktopUpdate, safeToRestart, setUpdateGuard, stageDesktopUpdate } from './desktopUpdate';
import { clearSessionDoc, stashSessionDoc } from '../utils/sessionDoc';

const state = vi.hoisted(() => ({ saveStatus: 'saved', status: 'idle', invoke: vi.fn() }));
vi.mock('../stores/editorStore', () => ({ useEditorStore: { getState: () => state } }));
vi.mock('./voiceNotes', () => ({ useVoiceNoteStore: { getState: () => state } }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: state.invoke,
  Channel: class {
    onmessage: (n: number) => void;
    constructor(fn: (n: number) => void) { this.onmessage = fn; }
  },
}));

afterEach(() => {
  clearSessionDoc();
  state.invoke.mockReset();
  state.saveStatus = 'saved';
  state.status = 'idle';
  vi.unstubAllGlobals();
});

it('stages an exact release with progress, without invoking install', async () => {
  const progress = vi.fn();
  state.invoke.mockImplementation(async (_, { progress }) => { progress.onmessage(42); return true; });
  expect(await stageDesktopUpdate('3.0.0-beta.2', progress)).toBe(true);
  expect(state.invoke).toHaveBeenCalledExactlyOnceWith('stage_desktop_update', {
    version: '3.0.0-beta.2', progress: expect.anything(),
  });
  expect(progress).toHaveBeenCalledWith(42);
});

it('distinguishes a build without an updater from a failed download', async () => {
  state.invoke.mockResolvedValueOnce(false).mockRejectedValueOnce('bad signature');
  expect(await stageDesktopUpdate('3.0.0', vi.fn())).toBe(false);
  await expect(stageDesktopUpdate('3.0.0', vi.fn())).rejects.toBe('bad signature');
});

it('keeps stashed screenplays and independent editors open', () => {
  expect(safeToRestart('/project/p/treatment/s')).toBe(false);
  expect(safeToRestart('/projects')).toBe(true);
  stashSessionDoc({ doc: {}, projectId: null, scriptId: null });
  expect(safeToRestart('/projects')).toBe(false);
});

it('checks the current document again and restores input on install failure', async () => {
  const root = { inert: false };
  vi.stubGlobal('window', { location: { pathname: '/' } });
  vi.stubGlobal('document', { getElementById: () => root });
  let ready = false;
  const remove = setUpdateGuard(() => ready);
  try {
    await expect(installDesktopUpdate('3.0.0')).rejects.toBe('busy');
    ready = true;
    for (const s of ['saving', 'unsaved', 'error']) {
      state.saveStatus = s;
      await expect(installDesktopUpdate('3.0.0')).rejects.toBe('busy');
    }
    state.saveStatus = 'saved';
    state.status = 'recording';
    await expect(installDesktopUpdate('3.0.0')).rejects.toBe('busy');
    expect(state.invoke).not.toHaveBeenCalled();
    state.status = 'idle';
    state.invoke.mockImplementationOnce(() => { expect(root.inert).toBe(true); throw 'busy'; });
    await expect(installDesktopUpdate('3.0.0')).rejects.toBe('busy');
    expect(root.inert).toBe(false);
    expect(state.invoke).toHaveBeenCalledExactlyOnceWith('install_desktop_update', { version: '3.0.0' });
  } finally {
    remove();
  }
  expect(safeToRestart('/')).toBe(false);
});
