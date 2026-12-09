import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { characterHighlightColor, highlightCharacterLines } from './characterHighlight';

const block = (type: string, text: string, marks?: JSONContent['marks']): JSONContent =>
  ({ type, content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

const highlightOf = (node: JSONContent | undefined) =>
  node?.content?.[0]?.marks?.find((m) => m.type === 'highlight')?.attrs?.color ?? null;

const doc: JSONContent = {
  type: 'doc',
  content: [
    block('sceneHeading', 'INT. KITCHEN - NIGHT'),
    block('character', 'MAYA (V.O.)'),
    block('parenthetical', '(quietly)'),
    block('dialogue', 'Is anyone there?'),
    block('action', 'Silence.', [{ type: 'highlight', attrs: { color: '#ff0000' } }]),
    block('character', 'TOM'),
    block('dialogue', 'Only me.', [{ type: 'textStyle', attrs: { color: '#0000ff', fontFamily: 'Courier Prime' } }]),
    {
      type: 'dualDialogue',
      content: [
        { type: 'dualDialogueColumn', content: [block('character', 'TOM'), block('dialogue', 'Hello.')] },
        { type: 'dualDialogueColumn', content: [block('character', 'MAYA'), block('dialogue', 'Hi.')] },
      ],
    },
  ],
};

describe('highlighting characters\' lines', () => {
  it('marks a character\'s cue, parenthetical and dialogue, whatever the extension, in their colour', () => {
    const out = highlightCharacterLines(doc, ['MAYA'], { clean: false });
    const maya = characterHighlightColor(0);
    expect(out.content!.slice(1, 4).map(highlightOf)).toEqual([maya, maya, maya]);
    expect(highlightOf(out.content![0])).toBeNull();
    // The writer's own highlight elsewhere is kept, and TOM is left alone.
    expect(highlightOf(out.content![4])).toBe('#ff0000');
    expect(highlightOf(out.content![6])).toBeNull();
  });

  it('gives each character the colour of its place in the order chosen, in dual dialogue too', () => {
    const out = highlightCharacterLines(doc, ['TOM', 'MAYA'], { clean: false });
    const [left, right] = out.content![7].content!;
    expect(left.content!.map(highlightOf)).toEqual([characterHighlightColor(0), characterHighlightColor(0)]);
    expect(right.content!.map(highlightOf)).toEqual([characterHighlightColor(1), characterHighlightColor(1)]);
  });

  it('drops the writer\'s colours in a clean copy, keeping the rest of the style', () => {
    const out = highlightCharacterLines(doc, ['MAYA'], { clean: true });
    expect(highlightOf(out.content![4])).toBeNull();
    expect(out.content![6].content![0].marks).toEqual([{ type: 'textStyle', attrs: { fontFamily: 'Courier Prime' } }]);
  });

  it('leaves the document it was given unchanged', () => {
    const before = JSON.stringify(doc);
    highlightCharacterLines(doc, ['MAYA', 'TOM'], { clean: true });
    expect(JSON.stringify(doc)).toBe(before);
  });
});
