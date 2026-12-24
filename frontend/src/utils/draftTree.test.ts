import { beforeEach, describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import {
  deleteDraft, draftRows, draftText, draftTreeMetadata, findDraft, firstDraft, nextNumber, readDraftTree,
  renameDraft, startDraft, switchDraft, type DraftTree,
} from './draftTree';
import { applyMerge, autoMerge, mergeScripts } from './scriptMerge';
import { collectScratchIds } from './scratchRefs';
import { collectAssetRefs } from '../services/snapshotAssets';
import { useEditorStore } from '../stores/editorStore';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { stripSaveMetadata } from './saveContent';

const line = (text: string): JSONContent => ({ type: 'action', content: [{ type: 'text', text }] });
const doc = (...lines: string[]): JSONContent => ({ type: 'doc', content: lines.map(line) });
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const text = (d: JSONContent) => (d.content ?? []).map((b) => b.content?.[0]?.text);
const names = (tree: DraftTree) => draftRows(tree).map((r) => `${'-'.repeat(r.depth)}${r.draft.name}`);

describe('the draft tree', () => {
  it('keeps each draft as it was left, whichever is being written', () => {
    let tree = firstDraft(doc('a', 'b'), 'One', at(0));
    const one = tree.currentId;
    tree = startDraft(tree, one, 'draft', 'Two', doc('a', 'b2'), at(1));
    const two = tree.currentId;
    expect(text(draftText(tree, one, doc('live')))).toEqual(['a', 'b2']);
    expect(text(draftText(tree, two, doc('live')))).toEqual(['live']);

    tree = switchDraft(tree, one, doc('a', 'rewritten'));
    expect(tree.currentId).toBe(one);
    expect(text(draftText(tree, two, doc()))).toEqual(['a', 'rewritten']);
  });

  it('starts a branch from a stored draft without touching the current one', () => {
    let tree = firstDraft(doc('a'), 'One', at(0));
    const one = tree.currentId;
    tree = startDraft(tree, one, 'draft', 'Two', doc('a'), at(1));
    const two = tree.currentId;
    tree = startDraft(tree, one, 'draft', 'Alternative', doc('two text'), at(2));
    expect(findDraft(tree, tree.currentId)?.parentId).toBe(one);
    expect(text(draftText(tree, two, doc()))).toEqual(['two text']);
    expect(tree.drafts.find((d) => d.name === 'Alternative')?.blocks).toEqual(findDraft(tree, one)?.blocks);
  });

  it('stores a line the drafts share once, and drops lines no draft uses', () => {
    let tree = firstDraft(doc('a', 'b', 'c'), 'One', at(0));
    const one = tree.currentId;
    tree = startDraft(tree, one, 'draft', 'Two', doc('a', 'b', 'c'), at(1));
    tree = switchDraft(tree, one, doc('a', 'b', 'changed'));
    expect(Object.keys(tree.blocks)).toHaveLength(4);
    const two = tree.drafts[1].id;
    tree = deleteDraft(tree, two);
    expect(Object.keys(tree.blocks)).toHaveLength(3);
  });

  it('never deletes the current draft, and re-hangs what was started from a deleted one', () => {
    let tree = firstDraft(doc('a'), 'One', at(0));
    const one = tree.currentId;
    tree = startDraft(tree, one, 'draft', 'Two', doc('a'), at(1));
    const two = tree.currentId;
    tree = startDraft(tree, two, 'draft', 'Three', doc('a'), at(2));
    expect(deleteDraft(tree, tree.currentId)).toBe(tree);
    tree = deleteDraft(tree, two);
    expect(findDraft(tree, tree.currentId)?.parentId).toBe(one);
  });

  it('reads as a list going forward, with passes and branches indented', () => {
    let tree = firstDraft(doc('a'), 'Draft 1', at(0));
    const one = tree.currentId;
    tree = startDraft(tree, one, 'pass', 'Dialogue', doc('a'), at(1));
    const pass = tree.currentId;
    tree = startDraft(tree, pass, 'pass', 'Polish', doc('a'), at(2));
    tree = startDraft(tree, tree.currentId, 'draft', 'Draft 2', doc('a'), at(3));
    tree = startDraft(tree, one, 'draft', 'Alternative', doc('a'), at(4));
    expect(names(tree)).toEqual(['Draft 1', '-Dialogue', '-Polish', '-Alternative', 'Draft 2']);
    expect(nextNumber(tree, 'draft')).toBe(4);
    expect(nextNumber(tree, 'pass')).toBe(3);
  });

  it('lists every draft even when the parents go in a circle', () => {
    const tree = readDraftTree({
      _currentDraft: 'a',
      _drafts: [{ id: 'a', parentId: 'b', name: 'A' }, { id: 'b', parentId: 'a', name: 'B' }],
      _draftBlocks: {},
    })!;
    expect(draftRows(tree)).toHaveLength(2);
  });
});

describe('saving the drafts with the script', () => {
  beforeEach(() => useEditorStore.getState().setDraftTree(null));

  const twoDrafts = () => {
    const first = firstDraft(doc('a', 'b'), 'One', at(0));
    return startDraft(first, first.currentId, 'draft', 'Two', doc('a', 'b'), at(1));
  };

  it('adds nothing to a script without drafts', () => {
    expect(draftTreeMetadata(null)).toEqual({});
    expect(readDraftTree(doc('a'))).toBeNull();
  });

  it('comes back the same, and stays out of the document', () => {
    const tree = twoDrafts();
    const saved = JSON.parse(JSON.stringify({ ...doc('a'), ...draftTreeMetadata(tree) }));
    expect(readDraftTree(saved)).toEqual(tree);
    expect(stripSaveMetadata(saved).pmDoc).toEqual(doc('a'));
    hydrateEditorStoresFromContent(saved);
    expect(useEditorStore.getState().draftTree).toEqual(tree);
    // The next script opened has none.
    hydrateEditorStoresFromContent({ ...doc('b'), _notes: [] });
    expect(useEditorStore.getState().draftTree).toBeNull();
  });

  it('lists a draft again when only its record was lost', () => {
    const tree = twoDrafts();
    const saved = { ...draftTreeMetadata(tree), _drafts: tree.drafts.filter((d) => d.id !== tree.currentId) };
    const read = readDraftTree(saved)!;
    expect(read.drafts).toHaveLength(2);
    expect(findDraft(read, read.currentId)).toBeDefined();
  });

  it('finds the pictures in stored drafts, for backups and the picture clean-up', () => {
    const withPictures: JSONContent = {
      type: 'doc',
      content: [
        { type: 'screenplayImage', attrs: { scratchId: 's1' } },
        { type: 'screenplayImage', attrs: { assetId: 'a1', filename: 'map.png' } },
      ],
    };
    const first = firstDraft(withPictures, 'One', at(0));
    const saved = { ...doc('no pictures now'), ...draftTreeMetadata(first) };
    expect([...collectScratchIds(saved)]).toEqual(['s1']);
    expect(collectAssetRefs(saved)).toEqual([{ id: 'a1', filename: 'map.png' }]);
  });

  it('merges two devices draft by draft, keeping every line either uses', () => {
    const tree = twoDrafts();
    const [one, two] = tree.drafts.map((d) => d.id);
    const base = { ...doc('a', 'b'), ...draftTreeMetadata(tree) };
    // The device deletes the first draft; the cloud starts a third from it.
    const device = { ...doc('a', 'b'), ...draftTreeMetadata(deleteDraft(switchDraft(tree, two, doc('a', 'b')), one)) };
    const third = startDraft(tree, one, 'draft', 'Three', doc('a', 'b'), at(5));
    const cloud = { ...doc('a', 'b'), ...draftTreeMetadata(third) };
    const result = mergeScripts(base, device, cloud);
    expect(result.conflicts.map((c) => c.kind === 'item' && c.key)).toEqual([]);
    const merged = readDraftTree(applyMerge(result, {}))!;
    for (const draft of merged.drafts) {
      const before = findDraft(third, draft.id)!;
      expect(draft.blocks).toEqual(before.blocks);
      expect(draft.blocks.every((key) => merged.blocks[key])).toBe(true);
    }
    expect(merged.drafts.map((d) => d.name)).toContain('Three');
  });

  describe('merging copies with different drafts open', () => {
    const save = (live: JSONContent, tree: DraftTree) => ({ ...live, ...draftTreeMetadata(tree) });
    const one = doc('a', 'b', 'c');
    const two = doc('a', 'b2', 'c', 'd2');
    const typed = doc('a', 'b2', 'c', 'typed in two', 'd2');
    /** Draft one put away, draft two being written. */
    const started = () => {
      const tree = firstDraft(one, 'One', at(0));
      return startDraft(tree, tree.currentId, 'draft', 'Two', one, at(1));
    };
    const textsOf = (script: Record<string, unknown>) => {
      const tree = readDraftTree(script)!;
      return {
        open: findDraft(tree, tree.currentId)!.name,
        ...Object.fromEntries(tree.drafts.map((d) => [d.name, text(draftText(tree, d.id, script as JSONContent))])),
      };
    };

    it('keeps what was typed in the draft it was typed in', () => {
      const tree = started();
      const back = save(one, switchDraft(tree, tree.drafts[0].id, two));
      const base = save(two, tree);
      const writing = save(typed, tree);
      expect(textsOf(autoMerge(base, back, writing)!)).toEqual({ open: 'One', One: text(one), Two: text(typed) });
      expect(textsOf(autoMerge(base, writing, back)!)).toEqual({ open: 'Two', One: text(one), Two: text(typed) });
    });

    it('does so when one side has started a new draft', () => {
      const tree = started();
      const third = startDraft(tree, tree.currentId, 'draft', 'Three', two, at(2));
      expect(textsOf(autoMerge(save(two, tree), save(two, third), save(typed, tree))!))
        .toEqual({ open: 'Three', One: text(one), Two: text(typed), Three: text(two) });
    });

    it('does so when the script had no drafts before', () => {
      const tree = started();
      const edited = doc('a', 'b', 'c', 'typed in one');
      expect(textsOf(autoMerge(one, save(two, tree), edited)!)).toEqual({ open: 'Two', One: text(edited), Two: text(two) });
      // Each side started its own second draft: one first draft, two others.
      const theirs = firstDraft(one, 'One', at(0));
      const other = startDraft(theirs, theirs.currentId, 'draft', 'Other', one, at(3));
      expect(textsOf(autoMerge(one, save(two, tree), save(edited, other))!))
        .toEqual({ open: 'Two', One: text(one), Two: text(two), Other: text(edited) });
    });

    it('asks when both changed the same draft', () => {
      const tree = started();
      const changed = switchDraft(tree, tree.drafts[0].id, doc('a', 'b2 mine', 'c', 'd2'));
      expect(autoMerge(save(two, tree), save(one, changed), save(typed, tree))).toBeNull();
    });
  });

  it('renames only the draft asked for', () => {
    const tree = twoDrafts();
    expect(renameDraft(tree, tree.currentId, 'Blue').drafts.map((d) => d.name)).toEqual(['One', 'Blue']);
  });
});
