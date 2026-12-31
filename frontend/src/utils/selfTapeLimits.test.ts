import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { SELF_TAPE_LIMITS, overSelfTapeLimit, sidesEighths } from './selfTapeLimits';

const el = (type: string, text: string): JSONContent => ({ type, content: text ? [{ type: 'text', text }] : [] });
const timing = { ...DEFAULT_TIMING_OPTIONS, linesPerPage: 40, spaceBefore: {} };
/** A scene of exactly `lines` printed lines, its heading among them. */
const scene = (lines: number): JSONContent[] => [
  el('sceneHeading', 'INT. OFFICE - DAY'), ...Array.from({ length: lines - 1 }, () => el('action', 'She waits.')),
];
const doc = (...scenes: number[]): JSONContent => ({ type: 'doc', content: scenes.flatMap(scene) });

describe('sidesEighths', () => {
  it('adds up the chosen scenes and leaves out the others', () => {
    const script = doc(40, 60, 20);
    expect(sidesEighths(script, new Set([0, 2]), timing)).toBe(12);
    expect(sidesEighths(script, new Set([1]), timing)).toBe(12);
    expect(sidesEighths(script, new Set(), timing)).toBe(0);
  });

  it('never calls a chosen scene no length at all', () => {
    expect(sidesEighths(doc(1), new Set([0]), timing)).toBe(1);
  });

  it('measures pages, not minutes, whatever the format and pacing', () => {
    expect(sidesEighths(doc(40), new Set([0]), { ...timing, pageTimeSeconds: 30, pacingMultiplier: 1.3 })).toBe(8);
  });

  it('ignores a running time the writer gave the scene', () => {
    const script = doc(40);
    script.content![0].attrs = { timingOverride: 600 };
    expect(sidesEighths(script, new Set([0]), timing)).toBe(8);
  });

  it('numbers scenes as the dialog does, skipping a heading with no text', () => {
    const script: JSONContent = { type: 'doc', content: [el('sceneHeading', ''), ...scene(20), ...scene(40)] };
    expect(sidesEighths(script, new Set([1]), timing)).toBe(8);
  });
});

describe('overSelfTapeLimit', () => {
  it('uses the SAG-AFTRA limits', () => {
    expect(SELF_TAPE_LIMITS).toEqual({ first: 8, firstLowBudget: 5, later: 12 });
  });

  it('allows the limit itself and warns an eighth past it', () => {
    expect(overSelfTapeLimit(64, 'first')).toBe(false);
    expect(overSelfTapeLimit(65, 'first')).toBe(true);
    expect(overSelfTapeLimit(41, 'firstLowBudget')).toBe(true);
    expect(overSelfTapeLimit(65, 'later')).toBe(false);
    expect(overSelfTapeLimit(97, 'later')).toBe(true);
  });
});
