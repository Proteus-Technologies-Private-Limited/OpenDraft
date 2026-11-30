import { describe, expect, it, vi } from 'vitest';

vi.mock('./authedFetch', () => ({ authedFetch: vi.fn() }));
vi.mock('./api', () => ({ handleNonOkResponse: vi.fn() }));
vi.mock('../config', () => ({ getApiBase: () => 'https://open-draft.com/api' }));
const { readerBlocks, readerLink } = await import('./readerCopies');

const el = (type: string, text: string, marks?: unknown[]) => ({ type, content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

describe('reader copies', () => {
  it('sends only what a reader sees: printing paragraphs as plain text, side-by-side speeches in turn', () => {
    const doc = {
      type: 'doc',
      _notes: [{ id: 'n1', content: 'private' }],
      content: [
        { type: 'titlePage', attrs: { field: 'title' }, content: [{ type: 'text', text: 'PILOT' }] },
        el('sceneHeading', 'INT. KITCHEN - NIGHT'),
        el('action', 'Maya grips the knife.', [{ type: 'scriptNote', attrs: { noteId: 'n1' } }]),
        el('action', '   '),
        {
          type: 'dualDialogue',
          content: [
            { type: 'dualDialogueColumn', content: [el('character', 'MAYA'), el('dialogue', 'Now.')] },
            { type: 'dualDialogueColumn', content: [el('character', 'SAM'), el('dialogue', 'Not yet.')] },
          ],
        },
      ],
    };
    expect(readerBlocks(doc as never)).toEqual([
      { type: 'sceneHeading', text: 'INT. KITCHEN - NIGHT' },
      { type: 'action', text: 'Maya grips the knife.' },
      { type: 'character', text: 'MAYA' },
      { type: 'dialogue', text: 'Now.' },
      { type: 'character', text: 'SAM' },
      { type: 'dialogue', text: 'Not yet.' },
    ]);
  });

  it('reads an AV script row by row, the video cell then the audio cell', () => {
    const cell = (side: string, ...content: unknown[]) => ({ type: 'avCell', attrs: { side }, content });
    const doc = {
      type: 'doc',
      content: [{
        type: 'avBlock',
        content: [
          { type: 'avRow', content: [cell('video', el('avShot', 'WIDE: the harbour'), { type: 'avImage', attrs: { src: 'x' } }), cell('audio', el('avPara', 'NARRATOR: Dawn.'))] },
          { type: 'avRow', content: [cell('video', el('avDirection', 'Slow push in')), cell('audio', el('avPara', 'Gulls.'))] },
        ],
      }],
    };
    expect(readerBlocks(doc as never)).toEqual([
      { type: 'avShot', text: 'WIDE: the harbour' },
      { type: 'avPara', text: 'NARRATOR: Dawn.' },
      { type: 'avDirection', text: 'Slow push in' },
      { type: 'avPara', text: 'Gulls.' },
    ]);
  });

  it('links to the web app on the server the API is on', () => {
    expect(readerLink('abc')).toBe('https://open-draft.com/read/abc');
    expect(readerLink('abc', 'https://draft.example.org/studio/api')).toBe('https://draft.example.org/studio/read/abc');
    expect(readerLink('abc', '/api', 'http://localhost:8008')).toBe('http://localhost:8008/read/abc');
  });
});
