/**
 * ALL CAPS across several selected lines used to replace the whole range with
 * one flat string, collapsing the lines into one and dropping their marks.
 */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { testSchema, pmDoc, doc, block, marked, BR } from '../test/screenplaySchema';
import {
  applyCaseToRange,
  applyCaseToSelection,
  shouldUpperCase,
  type CaseTransform,
} from './caseTransform';
import type { JSONContent } from '@tiptap/react';

/** Apply the transform across the whole document and hand back the result. */
function transform(json: JSONContent, mode: CaseTransform | boolean) {
  const state = EditorState.create({ schema: testSchema, doc: pmDoc(json) });
  const tr = state.tr;
  const changed = applyCaseToRange(tr, state.doc, 0, state.doc.content.size, mode);
  return { doc: state.apply(tr).doc, changed };
}

describe('shouldUpperCase', () => {
  it('raises mixed text and lowers text that is already capitals', () => {
    expect(shouldUpperCase('Fade in')).toBe(true);
    expect(shouldUpperCase('FADE IN')).toBe(false);
  });
});

describe('applyCaseToRange', () => {
  const threeLines = doc(
    block('action', 'first line'),
    block('action', 'second line'),
    block('action', 'third line'),
  );

  it('keeps every selected line a line of its own', () => {
    const { doc: out } = transform(threeLines, true);
    expect(out.childCount).toBe(3);
    expect(out.child(0).textContent).toBe('FIRST LINE');
    expect(out.child(1).textContent).toBe('SECOND LINE');
    expect(out.child(2).textContent).toBe('THIRD LINE');
  });

  it('keeps each line its own element type', () => {
    const { doc: out } = transform(doc(
      block('sceneHeading', 'int. kitchen - day'),
      block('action', 'she waits.'),
      block('character', 'anna'),
    ), true);
    expect([...Array(out.childCount)].map((_, i) => out.child(i).type.name))
      .toEqual(['sceneHeading', 'action', 'character']);
  });

  it('keeps the marks on the text it rewrites', () => {
    const { doc: out } = transform(doc(marked('action', 'shouting', 'bold')), true);
    expect(out.firstChild!.textContent).toBe('SHOUTING');
    expect(out.firstChild!.firstChild!.marks.map((m) => m.type.name)).toEqual(['bold']);
  });

  it('keeps a hard break inside a line', () => {
    const { doc: out } = transform(doc(block('action', 'one', BR, 'two')), true);
    expect(out.childCount).toBe(1);
    expect(out.firstChild!.textContent).toBe('ONE\nTWO');
  });

  it('lowers as well as raises', () => {
    const { doc: out } = transform(doc(block('action', 'FIRST'), block('action', 'SECOND')), 'lower');
    expect(out.childCount).toBe(2);
    expect(out.child(0).textContent).toBe('first');
    expect(out.child(1).textContent).toBe('second');
  });

  it('lowers mixed case directly in one step', () => {
    const { doc: out } = transform(doc(block('action', 'Mixed Case LINE')), 'lower');
    expect(out.firstChild!.textContent).toBe('mixed case line');
  });

  it('reports no change when there is no case to change', () => {
    expect(transform(doc(block('action', '12345')), true).changed).toBe(false);
    expect(transform(doc(block('action', '12345')), 'capitalize').changed).toBe(false);
  });

  it('rewrites only the selected part of a line', () => {
    const state = EditorState.create({ schema: testSchema, doc: pmDoc(doc(block('action', 'abcdef'))) });
    const tr = state.tr;
    // Positions 2..4 = 'bc' (the block opens at 0, text starts at 1).
    applyCaseToRange(tr, state.doc, 2, 4, true);
    expect(state.apply(tr).doc.firstChild!.textContent).toBe('aBCdef');
  });

  it('survives a case change that is not length-preserving', () => {
    const { doc: out } = transform(doc(block('action', 'straße'), block('action', 'next')), true);
    expect(out.childCount).toBe(2);
    expect(out.child(0).textContent).toBe('STRASSE');
    expect(out.child(1).textContent).toBe('NEXT');
  });

  describe('capitalize', () => {
    it('capitalizes the first letter of every word and lowers the rest across lines', () => {
      const { doc: out } = transform(doc(
        block('sceneHeading', 'int. kitchen - day'),
        block('action', 'THE QUICK BROWN FOX'),
        block('action', 'jUMPS oVER tHE lAZY dOG'),
      ), 'capitalize');
      expect(out.child(0).textContent).toBe('Int. Kitchen - Day');
      expect(out.child(1).textContent).toBe('The Quick Brown Fox');
      expect(out.child(2).textContent).toBe('Jumps Over The Lazy Dog');
    });

    it('handles contractions, quotes, ordinals, punctuation, and unicode letters', () => {
      const { doc: out } = transform(doc(
        block('action', "don't stop 'rock and roll' (v.o.) 2nd unit café straße"),
      ), 'capitalize');
      expect(out.firstChild!.textContent).toBe("Don't Stop 'Rock And Roll' (V.O.) 2nd Unit Café Straße");
    });

    it('does not capitalize mid-word when a mark splits a word across text nodes', () => {
      const { doc: out } = transform(doc(
        block('action', { type: 'text', text: 'he', marks: [{ type: 'bold' }] }, 'Llo ', { type: 'text', text: 'wORLD', marks: [{ type: 'italic' }] }),
      ), 'capitalize');
      expect(out.firstChild!.textContent).toBe('Hello World');
      expect(out.firstChild!.child(0).text).toBe('He');
      expect(out.firstChild!.child(0).marks.map((m) => m.type.name)).toEqual(['bold']);
      expect(out.firstChild!.child(1).text).toBe('llo ');
      expect(out.firstChild!.child(2).text).toBe('World');
      expect(out.firstChild!.child(2).marks.map((m) => m.type.name)).toEqual(['italic']);
    });

    it('respects word boundaries when selection starts mid-word or after a hard break', () => {
      // 'HELLO WORLD': block opens at 0, text starts at 1. Select 'LLO WORLD' (3..12).
      const state = EditorState.create({ schema: testSchema, doc: pmDoc(doc(block('action', 'HELLO WORLD'))) });
      const tr = state.tr;
      applyCaseToRange(tr, state.doc, 3, 12, 'capitalize');
      expect(state.apply(tr).doc.firstChild!.textContent).toBe('HEllo World');

      // Hard break resets word boundary so the next word capitalizes.
      const { doc: brOut } = transform(doc(block('action', 'one', BR, 'two')), 'capitalize');
      expect(brOut.firstChild!.textContent).toBe('One\nTwo');
    });
  });
});

describe('applyCaseToSelection', () => {
  it('toggles ALL CAPS and keeps the updated selection', () => {
    const state = EditorState.create({
      schema: testSchema,
      doc: pmDoc(doc(block('action', 'straße'))),
      selection: TextSelection.create(pmDoc(doc(block('action', 'straße'))), 1, 7),
    });
    const tr = state.tr;
    expect(applyCaseToSelection(tr, 1, 7, 'toggle')).toBe(true);
    const next = state.apply(tr);
    expect(next.doc.firstChild!.textContent).toBe('STRASSE');
    expect(next.selection.from).toBe(1);
    expect(next.selection.to).toBe(8);

    const tr2 = next.tr;
    expect(applyCaseToSelection(tr2, 1, 8, 'toggle')).toBe(true);
    expect(next.apply(tr2).doc.firstChild!.textContent).toBe('strasse');
  });
});
