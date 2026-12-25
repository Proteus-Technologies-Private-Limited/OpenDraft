import { beforeEach, expect, it, vi } from 'vitest';
import type { Editor } from '@tiptap/core';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import type { IdeaEntry } from '../services/api';
import { useIdeaStore } from '../stores/ideaStore';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { linkableScenes } from '../utils/beatScenes';
import { fileIdea, newIdea } from '../utils/ideaInbox';
import { settleIdeaScenes } from './ideaScenes';

let saved: IdeaEntry[];
beforeEach(() => {
  useIdeaStore.setState({ change: vi.fn(async (_id: string, apply: (list: IdeaEntry[]) => IdeaEntry[]) => { saved = apply(saved); }) });
});

function open(isEditable = true) {
  const editor = {
    isEditable,
    state: EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(block('sceneHeading', 'INT. BAR'), block('action', 'Rain.'))) }),
    view: { dispatch: (tr: Transaction) => { editor.state = editor.state.apply(tr); } },
  };
  return editor as typeof editor & Editor;
}
const filed = (id: string, uid: string | null) =>
  fileIdea(newIdea(id, id, new Date(0)), { scriptId: 's', scene: { uid, heading: 'INT. BAR', index: 0 } });

it('ties every idea of a scene that lost its id to the same new one', () => {
  saved = [filed('a', 'lost'), filed('b', 'lost'), filed('c', null)];
  const editor = open();
  settleIdeaScenes(editor, 'p', 's', saved);
  const [scene] = linkableScenes(editor.state.doc);
  expect(scene.uid).toBeTruthy();
  expect(saved.map((i) => i.scene_uid)).toEqual([scene.uid, scene.uid, scene.uid]);
});

it('leaves the ids alone while a script is only read', () => {
  saved = [filed('a', 'kept')];
  settleIdeaScenes(open(false), 'p', 's', saved);
  expect(saved[0].scene_uid).toBe('kept');
});
