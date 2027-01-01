import { describe, expect, it } from 'vitest';
import { pitchedCharacters, pitchesAsSeries, readPitchChoices, withCharacter, withSeries } from './pitchChoices';

const cast = ['Ann', 'Bo', 'Cy', 'Di', 'Ed'].map((name) => ({ name }));
const names = (choices: Parameters<typeof pitchedCharacters>[0]) => pitchedCharacters(choices, cast).map((c) => c.name);
const written = { world: 'A drowned city.', tone: '', seasonOne: '', laterSeasons: '' };
const blank = { ...written, world: '' };

describe('what the Pitch Document prints', () => {
  it('starts with the first four characters and whatever makes it a series', () => {
    expect(names({})).toEqual(['Ann', 'Bo', 'Cy', 'Di']);
    expect(pitchesAsSeries({}, written, undefined, undefined)).toBe(true);
    expect(pitchesAsSeries({}, blank, undefined, undefined)).toBe(false);
  });

  it('is what the writer chose, in the order of the cast', () => {
    const choices = withCharacter(withCharacter({}, cast, 'Ed'), cast, 'Bo');
    expect(names(choices)).toEqual(['Ann', 'Cy', 'Di', 'Ed']);
    expect(pitchesAsSeries(withSeries(choices, false, true), written, true, undefined)).toBe(false);
    expect(pitchesAsSeries(withSeries({}, true, false), blank, undefined, undefined)).toBe(true);
    expect(names({ characters: [] })).toEqual([]);
  });

  it('keeps nothing once it is back to what it starts with', () => {
    expect(withCharacter(withCharacter({}, cast, 'Bo'), cast, 'Bo')).toEqual({});
    expect(withSeries({ series: false, characters: ['Bo'] }, true, true)).toEqual({ characters: ['Bo'] });
  });

  it('leaves out anything unreadable', () => {
    expect(readPitchChoices(undefined)).toEqual({});
    expect(readPitchChoices({ series: 'yes', characters: ['Bo', 4] })).toEqual({ characters: ['Bo'] });
  });
});
