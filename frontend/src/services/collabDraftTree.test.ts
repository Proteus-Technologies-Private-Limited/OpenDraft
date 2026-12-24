import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { JSONContent } from '@tiptap/core';
import { startCollabSync, stopCollabSync } from './collabSync';
import { useEditorStore } from '../stores/editorStore';
import { firstDraft, renameDraft, startDraft } from '../utils/draftTree';

const doc = (text: string): JSONContent => ({ type: 'doc', content: [{ type: 'action', content: [{ type: 'text', text }] }] });
const store = () => useEditorStore.getState();

describe('drafts in a live session', () => {
  beforeEach(() => store().setDraftTree(null));
  afterEach(() => stopCollabSync());

  const two = () => {
    const first = firstDraft(doc('a'), 'One');
    return startDraft(first, first.currentId, 'draft', 'Two', doc('b'));
  };

  it('reach a guest, whatever script the guest had open', () => {
    const tree = two();
    store().setDraftTree(tree);
    const host = new Y.Doc();
    startCollabSync(host, true);
    stopCollabSync();

    store().setDraftTree(firstDraft(doc('other script'), 'Other'));
    const guest = new Y.Doc();
    Y.applyUpdate(guest, Y.encodeStateAsUpdate(host));
    startCollabSync(guest, false);
    expect(store().draftTree).toEqual(tree);
  });

  it('clears the guest’s own drafts when the shared script has none', () => {
    const host = new Y.Doc();
    startCollabSync(host, true);
    stopCollabSync();
    store().setDraftTree(two());
    const guest = new Y.Doc();
    Y.applyUpdate(guest, Y.encodeStateAsUpdate(host));
    startCollabSync(guest, false);
    expect(store().draftTree).toBeNull();
  });

  it('follow a change made during the session', () => {
    const tree = two();
    store().setDraftTree(tree);
    const ydoc = new Y.Doc();
    startCollabSync(ydoc, true);
    store().setDraftTree(renameDraft(tree, tree.currentId, 'Blue'));
    expect(ydoc.getMap<string>('metadata').get('draftTree')).toContain('"Blue"');
  });
});
