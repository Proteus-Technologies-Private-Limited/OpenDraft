import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { block, doc, testSchema } from '../test/screenplaySchema';
import {
  assignWritersTransaction, finishedFromStatus, splitScenes, withWriters, writerShares, writersOf, writerSplitParts, writerSplitReport,
} from './writerSplit';
import { activeSceneFieldSetup, DEFAULT_SCENE_FIELD_SETUP, normalizeSceneFieldSetup, sceneFieldName, WRITER_FIELD_ID } from './sceneStatus';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import type { ReportInput } from './scriptReports';

const scene = (text: string, writer = '', status = '', uid?: string): JSONContent => ({
  ...block('sceneHeading', text),
  attrs: { ...(uid ? { sceneUid: uid } : {}), sceneDetails: { ...(status ? { status } : {}), ...(writer ? { fields: { [WRITER_FIELD_ID]: writer } } : {}) } },
});
const input = (d: JSONContent, extra: Partial<ReportInput> = {}): ReportInput => ({
  doc: d, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, sceneFieldSetup: null, ...extra,
});
const script = doc(
  scene('INT. TEASER - DAY', 'Ana', 'locked'),
  block('newAct', 'ACT ONE'),
  scene('INT. KITCHEN - DAY', 'Ana', 'outline'),
  block('action', 'She waits.'),
  scene('EXT. ROOF - NIGHT', 'Ben', 'firstDraft'),
  block('endOfAct', 'END OF ACT ONE'),
  block('newAct', 'ACT TWO'),
  scene('INT. HALL - DAY'),
);

describe('a split script', () => {
  it('knows each scene’s act, writer and whether it is finished', () => {
    expect(splitScenes(input(script)).map((s) => [s.act, s.writer, s.finished])).toEqual([
      ['', 'Ana', true], ['ACT ONE', 'Ana', false], ['ACT ONE', 'Ben', true], ['ACT TWO', '', false],
    ]);
  });

  it('counts a scene as finished from the chosen status on', () => {
    const setup = { ...DEFAULT_SCENE_FIELD_SETUP, finishedFrom: 'locked' };
    expect(splitScenes(input(script, { sceneFieldSetup: setup })).map((s) => s.finished)).toEqual([true, false, false, false]);
  });

  it('falls back to First Draft, then to the last status, then to nothing finished', () => {
    const own = [{ id: 'a', name: 'To do', color: '#000000' }, { id: 'b', name: 'Done', color: '#ffffff' }];
    expect(finishedFromStatus(DEFAULT_SCENE_FIELD_SETUP)?.id).toBe('firstDraft');
    expect(finishedFromStatus({ statuses: own, fields: [], finishedFrom: 'gone' })?.id).toBe('b');
    expect(finishedFromStatus({ statuses: [], fields: [] })).toBeNull();
    expect(splitScenes(input(script, { sceneFieldSetup: { statuses: [], fields: [] } })).some((s) => s.finished)).toBe(false);
  });

  it('lists a writer a scene still names after the list has lost them', () => {
    expect(writersOf(withWriters(null, ['Cy', 'Ben']), splitScenes(input(script)))).toEqual(['Cy', 'Ben', 'Ana']);
  });

  it('adds up what each writer has', () => {
    const [ana, cy] = writerShares(['Ana', 'Cy'], splitScenes(input(script)));
    expect([ana.scenes.length, ana.finished]).toEqual([2, 1]);
    expect(ana.eighths).toBeGreaterThan(ana.eighthsFinished);
    expect([cy.scenes.length, cy.eighths]).toEqual([0, 0]);
  });
});

describe('the list of writers', () => {
  it('is a choice field beside the script’s other fields, and survives saving', () => {
    const setup = withWriters(null, ['Ana', ' Ben ', 'Ana', '']);
    expect(setup.fields.map((f) => [f.id, f.type, f.options])).toEqual([['pov', 'character', []], ['writer', 'choice', ['Ana', 'Ben']]]);
    expect(sceneFieldName(setup.fields[1])).toBe('Writer');
    const saved = normalizeSceneFieldSetup(JSON.stringify({ ...setup, finishedFrom: 'revised' }));
    expect(saved).toEqual({ ...setup, finishedFrom: 'revised' });
    expect(normalizeSceneFieldSetup({ ...setup, finishedFrom: 'gone' })).toEqual(setup);
    // Changing it again keeps its place, and the defaults are left alone.
    expect(withWriters(saved, ['Cy']).fields.map((f) => f.options)).toEqual([[], ['Cy']]);
    expect(activeSceneFieldSetup(null).fields).toHaveLength(1);
  });
});

describe('giving scenes to a writer', () => {
  const state = (d: JSONContent) => EditorState.create({ doc: testSchema.nodeFromJSON(d), plugins: [history()] });
  const writers = (s: EditorState) => splitScenes(input(s.doc.toJSON())).map((x) => x.writer);

  it('changes the chosen scenes in one step that Undo takes back, and keeps their other details', () => {
    let s = state(script);
    const give = new Set(['#1', '#3']);
    s = s.apply(assignWritersTransaction(s, (key) => (give.has(key) ? 'Cy' : undefined))!);
    expect(writers(s)).toEqual(['Ana', 'Cy', 'Ben', 'Cy']);
    expect(splitScenes(input(s.doc.toJSON()))[1].status?.id).toBe('outline');
    undo(s, (tr) => { s = s.apply(tr); });
    expect(writers(s)).toEqual(['Ana', 'Ana', 'Ben', '']);
  });

  it('finds a scene by its own id, skips empty headings, and tells a copied scene apart', () => {
    let s = state(doc({ type: 'sceneHeading' }, scene('INT. A - DAY', '', '', 'one'), scene('INT. A - DAY', '', '', 'one'), scene('INT. B - DAY')));
    const seen: string[] = [];
    s = s.apply(assignWritersTransaction(s, (key) => { seen.push(key); return key === 'one' ? 'Ana' : undefined; })!);
    expect(seen).toEqual(['one', '#1', '#2']);
    expect(writers(s)).toEqual(['Ana', '', '']);
  });

  it('clears a writer, and does nothing when nothing changes', () => {
    let s = state(script);
    expect(assignWritersTransaction(s, (_key, w) => w)).toBeNull();
    s = s.apply(assignWritersTransaction(s, (_key, w) => (w === 'Ana' ? '' : undefined))!);
    expect(writers(s)).toEqual(['', '', 'Ben', '']);
  });
});

describe('the report', () => {
  it('has a row per writer, and one for scenes no one has', () => {
    const table = writerSplitReport(input(script));
    expect(table.columns).toEqual(['Writer', 'Scenes', 'Finished', 'Pages', 'Pages finished', 'Still to finish']);
    expect(table.rows.map((r) => [r[0], r[1], r[2], r[5]])).toEqual([['Ana', 2, 1, '2'], ['Ben', 1, 1, ''], ['Not assigned', 1, 0, '4']]);
    expect(table.summary).toBe('Finished: 2 of 4');
    expect(table.notes?.[0]).toContain('First Draft');
  });

  it('shows one writer’s scenes on their own', () => {
    const parts = writerSplitParts(input(script));
    expect(parts.map((p) => p.label)).toEqual(['Ana', 'Ben', 'Not assigned']);
    const table = writerSplitReport(input(script, { part: parts[0].id }));
    expect(table.rows.map((r) => r.slice(0, 5))).toEqual([
      ['1', '', 'INT. TEASER - DAY', 'Locked', 'Yes'], ['2', 'ACT ONE', 'INT. KITCHEN - DAY', 'Outline', 'No'],
    ]);
    expect(writerSplitReport(input(script, { part: parts[2].id })).rows.map((r) => r[2])).toEqual(['INT. HALL - DAY']);
  });

  it('keeps a writer called “unassigned” apart from the scenes no one has', () => {
    const d = doc(scene('INT. A - DAY', 'unassigned'), scene('INT. B - DAY'));
    const parts = writerSplitParts(input(d));
    expect(new Set(parts.map((p) => p.id)).size).toBe(2);
    expect(writerSplitReport(input(d, { part: parts[0].id })).rows).toHaveLength(1);
  });
});
