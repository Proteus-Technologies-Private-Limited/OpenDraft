import { describe, expect, it } from 'vitest';
import { moveItem, moveStepForKey, targetIndex } from './listMoves';

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({ key: k, altKey: true, ctrlKey: false, metaKey: false, ...mods }) as KeyboardEvent;

describe('moveStepForKey', () => {
  it('reads Alt with arrows, Home and End', () => {
    expect(moveStepForKey(key('ArrowUp'))).toBe('earlier');
    expect(moveStepForKey(key('ArrowDown'))).toBe('later');
    expect(moveStepForKey(key('ArrowLeft'))).toBe('earlier');
    expect(moveStepForKey(key('ArrowRight'))).toBe('later');
    expect(moveStepForKey(key('Home'))).toBe('first');
    expect(moveStepForKey(key('End'))).toBe('last');
  });

  it('mirrors Left and Right in a right-to-left interface', () => {
    expect(moveStepForKey(key('ArrowLeft'), true)).toBe('later');
    expect(moveStepForKey(key('ArrowRight'), true)).toBe('earlier');
  });

  it('ignores keys without Alt, or with Ctrl or Command', () => {
    expect(moveStepForKey(key('ArrowUp', { altKey: false }))).toBeNull();
    expect(moveStepForKey(key('ArrowUp', { ctrlKey: true }))).toBeNull();
    expect(moveStepForKey(key('ArrowUp', { metaKey: true }))).toBeNull();
    expect(moveStepForKey(key('a'))).toBeNull();
  });
});

describe('targetIndex and moveItem', () => {
  it('stays inside the list', () => {
    expect(targetIndex('earlier', 0, 3)).toBe(0);
    expect(targetIndex('later', 2, 3)).toBe(2);
    expect(targetIndex('first', 2, 3)).toBe(0);
    expect(targetIndex('last', 0, 3)).toBe(2);
  });

  it('moves one item and leaves the rest in order', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});
