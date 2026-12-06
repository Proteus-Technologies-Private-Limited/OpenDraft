/**
 * Word Usage and Repeated Phrases: the words a script leans on, and the
 * phrases it says more than once.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { repeatedPhrasesReport, wordUsageReport, wordsOf } from './wordUsage';
import type { ReportInput } from './scriptReports';

const T = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const input = (...content: JSONContent[]): ReportInput => ({
  doc: { type: 'doc', content },
  characterProfiles: [{ name: 'ELLEN' } as never],
  tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS,
});

const SCRIPT = input(
  T('sceneHeading', 'INT. HARBOUR OFFICE - DAY'),
  T('action', 'Maya stares at the grey water. The grey water stares back.'),
  T('character', 'MAYA (V.O.)'),
  T('dialogue', 'The grey water never lies.'),
  T('character', 'SAM'),
  T('dialogue', 'Water is water, Maya.'),
  T('sceneHeading', 'EXT. LIGHTHOUSE - NIGHT'),
  T('action', 'Ellen climbs. The grey water below.'),
  T('transition', 'CUT TO:'),
);

describe('word usage', () => {
  it('counts the words the script leans on, by scene, dialogue and action, and who says them most', () => {
    const table = wordUsageReport(SCRIPT);
    const row = (word: string) => table.rows.find((r) => r[0] === word);
    expect(row('water')).toEqual(['water', 6, 2, 3, 3, 'SAM (2)']);
    expect(row('grey')).toEqual(['grey', 4, 2, 1, 3, 'MAYA (1)']);
    expect(row('stares')).toEqual(['stares', 2, 1, 0, 2, '']);
    expect(table.rows[0][0]).toBe('water');
  });

  it('leaves out common words, the characters’ names, headings, cues and transitions', () => {
    const words = wordUsageReport(SCRIPT).rows.map((r) => r[0]);
    for (const word of ['the', 'maya', 'ellen', 'sam', 'harbour', 'cut', 'never']) expect(words).not.toContain(word);
  });

  it('reads words by the language’s own breaks, lower-cased and without apostrophes or numbers', () => {
    expect(wordsOf("Don’t SHOUT — it's 3 a.m.!")).toEqual(['dont', 'shout', 'its', 'a.m']);
  });
});

describe('repeated phrases', () => {
  it('lists a phrase said more than once, as long as it goes, with its scenes', () => {
    const table = repeatedPhrasesReport(SCRIPT);
    expect(table.rows).toContainEqual(['the grey water', 4, '1, 2']);
    // Never a shorter piece that only comes inside it as often.
    expect(table.rows.map((r) => r[0])).not.toContain('grey water stares');
  });

  it('finds nothing in a script that never repeats itself', () => {
    expect(repeatedPhrasesReport(input(T('sceneHeading', 'INT. ROOM - DAY'), T('action', 'Once upon a time.'))).rows).toEqual([]);
  });
});
