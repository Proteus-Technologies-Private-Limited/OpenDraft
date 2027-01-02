import { describe, expect, it } from 'vitest';
import { placeClearOf } from './placeClearOf';

const view = { width: 1000, height: 600 };
const box = { left: 300, top: 60, width: 200, height: 110 };

describe('placeClearOf', () => {
  it('leaves a list that covers nothing where it is', () => {
    expect(placeClearOf({ left: 320, right: 400, top: 300, bottom: 316 }, box, view)).toEqual({ left: 300, top: 60 });
  });

  it('moves beside the words, or the other side of them by the edge', () => {
    expect(placeClearOf({ left: 320, right: 400, top: 100, bottom: 116 }, box, view)).toEqual({ left: 408, top: 60 });
    expect(placeClearOf({ left: 450, right: 900, top: 100, bottom: 116 }, box, view)).toEqual({ left: 242, top: 60 });
  });

  it('goes under words that run the width of the page', () => {
    expect(placeClearOf({ left: 100, right: 900, top: 100, bottom: 132 }, box, view)).toEqual({ left: 300, top: 140 });
    expect(placeClearOf({ left: 100, right: 900, top: 100, bottom: 560 }, box, view)).toEqual({ left: 300, top: 60 });
  });
});
