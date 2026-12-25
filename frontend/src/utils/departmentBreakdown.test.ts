/** Department Breakdown: what each department brings to each scene, in shooting order, for a script and for a series. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile, TagItem } from '../stores/editorStore';
import { DEFAULT_TAG_CATEGORIES } from '../stores/editorStore';
import { BUILT_IN_REPORTS, type ReportInput } from './scriptReports';
import { SERIES_REPORTS, type Episode } from './seriesReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';

const heading = (text: string, number: string, uid: string | null, costumes = {}): JSONContent => ({
  type: 'sceneHeading', attrs: { sceneNumber: number, sceneUid: uid, sceneDetails: { costumes } }, content: [{ type: 'text', text }],
});
const action = (text: string, ...tagIds: string[]): JSONContent => ({
  type: 'action', content: [{ type: 'text', text, marks: tagIds.map((tagId) => ({ type: 'productionTag', attrs: { tagId } })) }],
});
const tag = (id: string, categoryId: string, name: string, notes = ''): TagItem =>
  ({ id, categoryId, name, text: name, notes, sceneId: null, elementType: '', createdAt: '' });

const doc: JSONContent = {
  type: 'doc',
  content: [
    heading('INT. KITCHEN - NIGHT', '1', 'k', { MAYA: [{ costumeId: 'c1', when: '' }, { costumeId: 'c2', when: 'after the spill' }] }),
    action('MAYA picks up the knife.', 'knife', 'knife2', 'maya'),
    heading('EXT. ROOF - DAY', '2', 'r'),
    action('A drone over the knife.', 'knife', 'drone', 'fern'),
  ],
};
const input: ReportInput = {
  doc, timing: DEFAULT_TIMING_OPTIONS,
  characterProfiles: [{ name: 'MAYA', costumes: [{ id: 'c1', name: 'Apron' }, { id: 'c2', name: 'Raincoat' }] } as unknown as CharacterProfile],
  tags: [
    tag('knife', 'props', 'Knife', 'Blunt'), tag('knife2', 'props', 'KNIFE', 'Two of them'), tag('maya', 'cast', 'Maya'),
    tag('drone', 'own', 'Drone'), tag('fern', 'greenery', 'Fern'),
  ],
  tagCategories: [...DEFAULT_TAG_CATEGORIES, { id: 'own', name: 'Aerial/Drones', color: '#000', isBuiltIn: false }],
};
const report = BUILT_IN_REPORTS.find((r) => r.id === 'departments')!;

describe('department breakdown', () => {
  it('lists the departments with something to bring, a category of the writer\'s own among them', () => {
    expect(report.parts!(input).map((p) => p.label)).toEqual(['Props', 'Art and Set Dressing', 'Costume', 'Aerial/Drones']);
  });

  it('gives a department its own list, a thing tagged twice in a scene once', () => {
    const table = report.build({ ...input, part: 'props' });
    expect(table.title).toBe('Department Breakdown · Props');
    expect(table.columns).toEqual(['Scene', 'Set', 'Time', 'Pages', 'Category', 'Item', 'Cast', 'Notes']);
    expect(table.rows.map((r) => [r[0], r[5], r[7]])).toEqual([['1', 'Knife', 'Blunt; Two of them'], ['2', 'Knife', 'Blunt']]);
  });

  it('tells costume who wears what, and when a change comes', () => {
    expect(report.build({ ...input, part: 'costume' }).rows.map((r) => r.slice(5))).toEqual([
      ['Apron', 'MAYA', ''], ['Raincoat', 'MAYA', 'after the spill'],
    ]);
  });

  it('goes in shooting order with the shoot day, scenes on no day last', () => {
    const day = { id: 'd', label: '', date: '2027-03-01', sceneIds: ['r'], unit: '2nd Unit' };
    const table = report.build({ ...input, part: 'props', shootingSchedule: [day] });
    expect(table.rows.map((r) => r.slice(0, 2))).toEqual([['2nd Unit · Day 1 · 2027-03-01', '2'], ['Not scheduled', '1']]);
    expect(report.build(input).columns[0]).toBe('Department');
  });

  it('reads every episode, with the day another episode\'s schedule gives a scene', () => {
    const saved = (extra: object) => ({ ...doc, _tags: input.tags, _tagCategories: JSON.stringify(input.tagCategories), ...extra }) as JSONContent;
    const strip = { scriptId: 'two', episode: 'Two', uid: 'k', number: '1', heading: 'INT. KITCHEN - NIGHT', eighths: 1, cast: [] };
    const episodes: Episode[] = [
      { id: 'one', title: 'One', timing: DEFAULT_TIMING_OPTIONS, doc: saved({
        _shootingSchedule: [{ id: 'd', date: '2027-03-01', sceneIds: ['episode:x', 'r'], episodeScenes: { 'episode:x': strip } }],
      }) },
      { id: 'two', title: 'Two', timing: DEFAULT_TIMING_OPTIONS, doc: saved({}) },
    ];
    const series = SERIES_REPORTS.find((r) => r.id === 'departments')!;
    expect(series.build(episodes, undefined, 'props').rows.map((r) => r.slice(0, 3))).toEqual([
      ['Day 1 · 2027-03-01', 'Two', '1'], ['Day 1 · 2027-03-01', 'One', '2'],
      ['Not scheduled', 'One', '1'], ['Not scheduled', 'Two', '2'],
    ]);
  });
});
