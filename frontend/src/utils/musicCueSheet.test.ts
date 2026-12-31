/**
 * The music cue sheet: what it reads back, what it points out, and what it sends.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  EMPTY_SHEET, cueWarnings, cuesFrom, formatClock, hasMusicCues, musicCueSheetReport, musicCueSheetTables, newCue, newHolder, newWriter, normalizeMusicCueSheet,
  notOnSheet, parseClock, withKnownDetails, withNameDone, type MusicCue,
} from './musicCueSheet';
import { musicInScript } from './clearanceReport';
import { reportToCsv, reportToPdf, reportsFor } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const writer = (name: string, share?: number) => ({ ...newWriter(), name, society: 'PRS', ...(share === undefined ? {} : { share }) });
const publisher = (name: string, share?: number) => ({ ...newHolder(), name, ...(share === undefined ? {} : { share }) });
const full = (more: Partial<MusicCue> = {}) => newCue({
  title: 'Night Drive', writers: [writer('Hale, Mira', 50)], publishers: [publisher('Small Room Music', 50)], origin: 'X', use: 'background', seconds: 83, ...more,
});

describe('times', () => {
  it.each([
    ['1:23', 83], ['83', 83], ['1:02:03', 3723], ['01:02:03:12', 3723], ['1:02:03;12', 3723], ['1:23.5', 84], ['1:23,4', 83], ['0:03.45', 3], ['0:59.5', 60], ['75:10', 4510], ['0', 0],
  ])('reads %s', (typed, seconds) => expect(parseClock(typed)).toBe(seconds));
  it('tells nothing typed from something that is not a time', () => {
    expect(parseClock('  ')).toBeUndefined();
    for (const typed of ['soon', '3.45', '3,45', '1:75', '1:70:00', '1:2:3:4:5', '120:10:12', '-1']) expect(parseClock(typed)).toBeNull();
  });
  it('writes them', () => {
    expect([formatClock(83), formatClock(3723), formatClock(5, true), formatClock(59.6)]).toEqual(['1:23', '1:02:03', '0:00:05', '1:00']);
  });
});

describe('reading a saved sheet', () => {
  it('is null when it holds nothing, and survives damage', () => {
    for (const bad of [null, undefined, 'x{', 3, [], {}, { cues: 'no', production: 4 }]) expect(normalizeMusicCueSheet(bad)).toBeNull();
    const [cue] = normalizeMusicCueSheet({ cues: [null, 'x', { title: 4, writers: [{ name: 'A', role: 'Z', share: 400 }, 7], origin: 'Q', use: 'loud', seconds: -4 }] })!.cues;
    expect(cue).toMatchObject({ title: '', origin: '', use: '', publishers: [] });
    expect(cue.writers).toHaveLength(1);
    expect(cue.writers[0]).toMatchObject({ name: 'A', role: '' });
    expect(cue.writers[0].share).toBeUndefined();
    expect(cue.seconds).toBeUndefined();
  });
  it('reads back what it saved, with what a newer version added', () => {
    const sheet = normalizeMusicCueSheet({ cues: [full()], production: { director: 'J. Okafor', seconds: 5400 }, later: 1 })!;
    expect(normalizeMusicCueSheet(JSON.stringify(sheet))).toEqual(sheet);
    expect(sheet).toMatchObject({ later: 1 });
  });
});

describe('what to look at', () => {
  it('says nothing about a finished cue', () => expect(cueWarnings(full())).toEqual([]));
  it('names what is missing', () => {
    expect(cueWarnings(newCue())).toEqual([expect.stringContaining('Title, Writers, Publishers, Origin, Use, and Length')]);
    expect(cueWarnings(full({ publishers: [], publishing: 'unpublished', writers: [writer('Hale, Mira', 100)] }))).toEqual([]);
  });
  it('adds up shares as one whole or two, once all are given', () => {
    const thirds = [33.33, 33.33, 33.33].map((n) => writer(`W${n}`, n));
    expect(cueWarnings(full({ writers: thirds, publishers: [publisher('P', 100)] }))).toEqual([]);
    expect(cueWarnings(full({ writers: [writer('A', 50)], publishers: [publisher('P', 40)] }))).toEqual([expect.stringContaining('90%')]);
    expect(cueWarnings(full({ writers: [writer('A', 50), writer('B')] }))).toEqual([]);
  });
  it('takes 200% only as 100% on each side', () => {
    expect(cueWarnings(full({ writers: [writer('A', 100), writer('B', 50)], publishers: [publisher('P', 50)] }))).toEqual([expect.stringContaining('200%')]);
    expect(cueWarnings(full({ writers: [writer('A', 60), writer('B', 40)], publishers: [publisher('P', 100)] }))).toEqual([]);
  });
  it('checks an ISRC and the running order', () => {
    expect(cueWarnings(full({ isrc: 'gb-abc-26-00001' }))).toEqual([]);
    expect(cueWarnings(full({ isrc: 'GB-26-1' }))).toHaveLength(1);
    expect(cueWarnings(full({ start: 10 }), full({ start: 20 }))).toEqual(['This cue starts before the one above it.']);
  });
});

it('fills in a writer already on the sheet', () => {
  const sheet = { ...EMPTY_SHEET, cues: [full({ writers: [{ ...writer('Hale, Mira'), ipi: '123' }] })] };
  expect(withKnownDetails({ ...newWriter(), name: 'Hale, Mira' }, sheet)).toMatchObject({ society: 'PRS', ipi: '123' });
  expect(withKnownDetails({ ...newWriter(), name: 'Hale, Mira', society: 'BMI' }, sheet)).toMatchObject({ society: 'BMI', ipi: '' });
});

it('looks a name up when it is finished, so a longer one never gets another company’s number', () => {
  const known = { ...publisher('Sony Music Publishing'), society: 'PRS', ipi: '123' };
  const typed = (name: string) => {
    const mine = publisher(name);
    const sheet = { ...EMPTY_SHEET, cues: [full({ publishers: [known] }), full({ publishers: [mine] })] };
    return withNameDone(sheet, mine.id).cues[1].publishers[0];
  };
  expect(typed('Sony Music Publishing (UK)')).toMatchObject({ society: '', ipi: '' });
  expect(typed('Sony Music Publishing')).toMatchObject({ society: 'PRS', ipi: '123' });
});

describe('music in the script', () => {
  const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
  const doc: JSONContent = { type: 'doc', content: [
    el('sceneHeading', 'INT. BAR - NIGHT'), el('action', 'The jukebox plays "Zebra Crossing".'),
    el('sceneHeading', 'EXT. ROAD - DAY'), el('action', 'The radio plays "Amber Road".'),
    el('sceneHeading', 'INT. CAR - DAY'), el('action', 'She hums along as "Zebra Crossing" plays on the radio.'),
  ] };
  const found = musicInScript({ doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS });
  it('comes in script order with its scenes', () => {
    expect(found.map(({ name, scenes }) => [name, scenes.map((s) => s.number)])).toEqual([['Zebra Crossing', ['1', '3']], ['Amber Road', ['2']]]);
    expect(cuesFrom([{ name: 'Tagged', scenes: [] }, ...found]).map((c) => [c.scene, c.title])).toEqual([['1', 'Zebra Crossing'], ['2', 'Amber Road'], ['3', 'Zebra Crossing'], ['', 'Tagged']]);
  });
  it('is offered until it is on the sheet, also once retitled', () => {
    const sheet = { ...EMPTY_SHEET, cues: [newCue({ title: 'Amber Road (live)', found: 'Amber Road' }), newCue({ title: 'ZEBRA CROSSING' })] };
    expect(notOnSheet(found, EMPTY_SHEET)).toHaveLength(2);
    expect(notOnSheet(found, sheet)).toEqual([]);
  });
});

describe('the sheet', () => {
  const sheet = normalizeMusicCueSheet({
    production: { director: 'J. Okafor', firstShown: '2027-02-01', seconds: 5400 },
    cues: [full({ start: 3600 }), full({ title: 'Old Air', publishers: [], publishing: 'publicDomain', use: 'featured', vocals: 'vocal' }), newCue({ title: '=SUM(A1)' })],
  })!;
  it('has a row for each cue, and only the columns that are used', () => {
    const table = musicCueSheetReport(sheet);
    expect(table.columns).toEqual(['No.', 'Title', 'Writers', 'Publishers', 'Origin', 'Use', 'Start', 'End', 'Length']);
    expect(table.columnShares).toHaveLength(table.columns.length);
    expect(table.rows[0]).toEqual([1, 'Night Drive', 'Hale, Mira (CA) · PRS · 50%', 'Small Room Music · 50%', 'Written for this production (X)', 'Background (B)', '1:00:00', '1:01:23', '1:23']);
    expect(table.rows[1].slice(3, 6)).toEqual(['Out of copyright', 'Written for this production (X)', 'Featured, heard by the characters (F)\nVocal']);
    expect(table.summary).toBe('Cues: 3 · Total music: 0:02:46');
  });
  it('says when it is not finished, and carries the production in the CSV', () => {
    const csv = reportToCsv(musicCueSheetReport(sheet));
    expect(csv).toContain('Details are missing from cues 3.');
    expect(csv).toContain('Director: J. Okafor');
    expect(csv).toContain("'=SUM(A1)");
  });
  it('prints as a PDF with the production first', async () => {
    const tables = musicCueSheetTables(sheet, 'Night Shift');
    expect(tables[0].rows.map(([label]) => label)).toEqual(['Title', 'Director', 'First shown', 'Running time', 'Total music']);
    expect((await reportToPdf(tables, 'Night Shift')).length).toBeGreaterThan(1000);
  });
  it('is listed for what is filmed or broadcast', () => {
    const listed = (scriptTypeGroup?: string) => reportsFor({ type: 'doc', content: [] }, { id: 'x', rules: {}, scriptTypeGroup } as never).some((r) => r.id === 'music-cue-sheet');
    expect([listed(), listed('TV'), listed('Audio'), listed('Stage'), listed('Prose')]).toEqual([true, true, true, false, false]);
    expect(hasMusicCues(null)).toBe(true);
  });
});
