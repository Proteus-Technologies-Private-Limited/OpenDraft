import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { testExtensions, block } from '../test/screenplaySchema';
import { RevisionMark, RevisionTextStyle } from './extensions/RevisionMark';
import { InkAwareColor } from './extensions/InkAwareColor';
import { Authorship } from './extensions/Authorship';
import { revisionMarksPlugin, revisionOf, type RevisionConfig } from './revisionMarks';
import { AUTHOR_ATTR, authorColor, authorOf, authorsIn } from './authorship';

const schema = getSchema([...testExtensions, RevisionTextStyle, InkAwareColor, RevisionMark, Authorship]);

function setup(content: object[], config: RevisionConfig) {
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: 'doc', content }),
    plugins: [revisionMarksPlugin(() => config)],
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
