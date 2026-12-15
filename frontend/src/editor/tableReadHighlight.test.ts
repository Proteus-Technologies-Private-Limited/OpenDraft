import { describe, it, expect } from 'vitest';
import { EditorState, type Plugin } from '@tiptap/pm/state';
import { getExtensionField } from '@tiptap/core';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { TableReadHighlight, tableReadPluginKey } from './extensions/TableReadHighlight';

function create() {
  const ext = TableReadHighlight;
  const addPlugins = getExtensionField<() => Plugin[]>(ext, 'addProseMirrorPlugins', {
    name: ext.name, options: ext.options, storage: {}, editor: {} as never, type: null,
  } as never);
  const pmDoc = testSchema.nodeFromJSON(doc(
    block('character', 'JOHN'),
    block('dialogue', 'First.'),
    block('character', 'SARAH'),
    block('dialogue', 'Second.'),
  ));
  return EditorState.create({ schema: testSchema, doc: pmDoc, plugins: addPlugins() });
}

const hiddenClasses = (state: EditorState) =>
  tableReadPluginKey.getState(state)!.decorations.find()
    .filter((d) => (d as unknown as { type: { attrs: { class: string } } }).type.attrs.class === 'tr-rehearse-hidden')
    .map((d) => state.doc.nodeAt(d.from)!.textContent);

describe('Run Lines in the script', () => {
  it('hides the rehearsed lines, keeps them hidden through edits, and shows them again', () => {
    let state = create();
    let firstDialogue = -1;
    state.doc.descendants((n, p) => { if (firstDialogue < 0 && n.type.name === 'dialogue') firstDialogue = p; });
    const node = state.doc.nodeAt(firstDialogue)!;
    state = state.apply(state.tr.setMeta(tableReadPluginKey, {
      hidden: [{ from: firstDialogue + 1, to: firstDialogue + node.nodeSize - 1 }],
    }));
    expect(hiddenClasses(state)).toEqual(['First.']);

    // Typing above the line moves the hidden range with it.
    state = state.apply(state.tr.insertText('X', 1));
    expect(hiddenClasses(state)).toEqual(['First.']);

    // A read highlight elsewhere leaves the hidden lines alone.
    state = state.apply(state.tr.setMeta(tableReadPluginKey, { block: { from: 1, to: 4 } }));
    expect(hiddenClasses(state)).toEqual(['First.']);

    state = state.apply(state.tr.setMeta(tableReadPluginKey, { hidden: null }));
    expect(hiddenClasses(state)).toEqual([]);
  });
});
