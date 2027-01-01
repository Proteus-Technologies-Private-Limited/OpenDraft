import { describe, it, expect } from 'vitest';
import { renameCharacterData, savedProfileFields, type CharacterProfile } from './editorStore';

describe('savedProfileFields', () => {
  it('keeps the Table Read voice when a saved script is opened (issue #131)', () => {
    const saved = JSON.parse(JSON.stringify({
      name: 'SARAH', description: 'A detective', color: '#8b5cf6', highlighted: true, gender: 'Female',
      age: '30s', role: 'Lead', backstory: '', arc: '', speechPattern: 'Clipped', vocabulary: '',
      verbalTics: '', sampleDialogue: '', images: ['a1'],
      voice: { system: 'com.apple.voice.compact.en-US.Samantha', ai: 'openai:nova' },
    }));
    const fields = savedProfileFields(saved);
    expect(fields.voice).toEqual({ system: 'com.apple.voice.compact.en-US.Samantha', ai: 'openai:nova' });
    expect(fields.highlighted).toBe(true);
    expect(fields.images).toEqual(['a1']);
    expect(fields.speechPattern).toBe('Clipped');
  });

  it('leaves the voice out of profiles written before Table Read, and of malformed ones', () => {
    expect(savedProfileFields({ name: 'A' }).voice).toBeUndefined();
    expect(savedProfileFields({ name: 'A', voice: 'Samantha' }).voice).toBeUndefined();
    expect(savedProfileFields({ name: 'A', voice: { system: 3, ai: '' } }).voice).toBeUndefined();
    expect(savedProfileFields({ name: 'A', voice: { ai: 'gemini:Kore' } }).voice).toEqual({ ai: 'gemini:Kore' });
  });

  it('remembers that a voice was kept rather than chosen, while it is still that voice', () => {
    const kept = { ai: 'gemini:Kore', keptAi: 'gemini:Kore' };
    expect(savedProfileFields({ name: 'A', voice: kept }).voice).toEqual(kept);
    expect(savedProfileFields({ name: 'A', voice: { ...kept, ai: 'gemini:Puck' } }).voice).toEqual({ ai: 'gemini:Puck' });
  });

  it('keeps the interview, and adds none to a profile without one', () => {
    const interview = '<div><b>What do you want?</b></div><div>To go home.</div>';
    expect(savedProfileFields({ name: 'A', interview }).interview).toBe(interview);
    expect('interview' in savedProfileFields({ name: 'A' })).toBe(false);
    expect('interview' in savedProfileFields({ name: 'A', interview: 5 })).toBe(false);
  });

  it('keeps the want, need and contradiction that are filled in', () => {
    const fields = savedProfileFields({ name: 'A', want: 'To win', need: ' ', contradiction: 5 });
    expect(fields.want).toBe('To win');
    expect('need' in fields || 'contradiction' in fields).toBe(false);
  });

  it('fills an empty need from a profile merged into this one, and keeps its own want', () => {
    const profile = (name: string, more: object) => ({ ...savedProfileFields({ name }), name, ...more }) as CharacterProfile;
    const { characterProfiles } = renameCharacterData({
      characterProfiles: [profile('SARA', { want: 'Revenge', need: 'Peace' }), profile('SARAH', { want: 'To win' })],
      characterRelationships: [], tags: [],
    }, 'SARA', 'SARAH');
    expect(characterProfiles).toHaveLength(1);
    expect(characterProfiles[0]).toMatchObject({ name: 'SARAH', want: 'To win', need: 'Peace' });
  });

  it('keeps the casting line, and adds none to a profile without one', () => {
    expect(savedProfileFields({ name: 'A', castingLine: ' Columbo with a law degree ' }).castingLine).toBe('Columbo with a law degree');
    expect('castingLine' in savedProfileFields({ name: 'A' })).toBe(false);
    expect('castingLine' in savedProfileFields({ name: 'A', castingLine: 5 })).toBe(false);
  });

  it('keeps the vocal range, and adds none to a profile without one', () => {
    expect(savedProfileFields({ name: 'A', vocalRange: ' Mezzo, G3 to E5 ' }).vocalRange).toBe('Mezzo, G3 to E5');
    expect('vocalRange' in savedProfileFields({ name: 'A', vocalRange: ' ' })).toBe(false);
  });

  it('defaults the text fields of an old profile to empty', () => {
    const f = savedProfileFields({ name: 'A', description: 5 });
    expect(f.description).toBe('');
    expect(f.highlighted).toBe(false);
    expect(f.images).toEqual([]);
  });
});
