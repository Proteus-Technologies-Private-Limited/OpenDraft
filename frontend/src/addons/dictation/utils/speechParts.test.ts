import { expect, it } from 'vitest';
import { speechParts } from './speechParts';

const RATE = 16_000;
const speech = (seconds: number) => new Float32Array(seconds * RATE).fill(0.2);

it('leaves a short recording whole', () => {
  expect(speechParts(speech(20)).map((p) => p.length)).toEqual([20 * RATE]);
});

it('cuts a long one at a pause, and loses nothing', () => {
  const audio = speech(65).fill(0, 24 * RATE, 25 * RATE);
  const parts = speechParts(audio);
  expect(parts[0].length / RATE).toBeGreaterThanOrEqual(24);
  expect(parts[0].length / RATE).toBeLessThanOrEqual(25);
  for (const part of parts) expect(part.length).toBeLessThanOrEqual(29 * RATE);
  expect(parts.reduce((sum, p) => sum + p.length, 0)).toBe(audio.length);
});
