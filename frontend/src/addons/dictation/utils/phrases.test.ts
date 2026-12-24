import { expect, it } from 'vitest';
import { FRAME, SAMPLE_RATE, createFramer, createPhraseCutter, type PhraseEvent } from './phrases';

const FRAME_MS = (FRAME / SAMPLE_RATE) * 1000;

/** Feeds [milliseconds, probability] stretches; each frame is filled with its own number, from 1. */
function run(pauseMs: number, stretches: Array<[number, number]>) {
  const cutter = createPhraseCutter(pauseMs);
  const events: Array<{ at: number; event: PhraseEvent }> = [];
  let n = 0;
  for (const [ms, probability] of stretches) {
    for (let i = 0; i < Math.round(ms / FRAME_MS); i++) {
      const event = cutter.push(new Float32Array(FRAME).fill(++n), probability);
      if (event) events.push({ at: n * FRAME_MS, event });
    }
  }
  return { events, cutter };
}
const kinds = (events: Array<{ event: PhraseEvent }>) => events.map(({ event }) => event.kind);
const clip = (event: PhraseEvent) => (event.kind === 'phrase' ? event.audio : new Float32Array());

it('ends a phrase at the chosen pause, keeping a little audio on both sides', () => {
  const { events } = run(1200, [[1000, 0], [1000, 0.9], [1500, 0.1]]);
  expect(kinds(events)).toEqual(['speech', 'phrase']);
  expect(events[1].at).toBeGreaterThan(3100);
  expect(events[1].at).toBeLessThan(3300);
  const audio = clip(events[1].event);
  expect((audio.length / SAMPLE_RATE) * 1000).toBeCloseTo(1640, -2);
  expect(audio[0] * FRAME_MS).toBeGreaterThan(650);
});

it('keeps a phrase whole through a shorter pause and quiet word endings', () => {
  const { events } = run(1200, [[500, 0.9], [900, 0.1], [400, 0.9], [1000, 0.4], [1300, 0]]);
  expect(kinds(events)).toEqual(['speech', 'phrase']);
  const { events: short } = run(600, [[500, 0.9], [900, 0.1], [400, 0.9], [1300, 0]]);
  expect(kinds(short)).toEqual(['speech', 'phrase', 'speech', 'phrase']);
});

it('drops a cough', () => {
  expect(kinds(run(600, [[500, 0], [160, 0.8], [800, 0]]).events)).toEqual(['speech', 'dropped']);
});

it('cuts a long phrase at a small gap, or at Whisper’s limit without losing audio', () => {
  const gap = run(2500, [[21_000, 0.9], [300, 0], [1000, 0.9]]);
  expect(kinds(gap.events)).toEqual(['speech', 'phrase', 'speech']);
  const { events } = run(2500, [[40_000, 0.9]]);
  expect(kinds(events)).toEqual(['speech', 'phrase', 'speech']);
  const audio = clip(events[1].event);
  expect(audio.length / SAMPLE_RATE).toBeLessThanOrEqual(28.1);
  expect(events[2].at / FRAME_MS).toBeCloseTo(audio[audio.length - 1] + 1);
});

it('finishes the phrase under way when the microphone goes off', () => {
  const { cutter } = run(1200, [[600, 0.9]]);
  expect(cutter.flush()?.kind).toBe('phrase');
  expect(cutter.flush()).toBeNull();
});

it.each([48_000, 44_100, 16_000])('brings %i Hz audio to 16 kHz in whole frames', (rate) => {
  const framer = createFramer(rate);
  const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate));
  const out: number[] = [];
  for (let i = 0; i < tone.length; i += 2048) for (const frame of framer(tone.subarray(i, i + 2048))) out.push(...frame);
  expect(out.length).toBe(Math.floor(SAMPLE_RATE / FRAME) * FRAME);
  // Averaging a window delays the tone by half of it at most.
  const worst = Math.max(...out.map((v, i) => Math.abs(v - Math.sin((2 * Math.PI * 440 * (i + 0.5)) / SAMPLE_RATE))));
  expect(worst).toBeLessThan(0.12);
});
