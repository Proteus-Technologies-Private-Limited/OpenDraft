import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openListener } from './listen';

const stopTrack = vi.fn();
const closeAudio = vi.fn().mockResolvedValue(undefined);
const worker = { onmessage: null as ((e: { data: unknown }) => void) | null, onerror: null as (() => void) | null, postMessage: vi.fn(), terminate: vi.fn() };
const source = { connect: vi.fn(), disconnect: vi.fn() };
const track = { stop: stopTrack, onended: null as (() => void) | null };
let getUserMedia: ReturnType<typeof vi.fn>;
const callbacks = () => ({ speech: vi.fn(), phrase: vi.fn(), dropped: vi.fn(), error: vi.fn(), done: vi.fn() });

beforeEach(() => {
  vi.clearAllMocks();
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('AudioContext', class {
    state = 'running'; sampleRate = 48_000; close = closeAudio;
    audioWorklet = { addModule: vi.fn().mockResolvedValue(undefined) };
    createMediaStreamSource = () => source;
  });
  vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null }; });
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
});
afterEach(() => vi.unstubAllGlobals());

async function open(cb = callbacks(), abort = new AbortController()) {
  const pending = openListener(600, cb, abort.signal);
  await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith({ kind: 'start', rate: 48_000, pauseMs: 600 }, []));
  worker.onmessage!({ data: { kind: 'ready' } });
  return { listener: await pending, cb, abort };
}

it('turns the microphone off at once on stop, and the detector off after the last phrase', async () => {
  const { listener, cb } = await open();
  listener.stop();
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(closeAudio).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenLastCalledWith({ kind: 'flush' }, []);
  expect(worker.terminate).not.toHaveBeenCalled();
  worker.onmessage!({ data: { kind: 'phrase', audio: new Float32Array(1) } });
  worker.onmessage!({ data: { kind: 'done' } });
  expect(cb.phrase).toHaveBeenCalledOnce();
  expect(cb.done).toHaveBeenCalledOnce();
  expect(worker.terminate).toHaveBeenCalledOnce();
});

it('hears nothing while paused, and ends the phrase under way', async () => {
  const { listener } = await open();
  listener.pause();
  expect(source.disconnect).not.toHaveBeenCalled();
  listener.listen();
  listener.pause();
  listener.pause();
  expect(source.disconnect).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenLastCalledWith({ kind: 'cut' }, []);
  expect(stopTrack).not.toHaveBeenCalled();
  listener.listen();
  expect(source.connect).toHaveBeenCalledTimes(2);
  listener.stop();
  expect(worker.postMessage).toHaveBeenLastCalledWith({ kind: 'flush' }, []);
  listener.listen();
  expect(source.connect).toHaveBeenCalledTimes(2);
});

it('releases everything when aborted, also during the permission prompt', async () => {
  const { cb, abort } = await open();
  abort.abort();
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(worker.terminate).toHaveBeenCalledOnce();
  worker.onmessage!({ data: { kind: 'speech' } });
  expect(cb.speech).not.toHaveBeenCalled();

  let allow!: (stream: unknown) => void;
  getUserMedia.mockReturnValue(new Promise((resolve) => { allow = resolve; }));
  const second = new AbortController();
  const pending = openListener(600, callbacks(), second.signal);
  second.abort();
  allow({ getTracks: () => [track] });
  await expect(pending).rejects.toThrow('Cancelled');
  expect(stopTrack).toHaveBeenCalledTimes(2);
  expect(closeAudio).toHaveBeenCalledTimes(2);
});

it('explains a blocked microphone and one that is unplugged', async () => {
  getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
  await expect(openListener(600, callbacks(), new AbortController().signal)).rejects.toThrow(/Allow microphone access/);
  expect(closeAudio).toHaveBeenCalledOnce();
  const { cb } = await open();
  track.onended!();
  expect(cb.error).toHaveBeenCalledWith(expect.stringContaining('disconnected'));
  expect(worker.terminate).toHaveBeenCalledOnce();
});
