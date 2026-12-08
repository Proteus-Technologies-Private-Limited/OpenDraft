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

describe('what counts as a word', () => {
  it('takes off a French elided article but keeps an English contraction whole, and lower-cases as English does', () => {
    expect(wordsOf("C'est l'homme. It's IT.")).toEqual(['est', 'homme', 'its', 'it']);
  });

  it('leaves parentheticals out: "beat" is a direction, not a word the script leans on', () => {
    const table = wordUsageReport(input(
      T('sceneHeading', 'INT. ROOM - DAY'),
      T('character', 'MAYA'), T('parenthetical', '(beat)'), T('dialogue', 'Listen.'),
      T('character', 'MAYA'), T('parenthetical', '(beat)'), T('dialogue', 'Listen.'),
    ));
    expect(table.rows.map((r) => r[0])).toEqual(['listen']);
  });

  it('leaves a name out only where it is written as one: a character HOPE leaves "hope" alone', () => {
    const table = wordUsageReport(input(
      T('sceneHeading', 'INT. ROOM - DAY'),
      T('character', 'HOPE'), T('dialogue', 'There is hope. No hope left.'),
      T('action', 'Hope leaves.'),
    ));
    expect(table.rows.find((r) => r[0] === 'hope')).toEqual(['hope', 2, 1, 2, 0, 'HOPE (2)']);
  });

  it('in a long script, leaves out the words in most passages, in any language', () => {
    const lines = Array.from({ length: 40 }, (_, i) => T('action', `Que la casa ${i % 5 ? 'azul' : 'roja'} que espera.`));
    const words = wordUsageReport(input(T('sceneHeading', 'INT. CASA - DÍA'), ...lines)).rows.map((r) => r[0]);
    expect(words).not.toContain('que');
    expect(words).not.toContain('casa');
    expect(words).toContain('roja');
  });

  it('keeps a word an English script overuses, however widely it is spread', () => {
    const lines = Array.from({ length: 32 }, (_, i) => T('action', i < 12 ? 'The phone buzzes on the table.' : `She looks out at the sea ${i}.`));
    const words = wordUsageReport(input(T('sceneHeading', 'INT. KITCHEN - DAY'), ...lines)).rows.map((r) => r[0]);
    expect(words).toEqual(expect.arrayContaining(['phone', 'buzzes', 'table']));
  });

  it('leaves a character’s name out in a script that has no capitals', () => {
    const words = wordUsageReport(input(
      T('sceneHeading', 'INT. घर - दिन'),
      T('action', 'राज दरवाज़ा खोलता है। राज दरवाज़ा बंद करता है।'),
      T('character', 'राज'),
      T('dialogue', 'दरवाज़ा फिर खुला।'),
    )).rows.map((r) => r[0]);
    expect(words).toContain('दरवाज़ा');
    expect(words).not.toContain('राज');
  });

  it('sums up only what the table lists', () => {
    expect(wordUsageReport(SCRIPT).summary).toBe('Words: 3 · Uses: 12');
  });
});

describe('repeated phrases, within a sentence', () => {
  it('never runs a phrase across the end of a sentence', () => {
    const phrases = repeatedPhrasesReport(input(
      T('sceneHeading', 'INT. ROOM - DAY'),
      T('action', 'She waits. Rain falls hard.'),
      T('action', 'She waits. Rain falls hard.'),
    )).rows.map((r) => r[0]);
    expect(phrases).toEqual(['rain falls hard']);
  });

  it('ends a sentence at the Urdu full stop', () => {
    const phrases = repeatedPhrasesReport(input(
      T('sceneHeading', 'INT. کمرہ - دن'),
      T('action', 'وہ انتظار کرتی ہے۔ بارش تیز ہوتی ہے۔'),
      T('action', 'وہ انتظار کرتی ہے۔ بارش تیز ہوتی ہے۔'),
    )).rows.map((r) => r[0]);
    expect(phrases).toEqual(expect.arrayContaining(['وہ انتظار کرتی ہے', 'بارش تیز ہوتی ہے']));
    expect(phrases.some((p) => String(p).includes('ہے بارش'))).toBe(false);
  });

  it('keeps up with a long script said twice over', () => {
    // About 120 pages of distinct sentences, then all of them again: every phrase in it repeats.
    const sentence = (i: number) => Array.from({ length: 12 }, (_, k) => `w${(i * 7919 + k * 104729) % 9973}`).join(' ');
    const half = Array.from({ length: 1500 }, (_, i) => T('action', `${sentence(i)}.`));
    const started = performance.now();
    repeatedPhrasesReport(input(T('sceneHeading', 'INT. ROOM - DAY'), ...half, ...half));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
