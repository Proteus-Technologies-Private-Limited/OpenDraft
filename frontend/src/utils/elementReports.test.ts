import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { elementReport, textReport } from './elementReports';
import type { ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, content: [{ type: 'text', text }], ...(attrs ? { attrs } : {}),
});

const input = (content: JSONContent[]): ReportInput => ({
  doc: { type: 'doc', content },
  characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
});

const script = input([
  { type: 'titlePage', attrs: { field: 'title', tpTitle: 'X' } },
  el('action', 'Cold open.'),
  el('sceneHeading', 'INT. KITCHEN - NIGHT', { sceneNumber: '4' }),
  el('action', 'Maya   waits.'),
  el('character', 'MAYA'),
  el('dialogue', 'You came back.'),
  el('sceneHeading', 'EXT. ROOF - DAY'),
  {
    type: 'dualDialogue',
    content: [
      { type: 'dualDialogueColumn', content: [el('character', 'MAYA'), el('dialogue', 'Now.')] },
      { type: 'dualDialogueColumn', content: [el('character', 'SAM'), el('dialogue', 'Not yet.')] },
    ],
  },
]);

describe('element report', () => {
  it('lists every printed element in order with its scene', () => {
    const table = elementReport(script);
    expect(table.columns).toHaveLength(4);
    expect(table.rows.map((r) => [r[1], r[3]])).toEqual([
      ['', 'Cold open.'],
      ['4', 'INT. KITCHEN - NIGHT'],
      ['4', 'Maya waits.'],
      ['4', 'MAYA'],
      ['4', 'You came back.'],
      ['2', 'EXT. ROOF - DAY'],
      ['2', 'MAYA'], ['2', 'Now.'], ['2', 'SAM'], ['2', 'Not yet.'],
    ]);
    expect(table.rows[0][0]).toBe(1);
  });

  it('adds an element number column when an element carries one', () => {
    const table = elementReport(input([el('sceneHeading', 'INT. A - DAY'), el('dialogue', 'Hi.', { elementNumber: '7' })]));
    expect(table.columns).toHaveLength(5);
    expect(table.rows[1][1]).toBe('7');
  });
});

describe('text report', () => {
  it('gives each scene its text in reading order, with a word count', () => {
    const table = textReport(script);
    expect(table.rows).toEqual([
      ['', '', 2, 'Cold open.'],
      ['4', 'INT. KITCHEN - NIGHT', 6, 'Maya waits.\nMAYA\nYou came back.'],
      ['2', 'EXT. ROOF - DAY', 5, 'MAYA\nNow.\nSAM\nNot yet.'],
    ]);
  });
});

describe('two-column AV scripts', () => {
  const cell = (side: string, ...content: JSONContent[]): JSONContent => ({ type: 'avCell', attrs: { side }, content });
  const av = input([
    el('sceneHeading', 'EXT. HARBOUR - DAWN'),
    {
      type: 'avBlock',
      content: [
        { type: 'avRow', content: [cell('video', el('avPara', 'Harbour at dawn.')), cell('audio', el('character', 'NARRATOR'), el('dialogue', 'The sea.'))] },
        { type: 'avRow', content: [cell('video', el('avShot', 'Close on a rope.')), cell('audio', el('avPara', 'Gulls.'))] },
      ],
    },
  ]);

  it('lists each paragraph, cue and line of the rows as its own element', () => {
    expect(elementReport(av).rows.map((r) => r[3])).toEqual([
      'EXT. HARBOUR - DAWN', 'Harbour at dawn.', 'NARRATOR', 'The sea.', 'Close on a rope.', 'Gulls.',
    ]);
  });

  it('keeps them apart in the Text Report', () => {
    expect(textReport(av).rows[0][3]).toBe('Harbour at dawn.\nNARRATOR\nThe sea.\nClose on a rope.\nGulls.');
  });
});

describe('pending suggestions', () => {
  it('reads the script without them, as the exporters do', () => {
    const doc = input([
      el('sceneHeading', 'INT. ROOM - DAY'),
      { type: 'action', content: [
        { type: 'text', text: 'She ' },
        { type: 'text', text: 'runs', marks: [{ type: 'suggestionDelete', attrs: { id: 's1' } }] },
        { type: 'text', text: 'walks', marks: [{ type: 'suggestionInsert', attrs: { id: 's2' } }] },
        { type: 'text', text: ' out.' },
      ] },
    ]);
    expect(textReport(doc).rows[0][3]).toBe('She runs out.');
    expect(elementReport(doc).rows[1][3]).toBe('She runs out.');
  });
});
