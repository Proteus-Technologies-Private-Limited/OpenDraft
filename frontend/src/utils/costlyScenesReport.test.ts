/** Costly Scenes: which scenes are listed and why, from tags, headings and what is not tagged yet. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { block, testSchema } from '../test/screenplaySchema';
import { DEFAULT_TAG_CATEGORIES, type TagItem } from '../stores/editorStore';
import { costlyScenesParts, costlyScenesReport, untaggedCosts } from './costlyScenesReport';
import { reportsFor, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { findTagSuggestions } from './tagSuggestions';

const tag = (id: string, categoryId: string, name: string): TagItem => ({
  id, categoryId, name, text: name, notes: '', sceneId: null, elementType: 'action', createdAt: '',
});
const tagged = (text: string, tagId: string) => ({ type: 'text', text, marks: [{ type: 'productionTag', attrs: { tagId } }] });
const heading = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({ ...block('sceneHeading', text), attrs });
const input = (content: JSONContent[], more: Partial<ReportInput> = {}): ReportInput =>
  ({ doc: { type: 'doc', content }, characterProfiles: [], tags: [], tagCategories: DEFAULT_TAG_CATEGORIES, timing: DEFAULT_TIMING_OPTIONS, ...more });
/** Each row as "scene: reasons | crowds | stunts | effects | vehicles | night | one-off". */
const list = (report: ReportInput) => costlyScenesReport(report).rows.map((row) => `${row[0]}: ${row.slice(3).join(' | ')}`);
const withUntagged = (content: JSONContent[], tags: TagItem[] = []): ReportInput => {
  const doc = testSchema.nodeFromJSON({ type: 'doc', content });
  return input(content, {
    tags, untagged: untaggedCosts(doc, findTagSuggestions({ doc, tags, tagCategories: DEFAULT_TAG_CATEGORIES, dismissed: [], english: true })),
  });
};

describe('costly scenes', () => {
  it('lists the scenes with a costly tag under its kind, and leaves the other tags out', () => {
    const tags = [
      tag('a', 'extras', 'Wedding guests'), tag('b', 'stunts', 'High fall'), tag('c', 'vfx', 'Dragon'), tag('d', 'mechanical-fx', 'Rain rig'),
      tag('e', 'vehicles', 'Ambulance'), tag('f', 'props', 'Knife'),
    ];
    expect(list(input([
      heading('INT. HALL - DAY'), block('action', tagged('Guests', 'a'), ' and a ', tagged('dragon', 'c'), ' in the ', tagged('rain', 'd'), '.'),
      heading('INT. ROOM - DAY'), block('action', 'A ', tagged('knife', 'f'), '.'),
      heading('INT. HALL - DAY'), block('action', 'She ', tagged('falls', 'b'), ' on the ', tagged('ambulance', 'e'), '.'),
      heading('INT. ROOM - DAY'), block('action', 'Quiet.'),
    ], { tags }))).toEqual(['1: 2 | Wedding guests |  | Dragon, Rain rig |  |  | ', '3: 2 |  | High fall |  | Ambulance |  | ']);
  });

  it('takes a night exterior from the heading, and from the scene before when the time carries on', () => {
    const night = (...headings: string[]) => costlyScenesReport(input(headings.flatMap((h) => [heading(h), heading(h)]))).rows.map((r) => r[8]).filter(Boolean);
    expect(night('EXT. ROAD - NIGHT', 'EXT. FIELD - CONTINUOUS', 'INT./EXT. CAR - LATER', 'INT. BARN - NIGHT')).toEqual(Array(6).fill('NIGHT'));
    expect(night('EXT. ROAD - DAY', 'EXT. FIELD - CONTINUOUS', 'EXT. NIGHT MARKET')).toEqual([]);
  });

  it('reads a night the heading reader does not: long dashes, longer times and other languages', () => {
    const nights = (...headings: string[]) => costlyScenesReport(input(headings.map((h) => heading(h)), { part: 'nightExteriors' })).rows.map((r) => r[1]);
    const night = [
      'EXT. RUE - NUIT', 'EXT. ROAD – NIGHT', 'EXT. ROAD—NIGHT', 'EXT. ROAD - LATER THAT NIGHT', 'EXT. ROAD - NIGHT 2', 'EXT. ROAD - NIGHT - LATER',
      'EXT. ROAD - NIGHT - RAIN', 'EXT. CALLE - NOCHE (LLUVIA)', 'EXT. NUIT - RUE', 'EXT. RUE, NUIT', 'EXT. RUE. NUIT', 'EXT. УЛИЦА - НОЧЬ',
      'EXT. सड़क - रात', 'EXT. SOKAK - GECE', 'EXT. RUE - EVENING',
    ];
    // Each on its own, so none is carried over from the one before.
    for (const h of night) expect(nights(h), h).toEqual([h]);
    const day = ['EXT. RUE - JOUR', 'EXT. HOTEL - NIGHT CLUB', 'EXT. LADIES NIGHT', 'EXT. CLUB - LADIES NIGHT - DAY', 'EXT. ROAD - DAY - LATER', 'INT. RUE - NUIT'];
    for (const h of day) expect(nights('INT. BARN - NIGHT', h), h).toEqual([]);
    expect(nights('INT. RUE – NUIT', 'EXT. PLACE – CONTINUOUS')).toEqual(['EXT. PLACE – CONTINUOUS']);
  });

  it('takes no place from a slug line, and leaves the time alone there', () => {
    expect(list(input([
      heading('EXT. ROAD - NIGHT'), heading('MONTAGE'), heading('LATER'), heading('EXT. ROAD - CONTINUOUS'), heading('EXT. RUE – NUIT'), heading('EXT. NUIT - RUE'),
      heading('EXT. RUE, NUIT'),
    ]))).toEqual(['1', '4', '5', '6', '7'].map((n) => `${n}: 1 |  |  |  |  | ${+n > 4 ? 'NUIT' : 'NIGHT'} | `));
  });

  it('still lists a slug line that has something tagged in it', () => {
    expect(list(input([heading('MONTAGE'), block('action', 'A ', tagged('crowd', 'a'), '.')], { tags: [tag('a', 'extras', 'Crowd')] })))
      .toEqual(['1: 1 | Crowd |  |  |  |  | ']);
  });

  it('counts a place as one-off when one scene uses it, its rooms together', () => {
    expect(list(input([
      heading('INT. HOUSE - KITCHEN - DAY'), heading('INT. HOUSE - HALL - DAY'), heading('INT. BANK - DAY'), heading('INT. PIER - DAY'),
      heading('INT. PIER - DAY', { omitted: true }),
    ]))).toEqual(['3: 1 |  |  |  |  |  | BANK', '4: 1 |  |  |  |  |  | PIER']);
  });

  it('marks what is not tagged yet, once a scene and not beside its own tag', () => {
    const report = withUntagged([
      heading('INT. SQUARE - DAY'), block('action', 'A crowd waits. A bystander coughs. An ambulance, then the ', tagged('ambulance', 'v'), '.'),
      heading('INT. SQUARE - DAY'), block('action', 'Two pedestrians watch the ambulance. The crowd grows. The crowd roars.'),
    ], [tag('v', 'vehicles', 'Ambulance')]);
    expect(list(report)).toEqual(['1: 2 | Crowd* |  |  | Ambulance |  | ', '2: 2 | Crowd*, Pedestrian* |  |  | Ambulance* |  | ']);
    expect(costlyScenesReport(report).notes).toHaveLength(2);
    expect(costlyScenesReport(report).notes![1]).toMatch(/^\* .*Production Tags under Suggestions/);
    expect(costlyScenesReport({ ...report, untagged: undefined }).notes).toHaveLength(1);
  });

  it('names the printed page, adds up the scenes and narrows to one kind', () => {
    const report = input([heading('EXT. PIER - NIGHT'), heading('INT. BANK - DAY'), heading('INT. BANK - DAY')], { pages: ['1', '4', '5A'] });
    const table = costlyScenesReport(report);
    expect(table.rows).toEqual([['1', '1', 'EXT. PIER - NIGHT', '1/8', 2, '', '', '', '', 'NIGHT', 'PIER']]);
    expect(table.columns).toHaveLength(table.rows[0].length);
    expect(table.summary).toBe('1 of 3 scenes · 1/8 pages · Night Exteriors: 1 · One-Off Locations: 1');
    expect(costlyScenesParts(report).map((p) => p.id)).toEqual(['nightExteriors', 'oneOffLocations']);
    const part = costlyScenesReport({ ...report, part: 'nightExteriors' });
    expect([part.title, part.summary, part.rows.length]).toEqual(['Costly Scenes · Night Exteriors', '1 of 3 scenes · 1/8 pages', 1]);
  });

  it('is in the list of reports', () => {
    expect(reportsFor({ type: 'doc', content: [] }, '').map((r) => r.id)).toContain('costly-scenes');
  });
});
