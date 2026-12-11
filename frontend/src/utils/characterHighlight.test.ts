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

  it('keeps the writer\'s text colour on a highlighted line when text colours are on', () => {
    const out = highlightCharacterLines(doc, ['TOM'], { clean: false });
    expect(out.content![6].content![0].marks).toEqual([
      { type: 'textStyle', attrs: { color: '#0000ff', fontFamily: 'Courier Prime' } },
      { type: 'highlight', attrs: { color: characterHighlightColor(0) } },
    ]);
  });

  it('reaches into AV script cells, both to highlight and to clean', () => {
    const av: JSONContent = { type: 'doc', content: [{
      type: 'avBlock', content: [{ type: 'avRow', content: [
        { type: 'avCell', content: [block('action', 'Wide shot.', [{ type: 'highlight', attrs: { color: '#ff0000' } }])] },
        { type: 'avCell', content: [block('character', 'MAYA'), block('dialogue', 'Hi.')] },
      ] }],
    }] };
    const [video, audio] = highlightCharacterLines(av, ['MAYA'], { clean: true }).content![0].content![0].content!;
    expect(highlightOf(video.content![0])).toBeNull();
    expect(audio.content!.map(highlightOf)).toEqual([characterHighlightColor(0), characterHighlightColor(0)]);
  });

  it('matches a name however it is written', () => {
    const out = highlightCharacterLines(doc, ['maya (cont\'d)'], { clean: false });
    expect(highlightOf(out.content![1])).toBe(characterHighlightColor(0));
  });
  it('carries a cue\'s highlight past a note or section, which never prints', () => {
    const d: JSONContent = { type: 'doc', content: [
      block('character', 'MAYA'), block('note', 'Fix this'), block('section', 'Act two'), block('dialogue', 'Hi.'),
    ] };
    const out = highlightCharacterLines(d, ['MAYA'], { clean: false });
    expect(out.content!.map(highlightOf)).toEqual([characterHighlightColor(0), null, null, characterHighlightColor(0)]);
  });

  it('reads cue names from the document before inline numbers were written in', () => {
    const before: JSONContent = { type: 'doc', content: [block('character', 'MAYA'), block('dialogue', 'Hi.')] };
    const numbered: JSONContent = { type: 'doc', content: [block('character', '1 MAYA'), block('dialogue', '2 Hi.')] };
    const out = highlightCharacterLines(numbered, ['MAYA'], { clean: false, cues: before });
    expect(out.content!.map(highlightOf)).toEqual([characterHighlightColor(0), characterHighlightColor(0)]);
    expect(out.content![0].content![0].text).toBe('1 MAYA');
  });
});
