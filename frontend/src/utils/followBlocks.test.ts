/** Following a line and its scenes while someone else writes in the script. */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { Slice, type Node as PmNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { block, doc, testSchema } from '../test/screenplaySchema';
import { BlockTracker } from './followBlocks';

const scene = (heading: string, sceneUid?: string): JSONContent => ({ ...block('sceneHeading', heading), attrs: sceneUid ? { sceneUid } : {} });
const choice = (text: string, to?: string): JSONContent => (
  { ...(text ? block('customElement', text) : block('customElement')), attrs: { customTypeId: 'choice', branch: to ? { to } : null } });
const action = (text: string) => block('action', text);
const posOf = (d: PmNode, index: number) => { let pos = 0; for (let i = 0; i < index; i++) pos += d.child(i).nodeSize; return pos; };

/** Follows one block through scripts that each replace the last whole, as Yjs brings a change; its index, or null. */
function follow(index: number, first: JSONContent[], ...later: JSONContent[][]): number | null {
  let state = EditorState.create({ schema: testSchema, doc: testSchema.nodeFromJSON(doc(...first)) });
  const pos = posOf(state.doc, index);
  const tracker = new BlockTracker(state.doc, [pos]);
  for (const content of later) {
    const next = testSchema.nodeFromJSON(doc(...content));
    const tr = state.tr.replace(0, state.doc.content.size, new Slice(next.content, 0, 0));
    expect(tr.mapping.mapResult(pos + 1).deleted).toBe(true);
    state = state.apply(tr);
    tracker.update(state.doc);
  }
  const now = tracker.now(pos);
  return now === null ? null : state.doc.resolve(now).index(0);
}

const SCRIPT = [scene('A'), action('one'), choice('Run', 'b'), choice('Hide'), scene('B', 'b'), action('two')];
const change = (at: number, ...by: JSONContent[]) => [...SCRIPT.slice(0, at), ...by, ...SCRIPT.slice(at + 1)];

describe('following a block in a live session', () => {
  it('stays with the line while someone types above, below or in it', () => {
    expect(follow(3, SCRIPT, change(1, action('one more')))).toBe(3);
    expect(follow(3, SCRIPT, change(1, action('one'), action('more')))).toBe(4);
    expect(follow(3, SCRIPT, change(5, action('two!')))).toBe(3);
    expect(follow(3, SCRIPT, change(3, choice('Hide now')), change(3, choice('Hide now', 'b')))).toBe(3);
  });

  it('stays with a scene without an id, and with one that has it wherever it goes', () => {
    expect(follow(0, SCRIPT, [action('x'), ...SCRIPT], [action('x'), scene('A LATER'), ...SCRIPT.slice(1)])).toBe(1);
    expect(follow(4, SCRIPT, [scene('B RENAMED', 'b'), ...SCRIPT.slice(0, 4)])).toBe(0);
    expect(follow(0, SCRIPT, change(0, scene('A', 'given')))).toBe(0);
  });

  it('finds the line when several places change at once', () => {
    expect(follow(3, SCRIPT, [action('new'), ...SCRIPT.slice(0, 5), action('two!')])).toBe(4);
  });

  it('tells lines with the same words apart', () => {
    const twins = [scene('A'), choice(''), action('x'), choice(''), action('y')];
    expect(follow(3, twins, [scene('A'), choice(''), action('x'), action('more'), choice(''), action('y')])).toBe(4);
    expect(follow(3, twins, [scene('A'), choice(''), action('x'), action('y')])).toBeNull();
    expect(follow(1, twins, [scene('A'), action('x'), choice(''), action('y')])).toBeNull();
  });

  it('says when it is gone, and finds it again when the deletion is undone', () => {
    const without = change(3);
    expect(follow(3, SCRIPT, without)).toBeNull();
    expect(follow(3, SCRIPT, without, [action('new'), ...SCRIPT])).toBe(4);
    expect(follow(4, SCRIPT, change(4))).toBeNull();
    expect(follow(3, SCRIPT, change(3, action('Hide')))).toBeNull();
  });
});
