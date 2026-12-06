import { describe, expect, it } from 'vitest';
import { menuPlacement } from './useMenuInView';

describe('menuPlacement', () => {
  it('opens down when the menu fits below', () => {
    expect(menuPlacement(300, 200, 250, 800)).toBe('down');
  });

  it('opens up when the menu would run past the bottom and fits above', () => {
    // The last script on a phone: its menu would end at 1050 on an 800px screen.
    expect(menuPlacement(750, 300, 700, 800)).toBe('up');
  });

  it('stays down when it fits neither way, to be scrolled into view', () => {
    expect(menuPlacement(400, 500, 350, 600)).toBe('down');
  });

  it('keeps clear of a top safe area', () => {
    expect(menuPlacement(500, 300, 320, 700, 0)).toBe('up');
    expect(menuPlacement(500, 300, 320, 700, 40)).toBe('down');
  });
});
