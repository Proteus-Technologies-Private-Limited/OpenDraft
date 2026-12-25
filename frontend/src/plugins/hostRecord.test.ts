/**
 * `recordTableRead` in the plugin host: what a plugin is given about a
 * recording, independent of how Table Read voices and times the lines.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import type { ReadLine } from '../services/tts/script';

const line = (index: number, kind: ReadLine['kind'], sceneIndex: number, text: string, cue: string | null = null): ReadLine => ({
  index, kind, speaker: cue, cue, direction: null, text, spoken: text, map: [], positions: [], from: 0, to: 0, sceneIndex,
});

const fake = vi.hoisted(() => ({ lines: [] as unknown[] }));

vi.mock('../services/tts/player', () => ({
  readVoicing: async () => ({
    engine: { kind: 'ai', id: 't', label: 'T', listVoices: async () => [], speak: async () => undefined, render: async () => new ArrayBuffer(4) },
    lines: fake.lines,
    voiceFor: () => 'v',
    styleFor: () => undefined, directionFor: () => undefined,
    pauseAfter: () => 0,
  }),
}));
vi.mock('../services/tts/readAudio', async (orig) => {
  const real = await orig<typeof import('../services/tts/readAudio')>();
  return {
    ...real,
    recordRead: (v: Parameters<typeof real.recordRead>[0], o: Parameters<typeof real.recordRead>[1]) =>
      real.recordRead(v, { ...o, decode: async () => new Float32Array(real.RECORDING_RATE) }),
  };
});

import { NothingToRecordError, recordTableRead } from './host';

function editorWith(headings: string[]): Editor & { state: { doc: unknown } } {
  const docOf = (hs: string[]) => {
    const nodes = hs.map((h) => ({ type: { name: 'sceneHeading' }, textContent: h, isTextblock: true }));
    return { descendants: (fn: (n: unknown) => boolean) => nodes.forEach((n) => fn(n)) };
  };
  return { isDestroyed: false, state: { doc: docOf(headings) }, docOf } as unknown as Editor & { state: { doc: unknown } };
}

const sink = () => {
  const log: string[] = [];
  return { log, sink: { startPart: (i: number) => { log.push(`start ${i}`); }, samples: () => undefined, endPart: () => { log.push('end'); } } };
};

describe('recordTableRead', () => {
  it('streams each scene to the sink and names it, with plain timed lines, language and direction', async () => {
    fake.lines = [line(0, 'sceneHeading', 0, 'INT. KITCHEN - DAY'), line(1, 'dialogue', 0, 'Hello there.', 'ANNA'), line(2, 'sceneHeading', 1, 'EXT. GARDEN - NIGHT')];
    const { log, sink: s } = sink();
    const rec = await recordTableRead({ split: 'scenes', sink: s, signal: new AbortController().signal, editor: editorWith(['INT. KITCHEN - DAY', 'EXT. GARDEN - NIGHT']) });
    expect(log).toEqual(['start 0', 'end', 'start 1', 'end']);
    expect(rec.sampleRate).toBe(24000);
    expect(rec.parts.map((p) => [p.sceneIndex, p.title, p.duration])).toEqual([[0, 'INT. KITCHEN - DAY', 2], [1, 'EXT. GARDEN - NIGHT', 1]]);
    expect(rec.parts[0].lines[1]).toEqual({ kind: 'dialogue', text: 'Hello there.', cue: 'ANNA', begin: 1, end: 2 });
    expect(rec.direction).toBe('ltr');
  });

  it('takes the scene titles from the document as it was when recording started', async () => {
    fake.lines = [line(0, 'sceneHeading', 0, 'INT. KITCHEN - DAY')];
    const editor = editorWith(['INT. KITCHEN - DAY']);
    const s = sink();
    // A collaborator renames the scene while the line is being recorded.
    s.sink.samples = () => { (editor as unknown as { state: { doc: unknown } }).state = { doc: (editor as unknown as { docOf: (h: string[]) => unknown }).docOf(['EXT. GARDEN - NIGHT']) }; };
    const rec = await recordTableRead({ split: 'scenes', sink: s.sink, signal: new AbortController().signal, editor });
    expect(rec.parts[0].title).toBe('INT. KITCHEN - DAY');
  });

  it('reads right to left text as such', async () => {
    fake.lines = [line(0, 'action', -1, 'שלום עולם, זה טקסט בעברית')];
    const rec = await recordTableRead({ split: 'read', sink: sink().sink, signal: new AbortController().signal, editor: editorWith([]) });
    expect(rec.direction).toBe('rtl');
    expect(rec.parts[0].title).toBe('');
  });

  it('says so when there is nothing to read', async () => {
    fake.lines = [];
    await expect(recordTableRead({ split: 'read', sink: sink().sink, signal: new AbortController().signal, editor: editorWith([]) }))
      .rejects.toBeInstanceOf(NothingToRecordError);
  });
});
