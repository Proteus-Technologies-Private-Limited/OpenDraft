import type { JSONContent } from '@tiptap/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../stores/editorStore';
import { DEFAULT_TIMING_OPTIONS } from './scriptTiming';
import { SAVE_METADATA_KEYS } from './saveContent';
import { resetStoresForImport } from './importScreenplay';
import { scheduleScenes, reportsFor, type ReportInput } from './scriptReports';
import { episodeSceneOf } from './scheduleEpisodes';
import { layOutSchedule, normalizeSchedule, type ShootDay } from './shootingSchedule';
import { dailyReport, eighthsLeft, loggedScenes, shootProgress, takeLogParts, takeLogReport } from './shootLogReports';
import { laneX, lineRuns } from './linedScriptPdf';
import {
  cameraOn, coverage, dayHasLog, nextSlate, nextTake, normalizeShootLog, parseTakeTime, renameInShootLog, sceneLines, setCoverage, speakersIn, tramlines, withoutDay,
  type Setup, type ShootLog, type Take,
} from './shootLog';

vi.mock('jspdf', () => ({ jsPDF: class {}, default: class {} }));

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: text ? [{ type: 'text', text }] : [] });
const heading = (text: string, uid: string, sceneNumber: string) => block('sceneHeading', text, { sceneUid: uid, sceneNumber });

const doc: JSONContent = {
  type: 'doc',
  content: [
    heading('INT. KITCHEN - DAY', 'k', '12'),
    block('action', 'Anna pours coffee.'),
    block('character', 'ANNA'),
    block('dialogue', 'You are late.'),
    block('character', "BEN (CONT'D)"),
    block('parenthetical', '(tired)'),
    block('dialogue', 'I know.'),
    block('note', 'Not printed.'),
    block('action', 'He sits.'),
    heading('EXT. YARD - NIGHT', 'y', '13'),
    block('action', 'Rain.'),
  ],
};
const kitchen = () => sceneLines(doc).get('k')!;
const setup = (id: string, change: Partial<Setup> = {}): Setup => ({
  id, sceneId: 'k', scene: { number: '12', heading: 'INT. KITCHEN - DAY' }, dayId: 'd1', slate: id, shot: '', off: [], takes: [], ...change,
});
const take = (number: number, change: Partial<Take> = {}): Take => ({ id: `t${number}`, number, ...change });

const days: ShootDay[] = [
  { id: 'd1', label: '', date: '2027-03-01', sceneIds: ['k'] },
  { id: 'd2', label: '', date: '2027-03-02', sceneIds: ['y'] },
];
const input = (shootLog: ShootLog | null, part?: string): ReportInput => ({
  doc, characterProfiles: [], tags: [], tagCategories: [], timing: DEFAULT_TIMING_OPTIONS, shootingSchedule: days, shootLog, part,
});
const scenes = scheduleScenes(input(null));
const laid = layOutSchedule(days, scenes).days;

describe('reading a saved log', () => {
  it('is null for nothing logged', () => {
    for (const raw of [null, undefined, '', 'nonsense', [], {}, { setups: [], days: {} }, { days: { d1: { scenes: {} } } }]) expect(normalizeShootLog(raw)).toBeNull();
  });

  it('survives damaged entries and keeps fields it does not know', () => {
    const log = normalizeShootLog(JSON.stringify({
      setups: [null, { slate: 'no scene' }, { id: 's', sceneId: 'k', off: [1, 'BEN'], takes: [7, { number: 2, rating: 'great', seconds: -4, lens: '50' }], filter: 'ND' }],
      days: { d1: { firstShot: '7am', wrap: '19:30', scenes: { k: { eighths: 3, done: true }, y: 'x' }, weather: 'rain' } },
    }))!;
    expect(log.setups).toHaveLength(1);
    expect(log.setups[0]).toMatchObject({ off: ['BEN'], filter: 'ND', slate: '', takes: [{ number: 2, lens: '50' }] });
    expect(log.setups[0].takes[0]).not.toHaveProperty('rating');
    expect(log.setups[0].takes[0]).not.toHaveProperty('seconds');
    expect(log.days.d1).toEqual({ wrap: '19:30', scenes: { k: { eighths: 3, done: true } }, weather: 'rain' });
  });
});

describe('slates and takes', () => {
  it('letters a scene\'s setups without I and O', () => {
    const slates: Setup[] = [];
    for (let i = 0; i < 27; i++) slates.push(setup(nextSlate(slates, '12')));
    expect(slates.map((s) => s.slate)).toEqual(['12', ...'ABCDEFGHJKLMNPQRSTUVWXYZ'].map((s, i) => (i ? `12${s}` : s)).concat('12AA', '12AB'));
  });

  it('counts on from slates numbered through the shoot', () => {
    expect(nextSlate([setup('1')], '12')).toBe('2');
    expect(nextSlate([setup('1'), setup('12')], '13')).toBe('13');
    expect(nextSlate([setup('12')], '13')).toBe('13');
    expect(nextSlate([setup('12')], '12')).toBe('12A');
  });

  it('numbers the next take and keeps it on the same rolls', () => {
    const next = nextTake(setup('12', { takes: [take(1), take(4, { cameraRoll: 'A003', soundRoll: 'S1', note: 'boom in' })] }), 42);
    expect(next).toMatchObject({ number: 5, seconds: 42, cameraRoll: 'A003', soundRoll: 'S1' });
    expect(next.note).toBeUndefined();
  });

  it('reads a running time', () => {
    expect(['1:05', '65', '', '1:75', 'soon'].map(parseTakeTime)).toEqual([65, 65, 0, null, null]);
  });
});

describe('lining', () => {
  it('lists a scene\'s printed lines with who speaks them', () => {
    expect(kitchen().map((l) => l.nodeIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 8]);
    expect(kitchen().map((l) => l.speakers.join())).toEqual(['', '', 'ANNA', 'ANNA', 'BEN', 'BEN', 'BEN', '']);
    expect(speakersIn(kitchen())).toEqual(['ANNA', 'BEN']);
  });

  it('covers the whole scene until a line is chosen', () => {
    expect(coverage(setup('12'), kitchen())).toEqual({ from: 0, to: 7, check: false });
    const part = setCoverage(setCoverage(setup('12A'), kitchen(), 'from', 2), kitchen(), 'to', 6);
    expect(coverage(part, kitchen())).toEqual({ from: 2, to: 6, check: false });
    expect(setCoverage(setCoverage(part, kitchen(), 'from', 0), kitchen(), 'to', 7)).toEqual(setup('12A'));
  });

  it('moves the other end along when one passes it', () => {
    const part = setCoverage(setup('12A'), kitchen(), 'to', 3);
    expect(coverage(setCoverage(part, kitchen(), 'from', 5), kitchen())).toMatchObject({ from: 5, to: 5 });
  });

  it('follows its lines when the scene grows, and says when one was rewritten', () => {
    const part = setCoverage(setCoverage(setup('12A'), kitchen(), 'from', 2), kitchen(), 'to', 6);
    const content = doc.content!;
    const longer = sceneLines({ type: 'doc', content: [content[0], block('action', 'New.'), ...content.slice(1)] }).get('k')!;
    expect(coverage(part, longer)).toEqual({ from: 3, to: 7, check: false });
    const rewritten = sceneLines({ type: 'doc', content: content.map((n, i) => (i === 6 ? block('dialogue', 'Sorry.') : n)) }).get('k')!;
    expect(coverage(part, rewritten)).toEqual({ from: 2, to: 6, check: true });
  });

  it('knows a cue whose (CONT\'D) came or went', () => {
    expect(coverage(setup('12A', { from: { index: 4, text: 'BEN', before: 'You are late.', after: 'I know.' } }), kitchen())).toMatchObject({ from: 4, check: false });
  });

  describe('when a cue or a line comes more than once', () => {
    // ANNA's cues are lines 2 and 6 of the scene.
    const talk = [
      heading('INT. KITCHEN - DAY', 'k', '12'), block('action', 'Anna pours coffee.'),
      block('character', 'ANNA'), block('dialogue', 'You are late.'),
      block('character', 'BEN'), block('dialogue', 'I know.'),
      block('character', 'ANNA'), block('parenthetical', '(softly)'), block('dialogue', 'Sit down.'),
      block('character', 'BEN'), block('dialogue', 'I know.'),
      block('action', 'He sits.'),
    ];
    const read = (content: JSONContent[]) => sceneLines({ type: 'doc', content }).get('k')!;
    const second = setCoverage(setup('12A'), read(talk), 'from', 6);
    const added = [block('action', 'One.'), block('action', 'Two.'), block('action', 'Three.')];

    it('stays on its own speech when lines are added above', () => {
      expect(coverage(second, read(talk))).toMatchObject({ from: 6, check: false });
      expect(coverage(second, read([talk[0], ...added, ...talk.slice(1)]))).toMatchObject({ from: 9, check: false });
      // Ends on BEN's second "I know.".
      const ends = setCoverage(setup('12B'), read(talk), 'to', 10);
      expect(coverage(ends, read([talk[0], ...added, ...talk.slice(1)]))).toMatchObject({ to: 13, check: false });
    });

    it('is still found when the speech or the line before it is rewritten', () => {
      expect(coverage(second, read(talk.map((n, i) => (i === 8 ? block('dialogue', 'Sit.') : n))))).toMatchObject({ from: 6, check: false });
      expect(coverage(second, read(talk.map((n, i) => (i === 5 ? block('dialogue', 'Sorry.') : n))))).toMatchObject({ from: 6, check: false });
    });

    it('asks when its speech was cut and only another with that cue is left', () => {
      expect(coverage(second, read(talk.filter((_, i) => i < 6 || i > 8))).check).toBe(true);
    });

    it('asks when it cannot tell which of two it was', () => {
      const pair = [block('character', 'ANNA'), block('dialogue', 'Go.'), block('character', 'BEN'), block('dialogue', 'Go.')];
      const twice = [talk[0], ...pair, ...pair, ...pair];
      const middle = setCoverage(setup('12A'), read(twice), 'from', 5);
      expect(coverage(middle, read(twice))).toMatchObject({ from: 5, check: false });
      expect(coverage(middle, read([twice[0], ...added.slice(0, 2), ...twice.slice(1)])).check).toBe(true);
    });

    it('keeps asking about the other end when only one is set again', () => {
      const cut = read(talk.filter((_, i) => i < 6 || i > 8));
      expect(coverage(setCoverage(second, cut, 'to', 7), cut).check).toBe(true);
      expect(coverage(setCoverage(second, cut, 'from', 4), cut)).toMatchObject({ from: 4, check: false });
    });

    it('marks the setup for the PDF', () => {
      const content = talk.filter((_, i) => i < 6 || i > 8);
      expect(tramlines({ type: 'doc', content }, [setup('12'), second]).map((l) => l.check)).toEqual([false, true]);
    });
  });

  it('is off camera only where everyone speaking is', () => {
    const single = setup('12A', { off: ['BEN'] });
    expect(kitchen().map((l) => cameraOn(single, l))).toEqual(['on', 'on', 'on', 'on', 'off', 'off', 'off', 'on']);
    const dual = { nodeIndex: 0, type: 'dualDialogue', text: '', speakers: ['ANNA', 'BEN'] };
    expect(cameraOn(single, dual)).toBe('on');
    expect(cameraOn(setup('x', { off: ['BEN', 'ANNA'] }), dual)).toBe('off');
  });

  it('gives each setup of a scene a lane, and leaves out scenes not in the document', () => {
    const lines = tramlines(doc, [setup('12'), setup('13', { sceneId: 'y' }), setup('12A', { off: ['BEN'] }), setup('99', { sceneId: 'cut' })]);
    expect(lines.map((l) => [l.slate, l.lane, l.lanes])).toEqual([['12', 0, 2], ['12A', 1, 2], ['13', 0, 1]]);
    expect(lines[1].nodes.filter((n) => n.camera === 'off').map((n) => n.nodeIndex)).toEqual([4, 5, 6]);
  });

  it('is drawn unbroken down a page and carried to the next', () => {
    const [line] = tramlines(doc, [setup('12A', { off: ['BEN'] })]);
    const placements = [0, 1, 2, 3, 4, 5, 6, 8].map((srcIndex, i) => ({ srcIndex, sheet: i < 6 ? 1 : 2, top: 100 + (i % 6) * 24, bottom: 112 + (i % 6) * 24 }));
    expect(lineRuns(line, placements, 1)).toEqual({ ends: false, runs: [{ camera: 'on', top: 100, bottom: 196 }, { camera: 'off', top: 196, bottom: 232 }] });
    expect(lineRuns(line, placements, 2)).toEqual({ ends: true, runs: [{ camera: 'off', top: 100, bottom: 124 }, { camera: 'on', top: 124, bottom: 136 }] });
    expect(lineRuns(line, placements, 3)).toBeNull();
  });

  it('keeps every lane inside the text however many there are', () => {
    for (const lanes of [1, 5, 40]) for (let lane = 0; lane < lanes; lane++) {
      const x = laneX(lane, lanes, 108, 540);
      expect(x).toBeLessThan(540);
      expect(x).toBeGreaterThan(108 - 6);
    }
  });
});

describe('days and renames', () => {
  const log: ShootLog = { setups: [setup('12', { off: ['BEN'], from: { index: 4, text: "BEN (CONT'D)", before: 'You are late.', after: 'I know.' } })], days: { d1: { wrap: '19:00', scenes: {} } } };

  it('keeps a removed day\'s takes with their scene', () => {
    expect(dayHasLog(log, 'd1')).toBe(true);
    const after = withoutDay(log, 'd1')!;
    expect(after.setups[0].dayId).toBe('');
    expect(after.days).toEqual({});
    expect(withoutDay(log, 'd2')).toBe(log);
    expect(takeLogParts(input(after)).map((p) => p.id)).toEqual(['none']);
    expect(takeLogReport(input(after)).rows).toHaveLength(1);
  });

  it('follows a renamed character', () => {
    const after = renameInShootLog(log, 'Ben', 'Tom')!;
    expect(after.setups[0]).toMatchObject({ off: ['TOM'], from: { index: 4, text: "TOM (CONT'D)" } });
    expect(renameInShootLog(log, 'Zoe', 'Tom')).toBe(log);
  });
});

describe('reports', () => {
  const log: ShootLog = {
    setups: [
      setup('12', { shot: 'Master', takes: [take(1, { rating: 'ng', seconds: 40 }), take(2, { rating: 'circled', seconds: 45, cameraRoll: 'A1', note: 'best' })] }),
      setup('12A'),
      setup('13', { sceneId: 'y', dayId: 'd2', takes: [take(1)] }),
    ],
    days: { d1: { firstShot: '08:10', notes: 'Rain\n\nLost an hour', scenes: { k: { eighths: 1, done: false } } }, d2: { scenes: { k: { eighths: 1, done: true }, y: { eighths: 1, done: true } } } },
  };

  it('lists every take, and a setup with none', () => {
    const table = takeLogReport(input(log));
    expect(table.rows.map((r) => [r[1], r[2], r[4], r[6]])).toEqual([['12', '12', 1, '0:40'], ['12', '12', 2, '0:45'], ['12', '12A', '', ''], ['13', '13', 1, '']]);
    expect(takeLogReport(input(log, 'd2')).rows).toHaveLength(1);
    expect(reportsFor(doc, '').some((r) => r.id === 'take-log')).toBe(true);
  });

  it('adds up what was shot before, that day and in all', () => {
    const total = scenes.reduce((n, s) => n + s.eighths, 0);
    const p = shootProgress(log, laid, 'd2', scenes);
    expect(p.total).toMatchObject({ scenes: 2, eighths: total });
    expect(p.before).toMatchObject({ scenes: 0, eighths: 1, setups: 2 });
    expect(p.today).toMatchObject({ scenes: 2, eighths: 2, setups: 1 });
    expect(p.toDate).toMatchObject({ scenes: 2, eighths: 3, setups: 3 });
    expect(p.left.scenes).toBe(0);
    expect(p.left.eighths).toBe(Math.max(0, total - 3));
  });

  it('does not take a scene that was shot and then cut off what is left', () => {
    const cut = { ...log, days: { ...log.days, d1: { scenes: { gone: { eighths: 8, done: true } } }, d2: { scenes: {} } } };
    const p = shootProgress(cut, laid, 'd2', scenes);
    expect(p.toDate).toMatchObject({ scenes: 1, eighths: 8 });
    expect(p.left).toMatchObject({ scenes: 2, eighths: p.total.eighths, seconds: p.total.seconds });
  });

  it('has nothing left once every scene but the omitted ones is shot', () => {
    const omitted = { ...doc, content: [...doc.content!, block('sceneHeading', 'OMITTED', { sceneUid: 'o', sceneNumber: '14', omitted: true })] };
    const all = scheduleScenes({ ...input(null), doc: omitted });
    const everything = (ids: string[]) => ({ setups: [], days: { d1: { scenes: Object.fromEntries(ids.map((id) => [id, { eighths: all.find((s) => s.uid === id)!.eighths, done: true }])) } } });
    const progress = (ids: string[]) => shootProgress(everything(ids), layOutSchedule(days, all).days, 'd1', all);
    expect(progress(['k', 'y']).total.scenes).toBe(2);
    expect(progress(['k', 'y']).left).toMatchObject({ scenes: 0, eighths: 0, seconds: 0 });
    // Shot, then omitted: it was shot, and the rest is still to do.
    expect(progress(['k', 'o'])).toMatchObject({ toDate: { scenes: 2 }, left: { scenes: 1 } });
  });

  it('leaves out an omitted scene of another episode', () => {
    const strip = episodeSceneOf({ scriptId: 'e2', title: 'Two', scenes: [] }, { ...scenes[0], omitted: true });
    const withEpisode = normalizeSchedule([{ ...days[0], sceneIds: ['k', 'episode:1'], episodeScenes: { 'episode:1': strip } }, days[1]]);
    expect(shootProgress(null, layOutSchedule(withEpisode, scenes).days, 'd1', scenes).total.scenes).toBe(2);
  });

  it('counts no more of a scene than its length', () => {
    const long = scenes.map((s) => ({ ...s, eighths: 4, seconds: 40 }));
    const over: ShootLog = { setups: [], days: { d1: { scenes: { k: { eighths: 3, done: false } } }, d2: { scenes: { k: { eighths: 3, done: true } } } } };
    const p = shootProgress(over, layOutSchedule(days, long).days, 'd2', long);
    expect([p.before.eighths, p.today.eighths, p.toDate.eighths, p.left.eighths]).toEqual([3, 1, 4, 4]);
    expect([p.toDate.seconds, p.left.seconds]).toEqual([40, 40]);
  });

  it('knows what a scene has left', () => {
    expect(eighthsLeft(log, 'k', 5, 'd2')).toBe(4);
    expect(eighthsLeft(log, 'k', 5, 'd9')).toBe(3);
    expect(eighthsLeft(null, 'k', 5, 'd1')).toBe(5);
  });

  it('puts a scene shot on another day in that day\'s report, and one cut since', () => {
    expect(loggedScenes(log, laid[1], laid, scenes).map((s) => s.id)).toEqual(['y', 'k']);
    const cut = { ...log, setups: [...log.setups, setup('40', { sceneId: 'cut', scene: { number: '40', heading: 'INT. GONE' }, dayId: 'd2' })] };
    expect(loggedScenes(cut, laid[1], laid, scenes).find((s) => s.id === 'cut')!.scene).toMatchObject({ number: '40', heading: 'INT. GONE' });
  });

  it('builds the day\'s report', () => {
    const tables = dailyReport(log, laid, 'd1', scenes);
    expect(tables).toHaveLength(5);
    expect(tables[0].rows[0][1]).toMatch(/8:10/);
    expect(tables[3].rows).toEqual([['12', 'Master', 2, '2', '1:25'], ['12A', '', 0, '', '0:00']]);
    expect(tables[4].rows).toEqual([['Rain'], ['Lost an hour']]);
    expect(dailyReport(null, laid, 'd2', scenes)).toHaveLength(4);
  });
});

describe('saved with the script', () => {
  const store = () => useEditorStore.getState();
  beforeEach(() => store().setShootLog({ setups: [setup('12')], days: {} }));

  it('is a saved key, and is cleared for another script', () => {
    expect(SAVE_METADATA_KEYS).toContain('_shootLog');
    resetStoresForImport();
    expect(store().shootLog).toBeNull();
  });
});
