import { describe, expect, it } from 'vitest';
import { loadVoiceSettings, presetIdFor, usesVoicePreset } from './voiceSettingsStore';

const preset = {
  id: 'grandpa', name: 'Grandpa', baseUrl: 'http://localhost:8880/v1', key: '', model: 'kokoro', voice: 'bm_lewis', speed: 0.9, extra: { lang_code: 'b' },
};
const load = (voicePresets: unknown) => loadVoiceSettings(JSON.stringify({ voicePresets })).voicePresets;

describe('stored voice presets', () => {
  it('come back as they were saved', () => {
    expect(load([preset])).toEqual([preset]);
  });

  it('are none in settings from before there were any', () => {
    expect(loadVoiceSettings(JSON.stringify({ aiProvider: 'kokoro' })).voicePresets).toEqual([]);
    expect(load('nonsense')).toEqual([]);
  });

  it('drop one that cannot be used without losing the rest', () => {
    expect(load([null, { ...preset, voice: '' }, { ...preset, id: 'x', baseUrl: 7 }, preset, { ...preset, name: 'Twin' }])).toEqual([preset]);
  });

  it('mend a bad speed or extra settings', () => {
    expect(load([{ ...preset, speed: 90, extra: ['no'] }])[0]).toMatchObject({ speed: 4, extra: {} });
    expect(load([{ ...preset, speed: 'fast' }])[0].speed).toBe(1);
  });
});

describe('presetIdFor', () => {
  it('gives the same name the same id on every computer', () => {
    expect(presetIdFor(' Grandpa ', [])).toBe('grandpa');
    expect(presetIdFor('Dr. No: tired', [])).toBe('dr no tired');
    expect(presetIdFor('दादाजी', [])).toBe('दादाजी');
  });

  it('keeps ids apart', () => {
    expect(presetIdFor('Grandpa', ['grandpa', 'grandpa 2'])).toBe('grandpa 3');
    expect(presetIdFor('…', [])).toBe('…');
    expect(presetIdFor('.', [])).toBe('voice');
  });
});

it('usesVoicePreset looks only for presets set up here', () => {
  expect(usesVoicePreset([preset], [undefined, 'openai:ash', 'preset:grandpa'])).toBe(true);
  expect(usesVoicePreset([preset], ['preset:someone else'])).toBe(false);
});
