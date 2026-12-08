import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { computeCharacterPresence, computePacingData, parseHeading, sortPresence } from './scriptStatistics';

describe('parseHeading', () => {
  it('splits prefix, location and time', () => {
    expect(parseHeading('INT. KITCHEN - DAY')).toEqual({ prefix: 'INT.', location: 'KITCHEN', timeOfDay: 'DAY' });
  });

  it('reads the time before a year or note in brackets', () => {
    expect(parseHeading("INT.  WILL'S BEDROOM - NIGHT (1973)")).toEqual({
      prefix: 'INT.', location: "WILL'S BEDROOM", timeOfDay: 'NIGHT',
    });
    expect(parseHeading('EXT. BLOOM BACK YARD - NIGHT [CONTINUOUS]').timeOfDay).toBe('NIGHT');
    expect(parseHeading('EXT. FIELD - DAY (FLASHBACK) (1950)').location).toBe('FIELD');
  });

  it('keeps brackets that are part of the location', () => {
    expect(parseHeading('INT. A.P. NEWSROOM (PARIS) - DAY')).toEqual({
      prefix: 'INT.', location: 'A.P. NEWSROOM (PARIS)', timeOfDay: 'DAY',
    });
  });

  it('leaves the time empty when there is none', () => {
    expect(parseHeading('EXT. OUTSIDE LA RUE 14°').timeOfDay).toBe('');
  });

  it('knows the EST. prefix', () => {
    expect(parseHeading('EST. CITY - DAY')).toEqual({
      prefix: 'EST.', location: 'CITY', timeOfDay: 'DAY',
    });
  });

  it('does not read a prefix out of the end of a word', () => {
    expect(parseHeading('FOREST CLEARING - NIGHT')).toEqual({
      prefix: '', location: 'FOREST CLEARING', timeOfDay: 'NIGHT',
    });
    expect(parseHeading('THE WEST WING - DAY').location).toBe('THE WEST WING');
    expect(parseHeading('GUEST ROOM - LATER').location).toBe('GUEST ROOM');
    expect(parseHeading('PRINT SHOP - DAY').location).toBe('PRINT SHOP');
    expect(parseHeading('NEXT DOOR - NIGHT').location).toBe('NEXT DOOR');
  });
});


describe('parseHeading with SmartType lists', () => {
  const prefixes = ['DREAM SEQUENCE: ', 'FLASHBACK: ', '[PAST]+ ', 'INT. DREAM: '];

  it.each([
    'DREAM SEQUENCE: INT. CASTLE - NIGHT',
    'DREAM SEQUENCE: FLASHBACK: INT. CASTLE - NIGHT',
    '[PAST]+ EXT. CASTLE - NIGHT',
    'INT. DREAM: INT. CASTLE - NIGHT',
  ])('strips chained prefixes from %s', (text) => {
    expect(parseHeading(text, prefixes).location).toBe('CASTLE');
    expect(parseHeading(text, prefixes).timeOfDay).toBe('NIGHT');
  });

  it.each(['INT. ROOM. NOON', 'DREAM SEQUENCE: INT. ROOM. NOON (1973)', 'EXT. ROOM - NOON'])('reads saved times in %s', (text) => {
    expect(parseHeading(text, prefixes, ['NOON'])).toMatchObject({ location: 'ROOM', timeOfDay: 'NOON' });
  });

  it('treats custom time punctuation literally', () => {
    expect(parseHeading('INT. ROOM. MID.[NIGHT]+', prefixes, ['MID.[NIGHT]+']))
      .toMatchObject({ location: 'ROOM', timeOfDay: 'MID.[NIGHT]+' });
    expect(parseHeading('INT. ROOM. MIDxNIGHTTT', prefixes, ['MID.[NIGHT]+']).timeOfDay).toBe('');
  });

  it('does not change dot-separated time parsing for callers without saved times', () => {
    expect(parseHeading('INT. ROOM. NOON')).toEqual({ prefix: 'INT.', location: 'ROOM. NOON', timeOfDay: '' });
  });
});

describe('character presence', () => {
  const T = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
  const scene = (n: number, ...lines: Array<[string, string]>) => [
    T('sceneHeading', `INT. ROOM ${n} - DAY`), ...lines.flatMap(([who, said]) => [T('character', who), T('dialogue', said)]),
  ];
  const doc: JSONContent = {
    type: 'doc',
    content: [
      ...scene(1, ['COP', 'Stop.']),
      ...scene(2, ['MAYA', 'One two three.'], ['MAYA (V.O.)', 'Four.'], ['COP', 'Go.']),
      ...scene(3),
      ...scene(4, ['ZED', 'Hi.']),
      ...scene(5),
      ...scene(6, ['MAYA', 'Back.'], ['ZED', 'Bye.']),
    ],
  };

  it('counts each character’s speeches and words in every scene, and where they drop out longest', () => {
    const maya = computeCharacterPresence(doc, []).find((e) => e.name === 'MAYA')!;
    expect(maya.speeches).toEqual([0, 2, 0, 0, 0, 1]);
    expect(maya.words).toEqual([0, 4, 0, 0, 0, 1]);
    expect([maya.first, maya.last]).toEqual([1, 5]);
    // Scenes 3 to 5 (indexes 2–4) without a line.
    expect(maya.longestAbsence).toEqual({ from: 2, length: 3 });
    const zed = computeCharacterPresence(doc, []).find((e) => e.name === 'ZED')!;
    expect(zed.longestAbsence).toEqual({ from: 4, length: 1 });
    // Scenes 1 and 2, one after the other: never absent in between.
    expect(computeCharacterPresence(doc, []).find((e) => e.name === 'COP')!.longestAbsence).toBeNull();
  });

  it('lists by most scenes, ties by who speaks first, as before', () => {
    expect(computeCharacterPresence(doc, []).map((e) => e.name)).toEqual(['COP', 'MAYA', 'ZED']);
  });

  it('breaks a full tie by who speaks first, not by name, except in Name order', () => {
    const tied: JSONContent = { type: 'doc', content: [...scene(1, ['ZED', 'Hi.'], ['ADA', 'Yo.'])] };
    const entries = computeCharacterPresence(tied, []);
    expect(entries.map((e) => e.name)).toEqual(['ZED', 'ADA']);
    for (const order of ['first', 'last', 'dialogue'] as const) {
      expect(sortPresence(entries, order).map((e) => e.name)).toEqual(['ZED', 'ADA']);
    }
    expect(sortPresence(entries, 'name').map((e) => e.name)).toEqual(['ADA', 'ZED']);
  });

  it('sorts by first and last appearance, by dialogue and by name', () => {
    const entries = computeCharacterPresence(doc, []);
    expect(sortPresence(entries, 'first').map((e) => e.name)).toEqual(['COP', 'MAYA', 'ZED']);
    expect(sortPresence(entries, 'last').map((e) => e.name)).toEqual(['MAYA', 'ZED', 'COP']);
    expect(sortPresence(entries, 'dialogue').map((e) => e.name)).toEqual(['MAYA', 'COP', 'ZED']);
    expect(sortPresence(entries, 'name').map((e) => e.name)).toEqual(['COP', 'MAYA', 'ZED']);
  });
});

describe('scene numbers on the charts', () => {
  const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });

  it('are the numbers the editor shows: locked numbers kept, an empty heading counted', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        T('sceneHeading', 'INT. A - DAY'),
        { type: 'sceneHeading', content: [] },
        T('sceneHeading', 'INT. B - DAY', { sceneNumber: '12A' }),
        T('sceneHeading', 'INT. C - DAY', { sceneNumber: ' ' }),
      ],
    };
    expect(computePacingData(doc).map((s) => [s.sceneIndex, s.number])).toEqual([[0, '1'], [1, '2'], [2, '12A'], [3, '4']]);
  });
});
