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
