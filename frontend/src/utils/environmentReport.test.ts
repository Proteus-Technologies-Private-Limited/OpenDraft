/** Environmental Impact: which scenes are listed and why, and what is said about making them lighter. */
import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { block, testSchema } from '../test/screenplaySchema';
import { DEFAULT_TAG_CATEGORIES, type TagItem } from '../stores/editorStore';
import { environmentParts, environmentReport, untaggedImpact } from './environmentReport';
import { reportsFor, type ReportInput } from './scriptReports';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { findTagSuggestions } from './tagSuggestions';

const tag = (id: string, categoryId: string, name: string): TagItem => ({
  id, categoryId, name, text: name, notes: '', sceneId: null, elementType: 'action', createdAt: '',
});
const tagged = (text: string, tagId: string) => ({ type: 'text', text, marks: [{ type: 'productionTag', attrs: { tagId } }] });
const heading = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({ ...block('sceneHeading', text), attrs });
const input = (content: JSONContent[], tags: TagItem[] = [], { dismissed = [] as string[], english = true } = {}): ReportInput => {
  const doc = testSchema.nodeFromJSON({ type: 'doc', content });
  const suggestions = findTagSuggestions({ doc, tags, tagCategories: DEFAULT_TAG_CATEGORIES, dismissed: [], english });
  return {
    doc: { type: 'doc', content }, characterProfiles: [], tags, tagCategories: DEFAULT_TAG_CATEGORIES, timing: DEFAULT_TIMING_OPTIONS,
    untagged: untaggedImpact(doc, suggestions, dismissed, english),
  };
};
const KINDS = ['Travel', 'Night Exteriors', 'Rain and Snow', 'Fire and Explosions', 'Crowds', 'One-Off Locations'];
/** Each scene as "scene: travel | night | weather | fire | crowds | one-off". */
const list = (report: ReportInput) => {
  const scenes = new Map<string, string[]>();
  for (const row of environmentReport(report).rows) {
    const [, kind, items] = /^(.*?) \((.*)\)$/.exec(String(row[3]))!;
    const cells = scenes.get(String(row[0])) ?? KINDS.map(() => '');
    cells[KINDS.indexOf(kind)] = items;
    scenes.set(String(row[0]), cells);
  }
  return [...scenes].map(([scene, cells]) => `${scene}: ${cells.join(' | ')}`);
};
/** What one line of description, in a place used twice, is listed for: "weather | fire". */
const found = (...line: Parameters<typeof block>[1][]) =>
  list(input([heading('INT. ROOM - DAY'), block('action', ...line), heading('INT. ROOM - DAY')])).map((row) => row.split(' | ').slice(2, 4).join(' | '))[0] ?? '';

describe('environmental impact', () => {
  it('sorts the tags, and leaves out what weighs little', () => {
    const tags = [
      tag('a', 'extras', 'Fans'), tag('b', 'vehicles', 'Police helicopter'), tag('c', 'vehicles', 'Bicycle'), tag('d', 'mechanical-fx', 'Rain rig'),
      tag('e', 'special-effects', 'Fire'), tag('f', 'vfx', 'Dragon'), tag('g', 'stunts', 'High fall'),
    ];
    expect(list(input([
      heading('INT. HALL - DAY'), block('action', tagged('Fans', 'a'), ' ', tagged('helicopter', 'b'), ' ', tagged('bicycle', 'c'), ' ', tagged('water', 'd'), '.'),
      heading('INT. HALL - DAY'), block('action', tagged('Fire', 'e'), ' ', tagged('dragon', 'f'), ' ', tagged('falls', 'g'), '.'),
      heading('INT. HALL - DAY'), block('action', tagged('dragon', 'f'), '.'),
    ], tags))).toEqual(['1: Police helicopter |  | Rain rig |  | Fans | ', '2:  |  |  | Fire |  | ']);
  });

  it('reads travel, night and one-off places from the headings', () => {
    expect(list(input([
      heading('EXT. MOUNTAIN - DAY'), heading('EXT. MOUNTAIN - NIGHT'), heading('INT. HELICOPTER - DAY'), heading('INT. HELICOPTER - CONTINUOUS'),
      heading('INT. MOUNTAIN CABIN - DAY'), heading('EXT. OCEAN AVENUE - DAY'), heading('EXT. BOAT HOUSE - DAY'), heading('EXT. PIER - DAY', { omitted: true }),
    ]))).toEqual([
      '1: MOUNTAIN |  |  |  |  | ', '2: MOUNTAIN | NIGHT |  |  |  | ', '3: HELICOPTER |  |  |  |  | ', '4: HELICOPTER |  |  |  |  | ',
      '5:  |  |  |  |  | MOUNTAIN CABIN', '6:  |  |  |  |  | OCEAN AVENUE', '7:  |  |  |  |  | BOAT HOUSE',
    ]);
  });

  it('reads a night in another language, and takes no place from a slug line', () => {
    expect(list(input([heading('EXT. ISLAND – NUIT'), heading('MONTAGE - HELICOPTERS'), heading('LATER'), heading('EXT. ISLAND - CONTINUOUS')])))
      .toEqual(['1: ISLAND | NUIT |  |  |  | ', '4: ISLAND | NUIT |  |  |  | ']);
  });

  it.each([
    ['Rain hammers the roof.', 'Rain* | '], ['It is raining. The rain gets worse.', 'Rain* | '], ['Snow falls.', 'Snow* | '],
    ['The car explodes. Flames everywhere.', ' | Explosion*, Fire*'], ['The house is on fire.', ' | Fire*'], ['A fire crackles.', ' | Fire*'],
    ['Rain-slick streets. She folds her rain coat by the snow globe.', ''], ['He fires the gun. The fire alarm rings by the fireplace.', ''],
    ['The room explodes with laughter.', ''], ['She blows up a balloon.', ''], ['There is fire in her eyes, the fire in her eyes.', ''],
  ])('finds weather and fire in "%s"', (line, expected) => { expect(found(line)).toBe(expected); });

  it('leaves out people called Rain, dialogue, and what is tagged or turned down', () => {
    const scene = (...lines: JSONContent[]) => [heading('INT. ROOM - DAY'), ...lines, heading('INT. ROOM - DAY')];
    expect(list(input(scene(block('action', 'Rain sits.'), block('character', 'RAIN'), block('dialogue', 'It is raining. The barn is on fire.'))))).toEqual([]);
    const rig = [tag('a', 'mechanical-fx', 'Rain machine'), tag('b', 'props', 'Fire bowl')];
    expect(list(input(scene(block('action', tagged('Rain', 'a'), ' falls. More rain. ', tagged('A fire', 'b'), ' glows.')), rig))).toEqual(['1:  |  | Rain machine |  |  | ']);
    const line = block('action', 'The rain falls near a helicopter.');
    expect(list(input(scene(line)))).toEqual(['1: Helicopter* |  | Rain* |  |  | ']);
    expect(list(input(scene(line), [], { dismissed: ['special-effects:rain', 'vehicles:helicopter'] }))).toEqual([]);
    expect(list(input(scene(line), [], { english: false }))).toEqual([]);
  });

  it('says how to make each scene lighter, and narrows to one kind', () => {
    const report = { ...input([heading('EXT. PIER - NIGHT'), block('action', 'Rain pours.'), heading('INT. BANK - DAY'), heading('INT. BANK - DAY')]), pages: ['1', '1', '4', '5'] };
    const table = environmentReport(report);
    expect(table.rows).toEqual([
      ['1', '1', 'EXT. PIER - NIGHT', '1/8', 'Night Exteriors (NIGHT)', 'Set it by day or at dusk, or bring it indoors.'],
      ['1', '1', 'EXT. PIER - NIGHT', '1/8', 'Rain and Snow (Rain*)', 'Suggest it with wet ground, an umbrella or its sound.'],
      ['1', '1', 'EXT. PIER - NIGHT', '1/8', 'One-Off Locations (PIER)', 'Use a place the script already has.'],
    ]);
    expect(table.columns).toHaveLength(table.rows[0].length);
    expect(table.columnShares).toHaveLength(table.columns.length);
    expect(table.summary).toBe('1 of 3 scenes · 1/8 pages · Night Exteriors: 1 · Rain and Snow: 1 · One-Off Locations: 1');
    expect(table.notes).toHaveLength(2);
    expect(environmentParts(report).map((p) => p.id)).toEqual(['nightExteriors', 'weather', 'oneOffLocations']);
    const part = environmentReport({ ...report, part: 'weather' });
    expect([part.title, part.rows.map((row) => row.at(-1))]).toEqual(['Environmental Impact · Rain and Snow', ['Suggest it with wet ground, an umbrella or its sound.']]);
  });

  it('is offered for what is filmed, not for the stage, the radio or a book', () => {
    const offered = (scriptTypeGroup?: string) => reportsFor({ type: 'doc', content: [] }, { id: 'x', rules: {}, scriptTypeGroup }).some((r) => r.id === 'environment');
    expect([undefined, 'TV', 'AV', 'Stage', 'Audio', 'Prose', 'Comics'].map(offered)).toEqual([true, true, true, false, false, false, false]);
  });
});
