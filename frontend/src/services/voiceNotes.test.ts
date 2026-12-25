import type { Editor } from '@tiptap/core';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ uploadAsset: vi.fn(), toast: vi.fn(), openFileBytes: vi.fn() }));
vi.mock('./api', async (original) => {
  const real = await original<typeof import('./api')>();
  return { ...real, api: { ...real.api, uploadAsset: mocks.uploadAsset } };
});
vi.mock('../components/Toast', () => ({ showToast: mocks.toast }));
vi.mock('./tts/rehearsal', () => ({ listeningSupported: () => true }));
vi.mock('../utils/fileOps', () => ({ openFileBytes: mocks.openFileBytes }));

import { useProjectStore } from '../stores/projectStore';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { voiceNotesIn } from '../utils/voiceNotes';
import {
  MAX_MINUTES, addAudioFile, discardRecording, retrySaving, startRecording, stopRecording, useVoiceNoteStore, voiceNoteTarget, writeOutVoiceNote,
} from './voiceNotes';

class FakeRecorder {
  static last: FakeRecorder;
  static isTypeSupported = (type: string) => type.startsWith('audio/webm');
  state = 'inactive';
  mimeType: string;
  ondataavailable: (e: { data: Blob }) => void = () => {};
  onstop: () => void = () => {};
  constructor(_stream: unknown, options: { mimeType?: string }) { this.mimeType = options.mimeType ?? ''; FakeRecorder.last = this; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['sound']) }); this.onstop(); }
}

let editor: Editor;
const stopTrack = vi.fn();
function open(...scenes: string[]) {
  const opened = {
    isEditable: true,
    isDestroyed: false,
    state: EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...scenes.map((s) => block('sceneHeading', s)))) }),
    view: { dispatch: (tr: Transaction) => { opened.state = opened.state.apply(tr); } },
  };
  return opened as unknown as Editor;
}
const notesOn = (scene: number) => voiceNotesIn(editor.state.doc.child(scene).attrs);
const target = (scene = 0) => voiceNoteTarget(editor, 'p1', scene ? editor.state.doc.child(0).nodeSize : 0)!;
const status = () => useVoiceNoteStore.getState().status;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.uploadAsset.mockResolvedValue({ id: 'asset-1', filename: 'asset-1.webm' });
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } });
  useProjectStore.setState({ currentScriptId: 's1' });
  editor = open('INT. HALL - DAY', 'EXT. ROAD - NIGHT');
});
afterEach(() => { discardRecording(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('keeps the recording on the scene it was started on, wherever that has moved', async () => {
  await startRecording(target(1));
  expect(status()).toBe('recording');
  editor.view.dispatch(editor.state.tr.insert(0, testSchema.nodeFromJSON(block('sceneHeading', 'INT. NEW OPENING - DAY'))));
  stopRecording();
  await vi.waitFor(() => expect(status()).toBe('idle'));
  expect(stopTrack).toHaveBeenCalled();
  const [project, file, tags] = mocks.uploadAsset.mock.calls[0];
  expect([project, file.type, tags]).toEqual(['p1', 'audio/webm', ['voice-note']]);
  expect(file.name).toMatch(/\.webm$/);
  expect(notesOn(2)).toMatchObject([{ assetId: 'asset-1', projectId: 'p1', filename: 'asset-1.webm', text: '' }]);
  expect(notesOn(1)).toEqual([]);
});

it('keeps a recording that could not be saved until it is', async () => {
  mocks.uploadAsset.mockRejectedValueOnce(new Error('offline'));
  await startRecording(target());
  stopRecording();
  await vi.waitFor(() => expect(status()).toBe('failed'));
  expect(useVoiceNoteStore.getState().error).toBe('offline');
  expect(notesOn(0)).toEqual([]);
  await retrySaving();
  expect(status()).toBe('idle');
  expect(notesOn(0)).toHaveLength(1);
});

it('saves nothing when it is discarded', async () => {
  await startRecording(target());
  discardRecording();
  expect(status()).toBe('idle');
  expect(mocks.uploadAsset).not.toHaveBeenCalled();
});

it('stops when another script is opened, and leaves that one alone', async () => {
  await startRecording(target());
  useProjectStore.setState({ currentScriptId: 's2' });
  await vi.waitFor(() => expect(status()).toBe('idle'));
  expect(mocks.uploadAsset).toHaveBeenCalledOnce();
  expect(notesOn(0)).toEqual([]);
  expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('INT. HALL - DAY'), 'info');
});

it('stops and saves at the limit', async () => {
  vi.useFakeTimers();
  await startRecording(target());
  await vi.advanceTimersByTimeAsync(MAX_MINUTES * 60_000);
  expect(status()).toBe('idle');
  expect(notesOn(0)).toMatchObject([{ seconds: MAX_MINUTES * 60 }]);
});

it('lets go of a microphone allowed after the writer gave up', async () => {
  let allow: (stream: unknown) => void = () => {};
  vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(new Promise((r) => { allow = r as typeof allow; }));
  const starting = startRecording(target());
  discardRecording();
  allow({ getTracks: () => [{ stop: stopTrack }] });
  await starting;
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(status()).toBe('idle');
});

it('says so when the microphone is not allowed', async () => {
  vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
  await startRecording(target());
  expect(status()).toBe('idle');
  expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('microphone'), 'error');
});

it('refuses a file that is not audio', async () => {
  mocks.openFileBytes.mockResolvedValue({ name: 'notes.pdf', content: new ArrayBuffer(4) });
  await addAudioFile(target());
  expect(mocks.uploadAsset).not.toHaveBeenCalled();
  expect(mocks.toast).toHaveBeenCalledWith(expect.any(String), 'error');
});

it('writes out a recording without replacing what the writer typed', async () => {
  await startRecording(target());
  stopRecording();
  await vi.waitFor(() => expect(notesOn(0)).toHaveLength(1));
  const { id } = notesOn(0)[0];
  writeOutVoiceNote(editor, id, 'Make it colder.');
  expect(notesOn(0)[0].text).toBe('Make it colder.');
  writeOutVoiceNote(editor, id, 'Something else.');
  expect(notesOn(0)[0].text).toBe('Make it colder.');
});
