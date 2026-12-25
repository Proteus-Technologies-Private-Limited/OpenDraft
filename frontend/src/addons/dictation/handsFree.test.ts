import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { showToast } from '../../components/Toast';
import { useVoiceNoteStore } from '../../services/voiceNotes';
import { useTableReadStore } from '../../stores/tableReadStore';
import { block, doc, testSchema } from '../../test/screenplaySchema';
import { IDLE_MINUTES, startHandsFree, useHandsFree } from './handsFree';
import { createPushToTalk } from './pushToTalk';
import { transcribeClip } from './services/local';
import { openListener, type ListenCallbacks } from './services/listen';
import { isDictating } from './services/start';
import { DEFAULT_SETTINGS, saveSettings } from './settings';

vi.mock('../../components/Toast', () => ({ showToast: vi.fn() }));
vi.mock('./services/listen', () => ({ openListener: vi.fn() }));
vi.mock('./services/local', () => ({ transcribeClip: vi.fn(), startLocalRecognition: vi.fn(), disposeLocalRecognition: vi.fn() }));

let mic: ListenCallbacks;
let signal: AbortSignal;
const listener = { listen: vi.fn(), pause: vi.fn(), stop: vi.fn() };
/** Clips waiting for the model, oldest first. */
let clips: Array<{ answer(text: string): void; fail(message: string): void }>;
const drop = vi.fn();
const AUDIO = new Float32Array(1);

function fakeEditor(...texts: string[]) {
  const listeners = new Set<(e: { transaction: Transaction }) => void>();
  const editor = {
    state: EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...texts.map((text) => block('action', ...(text ? [text] : []))))) }),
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
  const cursor = (pos: number) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
  const lines = () => { const all: string[] = []; editor.state.doc.forEach((node) => all.push(`${node.type.name}: ${node.textContent}`)); return all; };
  return { editor: editor as typeof editor & Editor, listeners, cursor, lines };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const status = () => useHandsFree.getState().status;
const say = () => { mic.speech(); mic.phrase(AUDIO); };
async function answer(text: string) { clips.shift()!.answer(text); await settle(); }
async function on(editor: Editor) {
  const started = startHandsFree(editor);
  await settle();
  await answer('');
  await started;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  clips = [];
  saveSettings(DEFAULT_SETTINGS);
  vi.mocked(openListener).mockImplementation(async (_pause, callbacks, aborted) => { mic = callbacks; signal = aborted; return listener; });
  vi.mocked(transcribeClip).mockImplementation((_audio, _language, _names, callbacks) => {
    clips.push({
      answer: (text) => { callbacks.result(text); callbacks.end(); },
      fail: (message) => { callbacks.error(message); callbacks.end(); },
    });
    return drop;
  });
});
afterEach(() => {
  useHandsFree.getState().cancel();
  useTableReadStore.getState().patch({ status: 'idle' });
  localStorage.clear();
  vi.useRealTimers();
});

it('listens once the model is loaded, and writes phrase after phrase until stopped', async () => {
  const { editor, listeners, cursor, lines } = fakeEditor('');
  cursor(1);
  const started = startHandsFree(editor);
  await settle();
  expect(vi.mocked(transcribeClip).mock.lastCall![0]).toBeNull();
  expect(listener.listen).not.toHaveBeenCalled();
  await answer('');
  await started;
  expect(listener.listen).toHaveBeenCalledOnce();
  say();
  await answer(' She waits.');
  say();
  await answer(' Then she runs.');
  expect(lines()).toEqual(['action: She waits. Then she runs.']);
  expect(isDictating()).toBe(true);
  useHandsFree.getState().stop();
  expect(listener.stop).toHaveBeenCalledOnce();
  mic.done();
  await settle();
  expect(status()).toBeNull();
  expect(isDictating()).toBe(false);
  expect(listeners.size).toBe(0);
});

it('keeps the order and the places of phrases said while an earlier one is recognised', async () => {
  const { editor, cursor, lines } = fakeEditor('One.', 'Two.');
  cursor(5);
  await on(editor);
  say();
  say();
  cursor(11);
  say();
  expect(clips).toHaveLength(1);
  await answer('A.');
  await answer('B.');
  await answer('C.');
  expect(lines()).toEqual(['action: One. A. B.', 'action: Two. C.']);
});

it('runs a voice command, with the next phrase following it into the new element', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, commands: true });
  const { editor, cursor, lines } = fakeEditor('Rain.');
  cursor(6);
  await on(editor);
  say();
  say();
  await answer('Dialogue.');
  await answer('Hello.');
  expect(lines()).toEqual(['action: Rain.', 'dialogue: Hello.']);
});

it('turns off on “stop listening” only when commands are on', async () => {
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  await on(editor);
  say();
  await answer('Stop listening.');
  expect(lines()).toEqual(['action: Stop listening.']);
  expect(listener.stop).not.toHaveBeenCalled();
  useHandsFree.getState().cancel();
  saveSettings({ ...DEFAULT_SETTINGS, commands: true });
  await on(editor);
  say();
  await answer('Stop listening.');
  expect(listener.stop).toHaveBeenCalledOnce();
  expect(lines()).toEqual(['action: Stop listening.']);
});

it('writes what was said before Stop, and nothing after cancel', async () => {
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  await on(editor);
  mic.speech();
  useHandsFree.getState().stop();
  mic.phrase(AUDIO);
  mic.done();
  expect(status()).toBe('Finishing recognition…');
  await answer('Last words.');
  expect(lines()).toEqual(['action: Last words.']);
  expect(status()).toBeNull();

  await on(editor);
  say();
  useHandsFree.getState().cancel();
  expect(signal.aborted).toBe(true);
  expect(drop).toHaveBeenCalledOnce();
  await answer('Dropped.');
  expect(lines()).toEqual(['action: Last words.']);
  expect(isDictating()).toBe(false);
});

it('ignores coughs, blank audio, Table Read’s voices and a voice note being recorded', async () => {
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  await on(editor);
  mic.speech();
  mic.dropped();
  useTableReadStore.getState().patch({ status: 'playing' });
  say();
  useTableReadStore.getState().patch({ status: 'idle' });
  useVoiceNoteStore.setState({ status: 'recording' });
  say();
  useVoiceNoteStore.setState({ status: 'idle' });
  expect(clips).toHaveLength(0);
  say();
  await answer('[BLANK_AUDIO]');
  expect(lines()).toEqual(['action: ']);
  expect(status()).toBe('Listening for speech');
});

it('turns itself off when nobody speaks', async () => {
  const { editor, cursor } = fakeEditor('');
  cursor(1);
  await on(editor);
  await vi.advanceTimersByTimeAsync(IDLE_MINUTES * 60_000 - 1000);
  say();
  await answer('Still here.');
  await vi.advanceTimersByTimeAsync(IDLE_MINUTES * 60_000 - 1000);
  expect(listener.stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(listener.stop).toHaveBeenCalledOnce();
});

it('shows the words it could not place, and stops when the engine or the microphone fails', async () => {
  const { editor, cursor } = fakeEditor('');
  cursor(1);
  await on(editor);
  say();
  editor.isEditable = false;
  await answer('Homeless words.');
  expect(showToast).toHaveBeenLastCalledWith(expect.stringContaining('Homeless words.'), 'error');
  editor.isEditable = true;
  say();
  say();
  clips.shift()!.fail('No model');
  await settle();
  expect(status()).not.toBeNull();
  clips.shift()!.fail('Still no model');
  await settle();
  expect(showToast).toHaveBeenLastCalledWith('Still no model', 'error');
  expect(status()).toBeNull();
  await on(editor);
  mic.error('Unplugged');
  expect(showToast).toHaveBeenLastCalledWith('Unplugged', 'error');
  expect(isDictating()).toBe(false);
});

it('does not start without a place to write, and keeps push-to-talk out while it is on', async () => {
  const { editor, cursor } = fakeEditor('');
  editor.isEditable = false;
  await startHandsFree(editor);
  expect(openListener).not.toHaveBeenCalled();
  editor.isEditable = true;
  cursor(1);
  await on(editor);
  const feedback = { status: vi.fn(), hint: vi.fn(), problem: vi.fn() };
  createPushToTalk(editor, feedback).press();
  expect(feedback.hint).toHaveBeenCalledWith('Hands-free dictation is on. Stop it first.');
  expect(isDictating()).toBe(true);
});

it('loses only the phrase the engine failed on', async () => {
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  await on(editor);
  say();
  say();
  clips.shift()!.fail('Out of memory');
  await settle();
  expect(showToast).toHaveBeenLastCalledWith('Out of memory', 'error');
  await answer('Second.');
  say();
  clips.shift()!.fail('Out of memory');
  await settle();
  expect(status()).not.toBeNull();
  expect(lines()).toEqual(['action: Second.']);
});

it('stops when the document is replaced, and drops what was waiting', async () => {
  const { editor, cursor, lines } = fakeEditor('Old script.');
  cursor(12);
  await on(editor);
  say();
  // What setContent does. Neither an untitled script nor a file opened in place has an id to compare.
  const { doc: old, tr } = editor.state;
  editor.view.dispatch(tr.replaceWith(0, old.content.size, testSchema.nodeFromJSON(doc(block('action', 'New script.'))).content));
  expect(status()).toBeNull();
  expect(signal.aborted).toBe(true);
  expect(showToast).toHaveBeenLastCalledWith('Hands-free dictation stopped because the script was replaced.');
  await answer('Meant for the old one.');
  expect(lines()).toEqual(['action: New script.']);
});

it('keeps its place when a co-writer’s edit arrives as a whole new document', async () => {
  const { editor, cursor, lines } = fakeEditor('One.', 'Two.', 'Three.');
  cursor(11);
  await on(editor);
  say();
  const { doc: old, tr } = editor.state;
  const edited = testSchema.nodeFromJSON(doc(block('action', 'Number One.'), block('action', 'Two.'), block('action', 'Three.')));
  editor.view.dispatch(tr.replaceWith(0, old.content.size, edited.content).setMeta('y-sync$', { isChangeOrigin: true }));
  await answer('Here.');
  expect(lines()).toEqual(['action: Number One.', 'action: Two. Here.', 'action: Three.']);
});

it('writes after selected text and keeps it', async () => {
  const { editor, lines } = fakeEditor('Keep this.');
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, 11)));
  await on(editor);
  say();
  await answer('And this.');
  expect(lines()).toEqual(['action: Keep this. And this.']);
});

it('does not listen while the writer is somewhere else', async () => {
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  const started = startHandsFree(editor);
  useHandsFree.getState().setAway(true);
  await settle();
  await answer('');
  await started;
  expect(listener.listen).not.toHaveBeenCalled();
  expect(status()).toBe('Paused. Return to the script to continue.');
  useHandsFree.getState().setAway(false);
  expect(listener.listen).toHaveBeenCalledOnce();
  mic.speech();
  useHandsFree.getState().setAway(true);
  useHandsFree.getState().setAway(true);
  expect(listener.pause).toHaveBeenCalledOnce();
  mic.phrase(AUDIO);
  await answer('Said before leaving.');
  expect(lines()).toEqual(['action: Said before leaving.']);
});

it('leaves out filler sounds, also around “stop listening”', async () => {
  saveSettings({ ...DEFAULT_SETTINGS, commands: true, fillers: true });
  const { editor, cursor, lines } = fakeEditor('');
  cursor(1);
  await on(editor);
  say();
  await answer('Um, she waits.');
  expect(showToast).toHaveBeenLastCalledWith(expect.stringMatching(/um/i));
  say();
  await answer('Um, stop listening.');
  expect(listener.stop).toHaveBeenCalledOnce();
  expect(lines()).toEqual(['action: She waits.']);
});
