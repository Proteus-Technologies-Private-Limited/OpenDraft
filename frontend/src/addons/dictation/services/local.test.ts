import { afterEach, describe, expect, it, vi } from 'vitest';
import { startLocalRecognition, disposeLocalRecognition, transcribeClip } from './local';
const english = { language: 'en', model: 'tiny' as const };
const callbacks = () => ({ result: vi.fn(), interim: vi.fn(), error: vi.fn(), end: vi.fn() });
afterEach(() => {
  disposeLocalRecognition();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('local recording resource ownership', () => {
  it('releases a microphone granted after Cancel', async () => {
    let grant!: (value: unknown) => void;
    const stop = vi.fn();
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: () =>
          new Promise((r) => {
            grant = r;
          }),
      },
    });
    vi.stubGlobal('MediaRecorder', class {});
    const abort = new AbortController();
    const pending = startLocalRecognition(english, callbacks(), abort.signal);
    abort.abort();
    grant({ getTracks: () => [{ stop }] });
    await expect(pending).rejects.toThrow(/Cancelled/);
    expect(stop).toHaveBeenCalledOnce();
  });
  it('releases the microphone if MediaRecorder cannot initialize', async () => {
    const stop = vi.fn();
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        constructor() {
          throw new Error('No audio codec');
        }
      },
    );
    await expect(
      startLocalRecognition(english, callbacks(), new AbortController().signal),
    ).rejects.toThrow('No audio codec');
    expect(stop).toHaveBeenCalledOnce();
  });
  it('cancels without launching an inference worker or delivering text', async () => {
    const stop = vi.fn();
    const worker = vi.fn();
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    vi.stubGlobal('Worker', worker);
    vi.stubGlobal(
      'MediaRecorder',
      class {
        state = 'inactive';
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      },
    );
    const abort = new AbortController();
    const cb = callbacks();
    await startLocalRecognition(english, cb, abort.signal);
    abort.abort();
    expect(stop).toHaveBeenCalled();
    expect(worker).not.toHaveBeenCalled();
    expect(cb.result).not.toHaveBeenCalled();
  });
  it('releases the microphone before decoding and reports decoding failure', async () => {
    const stop = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop }] }) },
    });
    vi.stubGlobal(
      'MediaRecorder',
      class {
        state = 'inactive';
        mimeType = 'audio/webm';
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      },
    );
    vi.stubGlobal(
      'AudioContext',
      class {
        close = close;
        decodeAudioData = async () => {
          expect(stop).toHaveBeenCalled();
          throw new Error('Invalid audio');
        };
      },
    );
    const cb = callbacks();
    const session = await startLocalRecognition(english, cb, new AbortController().signal);
    session.stop();
    await vi.waitFor(() => expect(cb.error).toHaveBeenCalledWith('Invalid audio'));
    expect(close).toHaveBeenCalledOnce();
    expect(cb.end).toHaveBeenCalledOnce();
  });
});

function localEnvironment() {
  const stopTrack = vi.fn();
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  });
  vi.stubGlobal(
    'MediaRecorder',
    class {
      state = 'inactive';
      mimeType = 'audio/webm';
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    },
  );
  vi.stubGlobal(
    'AudioContext',
    class {
      close = vi.fn().mockResolvedValue(undefined);
      decodeAudioData = async () => ({
        length: 2,
        numberOfChannels: 1,
        getChannelData: () => new Float32Array(2),
      });
    },
  );
  const workers: Array<{
    onmessage: ((event: { data: unknown }) => void) | null;
    onerror: (() => void) | null;
    terminate: ReturnType<typeof vi.fn>;
    postMessage: ReturnType<typeof vi.fn>;
  }> = [];
  vi.stubGlobal(
    'Worker',
    class {
      onmessage = null;
      onerror = null;
      terminate = vi.fn();
      postMessage = vi.fn();
      constructor() {
        workers.push(this);
      }
    },
  );
  return workers;
}

it('reuses the loaded worker for successive phrases and releases it on close', async () => {
  const workers = localEnvironment();
  for (const phrase of ['first phrase', 'second phrase']) {
    const cb = callbacks();
    const abort = new AbortController();
    const session = await startLocalRecognition(english, cb, abort.signal, ['Siobhan']);
    session.stop();
    await vi.waitFor(() => expect(workers[0]?.postMessage).toHaveBeenCalled());
    expect(workers[0].postMessage.mock.lastCall![0].names).toEqual(['Siobhan']);
    const worker = workers[0];
    const id = worker.postMessage.mock.lastCall![0].id;
    worker.onmessage!({ data: { id: 'stale', kind: 'result', text: 'wrong phrase' } });
    expect(cb.result).not.toHaveBeenCalled();
    worker.onmessage!({ data: { id, kind: 'result', text: phrase } });
    expect(cb.result).toHaveBeenCalledExactlyOnceWith(phrase);
    expect(cb.end).toHaveBeenCalledOnce();
    abort.abort();
    session.cancel();
    expect(worker.terminate).not.toHaveBeenCalled();
    worker.postMessage.mockClear();
  }
  expect(workers).toHaveLength(1);
  disposeLocalRecognition();
  expect(workers[0].terminate).toHaveBeenCalledOnce();
});

it('terminates cancelled inference and ignores the old worker result', async () => {
  const workers = localEnvironment();
  const cb = callbacks();
  const abort = new AbortController();
  const session = await startLocalRecognition(english, cb, abort.signal);
  session.stop();
  await vi.waitFor(() => expect(workers[0]?.postMessage).toHaveBeenCalled());
  const oldHandler = workers[0].onmessage!;
  const id = workers[0].postMessage.mock.lastCall![0].id;
  abort.abort();
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  oldHandler({ data: { id, kind: 'result', text: 'too late' } });
  expect(cb.result).not.toHaveBeenCalled();
});

it('explains a denied microphone before any recorder or worker is created', async () => {
  const recorder = vi.fn();
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: vi
        .fn()
        .mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError')),
    },
  });
  vi.stubGlobal('MediaRecorder', recorder);
  await expect(
    startLocalRecognition(english, callbacks(), new AbortController().signal),
  ).rejects.toThrow(/Allow microphone access.*browser settings/);
  expect(recorder).not.toHaveBeenCalled();
});

it('handles an AudioContext close rejection without losing the recognition failure', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  localEnvironment();
  const close = vi.fn().mockRejectedValue(new Error('close rejected'));
  vi.stubGlobal(
    'AudioContext',
    class {
      close = close;
      decodeAudioData = async () => {
        throw new Error('decode rejected');
      };
    },
  );
  try {
    const cb = callbacks();
    const session = await startLocalRecognition(english, cb, new AbortController().signal);
    session.stop();
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        '[dictation] could not close the audio context',
        expect.any(Error),
      ),
    );
    expect(cb.error).toHaveBeenCalledExactlyOnceWith('decode rejected');
    expect(cb.end).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});

it('starts another worker for another model, and tells it which one to load', () => {
  const workers = localEnvironment();
  const load = (model: 'tiny' | 'small') => transcribeClip(null, { language: 'en', model }, [], callbacks());
  load('tiny');
  const { id } = workers[0].postMessage.mock.lastCall![0];
  workers[0].onmessage!({ data: { id, kind: 'result', text: '' } });
  load('small');
  expect(workers).toHaveLength(2);
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  expect(workers[1].postMessage.mock.lastCall![0].model).toBe('small');
});

it('waits for a slow download, but not for one that stands still', () => {
  vi.useFakeTimers();
  const workers = localEnvironment();
  const cb = callbacks();
  transcribeClip(null, { language: 'en', model: 'small' }, [], cb);
  const { id } = workers[0].postMessage.mock.lastCall![0];
  for (const progress of [30, 60, 90]) {
    vi.advanceTimersByTime(170_000);
    workers[0].onmessage!({ data: { id, kind: 'progress', progress } });
  }
  expect(cb.error).not.toHaveBeenCalled();
  vi.advanceTimersByTime(180_000);
  expect(cb.error).toHaveBeenCalledOnce();
  expect(cb.end).toHaveBeenCalledOnce();
});
