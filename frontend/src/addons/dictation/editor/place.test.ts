import { expect, it } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { block, doc, testSchema } from '../../../test/screenplaySchema';
import { moves, replacesScript } from './place';

const script = (...lines: string[]) => testSchema.nodeFromJSON(doc(...lines.map((line) => block('action', line))));
/** Positions of the old document after a co-writer's edit, which Yjs applies by replacing everything. */
function remote(from: string[], to: string[]) {
  const { tr } = EditorState.create({ doc: script(...from) });
  return tr.replaceWith(0, tr.doc.content.size, script(...to).content).setMeta('y-sync$', { isChangeOrigin: true });
}

it('follows the text through a co-writer’s edit', () => {
  const added = remote(['One.', 'Two.'], ['One.', 'New.', 'Two.']);
  expect(replacesScript(added)).toBe(false);
  expect(moves(added).map(5)).toBe(5);
  expect(moves(added).map(11)).toBe(17);
  const removed = remote(['One.', 'New.', 'Two.'], ['One.', 'Two.']);
  expect(moves(removed).map(17)).toBe(11);
  expect(moves(remote(['One.'], ['One.'])).map(3)).toBe(3);
});

it('copes with letters that repeat on both sides of the edit', () => {
  expect(moves(remote(['aaa', 'end'], ['aa', 'end'])).map(9)).toBe(8);
  expect(moves(remote(['aa', 'end'], ['aaaa', 'end'])).map(8)).toBe(10);
});

it('tells a replaced script from an edit', () => {
  const { tr } = EditorState.create({ doc: script('One.', 'Two.') });
  expect(replacesScript(tr)).toBe(false);
  expect(replacesScript(tr.insertText('x', 1))).toBe(false);
  const other = EditorState.create({ doc: script('One.') }).tr;
  expect(replacesScript(other.replaceWith(0, other.doc.content.size, script('Other.').content))).toBe(true);
});
