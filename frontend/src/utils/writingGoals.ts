/**
 * Writing goals, sprints and the words-written history (Tools → Writing Goals).
 *
 * Progress is measured from the script itself: a few seconds after the writer
 * stops typing, the script's word and page counts are compared with the last
 * ones seen, and any increase is "written" — added to today, to this session
 * and to a running sprint. Deleting does not subtract: an afternoon of
 * rewriting is still an afternoon of writing.
 *
 * Two things are deliberately not counted, since neither is writing:
 * - the first count after a script is opened or switched to (it only sets the
 *   baseline), and
 * - a single jump of more than MAX_STEP words between two counts (an import, a
 *   large paste, a script loading in after the baseline was taken).
 *
 * Everything stays on this device. Nothing here is sent anywhere.
 */

/** Words or pages written on one day. */
export interface DayProgress {
  words: number;
  pages: number;
}

/** `YYYY-MM-DD` in local time → what was written that day. */
export type WritingHistory = Record<string, DayProgress>;

export type GoalUnit = 'words' | 'pages';

export interface WritingGoals {
  /** Words to write each day; 0 for no daily goal. */
  dailyWords: number;
  /** Target for this session; 0 for none. */
  sessionTarget: number;
  sessionUnit: GoalUnit;
  /** How long the draft should be by `draftDeadline`; 0 for no draft target. */
  draftTarget: number;
  draftUnit: GoalUnit;
  /** `YYYY-MM-DD`, local time; '' for none. */
  draftDeadline: string;
}

export interface Sprint {
  /** Epoch ms the sprint ends. */
  endsAt: number;
  /** Length in ms, for the progress display. */
  durationMs: number;
  /** Words written so far in the sprint. */
  words: number;
  /** Backspace and Delete do nothing until the sprint ends. */
  noBackspace: boolean;
  /** Epoch ms the sprint was paused at; absent while it runs (WCAG 2.2.1). */
  pausedAt?: number;
  /** Several sprints in a row with breaks between them; absent for a single sprint. */
  rounds?: SprintRounds;
}

export interface SprintRounds {
  /** The sprint running now, or the one that follows the break, from 1. */
  round: number;
  of: number;
  sprintMs: number;
  breakMs: number;
  onBreak: boolean;
}

/** What the writer last picked for a sprint. */
export interface SprintSettings {
  minutes: number;
  /** Minutes of break between sprints; 0 for a single sprint. */
  breakMinutes: number;
  /** How many sprints, when there are breaks. */
  rounds: number;
  /** Play a sound when a sprint or a break ends. */
  sound: boolean;
}

export const MAX_SPRINT_MINUTES = 600;
export const MAX_SPRINT_ROUNDS = 12;
export const DEFAULT_SPRINT_SETTINGS: SprintSettings = { minutes: 15, breakMinutes: 0, rounds: 4, sound: false };

/** Normalizes stored sprint settings: whole numbers within range. */
export function normalizeSprintSettings(raw: unknown): SprintSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const within = (v: unknown, min: number, max: number, fallback: number) => (
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : fallback
  );
  return {
    minutes: within(r.minutes, 1, MAX_SPRINT_MINUTES, DEFAULT_SPRINT_SETTINGS.minutes),
    breakMinutes: within(r.breakMinutes, 0, MAX_SPRINT_MINUTES, DEFAULT_SPRINT_SETTINGS.breakMinutes),
    rounds: within(r.rounds, 2, MAX_SPRINT_ROUNDS, DEFAULT_SPRINT_SETTINGS.rounds),
    sound: r.sound === true,
  };
}

/** What follows when a sprint's or a break's time is up; null when that was the last sprint. */
export function nextSprintPhase(sprint: Sprint, now: number): Sprint | null {
  const { rounds } = sprint;
  if (!rounds || (!rounds.onBreak && rounds.round >= rounds.of)) return null;
  const durationMs = rounds.onBreak ? rounds.sprintMs : rounds.breakMs;
  return {
    endsAt: now + durationMs,
    durationMs,
    words: sprint.words,
    noBackspace: sprint.noBackspace,
    rounds: { ...rounds, onBreak: !rounds.onBreak, round: rounds.onBreak ? rounds.round : rounds.round + 1 },
  };
}

/** Epoch ms of the next time the clock reads `time` (HH:MM), tomorrow if it has passed; null if it is not a time. */
export function nextClockTime(time: string, now: Date): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) return null;
  const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, Number(m[1]), Number(m[2])).getTime();
  return at(0) > now.getTime() ? at(0) : at(1);
}

/** Milliseconds a sprint has left at `now`, holding still while it is paused. */
export function sprintLeft(sprint: Sprint, now: number): number {
  const at = sprint.pausedAt ?? now;
  return Math.min(sprint.durationMs, Math.max(0, sprint.endsAt - at));
}

/** What the tracker last saw, so the next count can be compared with it. */
export interface Baseline {
  scriptKey: string;
  words: number;
  pages: number;
}

export interface ProgressState {
  history: WritingHistory;
  session: DayProgress;
  sprint: Sprint | null;
  baseline: Baseline | null;
}

/** A larger single increase than this is an import or a paste, not writing. */
export const MAX_STEP = 500;
/** Pages can jump on load the same way; more than this at once is not writing. */
export const MAX_PAGE_STEP = 3;

export const DEFAULT_GOALS: WritingGoals = {
  dailyWords: 0, sessionTarget: 0, sessionUnit: 'words', draftTarget: 0, draftUnit: 'pages', draftDeadline: '',
};

/** Local-time date key for `date`. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Words in a script's text, counted the way Script Statistics counts them. */
export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/**
 * The state after seeing the script `scriptKey` at `words` / `pages` on
 * `today`. Returns `state` itself when nothing changed.
 */
export function applyCount(
  state: ProgressState,
  scriptKey: string,
  words: number,
  pages: number,
  today: string,
): ProgressState {
  const base = state.baseline;
  const baseline = { scriptKey, words, pages };
  if (!base || base.scriptKey !== scriptKey) return { ...state, baseline };
  if (base.words === words && base.pages === pages) return state;

  const dw = words - base.words;
  const dp = pages - base.pages;
  const addWords = dw > 0 && dw <= MAX_STEP ? dw : 0;
  const addPages = dp > 0 && dp <= MAX_PAGE_STEP && dw <= MAX_STEP ? dp : 0;
  if (!addWords && !addPages) return { ...state, baseline };

  const day = state.history[today] ?? { words: 0, pages: 0 };
  return {
    baseline,
    history: { ...state.history, [today]: { words: day.words + addWords, pages: day.pages + addPages } },
    session: { words: state.session.words + addWords, pages: state.session.pages + addPages },
    // Words written during a break count for the day, not for the sprint.
    sprint: state.sprint && !state.sprint.rounds?.onBreak ? { ...state.sprint, words: state.sprint.words + addWords } : state.sprint,
  };
}

/** Fraction of a goal reached, 0–1; 0 when there is no goal. */
export function goalFraction(done: number, target: number): number {
  return target > 0 ? Math.min(1, done / target) : 0;
}

/** A real day written YYYY-MM-DD: not 2026-02-30 or 2026-13-01. */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Normalizes stored goals: non-negative whole numbers, a known unit. */
export function normalizeGoals(raw: unknown): WritingGoals {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return {
    dailyWords: n(r.dailyWords),
    sessionTarget: n(r.sessionTarget),
    sessionUnit: r.sessionUnit === 'pages' ? 'pages' : 'words',
    draftTarget: n(r.draftTarget),
    draftUnit: r.draftUnit === 'words' ? 'words' : 'pages',
    draftDeadline: typeof r.draftDeadline === 'string' && isCalendarDate(r.draftDeadline) ? r.draftDeadline : '',
  };
}

/** Where the open script stands against the draft target. */
export interface DraftPlan {
  done: number;
  target: number;
  unit: GoalUnit;
  /** Days left, today included; 0 once the deadline has passed. */
  daysLeft: number;
  /** What to write each day to finish on time; 0 once reached. Whole words, pages to one decimal. */
  perDay: number;
  reached: boolean;
}

/** Null when there is no target or no deadline. */
export function draftPlan(goals: WritingGoals, current: DayProgress, today: Date): DraftPlan | null {
  if (!goals.draftTarget || !goals.draftDeadline) return null;
  const [y, m, d] = goals.draftDeadline.split('-').map(Number);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  // Rounded: a day across a clock change is not a whole 24 hours.
  const daysLeft = Math.max(0, Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86_400_000) + 1);
  const done = goals.draftUnit === 'pages' ? current.pages : current.words;
  const remaining = Math.max(0, goals.draftTarget - done);
  const perDay = !remaining || !daysLeft ? 0
    : goals.draftUnit === 'pages' ? Math.ceil((remaining / daysLeft) * 10) / 10 : Math.ceil(remaining / daysLeft);
  return { done, target: goals.draftTarget, unit: goals.draftUnit, daysLeft, perDay, reached: remaining === 0 };
}

/** Normalizes a stored history, dropping anything that is not a day of counts. */
export function normalizeHistory(raw: unknown): WritingHistory {
  const out: WritingHistory = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const words = typeof r.words === 'number' && r.words > 0 ? Math.floor(r.words) : 0;
    const pages = typeof r.pages === 'number' && r.pages > 0 ? Math.floor(r.pages) : 0;
    if (words || pages) out[k] = { words, pages };
  }
  return out;
}

export interface HeatmapCell {
  key: string;
  date: Date;
  words: number;
  /** 0 (nothing) to 4 (one of the best days in view). */
  level: 0 | 1 | 2 | 3 | 4;
  /** After `today` — drawn empty. */
  future: boolean;
}

/**
 * The calendar heat-map: `weeks` columns of seven days (Sunday first), the
 * last column holding `today`. Levels are relative to the best day in view so
 * the map reads at any output, and a day that met the daily goal is at least
 * level 3.
 */
export function heatmap(history: WritingHistory, today: Date, weeks: number, dailyGoal = 0): HeatmapCell[][] {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  start.setDate(end.getDate() - end.getDay() - (weeks - 1) * 7);
  const cols: HeatmapCell[][] = [];
  let max = 0;
  const cells: HeatmapCell[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(date);
    const words = history[key]?.words ?? 0;
    if (date <= end) max = Math.max(max, words);
    cells.push({ key, date, words, level: 0, future: date > end });
  }
  for (const c of cells) {
    if (c.future || !c.words) continue;
    let level = Math.max(1, Math.ceil((c.words / max) * 4)) as HeatmapCell['level'];
    if (dailyGoal > 0 && c.words >= dailyGoal && level < 3) level = 3;
    c.level = level;
  }
  for (let w = 0; w < weeks; w++) cols.push(cells.slice(w * 7, w * 7 + 7));
  return cols;
}

/** Days in a row, ending today (or yesterday, if nothing yet today), with any words written. */
export function writingStreak(history: WritingHistory, today: Date): number {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!history[dayKey(d)]?.words) d.setDate(d.getDate() - 1);
  let n = 0;
  while (history[dayKey(d)]?.words) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

/** Words written over the 7 days ending `today`. */
export function lastSevenDays(history: WritingHistory, today: Date): number {
  let total = 0;
  for (let i = 0; i < 7; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    total += history[dayKey(d)]?.words ?? 0;
  }
  return total;
}

/** Words and pages written between two days, both included. */
export interface RangeTotals {
  words: number;
  pages: number;
  /** Calendar days in the range. */
  days: number;
  /** Days in the range with anything written. */
  writingDays: number;
  /** The day with the most words, or null when nothing was written. */
  best: { key: string; words: number } | null;
}

/**
 * Totals for `from`–`to` (`YYYY-MM-DD`, local time, in either order). Reads the
 * days written rather than walking the calendar, so a range of any length costs
 * the same; a malformed day counts as nothing.
 */
export function rangeTotals(history: WritingHistory, from: string, to: string): RangeTotals {
  const out: RangeTotals = { words: 0, pages: 0, days: 0, writingDays: 0, best: null };
  if (!isCalendarDate(from) || !isCalendarDate(to)) return out;
  const [a, b] = from <= to ? [from, to] : [to, from];
  const date = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  };
  // Rounded: a day across a clock change is not a whole 24 hours.
  out.days = Math.round((date(b) - date(a)) / 86_400_000) + 1;
  for (const key of Object.keys(history).sort()) {
    if (key < a || key > b) continue;
    const day = history[key];
    if (!day.words && !day.pages) continue;
    out.words += day.words;
    out.pages += day.pages;
    out.writingDays++;
    if (day.words > (out.best?.words ?? 0)) out.best = { key, words: day.words };
  }
  return out;
}

export type RangePreset = 'week' | 'month' | 'last30' | 'year' | 'custom';

/** The first and last day of a preset range that ends on `today`; null for 'custom'. */
export function presetRange(preset: RangePreset, today: Date): { from: string; to: string } | null {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  const to = dayKey(today);
  switch (preset) {
    case 'week': return { from: dayKey(new Date(y, m, d - today.getDay())), to };
    case 'month': return { from: dayKey(new Date(y, m, 1)), to };
    case 'last30': return { from: dayKey(new Date(y, m, d - 29)), to };
    case 'year': return { from: dayKey(new Date(y, 0, 1)), to };
    default: return null;
  }
}

/** One stretch of writing in one script: counts that kept coming with no long pause. */
export interface WritingSession {
  script: string;
  /** Epoch ms of the first edit and of the last edit that was counted. */
  start: number;
  end: number;
  words: number;
  pages: number;
}

/** The tracker's key for a document with no script id; it keeps no session log. */
export const UNSAVED_SCRIPT = 'unsaved';

/** A pause longer than this starts a new session. */
export const SESSION_GAP_MS = 30 * 60_000;
/** The log keeps the most recent sessions, across every script on the device. */
export const MAX_SESSIONS = 5000;

/** The log after `words` / `pages` were written in `script` between `from` and `now`, the first and last edit counted. */
export function logSession(log: WritingSession[], script: string, words: number, pages: number, now: number, from = now): WritingSession[] {
  // Every unsaved document shares one key, so their sessions would mix.
  if ((!words && !pages) || script === UNSAVED_SCRIPT) return log;
  for (let i = log.length - 1; i >= 0; i--) {
    const s = log[i];
    if (s.script !== script) continue;
    if (from - s.end > SESSION_GAP_MS) break;
    const next = log.slice();
    next[i] = { ...s, end: Math.max(s.end, now), words: s.words + words, pages: s.pages + pages };
    return next;
  }
  const next = [...log, { script, start: Math.min(from, now), end: now, words, pages }];
  return next.length > MAX_SESSIONS ? next.slice(next.length - MAX_SESSIONS) : next;
}

/** Normalizes a stored session log, dropping anything malformed. */
export function normalizeSessions(raw: unknown): WritingSession[] {
  if (!Array.isArray(raw)) return [];
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return raw.flatMap((r): WritingSession[] => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const start = n(o.start);
    const end = n(o.end);
    if (typeof o.script !== 'string' || !o.script || !start || end < start) return [];
    return [{ script: o.script, start, end, words: n(o.words), pages: n(o.pages) }];
  }).slice(-MAX_SESSIONS);
}

/** Text a language model wrote that the AI Assistant add-on put in a script. */
export interface AiInsert {
  script: string;
  /** Epoch ms. */
  at: number;
  words: number;
}

/** Normalizes a stored log of AI insertions, dropping anything malformed. */
export function normalizeAiInserts(raw: unknown): AiInsert[] {
  if (!Array.isArray(raw)) return [];
  const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  return raw.flatMap((r): AiInsert[] => {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    return typeof o.script === 'string' && o.script && positive(o.at) && positive(o.words)
      ? [{ script: o.script, at: o.at, words: o.words }] : [];
  }).slice(-MAX_SESSIONS);
}
