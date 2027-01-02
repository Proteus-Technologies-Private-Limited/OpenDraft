/** Run Lines while the script is being written: takeUpEdits() in player.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/react';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { testSchema, block, doc } from '../../test/screenplaySchema';

const fixture = vi.hoisted(() => ({
  marks: [] as { hidden?: { from: number; to: number }[] | null }[],
  options: {
    rate: 1, followScript: false, readAction: true, readSceneHeadings: true, readParentheticals: true,
    readTransitions: true, announceCharacters: false, rehearsalMask: 'blank', rehearsalListen: false, lineGap: 0,
  },
}));
vi.mock('../platform', () => ({ isTauri: () => false, getOS: () => 'macos' }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../stores/voiceSettingsStore', () => ({ useVoiceSettingsStore: { getState: () => ({ options: fixture.options, narratorVoice: {} }) } }));
vi.mock('../../editor/extensions/TableReadHighlight', () => ({ tableReadPluginKey: 'read-highlight' }));
vi.mock('./engines', () => ({
  activeEngineKind: () => 'system',
  engineFor: async () => ({ engine: { id: 'web', kind: 'system', label: 'Test', speak: async () => {} }, voices: [] }),
  NeedsProviderError: class extends Error {},
}));

const script = (...speeches: [string, string][]) => testSchema.nodeFromJSON(doc(
  block('sceneHeading', 'INT. HALL - DAY'),
  ...speeches.flatMap(([who, says]) => [block('character', who), block('dialogue', says)]),
));

describe('Run Lines while the script is being written', () => {
  let player: typeof import('./player');
  let store: typeof import('../../stores/tableReadStore').useTableReadStore;
  let state: EditorState;
  let editor: Editor;
  let listener: ((event: { transaction: Transaction }) => void) | undefined;

  const dispatch = (tr: Transaction) => {
    const marks = tr.getMeta('read-highlight');
    if (marks) fixture.marks.push(marks);
    state = state.apply(tr);
    listener?.({ transaction: tr });
  };
  const settle = () => vi.advanceTimersByTimeAsync(1000);
  /** Where a block's text starts and ends. */
  const at = (text: string) => {
    let found = { from: -1, to: -1 };
    state.doc.descendants((n, p) => { if (n.isTextblock && n.textContent === text) found = { from: p + 1, to: p + 1 + n.content.size }; });
    return found;
  };

  beforeEach(async () => {
    vi.resetModules(); vi.useFakeTimers();
    fixture.marks = [];
    state = EditorState.create({ schema: testSchema, doc: script(['SARAH', 'Hello.'], ['JOHN', 'Goodbye.']) });
    editor = {
      get state() { return state; }, isDestroyed: false,
      on: (_: string, cb: typeof listener) => { listener = cb; }, off: () => { listener = undefined; }, view: { dispatch },
    } as unknown as Editor;
    player = await import('./player');
    store = (await import('../../stores/tableReadStore')).useTableReadStore;
    player.prepare(editor);
    await settle();
  });
  afterEach(() => { player.teardown(); vi.useRealTimers(); });

  it('gives a character written since a voice and a part to rehearse', async () => {
    dispatch(state.tr.insert(state.doc.content.size, [
      testSchema.nodeFromJSON(block('character', 'MARY')), testSchema.nodeFromJSON(block('dialogue', 'Wait!')),
    ]));
    await settle();
    expect(store.getState().lines.map((l) => l.speaker)).toEqual([null, 'SARAH', 'JOHN', 'MARY']);
    expect(Object.keys(store.getState().casting)).toContain('MARY');
  });

  it('carries on rehearsing while the cue is half retyped', async () => {
    player.setRehearsing('JOHN');
    dispatch(state.tr.delete(at('JOHN').to - 2, at('JOHN').to));
    await settle();
    expect(store.getState().rehearsing).toBe('JOHN');
    dispatch(state.tr.insertText('HN', at('JO').to));
    await settle();
    expect(store.getState().rehearsing).toBe('JOHN');
    expect(store.getState().lines.map((l) => l.text)).toContain('Goodbye.');
  });

  it('ends the rehearsal when a script without the character replaces this one', async () => {
    player.setRehearsing('JOHN');
    dispatch(state.tr.replaceWith(0, state.doc.content.size, script(['MARY', 'Who are you?']).content));
    await settle();
    expect(store.getState().rehearsing).toBeNull();
    expect(fixture.marks.at(-1)).toEqual({ hidden: null });
  });

  it('does not hide a speech as it is typed, only once the rehearsal goes on', async () => {
    player.setRehearsing('JOHN');
    fixture.marks = [];
    dispatch(state.tr.insert(state.doc.content.size, [
      testSchema.nodeFromJSON(block('character', 'JOHN')), testSchema.nodeFromJSON(block('dialogue', 'One more thing.')),
    ]));
    await settle();
    expect(fixture.marks).toEqual([]);
    player.jumpTo(0);
    expect(fixture.marks.at(-1)).toEqual({ hidden: [at('Goodbye.'), at('One more thing.')] });
  });
});
