import { describe, it, expect } from 'vitest';
import { profileSound, voiceFit } from './profileVoice';
import type { CharacterProfile } from '../../stores/editorStore';

const sound = (p: Partial<CharacterProfile>) => profileSound({ age: '', speechPattern: '', ...p } as CharacterProfile);

describe('profileSound', () => {
  it('reads the ways a writer gives an age', () => {
    const band = (age: string) => sound({ age }).age;
    expect(['8', 'late 20s', 'teenager', '40s', 'middle-aged', '72', 'elderly', 'ageless', ''].map(band))
      .toEqual(['child', 'young', 'young', 'middle', 'middle', 'old', 'old', undefined, undefined]);
  });

  it('finds accents and tones in the speech pattern', () => {
    expect(sound({ speechPattern: '<b>South African</b>, soft-spoken' })).toMatchObject({ accents: ['southafrican'], tones: ['soft'] });
    expect(sound({ speechPattern: 'Southern drawl' }).accents).toEqual(['southern', 'american']);
  });

  it('takes only voice fields from the writer\'s own', () => {
    expect(sound({ traits: { Dialect: 'Scottish', Enemy: 'Irish mob' } }).accents).toEqual(['scottish']);
  });
});

describe('voiceFit', () => {
  it('ranks nothing when the profile says nothing', () => {
    expect(voiceFit(sound({}), { id: 'a', name: 'A', lang: 'en-GB', detail: 'old, warm' })).toBe(0);
  });

  it('does not rule out a voice that says nothing, but marks down the wrong age', () => {
    const old = sound({ age: '80' });
    expect(voiceFit(old, { id: 'a', name: 'A', lang: 'en-US' })).toBe(0);
    expect(voiceFit(old, { id: 'b', name: 'B', lang: 'en-US', detail: 'Youthful' })).toBeLessThan(0);
    expect(voiceFit(old, { id: 'c', name: 'Grandma', lang: 'en-US' })).toBeGreaterThan(0);
  });
});
