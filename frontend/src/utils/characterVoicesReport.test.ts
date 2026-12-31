/**
 * The Character Voices report: two characters' lines side by side, how long
 * their sentences are, and the words only one of them uses.
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { reportsFor, type ReportInput } from './scriptReports';
import { characterVoicesReport, sentencesOf, voicePair, voiceSpeakers } from './characterVoicesReport';

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const say = (name: string, ...lines: string[]) => [T('character', name), ...lines.map((l) => T(l.startsWith('(') ? 'parenthetical' : 'dialogue', l))];
const input = (content: JSONContent[], more: Partial<ReportInput> = {}): ReportInput => ({
  doc: { type: 'doc', content }, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, ...more,
});

const script = [
  T('sceneHeading', 'INT. KITCHEN - DAY'),
  ...say('MAYA', 'I ain’t going back there, Joe.', '(beat)', 'Ain’t no way.'),
  ...say('JOE (O.S.)', 'Perhaps we should talk.'),
  T('action', 'She leaves.'),
  T('sceneHeading', 'EXT. ROAD - NIGHT'),
  ...say("MAYA (CONT'D)", 'We should go.'),
  ...say('COP', 'Stop.'),
];
const row = (table: ReturnType<typeof characterVoicesReport>, label: string) => table.rows.find((r) => r[0] === label)!.slice(1);

describe('the Character Voices report', () => {
  const table = characterVoicesReport(input(script));

  it('compares the two with the most to say, speech by cue', () => {
    expect(table.columns.slice(1)).toEqual(['MAYA', 'JOE']);
    expect(row(table, 'Speeches')).toEqual([2, 1]);
    expect(row(table, 'Words')).toEqual([12, 4]);
    expect(row(table, 'Words per speech')).toEqual([6, 4]);
  });

  it('measures sentences', () => {
    expect(row(table, 'Words per sentence')).toEqual([4, 4]);
    expect(row(table, 'Longest sentence, in words')).toEqual([6, 4]);
  });

  it('lists the words only one of them uses, as written, without names', () => {
    expect(row(table, 'Words only this character uses')).toEqual([
      "ain't (2), back, go, going, i, no, there, way", 'perhaps, talk',
    ]);
  });

  it('sets their lines side by side, scene by scene', () => {
    expect(table.rows.slice(6)).toEqual([
      ['1. INT. KITCHEN - DAY', 'I ain’t going back there, Joe. Ain’t no way.', 'Perhaps we should talk.'],
      ['2. EXT. ROAD - NIGHT', 'We should go.', ''],
    ]);
  });

  it('compares the two that were chosen, and replaces one who no longer speaks', () => {
    expect(characterVoicesReport(input(script, { voicePair: ['COP', 'MAYA'] })).columns.slice(1)).toEqual(['COP', 'MAYA']);
    const speakers = voiceSpeakers({ type: 'doc', content: script });
    expect(speakers).toEqual(['MAYA', 'JOE', 'COP']);
    expect(voicePair(speakers, ['GONE', 'MAYA'])).toEqual(['JOE', 'MAYA']);
  });

  it('leaves out omitted scenes, lyrics and suggested text, and reads dual dialogue', () => {
    const column = (nodes: JSONContent[]) => ({ type: 'dualDialogueColumn', content: nodes });
    const suggested = { type: 'dialogue', content: [{ type: 'text', text: 'Hi.' }, { type: 'text', text: ' Really?', marks: [{ type: 'suggestionInsert' }] }] };
    const result = characterVoicesReport(input([
      T('sceneHeading', 'INT. BAR - DAY', { omitted: true }), ...say('A', 'Gone.'),
      T('sceneHeading', 'INT. CAR - DAY'),
      { type: 'dualDialogue', content: [column([T('character', 'A'), suggested]), column(say('B', 'Hey.'))] },
      T('character', 'A'), T('lyrics', 'La la la'),
    ]));
    expect(result.rows.slice(6)).toEqual([['2. INT. CAR - DAY', 'Hi.', 'Hey.']]);
  });

  it('keeps lines before the first scene, and counts the words it does not list', () => {
    const many = Array.from({ length: 45 }, (_, i) => `w${String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26))}`).join(' ');
    const result = characterVoicesReport(input([...say('A', many), ...say('B', 'No.')]));
    expect(result.rows[6][0]).toBe('Before the first scene');
    expect(String(result.rows[5][1])).toMatch(/, \+5$/);
  });

  it('says what is missing when fewer than two characters speak', () => {
    const result = characterVoicesReport(input(say('A', 'Alone.')));
    expect(result.rows).toEqual([]);
    expect(result.summary).toMatch(/Two characters need dialogue/);
  });

  it('is in the list of reports', () => {
    expect(reportsFor({ type: 'doc', content: script }, 'x').some((r) => r.id === 'character-voices')).toBe(true);
  });
});

describe('sentencesOf', () => {
  it('reads titles, pauses, numbers and interruptions as one sentence', () => {
    expect(sentencesOf('Mr. Hale is here. I... don’t know. It costs 3.5 million! “Really?” he said -- What?!'))
      .toEqual(['Mr. Hale is here.', 'I... don’t know.', 'It costs 3.5 million!', '“Really?”', 'he said -- What?!']);
    expect(sentencesOf('...')).toEqual([]);
    expect(sentencesOf('मैं यहाँ हूँ। तुम कहाँ हो?')).toHaveLength(2);
  });
});
