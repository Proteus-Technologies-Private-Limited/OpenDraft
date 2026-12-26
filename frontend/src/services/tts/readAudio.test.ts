import { describe, it, expect } from 'vitest';
import { recordRead, RECORDING_RATE, type RecordOptions, type RecordingSink } from './readAudio';
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';
import { LineNotReadError, type TtsEngine } from './types';

const line = (index: number, kind: ReadLine['kind'], sceneIndex: number, speaker: string | null = null): ReadLine => ({
  index, kind, speaker, cue: speaker, direction: null, text: `line ${index}`, spoken: `line ${index}`,
  map: [], positions: [], from: 0, to: 0, sceneIndex,
});

/** A sink that logs each part's sample counts instead of encoding them. */
function countingSink(log: number[][]): RecordingSink {
  return {
    startPart: () => { log.push([]); },
    samples: (chunk) => { log[log.length - 1].push(chunk.length); },
    endPart: () => { log[log.length - 1].push(-1); },
  };
}

function voicing(lines: ReadLine[], calls: unknown[] = []): ReadVoicing {
  const engine = {
    kind: 'ai', id: 'test', label: 'Test',
    listVoices: async () => [], speak: async () => undefined,
    render: async (text: string, o: { voiceId: string | null; style?: string; direction?: string }) => {
      calls.push([text, o.voiceId, o.style, o.direction]);
      return new ArrayBuffer(4);
    },
  } satisfies TtsEngine;
  return {
    engine, lines,
    voiceFor: (l) => (l.speaker ? 'anna-voice' : 'narrator'),
    styleFor: (l) => (l.speaker ? 'quietly' : undefined),
    directionFor: (l) => (l.speaker ? 'whispering' : undefined),
    pauseAfter: (l) => (l.kind === 'sceneHeading' ? 500 : 250),
  };
}

const second = RECORDING_RATE;
const opts = (log: number[][], extra: Partial<RecordOptions> = {}): RecordOptions => ({
  split: 'scenes',
  signal: new AbortController().signal,
  decode: async () => new Float32Array(second),
  sink: countingSink(log),
  ...extra,
});

describe('recordRead', () => {
  it('asks the engine for each line in its cast voice and delivery, in order', async () => {
    const calls: unknown[] = [];
    const progress: number[] = [];
    await recordRead(voicing([line(0, 'action', 0), line(1, 'dialogue', 0, 'ANNA')], calls), opts([], { onProgress: (d) => progress.push(d) }));
    expect(calls).toEqual([['line 0', 'narrator', undefined, undefined], ['line 1', 'anna-voice', 'quietly', 'whispering']]);
    expect(progress).toEqual([0, 1, 2]);
  });

  it('feeds each line and Table Read\'s own pause after it straight to the sink, timing every line', async () => {
    const log: number[][] = [];
    const parts = await recordRead(voicing([line(0, 'sceneHeading', 0), line(1, 'action', 0)]), opts(log));
    expect(log).toEqual([[second, second / 2, second, second / 4, -1]]);
    expect(parts).toHaveLength(1);
    expect(parts[0].lines.map((l) => [l.begin, l.end])).toEqual([[0, 1], [1.5, 2.5]]);
    expect(parts[0].duration).toBe(2.75);
  });

  it('starts a new part at each scene for a talking book, and keeps one for a single file', async () => {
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

  it('leaves out a line the voice will not read as written, says so, and goes on', async () => {
    const v = voicing([line(0, 'action', 0), line(1, 'dialogue', 0, 'ANNA'), line(2, 'action', 0)]);
    const render = v.engine.render!;
    v.engine.render = async (text, o) => {
      if (text === 'line 1') throw new LineNotReadError('OpenAI', 'not read');
      return render(text, o);
    };
    const skipped: string[] = [];
    const parts = await recordRead(v, opts([], { onSkip: (l) => skipped.push(l.text) }));
    expect(skipped).toEqual(['line 1']);
    expect(parts[0].lines.map((l) => l.line.text)).toEqual(['line 0', 'line 2']);
  });

  it('stops at the third line in a row the voice will not read, as playback does', async () => {
    const v = voicing([line(0, 'action', 0), line(1, 'action', 0), line(2, 'action', 0), line(3, 'action', 0), line(4, 'action', 0), line(5, 'action', 0)]);
    const render = v.engine.render!;
    const refused = new Set(['line 0', 'line 1', 'line 3', 'line 4', 'line 5']);
    const asked: string[] = [];
    v.engine.render = async (text, o) => {
      asked.push(text);
      if (refused.has(text)) throw new LineNotReadError('OpenAI', 'not read');
      return render(text, o);
    };
    await expect(recordRead(v, opts([]))).rejects.toThrow('not read');
    expect(asked).toEqual(['line 0', 'line 1', 'line 2', 'line 3', 'line 4', 'line 5']);
  });

  it('still stops on any other failure', async () => {
    const v = voicing([line(0, 'action', 0)]);
    v.engine.render = async () => { throw new Error('Network down'); };
    await expect(recordRead(v, opts([]))).rejects.toThrow('Network down');
  });

  it('refuses an engine that cannot record', async () => {
    const engine = { kind: 'system', id: 'web-speech', label: 'System', listVoices: async () => [], speak: async () => undefined } satisfies TtsEngine;
    await expect(recordRead({ ...voicing([line(0, 'action', 0)]), engine }, opts([]))).rejects.toThrow('cannot be recorded');
  });
});

describe('the apps', () => {
  it('may read back the blob: address a line is kept behind', async () => {
    const { readFileSync } = await import('node:fs');
    const conf = JSON.parse(readFileSync(new URL('../../../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
    const connectSrc = (conf.app.security.csp as string).split(';').find((d) => d.trim().startsWith('connect-src'))!.trim().split(/\s+/);
    expect(connectSrc).toContain('blob:');
  });
});
