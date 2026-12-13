import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/react';

const fixture = vi.hoisted(() => {
  const line = (index: number, kind: string, speaker: string | null) => ({
    index, kind, speaker, cue: speaker, direction: null, text: `line ${index}`, spoken: `line ${index}`,
    map: [], positions: [], from: index * 10 + 1, to: index * 10 + 8, sceneIndex: 0,
  });
  return {
    spoken: [] as string[],
    meta: [] as unknown[],
    options: { rate: 1, followScript: false, rehearsalMask: 'initials', rehearsalListen: false },
    lines: [
      line(0, 'action', null),
      line(1, 'dialogue', 'SARAH'),
      line(2, 'dialogue', 'JOHN'),
      line(3, 'dialogue', 'JOHN'),
      line(4, 'dialogue', 'SARAH'),
    ],
  };
});
vi.mock('../platform', () => ({ isTauri: () => false, getOS: () => 'macos' }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../stores/editorStore', () => ({ useEditorStore: { getState: () => ({ characterProfiles: [] }) } }));
vi.mock('../../stores/voiceSettingsStore', () => ({ useVoiceSettingsStore: { getState: () => ({ options: fixture.options }) } }));
vi.mock('../../editor/extensions/TableReadHighlight', () => ({ tableReadPluginKey: 'read-highlight' }));
vi.mock('./androidBackground', () => ({
  AndroidBackgroundRead: class {}, backgroundReadError: () => '', hasAndroidBackgroundRead: () => false,
  releaseAndroidBackgroundRead: async () => {},
}));
vi.mock('./engines', () => ({
  activeEngineKind: () => 'system',
  engineFor: async () => ({
    engine: { id: 'web', kind: 'system', label: 'Test', speak: async (text: string) => { fixture.spoken.push(text); } },
    voices: [],
  }),
  NeedsProviderError: class extends Error {},
}));
vi.mock('./voiceAssign', () => ({ inferGenders: () => ({}), castVoices: () => ({ narrator: 'n', bySpeaker: new Map() }) }));
vi.mock('./script', () => ({
  buildReadLines: () => fixture.lines,
  lineIndexAt: (lines: { to: number }[], pos: number) => Math.max(0, lines.findIndex((l) => l.to >= pos)),
  spokenRangeToText: () => null,
  spokenRangeToDoc: () => null,
}));

describe('Run Lines in the Table Read player', () => {
  let player: typeof import('./player');
  let store: typeof import('../../stores/tableReadStore').useTableReadStore;
  let editor: Editor;

  beforeEach(async () => {
    vi.resetModules();
    fixture.spoken = []; fixture.meta = [];
    const tr = { setMeta: vi.fn((key: string, value: unknown) => { if (key === 'read-highlight') fixture.meta.push(value); return tr; }) };
    editor = {
      state: { doc: {}, selection: { from: 1 }, get tr() { return tr; } },
      isDestroyed: false, on: vi.fn(), off: vi.fn(), view: { dispatch: vi.fn() },
    } as unknown as Editor;
    player = await import('./player');
    store = (await import('../../stores/tableReadStore')).useTableReadStore;
    player.prepare(editor);
  });
  afterEach(() => player.teardown());

  it('reads the other parts and waits on the rehearsed one until Next', async () => {
    player.setRehearsing('JOHN');
    // The rehearsed dialogue is hidden in the script.
    expect(fixture.meta).toContainEqual({ hidden: [{ from: 21, to: 28 }, { from: 31, to: 38 }] });

    player.play(editor, 0);
    await vi.waitFor(() => expect(store.getState().yourTurn).toEqual({ start: 2, end: 3 }));
    expect(fixture.spoken).toEqual(['line 0', 'line 1']);
    expect(store.getState().current).toBe(2);

    player.revealTurn();
    expect(store.getState().revealed).toBe(true);
    // Revealing shows the current speech and keeps the rest hidden.
    expect(fixture.meta.at(-1)).toEqual({ hidden: [] });

    player.continueTurn();
    await vi.waitFor(() => expect(store.getState().status).toBe('idle'), { timeout: 4000 });
    expect(fixture.spoken).toEqual(['line 0', 'line 1', 'line 4']);
    expect(store.getState().yourTurn).toBeNull();
  });

  it('reads every line once rehearsal is turned off, and shows the lines again', async () => {
    player.setRehearsing('JOHN');
    player.setRehearsing(null);
    expect(fixture.meta.at(-1)).toEqual({ hidden: null });
    player.play(editor, 0);
    await vi.waitFor(() => expect(store.getState().status).toBe('idle'), { timeout: 4000 });
    expect(fixture.spoken).toEqual(['line 0', 'line 1', 'line 2', 'line 3', 'line 4']);
  });

  it('ends the wait when the read is stopped', async () => {
    player.setRehearsing('JOHN');
    player.play(editor, 0);
    await vi.waitFor(() => expect(store.getState().yourTurn).not.toBeNull());
    player.stop();
    await vi.waitFor(() => expect(store.getState().yourTurn).toBeNull());
    expect(store.getState().status).toBe('idle');
    expect(fixture.spoken).toEqual(['line 0', 'line 1']);
  });

  it('shows the script in full again when Table Read closes mid-rehearsal', async () => {
    player.setRehearsing('JOHN');
    player.play(editor, 0);
    await vi.waitFor(() => expect(store.getState().yourTurn).not.toBeNull());
    player.teardown();
    expect(fixture.meta).toContainEqual({ hidden: null });
    expect(store.getState().rehearsing).toBeNull();
    await vi.waitFor(() => expect(store.getState().yourTurn).toBeNull());
    expect(store.getState().revealed).toBe(false);
  });

  it('ends the rehearsal when a script without that character is loaded', () => {
    player.setRehearsing('JOHN');
    const kept = fixture.lines;
    fixture.lines = kept.filter((l) => l.speaker !== 'JOHN');
    try {
      player.play(editor, 0);
      expect(store.getState().rehearsing).toBeNull();
    } finally {
      player.stop();
      fixture.lines = kept;
    }
  });
});
