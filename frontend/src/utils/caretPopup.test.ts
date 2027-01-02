import { describe, expect, it } from 'vitest';
import { placeAtCaret } from './caretPopup';

const list = { width: 180, height: 320 };
const phone = { width: 375, height: 667 };
const onScreen = (p: { top: number; maxHeight: number }, height: number, view: { height: number }) =>
  p.top >= 8 && p.top + Math.min(height, p.maxHeight) <= view.height - 8;

describe('a list that opens at the cursor', () => {
  it('goes under the line where there is room', () => {
    expect(placeAtCaret({ top: 100, left: 40 }, list, phone)).toMatchObject({ top: 100, left: 40 });
  });

  it('goes over the line near the bottom', () => {
    expect(placeAtCaret({ top: 600, left: 40 }, list, phone).top).toBe(600 - 20 - 320);
  });

  it('stays above the on-screen keyboard, shortened to what shows', () => {
    const view = { width: 375, height: 339 };
    for (const top of [60, 170, 300]) expect(onScreen(placeAtCaret({ top, left: 40 }, list, view), 320, view)).toBe(true);
  });

  it('stays on screen with the cursor scrolled out of view, or hardly any room', () => {
    for (const top of [-400, 980]) expect(onScreen(placeAtCaret({ top, left: 40 }, list, phone), 320, phone)).toBe(true);
    const tight = { width: 667, height: 105 };
    expect(onScreen(placeAtCaret({ top: 64, left: 40 }, list, tight), 320, tight)).toBe(true);
  });

  it('stays clear of the clock', () => {
    const view = { width: 375, height: 339, top: 20 };
    const p = placeAtCaret({ top: 260, left: 40 }, list, view);
    expect(p.top).toBeGreaterThanOrEqual(28);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(240);
  });

  it('keeps off the sides', () => {
    expect(placeAtCaret({ top: 100, left: 360 }, list, phone).left).toBe(375 - 8 - 180);
    expect(placeAtCaret({ top: 100, left: -30 }, list, phone).left).toBe(8);
  });
});
