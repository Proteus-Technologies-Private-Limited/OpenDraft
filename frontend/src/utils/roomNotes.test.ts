import { expect, it } from 'vitest';
import {
  dayLabel, dayOf, isAbout, mergeNotes, newSession, nextStepsParts, nextStepsReport, openSteps, readRoomNotes, roomNotesReport,
  roomPeople, sortSessions, withNewScriptIds, withoutRoomNotes, type RoomSession, type RoomStep,
} from './roomNotes';

const step = (id: string, values: Partial<RoomStep> = {}): RoomStep => ({ id, text: id, who: '', due: '', script_id: '', done: false, ...values });
const session = (id: string, date: string, values: Partial<RoomSession> = {}): RoomSession =>
  ({ id, date, title: '', present: '', script_ids: [], notes: '', steps: [], ...values });

const EPISODES = [{ id: 'e1', title: 'Pilot' }, { id: 'e2', title: 'The Ferry' }];
const FIRST = session('s1', '2027-01-04', {
  title: 'Breaking the pilot', present: 'Ana, Bo', script_ids: ['e1'], notes: 'Cold open on the quay.\n\nBo wants two suspects.',
  steps: [step('Outline', { who: 'Ana', due: '2027-01-08' }), step('Beat sheet', { who: 'Bo', done: true }), step('Pick a title')],
});
const SECOND = session('s2', '2027-01-06', {
  script_ids: ['e2'], steps: [step('Ferry research', { who: 'ana ', due: '2027-01-07', script_id: 'e2' }), step('Recut the ending', { who: 'Ana', script_id: 'e1' })],
});

it('keeps what is left from every session together, by person, soonest first', () => {
  const groups = openSteps([FIRST, SECOND]);
  expect(groups.map((g) => [g.who, g.steps.map((s) => s.step.id)])).toEqual([
    ['Ana', ['Ferry research', 'Outline', 'Recut the ending']],
    ['', ['Pick a title']],
  ]);
});

it('narrows to an episode by the step’s own, or its session’s when it has none', () => {
  const ids = (scriptId: string) => openSteps([FIRST, SECOND], scriptId).flatMap((g) => g.steps.map((s) => s.step.id));
  expect(ids('e1')).toEqual(['Outline', 'Recut the ending', 'Pick a title']);
  expect(ids('e2')).toEqual(['Ferry research']);
  expect(isAbout(SECOND, 'e1')).toBe(true);
  expect(isAbout(FIRST, 'e2')).toBe(false);
});

it('starts a session on the writer’s own day, with whoever was there last', () => {
  const late = new Date(2027, 0, 4, 23, 30);
  expect(dayOf(late)).toBe('2027-01-04');
  expect(dayLabel('2027-01-04')).toContain('4');
  expect(dayLabel('')).toBe('');
  expect(newSession('n', late, FIRST)).toMatchObject({ date: '2027-01-04', present: 'Ana, Bo', notes: '', steps: [] });
});

it('lists the latest session first, and the later of two on one day', () => {
  expect(sortSessions([FIRST, SECOND, session('s3', '2027-01-06')]).map((s) => s.id)).toEqual(['s3', 's2', 's1']);
});

it('offers each name once, however it was typed', () => {
  expect(roomPeople([FIRST, SECOND])).toEqual(['Ana', 'Bo']);
});

it('reads what is stored, keeping fields it does not know', () => {
  expect(readRoomNotes(undefined)).toEqual([]);
  expect(readRoomNotes([null, 'x', { title: 'no id' }, { id: 'a', mood: 'good', steps: [{ id: 'b', text: 3 }, null] }])).toEqual([
    { id: 'a', mood: 'good', date: '', title: '', present: '', script_ids: [], notes: '', steps: [step('b', { text: '' })] },
  ]);
  expect(withoutRoomNotes({ logline: 'x', room_notes: [FIRST] })).toEqual({ logline: 'x' });
});

it('follows the scripts to their new ids, and lets go of one that did not come across', () => {
  const [first, second] = withNewScriptIds([FIRST, SECOND], new Map([['e1', 'n1']]));
  expect(first.script_ids).toEqual(['n1']);
  expect(second.script_ids).toEqual([]);
  expect(second.steps.map((s) => s.script_id)).toEqual(['', 'n1']);
});

it('reports one session as notes to send round, ending with who does what next', () => {
  const table = roomNotesReport([FIRST, SECOND], EPISODES, 's1');
  expect(table.columns).toHaveLength(2);
  expect(table.summary).toContain('Breaking the pilot');
  expect(table.rows.map((r) => r[0])).toEqual(['Episodes', 'Who was there', 'Notes', '', 'Who does what next', '', '']);
  expect(table.rows.slice(2, 4).map((r) => r[1])).toEqual(['Cold open on the quay.', 'Bo wants two suspects.']);
  expect(table.rows[4][1]).toMatch(/^Ana: Outline \(by .*8.*\)$/);
  expect(table.rows[5][1]).toBe('Bo: Beat sheet (Done)');
  expect(table.rows[6][1]).toBe('Nobody yet: Pick a title');
});

it('names each session once when all are reported, by its episodes when it has no title', () => {
  const table = roomNotesReport([FIRST, SECOND], EPISODES);
  expect(table.columns).toHaveLength(3);
  const named = table.rows.map((r) => r[0]).filter(Boolean);
  expect(named).toHaveLength(2);
  expect(named[0]).toContain('The Ferry');
});

it('reports the next steps with what is open first, for everybody or one person', () => {
  const all = nextStepsReport([FIRST, SECOND], EPISODES);
  expect(all.rows.map((r) => r[1])).toEqual(['Ferry research', 'Outline', 'Recut the ending', 'Pick a title', 'Beat sheet']);
  expect(all.rows[0][2]).toBe('The Ferry');
  const parts = nextStepsParts([FIRST, SECOND]);
  expect(parts.map((p) => p.label)).toEqual(['Ana', 'Bo', 'Nobody yet']);
  expect(nextStepsReport([FIRST, SECOND], EPISODES, parts[1].id).rows.map((r) => r[1])).toEqual(['Beat sheet']);
  expect(nextStepsReport([FIRST, SECOND], EPISODES, parts[2].id).rows.map((r) => r[1])).toEqual(['Pick a title']);
});

it('merges notes written on two devices without losing or repeating anything', () => {
  expect(mergeNotes('A', 'A', 'B')).toBe('B');
  expect(mergeNotes('A', 'B', 'A')).toBe('B');
  expect(mergeNotes('A', 'A here', 'A there')).toBe('A there\n\nA here');
  expect(mergeNotes('A', 'A here', 'Before\n\nA\n\nafter')).toBe('Before\n\nA here\n\nafter');
  expect(mergeNotes('A', 'A\nhere', 'A there')).toBe('A there\nhere');
  expect(mergeNotes('A', '', 'A\n\nthere')).toBe('there');
  expect(mergeNotes('', 'here', 'there')).toBe('there\n\nhere');
  expect(mergeNotes(undefined, 'A\nB', 'A')).toBe('A\nB');
});
