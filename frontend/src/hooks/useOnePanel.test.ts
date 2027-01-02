import { describe, expect, it } from 'vitest';
import { panelsToClose } from './useOnePanel';

describe('one panel at a time', () => {
  it('closes what was open when another opens', () => {
    expect(panelsToClose(['notes'], ['notes', 'tags'])).toEqual(['notes']);
    expect(panelsToClose(['tags'], ['notes', 'tags'])).toEqual(['tags']);
    expect(panelsToClose(['notes'], ['notes', 'plugin:acme'])).toEqual(['notes']);
  });

  it('leaves one of several when it is switched on', () => {
    expect(panelsToClose([], ['notes', 'tags', 'tuner'])).toEqual(['notes', 'tags']);
    expect(panelsToClose(['notes', 'tags'], ['notes', 'tags'])).toEqual(['tags']);
  });

  it('closes nothing when one or none is open', () => {
    expect(panelsToClose(['notes'], ['notes'])).toEqual([]);
    expect(panelsToClose(['notes'], [])).toEqual([]);
  });
});
