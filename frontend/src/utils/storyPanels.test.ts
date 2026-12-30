import { describe, expect, it } from 'vitest';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import { testSchema, block, doc } from '../test/screenplaySchema';
import { SCENE_DETAILS_ATTR, collectSceneBriefs, readSceneDetails, withTest, withToneNote } from './sceneDetails';
import { holdScene, writeSceneDetails } from './storyPanels';

const docOf = (...headings: string[]) => testSchema.nodeFromJSON(doc(
  ...headings.flatMap((h) => [h ? block('sceneHeading', h) : { type: 'sceneHeading', content: [] }, block('action', 'Rain.')]),
));

function editorOf(...headings: string[]) {
  const editor = {
    isDestroyed: false,
    state: EditorState.create({ schema: testSchema, doc: docOf(...headings) }),
    view: { dispatch: (tr: Transaction) => { editor.state = editor.state.apply(tr); } },
  };
  return editor;
}
type Fake = ReturnType<typeof editorOf>;
const real = (e: Fake) => e as unknown as Editor;
const briefs = (e: Fake) => collectSceneBriefs(e.state.doc);
const tones = (e: Fake) => briefs(e).map((b) => [b.heading, b.details.toneNotes?.tone]);

/** A co-writer's edit, which arrives as the whole document over again. */
function replaceDocument(e: Fake, next: ReturnType<typeof docOf>) {
  e.view.dispatch(e.state.tr.replaceWith(0, e.state.doc.content.size, next.content));
}

describe('a note saved after the scenes have moved', () => {
  it('goes to the scene it was typed in when a co-writer adds one above', () => {
    const e = editorOf('INT. CABIN - DAWN', 'EXT. QUAY - DAY');
    const uid = holdScene(real(e), briefs(e)[1].pos)!;
    const nodes = e.state.doc.content;
    replaceDocument(e, e.state.doc.copy(docOf('INT. OFFICE - DAY').content.append(nodes)));
    writeSceneDetails(real(e), uid, (d) => withToneNote(d, 'tone', 'Dry.'));
    expect(tones(e)).toEqual([['INT. OFFICE - DAY', undefined], ['INT. CABIN - DAWN', undefined], ['EXT. QUAY - DAY', 'Dry.']]);
  });

  it('is refused, not put on another scene, when its own is gone', () => {
    const e = editorOf('INT. CABIN - DAWN', 'EXT. QUAY - DAY');
    const uid = holdScene(real(e), briefs(e)[0].pos)!;
    e.view.dispatch(e.state.tr.delete(0, briefs(e)[1].pos));
    expect(() => writeSceneDetails(real(e), uid, (d) => withToneNote(d, 'tone', 'Dry.'))).toThrow();
    expect(tones(e)).toEqual([['EXT. QUAY - DAY', undefined]]);
  });

  it('works for a heading with no text yet, and keeps the id a scene has', () => {
    const e = editorOf('', 'EXT. QUAY - DAY');
    writeSceneDetails(real(e), holdScene(real(e), 0)!, (d) => withToneNote(d, 'tone', 'Dry.'));
    expect(tones(e)[0]).toEqual(['', 'Dry.']);
    const { pos } = briefs(e)[1];
    const first = holdScene(real(e), pos);
    expect(holdScene(real(e), pos)).toBe(first);
    expect(holdScene(real(e), pos + 1)).toBeNull();
  });
});

it('keeps a scene’s tests and its tone notes when either is changed', () => {
  const e = editorOf('INT. CABIN - DAWN');
  writeSceneDetails(real(e), 0, (d) => withTest(d, 'MAYA', 'want', true));
  writeSceneDetails(real(e), 0, (d) => withToneNote(d, 'keep', 'The pause.'));
  const saved = readSceneDetails(JSON.stringify(e.state.doc.firstChild!.attrs[SCENE_DETAILS_ATTR]));
  expect(saved.tests).toEqual({ MAYA: ['want'] });
  expect(saved.toneNotes).toEqual({ keep: 'The pause.' });
});
