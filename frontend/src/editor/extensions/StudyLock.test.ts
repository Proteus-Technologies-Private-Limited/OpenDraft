import { describe, expect, it, vi } from 'vitest';
import { EditorState, type Plugin, type Transaction } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { block, doc, testSchema } from '../../test/screenplaySchema';
import { newSequence, sceneSequenceTransaction } from '../../utils/sceneSequences';
import { StudyLock } from './StudyLock';

function script() {
  let locked = false;
  const onBlocked = vi.fn();
  const context = { options: { isLocked: () => locked, onBlocked } };
  const plugins = StudyLock.config.addProseMirrorPlugins!.call(context as never) as Plugin[];
  let state = EditorState.create({
    doc: testSchema.nodeFromJSON(doc(block('sceneHeading', 'INT. BANK - DAY'), block('action', 'Marble.'))),
    plugins: [history(), ...plugins],
  });
  const actionAt = () => state.doc.firstChild!.nodeSize;
  return {
    onBlocked, actionAt,
    get state() { return state; },
    lock: (on = true) => { locked = on; },
    run: (edit: (tr: Transaction) => Transaction) => { state = state.apply(edit(state.tr)); },
    apply: (tr: Transaction) => { state = state.apply(tr); },
  };
}

describe('a script locked for study', () => {
  it('refuses a change to its words or elements, and says so', () => {
    const s = script();
    s.lock();
    const before = s.state.doc;
    s.run((tr) => tr.insertText('x', 3));
    s.run((tr) => tr.delete(1, 4));
    s.run((tr) => tr.split(5));
    s.run((tr) => tr.setNodeMarkup(s.actionAt(), testSchema.nodes.dialogue));
    s.run((tr) => tr.insert(s.actionAt(), tr.doc.child(1)));
    expect(s.state.doc.eq(before)).toBe(true);
    expect(s.onBlocked).toHaveBeenCalledTimes(5);
  });

  it('takes notes, highlights and what is kept on a scene', () => {
    const s = script();
    s.lock();
    s.run((tr) => tr.addMark(1, 4, testSchema.marks.highlight.create({ color: '#ff0' })));
    s.run((tr) => tr.setNodeAttribute(0, 'synopsis', 'Ana waits.'));
    s.apply(sceneSequenceTransaction(s.state, 0, newSequence('The heist')));
    expect(s.state.doc.rangeHasMark(1, 4, testSchema.marks.highlight)).toBe(true);
    expect(s.state.doc.firstChild!.attrs).toMatchObject({ synopsis: 'Ana waits.', sequenceName: 'The heist' });
    s.apply(sceneSequenceTransaction(s.state, 0, null));
    expect(s.state.doc.firstChild!.attrs.sequenceId).toBeNull();
    expect(s.onBlocked).not.toHaveBeenCalled();
  });

  it('refuses to undo an edit made before the lock, and lets it once unlocked', () => {
    const s = script();
    s.run((tr) => tr.insertText('Old ', s.actionAt() + 1));
    s.lock();
    undo(s.state, s.apply);
    expect(s.state.doc.child(1).textContent).toBe('Old Marble.');
    s.lock(false);
    undo(s.state, s.apply);
    expect(s.state.doc.child(1).textContent).toBe('Marble.');
  });

  it('lets in a script being opened and a collaborator’s edit', () => {
    const s = script();
    s.lock();
    const other = testSchema.nodeFromJSON(doc(block('action', 'Another script.')));
    s.run((tr) => tr.replaceWith(0, tr.doc.content.size, other.content).setMeta('preventUpdate', true));
    expect(s.state.doc.textContent).toBe('Another script.');
    s.run((tr) => tr.insertText('!', 1).setMeta('y-sync$', { isChangeOrigin: true }));
    expect(s.state.doc.textContent).toBe('!Another script.');
    s.run((tr) => tr.insertText('?', 1).setMeta('addToHistory', false));
    expect(s.state.doc.textContent).toBe('!Another script.');
  });
});
