import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { block, doc, pmDoc, testSchema } from '../test/screenplaySchema';
import { changedText, createWritingTracker } from './useWritingReview';

const start = (text = 'Hello') => EditorState.create({ schema: testSchema, doc: pmDoc(doc(block('action', text))) });

/** A tracker over a mutable "editor" so a test can apply transactions the way the editor would. */
function setup(text?: string) {
  let state = start(text);
  const record = vi.fn();
  const tracker = createWritingTracker(() => state.doc, record);
  const apply = (build: (s: EditorState) => ReturnType<EditorState['tr']['insertText']>) => {
    const tr = build(state);
    state = state.apply(tr);
    tracker.onTransaction(tr);
    return tr;
  };
  return { tracker, record, apply, doc: () => state.doc };
}

describe('changedText', () => {
  it('sees typed text', () => {
    const s = start();
    expect(changedText(s.tr.insertText('!', 6))).toBe(true);
  });

  it('sees text deleted next to the same letters', () => {
    const s = start('Hello');
    // Removing one of the two l's: the shared prefix and suffix overlap.
    expect(changedText(s.tr.delete(4, 5))).toBe(true);
  });

  it('ignores a change that leaves the words alone', () => {
    const s = start();
    expect(changedText(s.tr.setNodeMarkup(0, testSchema.nodes.dialogue))).toBe(false);
    expect(changedText(s.tr)).toBe(false);
  });
});

describe('createWritingTracker', () => {
  it('has nothing to credit before anything is typed', () => {
    expect(setup().tracker.capture()).toBeUndefined();
  });

  it('credits typed text only once the save succeeds', () => {
    const { tracker, record, apply } = setup();
    apply((s) => s.tr.insertText(' there', 6));
    const saved = tracker.capture();
    expect(saved).toBeTypeOf('function');
    expect(record).not.toHaveBeenCalled(); // a failed save never calls it
    saved?.();
    expect(record).toHaveBeenCalledTimes(1);
    expect(tracker.capture()).toBeUndefined(); // the edits are settled
  });

  it('keeps edits typed while a save was in flight', () => {
    const { tracker, record, apply } = setup();
    apply((s) => s.tr.insertText('a', 6));
    const saved = tracker.capture();
    apply((s) => s.tr.insertText('b', 7));
    saved?.();
    expect(record).toHaveBeenCalledTimes(1);
    expect(tracker.capture()).toBeTypeOf('function');
  });

  it('credits nothing when the writer typed and then took it all back', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.insertText('x', 6));
    apply((s) => s.tr.delete(6, 7));
    expect(tracker.capture()).toBeUndefined();
  });

  it('does not count a change of format', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.setNodeMarkup(0, testSchema.nodes.dialogue));
    expect(tracker.capture()).toBeUndefined();
  });

  it('does not count housekeeping or undo', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.insertText('x', 6).setMeta('addToHistory', false));
    apply((s) => s.tr.insertText('y', 7).setMeta('history$', {}));
    expect(tracker.capture()).toBeUndefined();
  });

  it('drops pending edits when another screenplay is loaded', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.insertText('x', 6));
    apply((s) => s.tr.replaceWith(0, s.doc.content.size, pmDoc(doc(block('action', 'Other'))).content).setMeta('preventUpdate', true));
    expect(tracker.capture()).toBeUndefined();
  });

  it('keeps pending edits through an unrelated change that carries the same meta', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.insertText('x', 6));
    apply((s) => s.tr.insertText('!', 1).setMeta('preventUpdate', true).setMeta('addToHistory', false));
    expect(tracker.capture()).toBeTypeOf('function');
  });

  it('forgets everything on reset', () => {
    const { tracker, apply } = setup();
    apply((s) => s.tr.insertText('x', 6));
    tracker.reset();
    expect(tracker.capture()).toBeUndefined();
  });
});
