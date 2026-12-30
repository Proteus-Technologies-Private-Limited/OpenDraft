import { afterEach, expect, it, vi } from 'vitest';
import { SPEECH_MODELS, availableModels, downloadProgress, modelMiB } from './models';
afterEach(() => vi.unstubAllGlobals());
it('shows one percentage for the whole download', () => {
  const percent = downloadProgress('tiny');
  const { bytes } = SPEECH_MODELS.tiny;
  expect(percent('tokenizer.json', 2_000_000)).toBe(0);
  expect(percent('onnx/encoder.onnx', bytes / 4)).toBeCloseTo(25);
  expect(percent('onnx/decoder.onnx', bytes / 2)).toBeCloseTo(75);
  expect(percent('onnx/decoder.onnx', bytes)).toBe(100);
});
it('leaves the largest model out on phones and tablets', () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
  expect(availableModels()).toEqual(['tiny', 'base', 'small']);
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
  expect(availableModels()).toEqual(['tiny', 'base']);
});
it('states the download sizes', () => expect((['tiny', 'base', 'small'] as const).map(modelMiB)).toEqual([39, 73, 238]));
