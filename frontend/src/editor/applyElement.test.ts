import { describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { applyElement } from './applyElement';
import { testSchema } from '../test/screenplaySchema';
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';

/** An editor that only notes the last thing it was asked to do. */
const asked = (type: string, rules = {}) => {
  const calls: unknown[][] = [];
  const chain = { focus: () => chain, run: () => true, setNode: (...a: unknown[]) => { calls.push(['setNode', ...a]); return chain; }, insertAvRow: (...a: unknown[]) => { calls.push(['insertAvRow', ...a]); return chain; } };
  const done = applyElement({ schema: testSchema, chain: () => chain } as unknown as Editor, type, rules);
  return { done, calls };
};

describe('applyElement', () => {
  it('sets an element of its own directly', () => {
    expect(asked('dialogue').calls).toEqual([['setNode', 'dialogue']]);
  });
  it('wraps an element only the template has, such as Text Message', () => {
    const rule = { label: 'Text Message' };
    expect(asked(TEXT_MESSAGE_ID, { [TEXT_MESSAGE_ID]: rule }).calls)
      .toEqual([['setNode', 'customElement', { customTypeId: TEXT_MESSAGE_ID, customLabel: 'Text Message' }]]);
  });
  it('inserts AV columns as a row, and does nothing for an element nobody has', () => {
    expect(asked('avBlock').calls).toEqual([['insertAvRow', 'below']]);
    expect(asked('noSuchElement')).toEqual({ done: false, calls: [] });
  });
});
