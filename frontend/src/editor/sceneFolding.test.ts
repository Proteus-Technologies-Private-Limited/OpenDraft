import { describe, it, expect } from 'vitest';
import { getExtensionField } from '@tiptap/core';
import { EditorState, TextSelection, type Plugin, type Transaction } from '@tiptap/pm/state';
import type { Decoration } from '@tiptap/pm/view';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { Slice } from '@tiptap/pm/model';
import { SceneFolding, sceneFoldingPluginKey } from './extensions/SceneFolding';

const script = testSchema.nodeFromJSON(doc(
  block('action', 'Cold open.'),
  block('sceneHeading', 'INT. A - DAY'),
  block('action', 'In A.'),
  block('dialogue', 'Said in A.'),
  block('sceneHeading', 'INT. B - DAY'),
  block('action', 'In B.'),
  block('newAct', 'ACT TWO'),
  block('action', 'After the act.'),
));

type Command = (props: { state: EditorState; tr: Transaction; dispatch?: (tr: Transaction) => void }) => boolean;

function setup() {
  const ext = SceneFolding;
  const ctx = { name: ext.name, options: ext.options, storage: {}, editor: {} as never, type: null } as never;
  const plugins = getExtensionField<() => Plugin[]>(ext, 'addProseMirrorPlugins', ctx)();
  const commands = getExtensionField<() => {
    toggleSceneFold: () => Command;
    foldAllScenes: (fold: boolean) => Command;
  }>(ext, 'addCommands', ctx)();
  let state = EditorState.create({ schema: testSchema, doc: script, plugins });
  const api = {
    get state() { return state; },
    apply(tr: Transaction) { state = state.applyTransaction(tr).state; },
    run(command: Command) {
      const tr = state.tr;
      const ok = command({ state, tr, dispatch: () => {} });
      if (ok) state = state.apply(tr);
      return ok;
    },
    caretAt(text: string) { state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, inside(state, text)))); },
    commands,
  };
  return api;
}

function inside(state: EditorState, text: string): number {
  let at = -1;
  state.doc.descendants((n, p) => {
    if (at < 0 && n.isTextblock && n.textContent === text) at = p + 1;
    return at < 0;
  });
  return at;
}

const folded = (state: EditorState) =>
  sceneFoldingPluginKey.getState(state)!.folded.map((p) => state.doc.nodeAt(p)!.textContent);

const decoClass = (d: Decoration) => (d as unknown as { type: { attrs?: { class?: string } } }).type.attrs?.class;
const hidden = (state: EditorState) => sceneFoldingPluginKey.getState(state)!.decorations.find()
  .filter((d) => decoClass(d) === 'sp-folded-away')
  .map((d) => state.doc.nodeAt(d.from)!.textContent);

describe('collapsible scenes', () => {
  it('folds the scene the caret is in down to its heading, and opens it again', () => {
    const t = setup();
    t.caretAt('In A.');
    expect(t.run(t.commands.toggleSceneFold())).toBe(true);
    expect(folded(t.state)).toEqual(['INT. A - DAY']);
    expect(hidden(t.state)).toEqual(['In A.', 'Said in A.']);
    // The caret moves out of the hidden text, onto the heading.
    expect(t.state.selection.$from.parent.textContent).toBe('INT. A - DAY');
    t.run(t.commands.toggleSceneFold());
    expect(folded(t.state)).toEqual([]);
    expect(hidden(t.state)).toEqual([]);
  });

  it('folds and opens every scene, stopping each at the next scene or act', () => {
    const t = setup();
    t.run(t.commands.foldAllScenes(true));
    expect(folded(t.state)).toEqual(['INT. A - DAY', 'INT. B - DAY']);
    expect(hidden(t.state)).toEqual(['In A.', 'Said in A.', 'In B.']);
    t.run(t.commands.foldAllScenes(false));
    expect(folded(t.state)).toEqual([]);
  });

  it('does nothing before the first scene heading', () => {
    const t = setup();
    t.caretAt('Cold open.');
    expect(t.run(t.commands.toggleSceneFold())).toBe(false);
  });

  it('keeps a fold through edits elsewhere and drops it with its heading', () => {
    const t = setup();
    t.caretAt('Cold open.');
    t.run(t.commands.foldAllScenes(true));
    t.apply(t.state.tr.insertText('More. ', inside(t.state, 'Cold open.')));
    expect(folded(t.state)).toEqual(['INT. A - DAY', 'INT. B - DAY']);
    t.apply(t.state.tr.setNodeMarkup(inside(t.state, 'INT. B - DAY') - 1, testSchema.nodes.action));
    expect(folded(t.state)).toEqual(['INT. A - DAY']);
  });

  it('opens a folded scene when the caret lands inside it', () => {
    const t = setup();
    t.run(t.commands.foldAllScenes(true));
    t.caretAt('In B.');
    expect(folded(t.state)).toEqual(['INT. A - DAY']);
  });

  it('puts a toggle on every heading, which flips its scene', () => {
    const t = setup();
    const toggles = () => sceneFoldingPluginKey.getState(t.state)!.decorations.find()
      .filter((d) => d.spec.key?.startsWith('fold-'))
      .map((d) => d.spec.key);
    expect(toggles()).toEqual(['fold-open', 'fold-open']);
    t.apply(t.state.tr.setMeta(sceneFoldingPluginKey, { toggle: inside(t.state, 'INT. B - DAY') - 1 }));
    expect(folded(t.state)).toEqual(['INT. B - DAY']);
    expect(toggles()).toEqual(['fold-open', 'fold-closed']);
  });

  it('moves a selection out of a scene folded by its arrow', () => {
    const t = setup();
    const from = inside(t.state, 'In A.');
    t.apply(t.state.tr.setSelection(TextSelection.create(t.state.doc, from, from + 3)));
    t.apply(t.state.tr.setMeta(sceneFoldingPluginKey, { toggle: inside(t.state, 'INT. A - DAY') - 1 }));
    expect(folded(t.state)).toEqual(['INT. A - DAY']);
    expect(t.state.selection.empty).toBe(true);
    expect(t.state.selection.$from.parent.textContent).toBe('INT. A - DAY');
  });

  it('keeps folds when a collaborator\'s change replaces the whole document', () => {
    const t = setup();
    t.caretAt('Cold open.');
    t.run(t.commands.foldAllScenes(true));
    const edited = t.state.tr.insertText('Remote. ', inside(t.state, 'Cold open.')).doc;
    t.apply(t.state.tr.replace(0, t.state.doc.content.size, new Slice(edited.content, 0, 0)));
    expect(folded(t.state)).toEqual(['INT. A - DAY', 'INT. B - DAY']);
    expect(hidden(t.state)).toEqual(['In A.', 'Said in A.', 'In B.']);
  });

  it('keeps the hidden lines right while typing elsewhere', () => {
    const t = setup();
    t.caretAt('Cold open.');
    t.run(t.commands.foldAllScenes(true));
    t.apply(t.state.tr.insertText('x', inside(t.state, 'INT. B - DAY')));
    expect(hidden(t.state)).toEqual(['In A.', 'Said in A.', 'In B.']);
  });
});
