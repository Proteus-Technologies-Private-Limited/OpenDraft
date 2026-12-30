import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { EMPTY_SCENE_DETAILS, readSceneDetails, withToneNote } from './sceneDetails';
import { toneMeetingParts, toneMeetingReport } from './toneMeetingReport';
import type { ReportInput } from './scriptReports';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const input = (...content: JSONContent[]): ReportInput => ({
  doc: { type: 'doc', content }, tags: [], tagCategories: [], characterProfiles: [], timing: DEFAULT_TIMING_OPTIONS,
});

describe('a scene’s tone notes', () => {
  it('are set, kept through a file, and cleared when blank', () => {
    const d = withToneNote(withToneNote(EMPTY_SCENE_DETAILS, 'matters', ' She lies \n to him '), 'keep', 'The pause');
    expect(d.toneNotes).toEqual({ matters: 'She lies \n to him', keep: 'The pause' });
    expect(readSceneDetails(JSON.stringify(d))).toEqual(d);
    expect(withToneNote(d, 'keep', 'The pause ')).toBe(d);
    expect(readSceneDetails(withToneNote(withToneNote(d, 'matters', ''), 'keep', ' '))).toBe(EMPTY_SCENE_DETAILS);
  });

  it('drop anything malformed when read back', () => {
    expect(readSceneDetails({ toneNotes: { tone: 'Dry', keep: 3, matters: ' ', mood: 'x' } }).toneNotes).toEqual({ tone: 'Dry' });
    expect(readSceneDetails({ toneNotes: ['Dry'] })).toBe(EMPTY_SCENE_DETAILS);
  });
});

describe('the Tone Meeting report', () => {
  const kitchen = T('sceneHeading', 'INT. KITCHEN - DAY', { sceneNumber: '4A', synopsis: 'Maya\nleaves', sceneDetails: { toneNotes: { matters: 'She lies', tone: 'Quiet, not sad' } } });
  const quay = T('sceneHeading', 'EXT. QUAY - NIGHT');

  it('lists every scene in order, with room for the ones without notes', () => {
    const table = toneMeetingReport(input(kitchen, T('action', 'Rain.'), quay));
    expect(table.columns).toEqual(['Scene', 'Heading', 'Synopsis', 'What matters', 'Tone', 'What not to lose']);
    expect(table.rows).toEqual([
      ['4A', 'INT. KITCHEN - DAY', 'Maya leaves', 'She lies', 'Quiet, not sad', ''],
      ['2', 'EXT. QUAY - NIGHT', '', '', '', ''],
    ]);
    expect(table.columnShares).toHaveLength(table.columns.length);
    expect(table.summary).toBe('2 scenes · With notes: 1');
    expect(table.notes).toBeUndefined();
  });

  it('can be narrowed to the scenes with notes, once only some have them', () => {
    const script = input(kitchen, quay);
    expect(toneMeetingParts(script).map((p) => p.id)).toEqual(['noted']);
    expect(toneMeetingReport({ ...script, part: 'noted' }).rows.map((r) => r[0])).toEqual(['4A']);
    expect(toneMeetingParts(input(kitchen))).toEqual([]);
    expect(toneMeetingParts(input(quay))).toEqual([]);
  });

  it('leaves out the synopsis column when no scene has one, and says where notes are written', () => {
    const table = toneMeetingReport(input(quay));
    expect(table.columns).not.toContain('Synopsis');
    expect(table.columnShares).toHaveLength(table.columns.length);
    expect(table.notes?.[0]).toContain('Scene Details');
  });
});
