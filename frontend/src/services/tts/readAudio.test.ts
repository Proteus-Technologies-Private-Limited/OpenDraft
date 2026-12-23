import { describe, it, expect } from 'vitest';
import { recordRead, RECORDING_RATE, type RecordOptions } from './readAudio';
import { createMp3Stream, type Mp3Stream } from './mp3Encoder';
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';
import type { TtsEngine } from './types';

const line = (index: number, kind: ReadLine['kind'], sceneIndex: number, speaker: string | null = null): ReadLine => ({
  index, kind, speaker, cue: speaker, direction: null, text: `line ${index}`, spoken: `line ${index}`,
  map: [], positions: [], from: 0, to: 0, sceneIndex,
});

/** An encoder that records how many samples it was fed, and how often, instead of encoding. */
function countingEncoder(log: number[][]) {
  return async (): Promise<Mp3Stream> => {
    const pushes: number[] = [];
    log.push(pushes);
    return {
      push: async (samples) => { pushes.push(samples.length); },
      finish: () => new Uint8Array([pushes.length]),
    };
  };
}

function voicing(lines: ReadLine[], calls: unknown[] = []): ReadVoicing {
  const engine = {
    kind: 'ai', id: 'test', label: 'Test',
    listVoices: async () => [], speak: async () => undefined,
    render: async (text: string, o: { voiceId: string | null; style?: string }) => {
      calls.push([text, o.voiceId, o.style]);
      return new ArrayBuffer(4);
    },
  } satisfies TtsEngine;
  return {
    engine, lines,
    voiceFor: (l) => (l.speaker ? 'anna-voice' : 'narrator'),
    styleFor: (l) => (l.speaker ? 'quietly' : undefined),
    pauseAfter: (l) => (l.kind === 'sceneHeading' ? 500 : 250),
  };
}

const second = RECORDING_RATE;
const opts = (log: number[][], extra: Partial<RecordOptions> = {}): RecordOptions => ({
  split: 'scenes',
  signal: new AbortController().signal,
  decode: async () => new Float32Array(second),
  encoder: countingEncoder(log),
  ...extra,
});

describe('recordRead', () => {
  it('asks the engine for each line in its cast voice and delivery, in order', async () => {
    const calls: unknown[] = [];
    const progress: number[] = [];
    await recordRead(voicing([line(0, 'action', 0), line(1, 'dialogue', 0, 'ANNA')], calls), opts([], { onProgress: (d) => progress.push(d) }));
    expect(calls).toEqual([['line 0', 'narrator', undefined], ['line 1', 'anna-voice', 'quietly']]);
    expect(progress).toEqual([0, 1, 2]);
  });

  it('feeds each line and Table Read\'s own pause after it straight into the encoder, timing every line', async () => {
    const log: number[][] = [];
    const parts = await recordRead(voicing([line(0, 'sceneHeading', 0), line(1, 'action', 0)]), opts(log));
    expect(log).toEqual([[second, second / 2, second, second / 4]]);
    expect(parts).toHaveLength(1);
    expect(parts[0].lines.map((l) => [l.begin, l.end])).toEqual([[0, 1], [1.5, 2.5]]);
    expect(parts[0].duration).toBe(2.75);
  });

  it('starts a new MP3 at each scene for a talking book, and keeps one for a single file', async () => {
    const lines = [line(0, 'action', -1), line(1, 'sceneHeading', 0), line(2, 'dialogue', 0, 'ANNA'), line(3, 'action', 1)];
    const byScene = await recordRead(voicing(lines), opts([]));
    expect(byScene.map((p) => [p.sceneIndex, p.lines.length, p.lines[0].begin])).toEqual([[-1, 1, 0], [0, 2, 0], [1, 1, 0]]);
    const whole = await recordRead(voicing(lines), opts([], { split: 'read' }));
    expect(whole.map((p) => p.lines.length)).toEqual([4]);
  });

  it('stops when cancelled', async () => {
    const controller = new AbortController();
    const v = voicing([line(0, 'action', 0), line(1, 'action', 0)]);
    const render = v.engine.render!;
    v.engine.render = async (text, o) => { controller.abort(); return render(text, o); };
    await expect(recordRead(v, opts([], { signal: controller.signal }))).rejects.toThrow();
  });

  it('refuses an engine that cannot record', async () => {
    const engine = { kind: 'system', id: 'web-speech', label: 'System', listVoices: async () => [], speak: async () => undefined } satisfies TtsEngine;
    await expect(recordRead({ ...voicing([line(0, 'action', 0)]), engine }, opts([]))).rejects.toThrow('cannot be recorded');
  });
});

describe('createMp3Stream', () => {
  it('writes MPEG audio frames, fed in pieces', async () => {
    const stream = await createMp3Stream(RECORDING_RATE);
    for (let k = 0; k < 3; k++) {
      await stream.push(new Float32Array(RECORDING_RATE).map((_, i) => Math.sin(i / 10) * 0.3));
    }
    const bytes = stream.finish();
    expect(bytes.length).toBeGreaterThan(3000);
    // Frame sync: eleven set bits at the start of the first frame.
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1] & 0xe0).toBe(0xe0);
  });

  it('yields to the page between blocks and stops when cancelled', async () => {
    const stream = await createMp3Stream(RECORDING_RATE);
    const controller = new AbortController();
    let ticks = 0;
    const timer = setInterval(() => { ticks++; if (ticks === 2) controller.abort(); }, 0);
    await expect(stream.push(new Float32Array(RECORDING_RATE * 60), controller.signal)).rejects.toThrow();
    clearInterval(timer);
    expect(ticks).toBeGreaterThanOrEqual(2);
  });
});
