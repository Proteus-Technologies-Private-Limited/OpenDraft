import { describe, it, expect } from 'vitest';
import { revealInList } from './revealInList';

/** A 200px list at y=100, scrolled to 500, and a row at `top`..`top + height` on screen. */
function scrolledTo(top: number, height: number, header?: { bottom: number; height: number }): number {
  const at = (from: number, to: number) => ({ getBoundingClientRect: () => ({ top: from, bottom: to }) });
  const list = { ...at(100, 300), scrollTop: 500 } as unknown as HTMLElement;
  const bar = header && { ...at(header.bottom - header.height, header.bottom), offsetHeight: header.height };
  revealInList(list, at(top, top + height) as unknown as HTMLElement, bar as unknown as HTMLElement | undefined);
  return list.scrollTop;
}

describe('revealInList', () => {
  it('leaves a row that already shows where it is', () => {
    expect(scrolledTo(100, 40)).toBe(500);
    expect(scrolledTo(260, 40)).toBe(500);
  });

  it('scrolls only as far as the row needs', () => {
    expect(scrolledTo(290, 40)).toBe(530);
    expect(scrolledTo(60, 40)).toBe(460);
  });

  it('shows a row taller than the list from its top', () => {
    expect(scrolledTo(250, 400)).toBe(650);
  });

  it('keeps the row clear of a header stuck to the top', () => {
    expect(scrolledTo(120, 40, { bottom: 140, height: 40 })).toBe(480);
    expect(scrolledTo(140, 40, { bottom: 140, height: 40 })).toBe(500);
  });

  it('allows for a scrolled-away header that a scroll up brings back', () => {
    expect(scrolledTo(110, 40, { bottom: -300, height: 40 })).toBe(500);
    expect(scrolledTo(60, 40, { bottom: -300, height: 40 })).toBe(420);
  });
});
