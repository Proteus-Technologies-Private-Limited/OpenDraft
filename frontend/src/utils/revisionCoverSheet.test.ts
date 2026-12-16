/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { coverSheetEntries, formatPageList } from './revisionCoverSheet';

const text = (s: string, revision?: string): JSONContent => ({
  type: 'text', text: s, ...(revision ? { marks: [{ type: 'textStyle', attrs: { revision } }] } : {}),
});
const block = (type: string, s: string, revision?: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type, attrs, content: [text(s, revision)],
});

describe('formatPageList', () => {
  it('joins runs of pages and keeps A-pages apart', () => {
    expect(formatPageList(['3', '5', '6', '7', '7A', '9'])).toBe('3, 5-7, 7A, 9');
    expect(formatPageList(['12A', '12B', '13'])).toBe('12A, 12B, 13');
    expect(formatPageList([])).toBe('');
  });
});

describe('coverSheetEntries', () => {
  const doc: JSONContent = {
    type: 'doc',
    content: [
      block('sceneHeading', 'INT. KITCHEN - DAY', undefined, { sceneNumber: '41' }),
      block('action', 'Toast burns.', 'Blue'),
      block('sceneHeading', 'EXT. YARD - DAY', 'Pink', { sceneNumber: '42A' }),
      block('action', 'A dog waits.'),
      block('sceneHeading', 'INT. ATTIC - NIGHT', 'Pink', { sceneNumber: '43' }),
      block('action', 'Dust everywhere.', 'Pink'),
      block('sceneHeading', 'OMITTED', '2nd Blue', { sceneNumber: '44', omitted: true }),
      block('sceneHeading', 'INT. HALL - DAY', 'Blue', { sceneNumber: '45' }),
      block('action', 'Half new.', 'Blue'),
      block('action', 'Half old.'),
    ],
  };
  const pages = [
    { label: '2', colors: ['Blue'] },
    { label: '3', colors: ['Blue', 'Pink'] },
    { label: '3A', colors: ['Pink'] },
    { label: '5', colors: ['2nd Blue'] },
  ];

  it('lists each revision once, in sequence order, with its pages and scenes', () => {
    const entries = coverSheetEntries(doc, pages, { sceneNumbersVisible: true });
    expect(entries.map((e) => e.color)).toEqual(['Blue', 'Pink', 'Double Blue']);
    const [blue, pink, double] = entries;
    expect(blue.pages).toEqual(['2', '3']);
    // A retyped heading over old text is a changed scene, not a new one.
    expect(blue.newScenes).toEqual([]);
    expect(pink.pages).toEqual(['3', '3A']);
    expect(pink.newScenes).toEqual([
      { number: '42A', heading: 'EXT. YARD - DAY' },
      { number: '43', heading: 'INT. ATTIC - NIGHT' },
    ]);
    expect(double.pages).toEqual(['5']);
    expect(double.omittedScenes).toEqual([{ number: '44', heading: 'OMITTED' }]);
  });

  it('leaves numbers off while scene numbers are hidden', () => {
    const [, pink] = coverSheetEntries(doc, pages, { sceneNumbersVisible: false });
    expect(pink.newScenes[0]).toEqual({ number: '', heading: 'EXT. YARD - DAY' });
  });
});
