import type { JSONContent } from '@tiptap/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TAG_CATEGORIES, useEditorStore, type TagItem } from '../stores/editorStore';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { SAVE_METADATA_KEYS } from './saveContent';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { resetStoresForImport } from './importScreenplay';
import { scheduleScenes, type ReportInput } from './scriptReports';
import { layOutSchedule, type EpisodeScene, type ShootDay } from './shootingSchedule';
import { baselineAfter, normalizeScheduleBaseline, pairScenes, renameInBaseline } from './scheduleBaseline';
import { sceneSnapshots } from './sceneSnapshots';
import { againstNewDraft, changeSummary, changeTables, scheduleChanges } from './scheduleChanges';

interface Scene { uid?: string; number?: string; heading: string; lines?: string[]; cast?: string[]; tags?: string[]; omitted?: true; details?: unknown }

const text = (value: string, tagId?: string): JSONContent =>
  ({ type: 'text', text: value, ...(tagId ? { marks: [{ type: 'productionTag', attrs: { tagId } }] } : {}) });
const script = (...scenes: Scene[]): JSONContent => ({
  type: 'doc',
  content: scenes.flatMap((s): JSONContent[] => [
    { type: 'sceneHeading', attrs: { sceneUid: s.uid ?? null, sceneNumber: s.number ?? null, omitted: s.omitted, sceneDetails: s.details ?? null }, content: [text(s.heading)] },
    ...(s.lines ?? []).map((line) => ({ type: 'action', content: [text(line)] })),
    ...(s.tags ?? []).map((id) => ({ type: 'action', content: [text(`The ${id}.`, id)] })),
    ...(s.cast ?? []).flatMap((name) => [{ type: 'character', content: [text(name)] }, { type: 'dialogue', content: [text(`I am here in ${s.heading}.`)] }]),
  ]),
});
const tag = (id: string, categoryId = 'props'): TagItem => ({ id, categoryId, name: id, text: id, notes: '' } as unknown as TagItem);
const input = (doc: JSONContent, tags: TagItem[] = [tag('gun'), tag('car', 'vehicles')]): ReportInput =>
  ({ doc, characterProfiles: [], tags, tagCategories: DEFAULT_TAG_CATEGORIES, timing: DEFAULT_TIMING_OPTIONS });
const day = (id: string, sceneIds: string[], more: Partial<ShootDay> = {}): ShootDay => ({ id, label: '', date: '', sceneIds, ...more });

const kitchen: Scene = { uid: 'k', heading: 'INT. KITCHEN - DAY', lines: ['Anna pours coffee.', 'The clock stops.'], cast: ['ANNA'], tags: ['gun'] };
const yard: Scene = { uid: 'y', heading: 'EXT. YARD - NIGHT', lines: ['Rain falls.', 'A dog barks.'], cast: ['BEN'] };
const road: Scene = { uid: 'r', heading: 'EXT. ROAD - DAY', lines: ['Dust.', 'Nothing moves.'], cast: ['ANNA'] };

const days = [day('d1', ['k', 'y']), day('d2', ['r'])];
const compare = (before: JSONContent, after: JSONContent, schedule = days, live = true) =>
  scheduleChanges(sceneSnapshots(input(before)), sceneSnapshots(input(after)), layOutSchedule(schedule, scheduleScenes(input(after))).days, DEFAULT_TAG_CATEGORIES, { live });
const original = script(kitchen, yard, road);

describe('what a new draft changes', () => {
  it('is nothing when the script is the same, or only moved about', () => {
    expect(compare(original, original).scenes).toEqual([]);
    expect(changeSummary(compare(original, script(road, kitchen, yard)))).toBe('');
  });

  it('finds the cast and items put in and taken out, with their days', () => {
    const changes = compare(original, script({ ...kitchen, tags: [], cast: ['ANNA', 'CARL'] }, { ...yard, cast: ['BEN', 'ANNA'] }, { ...road, cast: ['BEN'], tags: ['car'] }));
    expect(changes.scenes.map((s) => [s.number, s.kind, s.cast.added, s.cast.dropped, s.items.added.map((i) => i.item), s.items.dropped.map((i) => i.item)])).toEqual([
      ['1', 'changed', ['CARL'], [], [], ['gun']],
      ['2', 'changed', ['ANNA'], [], [], []],
      ['3', 'changed', ['BEN'], ['ANNA'], ['car'], []],
    ]);
    // Anna is already needed on the first day, so she is not new to it.
    expect(changes.days.map((d) => [d.day.day.id, d.cast.added, d.cast.dropped])).toEqual([['d1', ['CARL'], []], ['d2', ['BEN'], ['ANNA']]]);
    const of = (name: string) => changes.cast.find((c) => c.name === name)!;
    expect(of('ANNA')).toMatchObject({ before: 2, after: 1, scenes: { added: ['2'], dropped: ['3'] } });
    expect(of('ANNA').days.dropped.map((d) => d.day.id)).toEqual(['d2']);
    expect(of('BEN')).toMatchObject({ before: 1, after: 2 });
    expect(changes.items.map((i) => [i.item.item, i.scenes.added, i.scenes.dropped])).toEqual([['gun', [], ['1']], ['car', ['3'], []]]);
  });

  it('shows a cut scene on the day that still has it, and a new one on no day', () => {
    const changes = compare(original, script(kitchen, { heading: 'INT. BAR - NIGHT', lines: ['Smoke.'], cast: ['DORA'] }, road));
    expect(changes.scenes.map((s) => [s.kind, s.heading, s.day?.day.id ?? null])).toEqual([['cut', 'EXT. YARD - NIGHT', 'd1'], ['new', 'INT. BAR - NIGHT', null]]);
    expect(changes.days).toHaveLength(1);
    expect(changes.days[0].cast.dropped).toEqual(['BEN']);
    expect(changes.days[0].after).toBeLessThan(changes.days[0].before);
    expect(changes.cast.find((c) => c.name === 'DORA')).toMatchObject({ before: 0, after: 0, days: { added: [], dropped: [] } });
  });

  it('counts an omitted scene as nothing to shoot, and one put back as something', () => {
    const omitted = script(kitchen, { ...yard, omitted: true }, road);
    expect(compare(original, omitted).scenes).toMatchObject([{ kind: 'omitted', after: 0, cast: { dropped: ['BEN'] } }]);
    expect(compare(omitted, original).scenes).toMatchObject([{ kind: 'restored', before: 0, cast: { added: ['BEN'] } }]);
    expect(compare(omitted, omitted).scenes).toEqual([]);
  });

  it('says when a heading, a number or only the wording changed', () => {
    const numbered = script({ ...kitchen, number: '1' }, { ...yard, number: '2' }, { ...road, number: '3' });
    const changes = compare(numbered, script({ ...kitchen, number: '1', heading: 'INT. KITCHEN - NIGHT' }, { ...yard, number: '2A' }, { ...road, number: '3', lines: ['Dust.', 'A car passes.'] }));
    expect(changes.scenes[0]).toMatchObject({ oldHeading: 'INT. KITCHEN - DAY', oldNumber: '' });
    expect(changes.scenes[1]).toMatchObject({ oldNumber: '2', kind: 'changed' });
    expect(changes.scenes[2].kind).toBe('wording');
  });

  it('does not count a number that is only the scene\u2019s place', () => {
    expect(compare(original, script({ heading: 'INT. BAR - NIGHT', lines: ['Smoke.'] }, kitchen, yard, road)).scenes.map((s) => s.kind)).toEqual(['new']);
  });

  it('says when a scene was typed again, so its strip has lost it', () => {
    const again = script(kitchen, { ...yard, uid: undefined }, road);
    expect(compare(original, again).scenes).toMatchObject([{ number: '2', lost: true, day: { day: { id: 'd1' } } }]);
    // A draft from elsewhere never has the schedule's ids.
    expect(compare(original, again, days, false).scenes).toEqual([]);
  });

  it('counts other episodes\u2019 scenes towards a day\u2019s cast and pages', () => {
    const guest = { scriptId: 's2', episode: 'Two', uid: null, number: '9', heading: 'INT. BAR - DAY', prefix: 'INT.', location: 'BAR', timeOfDay: 'DAY', eighths: 8, cast: ['CARL'] } satisfies EpisodeScene;
    const shared = [day('d1', ['k', 'y', 'episode:1'], { episodeScenes: { 'episode:1': guest } }), days[1]];
    const changes = compare(original, script({ ...kitchen, cast: ['ANNA', 'CARL'] }, yard, road), shared);
    expect(changes.days[0].cast.added).toEqual([]);
    expect(changes.days[0].before).toBeGreaterThan(8);
    expect(changes.cast[0]).toMatchObject({ name: 'CARL', before: 1, after: 1 });
  });

  it('counts two units on one date as one day', () => {
    const units = [day('d1', ['k'], { date: '2027-03-01' }), day('d2', ['r'], { date: '2027-03-01', unit: '2nd Unit' })];
    expect(compare(original, script(kitchen, yard, { ...road, cast: ['ANNA', 'CARL'] }), units).cast).toMatchObject([{ name: 'CARL', before: 0, after: 1 }]);
    expect(compare(original, script(kitchen, yard, { ...road, cast: [] }), units).cast).toMatchObject([{ name: 'ANNA', before: 1, after: 1 }]);
  });

  it('puts every part in a table with a cell for each column', () => {
    const changes = compare(original, script({ ...kitchen, cast: ['CARL'], tags: ['car'] }, road));
    const tables = changeTables(changes, DEFAULT_TAG_CATEGORIES);
    for (const table of Object.values(tables)) {
      expect(table.rows.length).toBeGreaterThan(0);
      for (const row of table.rows) expect(row).toHaveLength(table.columns.length);
    }
    // Anna has no line now, but the description still has her there.
    expect(tables.scenes.rows[0].slice(6)).toEqual(['CARL', '', 'car (Vehicles)', 'gun (Props)']);
  });
});

describe('knowing a scene again without ids', () => {
  const pairs = (before: JSONContent, after: JSONContent) =>
    pairScenes(sceneSnapshots(input(before)), sceneSnapshots(input(after))).map((p) => [p.before?.heading ?? null, p.after?.heading ?? null]);
  const bare = (s: Scene): Scene => ({ ...s, uid: undefined });

  it('goes by the heading, then by the lines under a new heading', () => {
    expect(pairs(original, script(bare(kitchen), { ...bare(yard), heading: 'EXT. GARDEN - NIGHT' }, { ...bare(road), lines: ['All new.'] }))).toEqual([
      ['INT. KITCHEN - DAY', 'INT. KITCHEN - DAY'], ['EXT. YARD - NIGHT', 'EXT. GARDEN - NIGHT'], ['EXT. ROAD - DAY', 'EXT. ROAD - DAY'],
    ]);
  });

  it('tells scenes with one heading apart by their lines, and does not guess', () => {
    const first = { ...bare(kitchen), lines: ['One.', 'Two.'], cast: [], tags: [] };
    const second = { ...first, lines: ['Three.', 'Four.'] };
    const both = sceneSnapshots(input(script(first, second)));
    const left = pairScenes(both, sceneSnapshots(input(script(second))));
    expect(left.map((p) => [p.before === both[1], !!p.after])).toEqual([[false, false], [true, true]].sort());
    const rewritten = pairScenes(both, sceneSnapshots(input(script({ ...first, lines: ['Five.'] }))));
    expect(rewritten.filter((p) => p.before && p.after)).toEqual([]);
  });

  const same = (before: Scene[], after: Scene[]) => {
    const [olds, news] = [sceneSnapshots(input(script(...before))), sceneSnapshots(input(script(...after)))];
    return pairScenes(olds, news).map((p) => [p.before ? olds.indexOf(p.before) : null, p.after ? news.indexOf(p.after) : null]);
  };

  it('pairs scenes that read alike in script order, even with nothing under them', () => {
    const hall: Scene = { heading: 'INT. HALL - DAY' };
    const list = [hall, bare(kitchen), hall, hall];
    expect(same(list, list)).toEqual([[0, 0], [1, 1], [2, 2], [3, 3]]);
    // Another scene put on a day, and so given an id, changes nothing.
    expect(compare(script(...list), script(hall, kitchen, hall, hall)).scenes).toEqual([]);
    // One of them written out is still that scene.
    expect(same(list, [hall, bare(kitchen), { ...hall, lines: ['Smoke.'] }, hall]).every(([b, a]) => b !== null && a !== null)).toBe(true);
  });

  it('does not go by the number in a draft that was numbered again', () => {
    const list: Scene[] = ['HALL', 'BAR', 'HALL', 'YARD'].map((place, i) => ({
      number: String(i + 1), heading: `INT. ${place} - DAY`, lines: ['Yes.', `First ${i}.`, `Then ${i}.`, `Last ${i}.`],
    }));
    const edited = list.map((s) => ({ ...s, lines: [...s.lines!.slice(0, 3), 'New end.'] }));
    const inserted = [{ heading: 'INT. HALL - DAY', lines: ['Yes.', 'Nobody.'] }, ...edited].map((s, i) => ({ ...s, number: String(i + 1) }));
    expect(same(list, inserted)).toEqual([[null, 0], [0, 1], [1, 2], [2, 3], [3, 4]]);
  });

  it('keeps a numbered scene under a new heading when its text is the same', () => {
    const list = [{ number: '1', heading: 'INT. HALL - DAY', lines: ['He runs.'] }];
    expect(same(list, [{ ...list[0], heading: 'EXT. ROAD - NIGHT' }])).toEqual([[0, 0]]);
    expect(same(list, [{ number: '1', heading: 'EXT. ROAD - NIGHT', lines: ['He runs.', 'She falls.', 'Dust.'] }])).toEqual([[null, 0], [0, null]].sort(() => -1));
  });

  it('leaves transitions and parentheticals out of the match', () => {
    const of = (heading: string, line: string): JSONContent[] => [
      { type: 'sceneHeading', attrs: {}, content: [text(heading)] }, { type: 'action', content: [text(line)] },
      { type: 'character', content: [text('ANNA')] }, { type: 'parenthetical', content: [text('(beat)')] }, { type: 'transition', content: [text('CUT TO:')] },
    ];
    const [b, a] = [of('INT. HALL - DAY', 'He runs.'), of('EXT. ROAD - DAY', 'She sings.')].map((content) => sceneSnapshots(input({ type: 'doc', content })));
    expect(pairScenes(b, a)).toHaveLength(2);
  });

  it('knows an omitted scene by its number, which is all it keeps', () => {
    const list = [{ ...bare(kitchen), number: '1' }, { ...bare(yard), number: '2' }];
    const omitted: Scene[] = [list[0], { number: '2', heading: 'OMITTED', omitted: true }];
    expect(compare(script(...list), script(...omitted)).scenes.map((s) => s.kind)).toEqual(['omitted']);
    expect(compare(script(...omitted), script(...list)).scenes.map((s) => s.kind)).toEqual(['restored']);
  });

  it('never takes two scenes for one, and loses none', () => {
    const many = script(...Array.from({ length: 6 }, (_, i) => ({ heading: 'INT. HALL - DAY', lines: ['She waits.', `Beat ${i % 3}.`] })));
    const found = pairScenes(sceneSnapshots(input(many)), sceneSnapshots(input(many)));
    expect(new Set(found.map((p) => p.before)).size).toBe(6);
    expect(found).toHaveLength(6);
  });
});

describe('a new draft from elsewhere', () => {
  const mine = input(script({ ...kitchen, details: { present: ['CARL'] } }, yard, road));

  it('leaves out what the draft cannot say', () => {
    const { older, newer, partial } = againstNewDraft(mine, input(original, []));
    expect(partial).toBe(true);
    expect(scheduleChanges(older, newer, [], DEFAULT_TAG_CATEGORIES).scenes).toEqual([]);
  });

  it('compares everything when the draft has it too', () => {
    const { older, newer, partial } = againstNewDraft(mine, input(script({ ...kitchen, tags: [], details: { present: ['DORA'] } }, yard, road)));
    expect(partial).toBe(false);
    expect(scheduleChanges(older, newer, [], DEFAULT_TAG_CATEGORIES).scenes[0]).toMatchObject({ cast: { added: ['DORA'], dropped: ['CARL'] }, items: { dropped: [{ item: 'gun' }] } });
  });
});

describe('what the schedule was made from', () => {
  const now = (doc: JSONContent) => () => sceneSnapshots(input(doc));
  const started = baselineAfter(null, [day('d1', [])], [day('d1', ['k'])], now(original), 'T0')!;

  it('starts with the first scene put on a day', () => {
    expect(started.takenAt).toBe('T0');
    expect(started.scenes.map((s) => s.uid)).toEqual(['k', 'y', 'r']);
  });

  it('is not made up for a schedule that had scenes before', () => {
    expect(baselineAfter(null, [day('d1', ['k'])], [day('d1', ['k', 'y'])], now(original))).toBeNull();
  });

  it('takes a scene placed later as it reads then, and leaves the others', () => {
    const later = script({ ...kitchen, cast: ['CARL'] }, { ...yard, cast: ['CARL'] }, road, { uid: 'n', heading: 'INT. BAR - DAY' }, { uid: 'm', heading: 'INT. CAR - DAY' });
    const next = baselineAfter(started, [day('d1', ['k'])], [day('d1', ['k', 'y', 'n'])], now(later))!;
    expect(next.scenes.map((s) => [s.uid, s.cast])).toEqual([['k', ['ANNA']], ['y', ['CARL']], ['r', ['ANNA']], ['n', []]]);
  });

  it('says nothing of a scene that was never on a day, but of a new one', () => {
    const since = (doc: JSONContent, schedule: ShootDay[]) => scheduleChanges(
      started.scenes, sceneSnapshots(input(doc)), layOutSchedule(schedule, scheduleScenes(input(doc))).days, DEFAULT_TAG_CATEGORIES, { live: true, sinceScheduled: true },
    ).scenes.map((s) => [s.kind, s.heading]);
    const edited = script(kitchen, { ...yard, lines: ['Rain falls.', 'A cat.'], cast: ['CARL'] }, { uid: 'n', heading: 'INT. BAR - DAY', lines: ['Smoke.'] });
    expect(since(edited, [day('d1', ['k'])])).toEqual([['new', 'INT. BAR - DAY']]);
    expect(since(edited, [day('d1', ['k', 'y'])])).toEqual([['changed', 'EXT. YARD - NIGHT'], ['new', 'INT. BAR - DAY']]);
  });

  it('knows a scene typed again once it is back on its day', () => {
    const again = script(kitchen, { ...yard, uid: 'y2' }, road);
    const next = baselineAfter(started, [day('d1', ['k', 'y'])], [day('d1', ['k', 'y', 'y2'])], now(again))!;
    expect(next.scenes.map((s) => s.uid)).toEqual(['k', 'y2', 'r']);
  });

  it('stays as it is when scenes only move or leave', () => {
    const read = () => { throw new Error('not needed'); };
    expect(baselineAfter(started, [day('d1', ['k', 'y'])], [day('d1', ['y']), day('d2', ['k'])], read)).toBe(started);
    expect(baselineAfter(started, [day('d1', ['k', 'y'])], [day('d1', ['y'])], read)).toBe(started);
  });

  it('starts over once nothing was scheduled', () => {
    expect(baselineAfter(started, [day('d1', [])], [day('d1', ['y'])], now(road.uid ? script(yard) : original), 'T1')).toMatchObject({ takenAt: 'T1', scenes: [{ uid: 'y' }] });
  });

  it('follows a renamed character', () => {
    const hanna = { ...kitchen, lines: ['Hanna pours coffee.', 'The clock stops.'], cast: ['HANNA'] };
    const scenes = (...list: Scene[]) => sceneSnapshots(input(script(...list)));
    const before = scenes(kitchen, yard, road);
    const after = scenes(hanna, yard, { ...road, cast: ['HANNA'] });
    // Nothing had changed, so nothing has: the text that names her is kept as it reads now.
    expect(renameInBaseline(started, 'Anna', 'Hanna', before, after)!.scenes).toEqual(after);
    expect(renameInBaseline(started, 'NOBODY', 'X', before, before)).toBe(started);
    // A scene changed before the rename still shows its change.
    const added = { ...kitchen, lines: ['Anna pours coffee.', 'The clock stops.', 'Glass breaks.'] };
    const renamed = renameInBaseline(started, 'Anna', 'Hanna', scenes(added, yard, road), scenes({ ...added, lines: ['Hanna pours coffee.', 'The clock stops.', 'Glass breaks.'], cast: ['HANNA'] }, yard, { ...road, cast: ['HANNA'] }))!;
    expect(renamed.scenes.map((s) => s.cast)).toEqual([['HANNA'], ['BEN'], ['HANNA']]);
    expect(renamed.scenes.map((s, i) => s.lines === before[i].lines)).toEqual([true, true, true]);
  });

  it('is read back as it was saved, and safely when it is damaged', () => {
    expect(normalizeScheduleBaseline(JSON.parse(JSON.stringify(started)))).toEqual(started);
    expect(normalizeScheduleBaseline(JSON.stringify(started))).toEqual(started);
    for (const raw of [null, undefined, '', 'x', 4, {}, { scenes: 'x' }]) expect(normalizeScheduleBaseline(raw)).toBeNull();
    expect(normalizeScheduleBaseline({ scenes: [null, 3, { heading: 'A', cast: [1, 'B'], items: [null, { item: 'C' }], eighths: -1 }] }))
      .toEqual({ takenAt: '', scenes: [{ uid: null, number: '', heading: 'A', eighths: 1, cast: ['B'], items: [{ categoryId: '', category: '', item: 'C' }], lines: '' }] });
  });

  describe('in the open script', () => {
    beforeEach(() => useEditorStore.getState().setScheduleBaseline(started));
    it('is saved with the script and cleared by an import', () => {
      expect(SAVE_METADATA_KEYS).toContain('_scheduleBaseline');
      expect(useEditorStore.getState().scheduleBaseline).toEqual(started);
      resetStoresForImport();
      expect(useEditorStore.getState().scheduleBaseline).toBeNull();
    });
    it('comes back when the script is opened, and is not left over from the last one', () => {
      useEditorStore.getState().setScheduleBaseline(null);
      hydrateEditorStoresFromContent({ _scheduleBaseline: started });
      expect(useEditorStore.getState().scheduleBaseline).toEqual(started);
      hydrateEditorStoresFromContent({ _notes: [] });
      expect(useEditorStore.getState().scheduleBaseline).toBeNull();
    });
  });
});
