import { describe, it, expect } from 'vitest';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import {
  applyCount, countWords, dayKey, draftPlan, DEFAULT_GOALS, goalFraction, heatmap, lastSevenDays, normalizeGoals, normalizeHistory,
  writingStreak, MAX_STEP, type ProgressState,
  rangeTotals, presetRange, logSession, normalizeSessions, SESSION_GAP_MS, MAX_SESSIONS, UNSAVED_SCRIPT,
  nextClockTime, nextSprintPhase, normalizeSprintSettings, DEFAULT_SPRINT_SETTINGS, type Sprint,
} from './writingGoals';

const empty = (): ProgressState => ({ history: {}, session: { words: 0, pages: 0 }, sprint: null, baseline: null });
const T = '2026-10-27';

describe('counting what was written', () => {
  it('takes the first count as a baseline only', () => {
    const s = applyCount(empty(), 's1', 1000, 10, T);
    expect(s.history).toEqual({});
    expect(s.baseline).toEqual({ scriptKey: 's1', words: 1000, pages: 10 });
  });

  it('adds increases to today, the session and a running sprint', () => {
    let s = applyCount(empty(), 's1', 1000, 10, T);
    s = { ...s, sprint: { endsAt: 0, durationMs: 0, words: 0, noBackspace: false } };
    s = applyCount(s, 's1', 1040, 11, T);
    s = applyCount(s, 's1', 1100, 11, T);
    expect(s.history[T]).toEqual({ words: 100, pages: 1 });
    expect(s.session).toEqual({ words: 100, pages: 1 });
    expect(s.sprint!.words).toBe(100);
  });

  it('does not subtract deletions, and counts rewriting after them', () => {
    let s = applyCount(empty(), 's1', 1000, 10, T);
    s = applyCount(s, 's1', 950, 10, T);
    s = applyCount(s, 's1', 980, 10, T);
    expect(s.history[T].words).toBe(30);
  });

  it('ignores script switches and big jumps (loading, imports, pastes)', () => {
    let s = applyCount(empty(), 's1', 1000, 10, T);
    s = applyCount(s, 's2', 5000, 50, T);
    s = applyCount(s, 's2', 5000 + MAX_STEP + 1, 55, T);
    s = applyCount(s, 's2', 5000 + MAX_STEP + 21, 55, T);
    expect(s.history[T]).toEqual({ words: 20, pages: 0 });
  });

  it('returns the same state when nothing changed', () => {
    const s = applyCount(empty(), 's1', 10, 1, T);
    expect(applyCount(s, 's1', 10, 1, T)).toBe(s);
  });
});

describe('goals, history and the heat-map', () => {
  it('counts words and keys days in local time', () => {
    expect(countWords('  INT. HOUSE - DAY\nShe runs. ')).toBe(6);
    expect(countWords('')).toBe(0);
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('caps goal progress and treats no goal as none', () => {
    expect(goalFraction(500, 1000)).toBe(0.5);
    expect(goalFraction(1500, 1000)).toBe(1);
    expect(goalFraction(10, 0)).toBe(0);
  });

  it('normalizes stored goals and history', () => {
    expect(normalizeGoals({ dailyWords: 750.6, sessionTarget: -3, sessionUnit: 'nope' }))
      .toEqual({ dailyWords: 750, sessionTarget: 0, sessionUnit: 'words', draftTarget: 0, draftUnit: 'pages', draftDeadline: '' });
    expect(normalizeGoals({ draftTarget: 110, draftUnit: 'words', draftDeadline: '2027-03-01' }))
      .toMatchObject({ draftTarget: 110, draftUnit: 'words', draftDeadline: '2027-03-01' });
    expect(normalizeGoals({ draftDeadline: 'March' }).draftDeadline).toBe('');
    expect(normalizeGoals({ draftDeadline: '2027-02-30' }).draftDeadline).toBe('');
    expect(normalizeGoals({ draftDeadline: '2027-13-01' }).draftDeadline).toBe('');
    expect(normalizeGoals({ draftDeadline: '2028-02-29' }).draftDeadline).toBe('2028-02-29');
    expect(normalizeHistory({ '2026-10-01': { words: 12, pages: 1 }, bad: { words: 1 }, '2026-10-02': { words: 0 } }))
      .toEqual({ '2026-10-01': { words: 12, pages: 1 } });
  });

  it('lays out weeks ending today, with levels relative to the best day and goal days lifted', () => {
    const today = new Date(2026, 9, 27); // a Tuesday
    const history = { '2026-10-27': { words: 100, pages: 0 }, '2026-10-26': { words: 400, pages: 0 }, '2026-10-20': { words: 10, pages: 0 } };
    const cols = heatmap(history, today, 2, 90);
    expect(cols).toHaveLength(2);
    expect(cols[1][0].key).toBe('2026-10-25'); // Sunday of this week
    expect(cols[1][1]).toMatchObject({ key: '2026-10-26', level: 4 });
    expect(cols[1][2]).toMatchObject({ key: '2026-10-27', level: 3 }); // 1/4 of best, but met the goal
    expect(cols[0][2]).toMatchObject({ key: '2026-10-20', level: 1 });
    expect(cols[1][3].future).toBe(true);
  });

  it('measures the streak and the last seven days', () => {
    const today = new Date(2026, 9, 27);
    const h = { '2026-10-26': { words: 5, pages: 0 }, '2026-10-25': { words: 5, pages: 0 }, '2026-10-23': { words: 5, pages: 0 } };
    expect(writingStreak(h, today)).toBe(2);
    expect(writingStreak({ ...h, '2026-10-27': { words: 1, pages: 0 } }, today)).toBe(3);
    expect(lastSevenDays(h, today)).toBe(15);
  });
});

describe('draft target', () => {
  const goals = { ...DEFAULT_GOALS, draftTarget: 100, draftUnit: 'pages' as const, draftDeadline: '2027-03-10' };
  const today = new Date(2027, 2, 1);

  it('works out what to write each day to finish by the deadline, today included', () => {
    expect(draftPlan(goals, { words: 0, pages: 55 }, today))
      .toEqual({ done: 55, target: 100, unit: 'pages', daysLeft: 10, perDay: 4.5, reached: false });
    expect(draftPlan({ ...goals, draftUnit: 'words', draftTarget: 20000 }, { words: 18001, pages: 90 }, today)?.perDay).toBe(200);
  });

  it('says when it is reached, when the deadline is today, and when it has passed', () => {
    expect(draftPlan(goals, { words: 0, pages: 120 }, today)).toMatchObject({ reached: true, perDay: 0 });
    expect(draftPlan(goals, { words: 0, pages: 97 }, new Date(2027, 2, 10, 23, 0))).toMatchObject({ daysLeft: 1, perDay: 3 });
    expect(draftPlan(goals, { words: 0, pages: 97 }, new Date(2027, 2, 11))).toMatchObject({ daysLeft: 0, perDay: 0, reached: false });
  });

  it('needs both a target and a deadline', () => {
    expect(draftPlan({ ...goals, draftDeadline: '' }, { words: 0, pages: 1 }, today)).toBeNull();
    expect(draftPlan({ ...goals, draftTarget: 0 }, { words: 0, pages: 1 }, today)).toBeNull();
  });
});

describe('writing over a range of days', () => {
  const history = { '2026-10-01': { words: 300, pages: 1 }, '2026-10-03': { words: 800, pages: 2 }, '2026-11-01': { words: 50, pages: 0 } };

  it('adds up the words and pages between two days, both included', () => {
    expect(rangeTotals(history, '2026-10-01', '2026-10-31')).toEqual({
      words: 1100, pages: 3, days: 31, writingDays: 2, best: { key: '2026-10-03', words: 800 },
    });
  });

  it('takes the days in either order and has no best day when nothing was written', () => {
    expect(rangeTotals(history, '2026-10-03', '2026-10-01').words).toBe(1100);
    expect(rangeTotals(history, '2026-10-10', '2026-10-12')).toEqual({ words: 0, pages: 0, days: 3, writingDays: 0, best: null });
  });

  it('counts nothing for a malformed day, and a long range costs no more than a short one', () => {
    expect(rangeTotals(history, '0202-01-01', '2026-10-31').words).toBe(1100);
    expect(rangeTotals(history, '0202-13-01', '2026-10-31')).toEqual({ words: 0, pages: 0, days: 0, writingDays: 0, best: null });
    expect(rangeTotals(history, '', '2026-10-31').days).toBe(0);
  });

  it('turns a preset into days ending today', () => {
    const today = new Date(2026, 9, 29); // a Thursday
    expect(presetRange('week', today)).toEqual({ from: '2026-10-25', to: '2026-10-29' });
    expect(presetRange('month', today)).toEqual({ from: '2026-10-01', to: '2026-10-29' });
    expect(presetRange('last30', today)).toEqual({ from: '2026-09-30', to: '2026-10-29' });
    expect(presetRange('year', today)).toEqual({ from: '2026-01-01', to: '2026-10-29' });
    expect(presetRange('custom', today)).toBeNull();
  });
});

describe('the session log', () => {
  const t0 = new Date(2026, 9, 29, 9).getTime();

  it('extends a session while writing keeps coming and starts another after a long pause', () => {
    let log = logSession([], 's1', 40, 0, t0);
    log = logSession(log, 's1', 60, 1, t0 + 20 * 60_000);
    expect(log).toEqual([{ script: 's1', start: t0, end: t0 + 20 * 60_000, words: 100, pages: 1 }]);
    log = logSession(log, 's1', 10, 0, t0 + 20 * 60_000 + SESSION_GAP_MS + 1);
    expect(log).toHaveLength(2);
  });

  it('starts a session with its first edit, not with the count that follows it', () => {
    const min = 60_000;
    let log = logSession([], 's1', 40, 0, t0 + 5 * min, t0);
    expect(log).toEqual([{ script: 's1', start: t0, end: t0 + 5 * min, words: 40, pages: 0 }]);
    // The pause before the next edit decides, not how long the edits then went on.
    log = logSession(log, 's1', 60, 0, t0 + 40 * min, t0 + 30 * min);
    expect(log).toHaveLength(1);
    log = logSession(log, 's1', 10, 0, t0 + 75 * min, t0 + 71 * min);
    expect(log.map((s) => s.start)).toEqual([t0, t0 + 71 * min]);
  });

  it('logs when the writing was done, however late it is counted', () => {
    const store = useWritingGoalsStore.getState;
    useWritingGoalsStore.setState({ sessions: [], history: {}, baseline: { scriptKey: 's1', words: 10, pages: 1 } });
    // The computer slept for three hours between the last edit and the count.
    store().recordCount('s1', 30, 1, new Date(t0 + 180 * 60_000), { from: t0, to: t0 + 60_000 });
    expect(store().sessions).toEqual([{ script: 's1', start: t0, end: t0 + 60_000, words: 20, pages: 0 }]);
  });

  it('keeps each script in its own sessions and ignores counts that add nothing', () => {
    let log = logSession([], 's1', 40, 0, t0);
    log = logSession(log, 's2', 5, 0, t0 + 60_000);
    log = logSession(log, 's1', 5, 0, t0 + 120_000);
    expect(log.map((s) => [s.script, s.words])).toEqual([['s1', 45], ['s2', 5]]);
    expect(logSession(log, 's1', 0, 0, t0)).toBe(log);
  });

  it('keeps no sessions for a document with no script id', () => {
    expect(logSession([], UNSAVED_SCRIPT, 40, 1, t0)).toEqual([]);
  });

  it('keeps only the most recent sessions', () => {
    const full = Array.from({ length: MAX_SESSIONS }, (_, i) => ({ script: `s${i}`, start: 1, end: 1, words: 1, pages: 0 }));
    const log = logSession(full, 'new', 1, 0, t0);
    expect(log).toHaveLength(MAX_SESSIONS);
    expect(log[log.length - 1].script).toBe('new');
  });

  it('drops malformed stored sessions', () => {
    expect(normalizeSessions([
      { script: 's1', start: 10, end: 20, words: 5, pages: 0 },
      { script: '', start: 10, end: 20 },
      { script: 's1', start: 30, end: 20 },
      'nonsense',
    ])).toEqual([{ script: 's1', start: 10, end: 20, words: 5, pages: 0 }]);
    expect(normalizeSessions(null)).toEqual([]);
  });
});

describe('sprints with breaks', () => {
  const MIN = 60_000;
  const first: Sprint = {
    endsAt: 25 * MIN, durationMs: 25 * MIN, words: 0, noBackspace: true,
    rounds: { round: 1, of: 2, sprintMs: 25 * MIN, breakMs: 5 * MIN, onBreak: false },
  };

  it('runs sprint, break, sprint and then ends', () => {
    const rest = nextSprintPhase({ ...first, words: 80 }, 25 * MIN)!;
    expect(rest).toMatchObject({ endsAt: 30 * MIN, durationMs: 5 * MIN, words: 80, rounds: { round: 2, onBreak: true } });
    const second = nextSprintPhase(rest, 30 * MIN)!;
    expect(second).toMatchObject({ endsAt: 55 * MIN, durationMs: 25 * MIN, words: 80, noBackspace: true, rounds: { round: 2, onBreak: false } });
    expect(nextSprintPhase(second, 55 * MIN)).toBeNull();
  });

  it('gives the next sprint its own length after one was extended, and starts it unpaused', () => {
    const rest = nextSprintPhase({ ...first, durationMs: 30 * MIN, pausedAt: 3 }, 30 * MIN)!;
    expect(rest.pausedAt).toBeUndefined();
    expect(nextSprintPhase(rest, 35 * MIN)!.durationMs).toBe(25 * MIN);
  });

  it('ends a single sprint', () => {
    expect(nextSprintPhase({ endsAt: 1, durationMs: 1, words: 0, noBackspace: false }, 1)).toBeNull();
  });

  it('counts words written on a break for the day but not for the sprint', () => {
    let s = applyCount(empty(), 's1', 100, 1, T);
    s = { ...s, sprint: nextSprintPhase({ ...first, words: 80 }, 0) };
    s = applyCount(s, 's1', 120, 1, T);
    expect(s.history[T].words).toBe(20);
    expect(s.sprint!.words).toBe(80);
  });
});

describe('sprint length', () => {
  it('finds the next time the clock reads a time, today or tomorrow', () => {
    const now = new Date(2026, 11, 31, 14, 30, 20);
    expect(nextClockTime('15:00', now)).toBe(new Date(2026, 11, 31, 15, 0).getTime());
    expect(nextClockTime('14:30', now)).toBe(new Date(2027, 0, 1, 14, 30).getTime());
    expect(nextClockTime('', now)).toBeNull();
    expect(nextClockTime('24:00', now)).toBeNull();
  });

  it('keeps stored settings within range', () => {
    expect(normalizeSprintSettings(null)).toEqual(DEFAULT_SPRINT_SETTINGS);
    expect(normalizeSprintSettings({ minutes: 0, breakMinutes: -5, rounds: 99, sound: 'yes' }))
      .toEqual({ minutes: 1, breakMinutes: 0, rounds: 12, sound: false });
    expect(normalizeSprintSettings({ minutes: 50, breakMinutes: 10, rounds: 3, sound: true }))
      .toEqual({ minutes: 50, breakMinutes: 10, rounds: 3, sound: true });
  });
});
