import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { block, doc, testSchema } from '../../test/screenplaySchema';
import { useSettingsStore } from '../../stores/settingsStore';
import { MIN_HOLD_MS, createPushToTalk, shortcutTaken } from './pushToTalk';
import { DEFAULT_SETTINGS, saveSettings } from './settings';
import { isDictating } from './services/start';
import type { BrowserRecognition } from './services/recognition';

class Recognition implements BrowserRecognition {
  static last: Recognition;
  lang = ''; continuous = false; interimResults = false;
  onresult: BrowserRecognition['onresult'] = null;
  onerror: BrowserRecognition['onerror'] = null;
  onend: BrowserRecognition['onend'] = null;
  start = vi.fn(); stop = vi.fn(); abort = vi.fn();
  constructor() { Recognition.last = this; }
  hear(transcript: string) { this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript } }] }); }
}

function fakeEditor(text: string, type = 'action') {
  const listeners = new Set<(e: { transaction: Transaction }) => void>();
  const editor = {
    state: EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block(type, ...(text ? [text] : [])))) }),
    getJSON: () => editor.state.doc.toJSON(),
    isEditable: true, isDestroyed: false,
    commands: { focus: vi.fn() },
    on: (_: string, fn: (e: { transaction: Transaction }) => void) => listeners.add(fn),
    off: (_: string, fn: (e: { transaction: Transaction }) => void) => listeners.delete(fn),
    view: { dispatch: (transaction: Transaction) => {
      editor.state = editor.state.apply(transaction);
      listeners.forEach((fn) => fn({ transaction }));
    } },
  };
  return { editor, listeners, cursor: (pos: number) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos))) };
}

function setup(text = '', type?: string) {
  const fake = fakeEditor(text, type);
  const feedback = { status: vi.fn(), hint: vi.fn(), problem: vi.fn() };
  return { ...fake, feedback, talk: createPushToTalk(fake.editor as unknown as Editor, feedback) };
}
const speakFor = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { SpeechRecognition: Recognition });
  saveSettings({ ...DEFAULT_SETTINGS, engine: 'browser' });
});
afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('joins everything said while the key is held and inserts it on release', async () => {
  const { editor, talk, feedback, cursor, listeners } = setup('She waits.');
  cursor(11);
  talk.press();
  await speakFor(MIN_HOLD_MS);
  expect(Recognition.last.continuous).toBe(true);
  Recognition.last.hear('Then she');
  Recognition.last.hear(' runs.');
  expect(editor.state.doc.textContent).toBe('She waits.');
  talk.release();
  expect(Recognition.last.stop).toHaveBeenCalledOnce();
  Recognition.last.onend!();
  expect(editor.state.doc.textContent).toBe('She waits. Then she runs.');
  expect(editor.commands.focus).not.toHaveBeenCalled();
  expect(feedback.status).toHaveBeenLastCalledWith(null);
  expect(feedback.problem).not.toHaveBeenCalled();
  expect(isDictating()).toBe(false);
  expect(listeners.size).toBe(0);
});

it('puts the words where the key was pressed when the writer has typed elsewhere since', async () => {
  const { editor, talk, cursor } = setup('One. Two.');
  cursor(5);
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('Spoken.');
  talk.release();
  editor.view.dispatch(editor.state.tr.insertText('Zero. ', 1));
  cursor(editor.state.doc.content.size - 1);
  Recognition.last.onend!();
  expect(editor.state.doc.textContent).toBe('Zero. One. Spoken. Two.');
  expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
});

it('runs a voice command where the key was pressed', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, engine: 'browser', commands: true });
  const { editor, talk } = setup('');
  editor.view.dispatch(editor.state.tr.insert(2, testSchema.nodeFromJSON(block('action', 'After.'))));
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1)));
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('Character Sarah.');
  talk.release();
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 5)));
  Recognition.last.onend!();
  expect(editor.state.doc.child(0).type.name).toBe('character');
  expect(editor.state.doc.child(0).textContent).toBe('SARAH');
  expect(editor.state.doc.child(1).textContent).toBe('After.');
});

it('treats a quick tap as a slip', async () => {
  const { editor, talk, feedback } = setup('Text');
  talk.press();
  await speakFor(MIN_HOLD_MS - 1);
  talk.release();
  expect(Recognition.last.abort).toHaveBeenCalled();
  expect(feedback.hint).toHaveBeenCalledWith(expect.stringContaining('Hold the shortcut down'));
  expect(editor.state.doc.textContent).toBe('Text');
  expect(isDictating()).toBe(false);
});

it('drops the phrase on cancel, even one already being recognised', async () => {
  const { editor, talk, feedback } = setup('Text');
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('No.');
  talk.release();
  talk.cancel();
  Recognition.last.onend?.();
  expect(editor.state.doc.textContent).toBe('Text');
  expect(feedback.problem).not.toHaveBeenCalled();
  expect(isDictating()).toBe(false);
});

it('does not lose a phrase to a second press while the first is being recognised', async () => {
  const { editor, talk, feedback } = setup();
  talk.press();
  await speakFor(MIN_HOLD_MS);
  const first = Recognition.last;
  first.hear('First.');
  talk.release();
  talk.press();
  expect(Recognition.last).toBe(first);
  expect(feedback.hint).toHaveBeenCalledOnce();
  first.onend!();
  expect(editor.state.doc.textContent).toBe('First.');
});

it('keeps what was heard when the engine then fails, and says so', async () => {
  const { editor, talk, feedback } = setup();
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('Kept.');
  Recognition.last.onerror!({ error: 'network' });
  expect(editor.state.doc.textContent).toBe('Kept.');
  expect(feedback.problem).toHaveBeenCalledWith(expect.stringContaining('network'));
  expect(talk.isHeld()).toBe(false);
});

it('does not write down silence', async () => {
  const { editor, talk, feedback } = setup('Text');
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear(' [BLANK_AUDIO]');
  talk.release();
  Recognition.last.onend!();
  expect(editor.state.doc.textContent).toBe('Text');
  expect(feedback.hint).toHaveBeenCalledWith('No speech was heard.');
});

it('does not record where the words could not go', () => {
  const { editor, talk, feedback } = setup('Text');
  editor.isEditable = false;
  talk.press();
  expect(isDictating()).toBe(false);
  expect(feedback.hint).toHaveBeenCalledOnce();
});

it('gives way to commands, fixed shortcuts, the element menu and macros', () => {
  expect(shortcutTaken('Mod-Shift-d')).toBe(false);
  expect(shortcutTaken('')).toBe(false);
  expect(shortcutTaken('Mod-s')).toBe(true);
  expect(shortcutTaken('Mod-z')).toBe(true);
  // The command palette's default gives way to it.
  expect(shortcutTaken('Mod-k')).toBe(false);
  expect(shortcutTaken('Mod-Alt-p')).toBe(true);
  expect(shortcutTaken('Mod-Shift-a')).toBe(true);
  expect(shortcutTaken(useSettingsStore.getState().elementMenuShortcut)).toBe(true);
  useSettingsStore.getState().setCommandShortcut('find', 'Mod-Shift-d');
  expect(shortcutTaken('Mod-Shift-d')).toBe(true);
  useSettingsStore.getState().resetShortcuts();
});

it('spells names the way the script does and says what it changed', async () => {
  const { editor, talk, feedback } = setup('SIOBHAN', 'character');
  editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, testSchema.nodeFromJSON(block('action', 'Rain.'))));
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, editor.state.doc.content.size - 1)));
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('Then we met Siobhann outside.');
  talk.release();
  Recognition.last.onend!();
  expect(editor.state.doc.lastChild!.textContent).toBe('Rain. Then we met Siobhan outside.');
  expect(feedback.hint).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Siobhann → Siobhan'));
});

it('asks for the microphone, not a longer hold, when the key comes up during the permission prompt', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, engine: 'local' });
  let allow!: (stream: unknown) => void;
  const stop = vi.fn();
  vi.stubGlobal('navigator', { userAgent: '', platform: '', mediaDevices: { getUserMedia: () => new Promise((r) => { allow = r; }) } });
  vi.stubGlobal('MediaRecorder', class {});
  vi.stubGlobal('Worker', class {});
  vi.stubGlobal('AudioContext', class {});
  const { talk, feedback } = setup();
  talk.press();
  await speakFor(MIN_HOLD_MS);
  talk.release();
  expect(feedback.hint).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('microphone'));
  allow({ getTracks: () => [{ stop }] });
  await speakFor(0);
  expect(stop).toHaveBeenCalled();
  expect(isDictating()).toBe(false);
});

it('leaves out fillers when the writer has asked for that, and says which', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, engine: 'browser', fillers: true });
  const { editor, talk, feedback } = setup();
  talk.press();
  await speakFor(MIN_HOLD_MS);
  Recognition.last.hear('Um, she');
  Recognition.last.hear('uh runs.');
  talk.release();
  Recognition.last.onend!();
  expect(editor.state.doc.textContent).toBe('She runs.');
  expect(feedback.hint).toHaveBeenCalledWith(expect.stringMatching(/um.*uh/));
});
