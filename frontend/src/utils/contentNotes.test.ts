import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { BUILT_IN_REPORTS, type ReportInput, type ReportNote } from './scriptReports';
import { markedAdvice, readContentMarks } from './contentNotes';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const el = (type: string, text: string, noteId?: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, ...(attrs ? { attrs } : {}),
  content: [{ type: 'text', text, marks: noteId ? [{ type: 'scriptNote', attrs: { noteId } }] : [] }],
});
const note = (id: string, contentMarks?: string[], more: Partial<ReportNote> = {}): ReportNote =>
  ({ id, content: '', createdAt: '2026-12-24T10:00:00Z', anchorText: `on ${id}`, contentMarks, ...more });

const doc: JSONContent = {
  type: 'doc',
  content: [
    el('action', 'A shot in the dark.', 'before'),
    el('sceneHeading', 'INT. BAR - NIGHT', undefined, { sceneNumber: '4' }),
    el('action', 'He hits him.', 'fight'),
    el('action', 'She drinks alone.', 'plain'),
    el('sceneHeading', 'EXT. GRAVE - DAY', undefined, { sceneNumber: '7A' }),
    el('action', 'They bury her, and fight again.', 'grave'),
  ],
};
const notes = [
  note('gone', ['suicide']),
  note('grave', ['grief', 'violence'], { content: 'Funeral', resolved: true, resolvedBy: 'Ann', resolvedAt: '2026-12-25T09:00:00Z' }),
  note('fight', ['portrayal', 'violence', 'from-a-newer-version'], { content: 'Is the accent a cliché?', author: 'Sam' }),
  note('plain'),
  note('before', ['violence']),
];
const build = (more: Partial<ReportInput> = {}) => BUILT_IN_REPORTS.find((r) => r.id === 'content-notes')!.build({
  doc, notes, tags: [], tagCategories: [], characterProfiles: [], timing: DEFAULT_TIMING_OPTIONS, ...more,
});

describe('content marks on notes', () => {
  it('reads known marks in a fixed order and nothing else', () => {
    expect(readContentMarks(['portrayal', 'grief', 'x', 'sex', 'sex'])).toEqual(['sex', 'grief', 'portrayal']);
    expect(readContentMarks(undefined)).toEqual([]);
    expect(readContentMarks('violence')).toEqual([]);
  });

  it('offers Book Details the warnings on text still in the script, never a portrayal to check', () => {
    expect(markedAdvice(doc, notes)).toEqual(['violence', 'grief']);
  });
});

describe('the Content and Sensitivity Notes report', () => {
  it('lists marked notes in script order, with cut text last, and says where each warning is', () => {
    const table = build();
    expect(table.columns).toEqual(['Scene', 'Heading', 'Content warnings', 'On', 'Comment', 'From', 'Status']);
    expect(table.rows).toEqual([
      ['', 'Not in a scene', 'Extreme violence', 'on before', '', '', 'Open'],
      ['4', 'INT. BAR - NIGHT', 'Extreme violence, Portrayal to check', 'on fight', 'Is the accent a cliché?', 'Sam', 'Open'],
      ['7A', 'EXT. GRAVE - DAY', 'Extreme violence, Death and grief', 'on grave', 'Funeral', '', expect.stringContaining('Ann')],
      ['', 'Text no longer in the script', 'Suicide', 'on gone', '', '', 'Open'],
    ]);
    expect(table.summary).toBe('Extreme violence (Scene 4, 7A); Death and grief (Scene 7A); Portrayal to check (Scene 4)');
  });

  it('says how to mark content when nothing is marked', () => {
    const table = build({ notes: [note('plain')] });
    expect(table.rows).toEqual([]);
    expect(table.summary).toContain('Add a content warning');
  });
});
