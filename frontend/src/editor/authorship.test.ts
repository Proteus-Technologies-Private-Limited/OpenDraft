import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import type { Node as PMNode } from '@tiptap/pm/model';
import { testExtensions, block } from '../test/screenplaySchema';
import { RevisionMark, RevisionTextStyle } from './extensions/RevisionMark';
import { InkAwareColor } from './extensions/InkAwareColor';
import { Authorship } from './extensions/Authorship';
import { KEEP_AUTHOR_META, revisionMarksPlugin, revisionOf, type RevisionConfig } from './revisionMarks';
import { reorderSceneTransaction } from './sceneReorder';
import { resolveSuggestionsTransaction, suggestTransaction } from './suggestions';
import { AUTHOR_ATTR, authorColor, authorOf, authorsIn } from './authorship';

const schema = getSchema([...testExtensions, RevisionTextStyle, InkAwareColor, RevisionMark, Authorship]);

function setup(content: object[], config: RevisionConfig) {
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: 'doc', content }),
    plugins: [history(), revisionMarksPlugin(() => config)],
  });
}

const end = (doc: PMNode) => doc.child(0).nodeSize - 1;

function runs(doc: PMNode): Array<[string, string | null, string | null]> {
  const out: Array<[string, string | null, string | null]> = [];
  doc.descendants((n) => {
    if (n.isText) out.push([n.text!, authorOf(n), revisionOf(n)]);
  });
  return out;
}

describe('who wrote what', () => {
  it('stamps text typed in a session with the writer’s name', () => {
    const state = setup([block('action', 'He waits.')], { enabled: false, color: 'Blue', author: 'Ana' });
    const next = state.apply(state.tr.insertText(' Runs.', end(state.doc)));
    expect(runs(next.doc)).toEqual([['He waits.', null, null], [' Runs.', 'Ana', null]]);
  });

  it('keeps the revision colour alongside the name', () => {
    const state = setup([block('action', 'He waits.')], { enabled: true, color: 'Blue', author: 'Ana' });
    const next = state.apply(state.tr.insertText(' Runs.', end(state.doc)));
    expect(runs(next.doc)).toEqual([['He waits.', null, null], [' Runs.', 'Ana', 'Blue']]);
  });

  it('lets text typed outside a session shed a neighbour’s name', () => {
    const ana = schema.marks.textStyle.create({ [AUTHOR_ATTR]: 'Ana' });
    const state = setup([{ type: 'action', content: [{ type: 'text', text: 'He waits.', marks: [ana.toJSON()] }] }],
      { enabled: false, color: 'Blue', author: null });
    const next = state.apply(state.tr.insertText(' Runs.', end(state.doc)).addStoredMark(ana));
    expect(runs(next.doc)).toEqual([['He waits.', 'Ana', null], [' Runs.', null, null]]);
  });

  it('counts each writer’s characters, most first', () => {
    const mk = (text: string, name: string) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs: { [AUTHOR_ATTR]: name } }] });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'action', content: [mk('abc', 'Ben'), { type: 'text', text: 'zz' }, mk('defgh', 'Ana')] },
      { type: 'action', content: [mk('ij', 'Ben')] },
    ] });
    expect(authorsIn(doc)).toEqual([{ name: 'Ana', chars: 5 }, { name: 'Ben', chars: 5 }]);
  });

  it('gives a name the same colour every time', () => {
    expect(authorColor('Ana')).toBe(authorColor('Ana'));
    expect(authorColor('Ana')).toMatch(/^rgba\(/);
  });
});

const byAna = (text: string) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs: { [AUTHOR_ATTR]: 'Ana' } }] });

describe('who wrote what, as text moves', () => {
  it('keeps the writer when a scene is moved, while still marking it revised', () => {
    const state = setup([
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. A' }] },
      { type: 'action', content: [byAna('Ana wrote this.')] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. B' }] },
      { type: 'action', content: [{ type: 'text', text: 'Nobody.' }] },
    ], { enabled: true, color: 'Blue', author: 'Ben' });
    const tr = reorderSceneTransaction(state, 0, 1)!;
    expect(tr.getMeta(KEEP_AUTHOR_META)).toBe(true);
    const moved = runs(state.apply(tr).doc).find(([text]) => text === 'Ana wrote this.')!;
    expect(moved[1]).toBe('Ana');
    expect(moved[2]).toBe('Blue');
  });

  it('takes the name away on undo and puts it back on redo', () => {
    const state = setup([block('action', 'He waits.')], { enabled: false, color: 'Blue', author: 'Ana' });
    const typed = state.apply(state.tr.insertText(' Runs.', end(state.doc)));
    let undone = typed;
    undo(typed, (tr) => { undone = typed.apply(tr); });
    expect(runs(undone.doc)).toEqual([['He waits.', null, null]]);
    let redone = undone;
    redo(undone, (tr) => { redone = undone.apply(tr); });
    expect(runs(redone.doc)).toEqual([['He waits.', null, null], [' Runs.', 'Ana', null]]);
  });

  it('writes the name to HTML and reads it back', () => {
    const mark = schema.marks.textStyle.create({ [AUTHOR_ATTR]: 'Ana' });
    const [, attrs] = schema.marks.textStyle.spec.toDOM!(mark, true) as [string, Record<string, string>];
    expect(attrs['data-author']).toBe('Ana');
    expect(attrs.style).toContain(`--author-color: ${authorColor('Ana')}`);
    const html: Record<string, string> = { 'data-author': attrs['data-author'], style: attrs.style };
    const get = (n: string) => html[n] ?? null;
    const el = { getAttribute: get, hasAttribute: (n: string) => get(n) !== null, style: {} } as unknown as HTMLElement;
    const rule = schema.marks.textStyle.spec.parseDOM!.find((r) => 'tag' in r && r.tag === 'span')!;
    const parsed = (rule.getAttrs as (el: HTMLElement) => Record<string, unknown>)(el);
    expect(parsed[AUTHOR_ATTR]).toBe('Ana');
  });
  it('keeps a moved scene\'s revision marks with Revision Mode off', () => {
    const blueByAna = { type: 'text', text: 'Revised.', marks: [{ type: 'textStyle', attrs: { [AUTHOR_ATTR]: 'Ana', revision: 'Blue' } }] };
    const state = setup([
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. A' }] },
      { type: 'action', content: [blueByAna] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. B' }] },
      { type: 'action', content: [{ type: 'text', text: 'Nobody.' }] },
    ], { enabled: false, color: 'Pink', author: 'Ben' });
    const moved = runs(state.apply(reorderSceneTransaction(state, 0, 1)!).doc).find(([text]) => text === 'Revised.');
    expect(moved).toEqual(['Revised.', 'Ana', 'Blue']);
  });

  it('gives accepted words to whoever suggested them in the session', () => {
    const config: RevisionConfig = { enabled: false, color: 'Blue', author: 'Ben' };
    let state = setup([block('action', 'He waits.')], { ...config, author: 'Ana' });
    const typing = state.tr.insertText(' Runs.', end(state.doc));
    state = state.apply(suggestTransaction(state, typing, { by: 'Ana', uid: 'ana-window', now: 1000 }));
    state = setup([state.doc.toJSON().content[0]], config);
    state = state.apply(resolveSuggestionsTransaction(state, () => true, true)!);
    expect(runs(state.doc)).toEqual([['He waits.', null, null], [' Runs.', 'Ana', null]]);
  });

  const blueAna = [{ type: 'action', content: [{ type: 'text', text: 'He waits.', marks: [{ type: 'textStyle', attrs: { [AUTHOR_ATTR]: 'Ana', revision: 'Blue' } }] }] }];
  const suggestByBen = (uid?: string) => {
    const state = setup(blueAna, { enabled: false, color: 'Blue', author: null });
    return state.apply(suggestTransaction(state, state.tr.insertText(' Runs.', end(state.doc)), { by: 'Ben', uid, now: 1000 }));
  };

  it('leaves a pending suggestion unwritten, not in the neighbour\'s name or revision', () => {
    expect(runs(suggestByBen('ben-window').doc)).toEqual([['He waits.', 'Ana', 'Blue'], [' Runs.', null, null]]);
  });

  it('gives an accepted suggestion to its suggester only', () => {
    for (const [uid, who] of [['ben-window', 'Ben'], [undefined, null]] as const) {
      const state = setup([suggestByBen(uid).doc.toJSON().content[0]], { enabled: false, color: 'Blue', author: null });
      const accepted = state.apply(resolveSuggestionsTransaction(state, () => true, true)!);
      expect(runs(accepted.doc)).toEqual([['He waits.', 'Ana', 'Blue'], [' Runs.', who, null]]);
    }
  });

  it('writes an accepted suggestion anew when it was saved carrying a neighbour\'s name and revision', () => {
    // As an older version saved it: the suggested words inside the neighbour's textStyle.
    const stamp = { id: 's1', by: 'Ben', at: 1000 };
    const saved = [{ type: 'action', content: [
      { type: 'text', text: 'He waits.', marks: [{ type: 'textStyle', attrs: { [AUTHOR_ATTR]: 'Ana', revision: 'Blue' } }] },
      { type: 'text', text: ' Runs.', marks: [{ type: 'suggestionInsert', attrs: stamp }, { type: 'textStyle', attrs: { [AUTHOR_ATTR]: 'Ana', revision: 'Blue' } }] },
    ] }];
    const state = setup(saved, { enabled: false, color: 'Blue', author: null });
    const accepted = state.apply(resolveSuggestionsTransaction(state, () => true, true)!);
    expect(runs(accepted.doc)).toEqual([['He waits.', 'Ana', 'Blue'], [' Runs.', null, null]]);
  });
});
