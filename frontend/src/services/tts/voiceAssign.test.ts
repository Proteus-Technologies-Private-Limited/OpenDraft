import { describe, it, expect } from 'vitest';
import { castVoices, genderOf, inferGenders, voicesToKeep, withChosenVoice, withKeptVoice, type Casting } from './voiceAssign';
import type { CharacterProfile } from '../../stores/editorStore';
import type { VoiceInfo } from './types';

const profile = (name: string, extra: Partial<CharacterProfile> = {}): CharacterProfile => ({
  name, description: '', color: '', highlighted: false, gender: '', age: '', role: '',
  backstory: '', arc: '', speechPattern: '', vocabulary: '', verbalTics: '', sampleDialogue: '',
  images: [], ...extra,
});

const v = (id: string, lang = 'en-US', gender?: 'female' | 'male'): VoiceInfo => ({ id, name: id, lang, gender });

describe('genderOf', () => {
  it('reads the usual ways a writer fills in Gender', () => {
    expect(genderOf('Female')).toBe('female');
    expect(genderOf('f')).toBe('female');
    expect(genderOf('Male')).toBe('male');
    expect(genderOf('man, 40s')).toBe('male');
    expect(genderOf('non-binary')).toBeUndefined();
    expect(genderOf('')).toBeUndefined();
  });
});

describe('castVoices', () => {
  const voices = [v('a'), v('b'), v('c'), v('d'), v('fr', 'fr-FR')];

  it('gives the narrator the first voice and each character a different one', () => {
    const c = castVoices({
      kind: 'system', voices, speakers: ['ANNA', 'BEN', 'CAL'], profiles: [], narrator: {}, preferredLang: 'en-GB',
    });
    expect(c.narrator).toBe('a');
    expect([...c.bySpeaker.values()]).toEqual(['b', 'c', 'd']);
  });

  it('gives a preset only to the character it was chosen for', () => {
    const mine = { ...v('preset:grandpa', ''), preset: true };
    const c = castVoices({
      kind: 'ai', voices: [mine, v('openai:ash', '')], speakers: ['ANNA', 'BEN', 'CAL'],
      profiles: [profile('BEN', { voice: { ai: 'preset:grandpa' } })], narrator: {}, preferredLang: 'en',
    });
    expect(c.narrator).toBe('openai:ash');
    expect([...c.bySpeaker]).toEqual([['BEN', 'preset:grandpa'], ['ANNA', 'openai:ash'], ['CAL', 'openai:ash']]);
  });

  it('keeps a voice the writer chose, and casts around it', () => {
    const c = castVoices({
      kind: 'system', voices, speakers: ['ANNA', 'BEN'],
      profiles: [profile('BEN', { voice: { system: 'b' } })], narrator: {}, preferredLang: 'en',
    });
    expect(c.bySpeaker.get('BEN')).toBe('b');
    expect(c.bySpeaker.get('ANNA')).toBe('c');
  });

  it('reads the slot for the engine in use', () => {
    const ai = [v('openai:nova', ''), v('openai:onyx', '')];
    const c = castVoices({
      kind: 'ai', voices: ai, speakers: ['ANNA'],
      profiles: [profile('ANNA', { voice: { system: 'a', ai: 'openai:onyx' } })], narrator: {}, preferredLang: 'en',
    });
    expect(c.bySpeaker.get('ANNA')).toBe('openai:onyx');
  });

  it('ignores a chosen voice that is not installed here', () => {
    const c = castVoices({
      kind: 'system', voices, speakers: ['ANNA'],
      profiles: [profile('ANNA', { voice: { system: 'missing' } })], narrator: {}, preferredLang: 'en',
    });
    expect(c.bySpeaker.get('ANNA')).toBe('b');
  });

  it('prefers the writer\'s language and honours a chosen narrator', () => {
    const c = castVoices({
      kind: 'system', voices, speakers: ['ANNA'], profiles: [], narrator: { system: 'c' }, preferredLang: 'fr-CA',
    });
    expect(c.narrator).toBe('c');
    expect(c.bySpeaker.get('ANNA')).toBe('fr');
  });

  it('matches gender where both sides say', () => {
    const g = [v('n'), v('m1', 'en', 'male'), v('f1', 'en', 'female')];
    const c = castVoices({
      kind: 'ai', voices: g, speakers: ['ANNA', 'BEN'],
      profiles: [profile('ANNA', { gender: 'Female' }), profile('BEN', { gender: 'Male' })],
      narrator: {}, preferredLang: 'en',
    });
    expect(c.bySpeaker.get('ANNA')).toBe('f1');
    expect(c.bySpeaker.get('BEN')).toBe('m1');
  });

  it('reuses voices, not the narrator, once they run out', () => {
    const c = castVoices({
      kind: 'system', voices: [v('a'), v('b')], speakers: ['X', 'Y', 'Z'], profiles: [], narrator: {}, preferredLang: 'en',
    });
    expect([...c.bySpeaker.values()]).toEqual(['b', 'b', 'b']);
  });

  it('copes with no voices at all', () => {
    const c = castVoices({ kind: 'system', voices: [], speakers: ['X'], profiles: [], narrator: {}, preferredLang: 'en' });
    expect(c.narrator).toBeNull();
    expect(c.bySpeaker.get('X')).toBeNull();
  });
});

describe('novelty voices', () => {
  it('are never cast automatically while a reading voice exists', () => {
    const c = castVoices({
      kind: 'system',
      voices: [{ ...v('bubbles'), novelty: true }, v('a'), { ...v('zarvox'), novelty: true }, v('b')],
      speakers: ['X', 'Y'], profiles: [], narrator: {}, preferredLang: 'en',
    });
    expect(c.narrator).toBe('a');
    expect([...c.bySpeaker.values()]).toEqual(['b', 'b']);
  });
});

describe('inferGenders', () => {
  const action = (text: string) => ({ kind: 'action', text }) as never;

  it('reads the pronouns in the action line that introduces a character', () => {
    const lines = [
      action('SARAH CHEN (30s, sharp eyes) sits alone. She stares at her phone. Her leg bounces.'),
      action('The door SWINGS open. MARCUS WEBB (40s) enters, shaking rain off his umbrella. He spots Sarah and heads her way.'),
      action('A HOODED FIGURE watches from across the street.'),
    ];
    const g = inferGenders(lines, ['SARAH', 'MARCUS', 'HOODED FIGURE', 'NOBODY']);
    expect(g.get('SARAH')).toBe('female');
    expect(g.get('MARCUS')).toBe('male');
    expect(g.has('HOODED FIGURE')).toBe(false);
    expect(g.has('NOBODY')).toBe(false);
  });
});

describe('casting without any gender information', () => {
  it('alternates female and male voices rather than taking the first few listed', () => {
    const voices = [v('n', 'en', 'female'), v('f1', 'en', 'female'), v('f2', 'en', 'female'), v('m1', 'en', 'male'), v('m2', 'en', 'male')];
    const c = castVoices({ kind: 'ai', voices, speakers: ['A', 'B', 'C', 'D'], profiles: [], narrator: {}, preferredLang: 'en' });
    expect([...c.bySpeaker.values()]).toEqual(['f1', 'm1', 'f2', 'm2']);
  });

  it('uses genders inferred from the script when the profile has none', () => {
    const voices = [v('n', 'en', 'female'), v('f1', 'en', 'female'), v('m1', 'en', 'male')];
    const c = castVoices({
      kind: 'ai', voices, speakers: ['MARCUS'], profiles: [], narrator: {}, preferredLang: 'en',
      inferred: new Map([['MARCUS', 'male']]),
    });
    expect(c.bySpeaker.get('MARCUS')).toBe('m1');
  });
});

describe('casting from the character profile', () => {
  const labelled = (id: string, gender: 'female' | 'male', detail: string, lang = ''): VoiceInfo => ({ id, name: id, lang, gender, detail });
  const cast = (voices: VoiceInfo[], speakers: string[], profiles: CharacterProfile[], previous?: Casting['automatic']) =>
    castVoices({ kind: 'ai', voices, speakers, profiles, narrator: {}, preferredLang: 'en-US', previous });

  it('matches age, accent and tone to what the voices say about themselves', () => {
    const voices = [
      labelled('narrator', 'male', 'american, middle_aged'),
      labelled('f-us-young', 'female', 'american, young'),
      labelled('f-ie-old', 'female', 'irish, old, warm'),
      labelled('m-us-young', 'male', 'american, young, confident'),
      labelled('m-gravel', 'male', 'american, middle-aged, raspy'),
    ];
    const c = cast(voices, ['NORA', 'KID', 'SAL'], [
      profile('NORA', { gender: 'Female', age: 'late 60s', speechPattern: '<p>Irish, warm and slow</p>' }),
      profile('KID', { gender: 'Female', age: '19' }),
      profile('SAL', { gender: 'Male', speechPattern: 'Gravelly, clipped' }),
    ]);
    expect(Object.fromEntries(c.bySpeaker)).toEqual({ NORA: 'f-ie-old', KID: 'f-us-young', SAL: 'm-gravel' });
  });

  it('reads an accent from the language tag, and from a field of the writer\'s own', () => {
    const voices = [v('n', 'en-US', 'male'), v('us', 'en-US', 'female'), v('gb', 'en-GB', 'female')];
    const c = cast(voices, ['ANNA'], [profile('ANNA', { gender: 'Female', traits: { Accent: 'British' } })]);
    expect(c.bySpeaker.get('ANNA')).toBe('gb');
  });

  it('gives the one fitting voice to the character who needs it, not the first to speak', () => {
    const voices = [v('n', 'en-US', 'male'), v('gb', 'en-GB', 'male'), v('us', 'en-US', 'male')];
    const c = cast(voices, ['ANYONE', 'BEN'], [
      profile('ANYONE', { gender: 'Male' }), profile('BEN', { gender: 'Male', speechPattern: 'Cockney' }),
    ]);
    expect(Object.fromEntries(c.bySpeaker)).toEqual({ ANYONE: 'us', BEN: 'gb' });
  });

  it('leaves the order of speaking alone when no free voice matches the profile', () => {
    const voices = [v('a'), v('b'), v('c')];
    const ben = profile('BEN', { age: '40', speechPattern: 'Irish' });
    expect(Object.fromEntries(cast(voices, ['ANNA', 'BEN'], [ben]).bySpeaker)).toEqual({ ANNA: 'b', BEN: 'c' });
    // Nor for a match nobody can be given: the narrator's voice, or one of another gender.
    const taken = [labelled('n', 'male', 'irish'), labelled('m1', 'male', ''), labelled('m2', 'male', ''), labelled('f', 'female', 'irish')];
    const men = [profile('ANNA', { gender: 'Male' }), { ...ben, gender: 'Male' }];
    expect(Object.fromEntries(cast(taken, ['ANNA', 'BEN'], men).bySpeaker)).toEqual({ ANNA: 'm1', BEN: 'm2' });
  });

  it('puts gender before accent', () => {
    const voices = [v('n', 'en-US', 'male'), v('gb', 'en-GB', 'male'), v('us', 'en-US', 'female')];
    const c = cast(voices, ['ANNA'], [profile('ANNA', { gender: 'Female', speechPattern: 'British' })]);
    expect(c.bySpeaker.get('ANNA')).toBe('us');
  });

  describe('when the script changes', () => {
    const voices = [v('n'), v('b'), v('c'), v('d')];

    it('keeps the voices already given when a new character speaks first', () => {
      const first = cast(voices, ['ANNA', 'BEN'], []);
      const next = cast(voices, ['NEW', 'ANNA', 'BEN'], [], first.automatic);
      expect(Object.fromEntries(next.bySpeaker)).toEqual({ ANNA: 'b', BEN: 'c', NEW: 'd' });
    });

    it('keeps shared voices shared the same way', () => {
      const few = [v('n'), v('b'), v('c')];
      const first = cast(few, ['W', 'X', 'Y', 'Z'], []);
      const next = cast(few, ['Z', 'Y', 'X', 'W'], [], first.automatic);
      for (const [name, id] of first.bySpeaker) expect(next.bySpeaker.get(name)).toBe(id);
    });

    it('casts again when the profile changes or the voice is taken', () => {
      const mixed = [v('n'), v('f', 'en', 'female'), v('m', 'en', 'male'), v('m2', 'en', 'male')];
      const first = cast(mixed, ['ANNA'], []);
      expect(first.bySpeaker.get('ANNA')).toBe('f');
      expect(cast(mixed, ['ANNA'], [profile('ANNA', { gender: 'Male' })], first.automatic).bySpeaker.get('ANNA')).toBe('m');
      expect(cast(mixed, ['ANNA', 'BEN'], [profile('BEN', { voice: { ai: 'f' } })], first.automatic).bySpeaker.get('ANNA')).toBe('m');
    });
  });
});

describe('voicesToKeep', () => {
  it('offers automatic voices only, and only from the voice source in use', () => {
    const profiles = [profile('ANNA', { voice: { system: 'not-here' } }), profile('BEN', { voice: { ai: 'x' } })];
    const casting = { '': 'a', ANNA: 'b', BEN: 'c', CAL: 'd', DEE: null, EVE: 'other-source' };
    expect(voicesToKeep(casting, [v('a'), v('b'), v('c'), v('d')], ['ANNA', 'BEN', 'CAL', 'DEE', 'EVE'], profiles, 'system'))
      .toEqual([['BEN', 'c'], ['CAL', 'd']]);
  });

  it('offers a kept AI voice again after a change of provider, but not a chosen one', () => {
    const profiles = [
      profile('ANNA', { voice: withKeptVoice({ system: 's' }, 'ai', 'gemini:Kore') }),
      profile('BEN', { voice: { ai: 'gemini:Puck' } }),
      profile('CAL', { voice: withChosenVoice(withKeptVoice(undefined, 'ai', 'gemini:Orus'), 'ai', 'gemini:Fenrir') }),
    ];
    const speakers = ['ANNA', 'BEN', 'CAL'];
    const offered = (provider: string) => {
      const casting = Object.fromEntries(speakers.map((n) => [n, `${provider}:x`]));
      return voicesToKeep(casting, [v(`${provider}:x`)], speakers, profiles, 'ai').map(([n]) => n);
    };
    expect(offered('kokoro')).toEqual(['ANNA']);
    expect(offered('gemini')).toEqual([]);
    expect(profiles[0].voice).toEqual({ system: 's', ai: 'gemini:Kore', keptAi: 'gemini:Kore' });
  });

  it('counts a voice as chosen once the writer picks it, and goes back to Automatic', () => {
    const kept = withKeptVoice({ system: 's' }, 'ai', 'gemini:Kore');
    expect(withChosenVoice(kept, 'ai', 'gemini:Kore')).toEqual({ system: 's', ai: 'gemini:Kore' });
    expect(withChosenVoice(kept, 'ai', undefined)).toEqual({ system: 's' });
    expect(withChosenVoice(kept, 'system', 't')).toEqual({ ...kept, system: 't' });
  });
});
