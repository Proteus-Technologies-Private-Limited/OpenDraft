import { describe, it, expect } from 'vitest';
import { chaptersOf, encodeMp3, layOut, renderLines, type RenderedLine } from './readAudio';
import type { ReadLine } from './script';
import type { ReadVoicing } from './player';
import type { TtsEngine } from './types';

const line = (index: number, kind: ReadLine['kind'], sceneIndex: number, speaker: string | null = null): ReadLine => ({
  index, kind, speaker, cue: speaker, direction: null, text: `line ${index}`, spoken: `line ${index}`,
  map: [], positions: [], from: 0, to: 0, sceneIndex,
});
const rate = 10;
const rendered = (l: ReadLine, n: number): RenderedLine => ({ line: l, samples: new Float32Array(n).fill(0.5) });

describe('layOut', () => {
  it('lays lines end to end with a pause after each, longer after a heading', () => {
    const rec = layOut([rendered(line(0, 'sceneHeading', 0), 10), rendered(line(1, 'action', 0), 20)], rate);
    expect(rec.lines.map((l) => [l.begin, l.end])).toEqual([[0, 1], [1.9, 3.9]]);
    expect(rec.samples.length).toBe(10 + 9 + 20 + 4);
    expect(rec.samples[12]).toBe(0);
    expect(rec.samples[20]).toBe(0.5);
  });
});

describe('chaptersOf', () => {
  it('cuts a chapter per scene, timed from its own start, with an opening chapter before the first scene', () => {
    const rec = layOut([
      rendered(line(0, 'action', -1), 10),
      rendered(line(1, 'sceneHeading', 0), 10),
      rendered(line(2, 'dialogue', 0, 'ANNA'), 10),
      rendered(line(3, 'action', 1), 10),
    ], rate);
    const chapters = chaptersOf(rec, ['INT. KITCHEN - NIGHT', ''], 'Book', (n) => `Scene ${n}`);
    expect(chapters.map((c) => c.title)).toEqual(['Book', 'INT. KITCHEN - NIGHT', 'Scene 2']);
    expect(chapters[1].recording.lines.map((l) => [l.begin, l.end])).toEqual([[0, 1], [1.9, 2.9]]);
    expect(chapters[1].recording.samples.length).toBe(10 + 9 + 10 + 4);
  });
});

describe('renderLines', () => {
  it('asks the engine for each line in its cast voice and delivery, in order', async () => {
    const calls: unknown[] = [];
    const engine = {
      kind: 'ai', id: 'test', label: 'Test',
      listVoices: async () => [], speak: async () => undefined,
      render: async (text: string, o: { voiceId: string | null; style?: string }) => {
        calls.push([text, o.voiceId, o.style]);
        return new ArrayBuffer(4);
      },
    } satisfies TtsEngine;
    const lines = [line(0, 'action', 0), line(1, 'dialogue', 0, 'ANNA')];
    const voicing: ReadVoicing = {
      engine, lines,
      voiceFor: (l) => (l.speaker ? 'anna-voice' : 'narrator'),
      styleFor: (l) => (l.speaker ? 'quietly' : undefined),
    };
    const progress: number[] = [];
    const out = await renderLines(voicing, { signal: new AbortController().signal, onProgress: (d) => progress.push(d) },
      async () => new Float32Array(3));
    expect(calls).toEqual([['line 0', 'narrator', undefined], ['line 1', 'anna-voice', 'quietly']]);
    expect(out.map((r) => r.line.index)).toEqual([0, 1]);
    expect(progress).toEqual([0, 1, 2]);
  });

  it('refuses an engine that cannot record', async () => {
    const engine = { kind: 'system', id: 'web-speech', label: 'System', listVoices: async () => [], speak: async () => undefined } satisfies TtsEngine;
    await expect(renderLines({ engine, lines: [line(0, 'action', 0)], voiceFor: () => null, styleFor: () => undefined },
      { signal: new AbortController().signal })).rejects.toThrow('cannot be recorded');
  });
});

describe('encodeMp3', () => {
  it('writes MPEG audio frames for the samples', async () => {
    const samples = new Float32Array(24000).map((_, i) => Math.sin(i / 10) * 0.3);
    const bytes = await encodeMp3(samples, 24000);
    expect(bytes.length).toBeGreaterThan(1000);
    // Frame sync: eleven set bits at the start of the first frame.
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1] & 0xe0).toBe(0xe0);
  });
});
