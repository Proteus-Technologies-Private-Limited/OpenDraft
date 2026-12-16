/**
 * Parentheses for a direction line (#438): Tab writes "()", and typing as
 * writers always have ("(", the words, ")") still gives exactly "(words)".
 */
import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import type { JSONContent } from '@tiptap/react';
import { testSchema, doc, block } from '../test/screenplaySchema';
import {
  backspaceInPair, clearUntouchedPair, isUntouchedPair, parenthesisInput, stepPastClosing, wrapEmptyParenthetical,
} from './autoParentheses';

/** A state with the cursor `offset` characters into the top-level block at `index`. */
function stateAt(json: JSONContent, index: number, offset = 0): EditorState {
  const state = EditorState.create({ doc: testSchema.nodeFromJSON(json), schema: testSchema });
  let pos = 0;
  for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize;
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos + 1 + offset)));
}

/** Tab from the end of a cue, as the Tab handler does it: split, make it a Parenthetical, wrap. */
function tabFromCue(state: EditorState): EditorState {
  const tr = state.tr.split(state.selection.from);
  tr.setNodeMarkup(tr.selection.$from.before(), testSchema.nodes.parenthetical);
  wrapEmptyParenthetical(tr);
  return state.apply(tr);
}

/** Type one character the way the view would: the helper's transaction, or plain insertion. */
function type(state: EditorState, text: string): EditorState {
  const { from, to } = state.selection;
  const tr = parenthesisInput(state, from, to, text) ?? state.tr.insertText(text, from, to);
  return state.apply(tr);
}

const typeAll = (state: EditorState, text: string) => [...text].reduce(type, state);
const line = (state: EditorState) => state.selection.$from.parent;
const caret = (state: EditorState) => state.selection.$from.parentOffset;

function run(state: EditorState, command: (s: EditorState, d: (tr: Transaction) => void) => boolean): EditorState | null {
  let out: Transaction | null = null;
  if (!command(state, (tr) => { out = tr; })) return null;
  return state.apply(out!);
}

describe('parentheses for a direction line', () => {
  const cue = () => stateAt(doc(block('character', 'PIERRE')), 0, 'PIERRE'.length);

  it('writes "()" with the cursor between when Tab leaves a cue', () => {
    const next = tabFromCue(cue());
    expect(line(next).type.name).toBe('parenthetical');
    expect(line(next).textContent).toBe('()');
    expect(caret(next)).toBe(1);
    expect(next.doc.child(0).textContent).toBe('PIERRE');
  });

  it('gives "(on his phone)" whether or not the writer types the parentheses', () => {
    expect(line(typeAll(tabFromCue(cue()), 'on his phone')).textContent).toBe('(on his phone)');
    const typedBoth = typeAll(tabFromCue(cue()), '(on his phone)');
    expect(line(typedBoth).textContent).toBe('(on his phone)');
    expect(caret(typedBoth)).toBe('(on his phone)'.length);
  });

  it('steps over the closing ")" only at the end of the line', () => {
    const mid = stateAt(doc(block('parenthetical', '(a) b)')), 0, 2);
    expect(line(type(mid, ')')).textContent).toBe('(a)) b)');
    const end = stateAt(doc(block('parenthetical', '(whispering)')), 0, '(whispering'.length);
    const stepped = type(end, ')');
    expect(line(stepped).textContent).toBe('(whispering)');
    expect(caret(stepped)).toBe('(whispering)'.length);
  });

  it('types "(" as usual once the writer has typed in the line', () => {
    const typed = stateAt(doc(block('parenthetical', '(a)')), 0, 1);
    expect(line(type(typed, '(')).textContent).toBe('((a)');
  });

  it('leaves other elements alone', () => {
    const dialogue = stateAt(doc(block('dialogue', 'Hi)')), 0, 2);
    expect(parenthesisInput(dialogue, dialogue.selection.from, dialogue.selection.to, ')')).toBeNull();
    const tr = dialogue.tr;
    expect(wrapEmptyParenthetical(tr)).toBe(false);
  });

  it('adds nothing when Tab carries text onto the direction line', () => {
    const midCue = stateAt(doc(block('character', 'PIERRE whispering')), 0, 'PIERRE '.length);
    expect(line(tabFromCue(midCue)).textContent).toBe('whispering');
  });

  it('empties an untouched "()" when Tab or Enter leaves it, as the line was before', () => {
    const untouched = tabFromCue(cue());
    expect(isUntouchedPair(line(untouched))).toBe(true);
    const cleared = run(untouched, clearUntouchedPair)!;
    expect(line(cleared).textContent).toBe('');
    expect(line(cleared).type.name).toBe('parenthetical');
    // Anything typed stays.
    expect(run(typeAll(untouched, 'beat'), clearUntouchedPair)).toBeNull();
  });

  it('removes both with Backspace between them', () => {
    const cleared = run(tabFromCue(cue()), backspaceInPair)!;
    expect(line(cleared).textContent).toBe('');
    const typed = stateAt(doc(block('parenthetical', '(a)')), 0, 1);
    expect(run(typed, backspaceInPair)).toBeNull();
  });

  it('keeps the closing ")" on its line when Tab or Enter leaves right after typing', () => {
    const typed = typeAll(tabFromCue(cue()), 'on his phone');
    expect(caret(typed)).toBe('(on his phone'.length);
    const stepped = run(typed, stepPastClosing)!;
    expect(caret(stepped)).toBe('(on his phone)'.length);
    // Splitting there, as Tab and Enter do, leaves the line whole and the next one empty.
    const split = stepped.apply(stepped.tr.split(stepped.selection.from));
    expect(split.doc.child(1).textContent).toBe('(on his phone)');
    expect(split.doc.child(2).textContent).toBe('');
    // Anything but the closing ")" after the cursor is the writer's to carry, as before.
    expect(run(stateAt(doc(block('parenthetical', '(a b)')), 0, 2), stepPastClosing)).toBeNull();
    expect(run(stateAt(doc(block('dialogue', 'Hi)')), 0, 2), stepPastClosing)).toBeNull();
  });
});
