/**
 * Writing goals, the words-written history and the running sprint
 * (utils/writingGoals). Goals, history and the session log are kept in this device's
 * localStorage only; the session and the sprint last until the app closes.
 */
import { create } from 'zustand';
import {
  applyCount, dayKey, logSession, normalizeAiInserts, normalizeGoals, normalizeHistory, normalizeSessions, DEFAULT_GOALS, MAX_SESSIONS,
  DEFAULT_SPRINT_SETTINGS, nextSprintPhase, normalizeSprintSettings,
  type AiInsert, type Baseline, type DayProgress, type Sprint, type SprintSettings, type WritingGoals, type WritingHistory, type WritingSession,
} from '../utils/writingGoals';

const STORAGE_KEY_GOALS = 'opendraft:writingGoals';
const STORAGE_KEY_HISTORY = 'opendraft:writingHistory';
const STORAGE_KEY_SESSIONS = 'opendraft:writingSessions';
const STORAGE_KEY_AI_INSERTS = 'opendraft:aiInserts';
const STORAGE_KEY_SPRINT = 'opendraft:writingSprint';

function load<T>(key: string, normalize: (raw: unknown) => T, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalize(JSON.parse(raw)) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

interface WritingGoalsState {
  goals: WritingGoals;
  setGoals: (goals: Partial<WritingGoals>) => void;
  history: WritingHistory;
  /** Each stretch of writing, per script, for the authorship record (utils/authorshipRecord). */
  sessions: WritingSession[];
  /** Each time the AI Assistant put a model's text in a script, for the authorship record and the KDP questions. */
  aiInserts: AiInsert[];
  recordAiInsert: (script: string, words: number, now?: number) => void;
  /** Written since the app was opened. */
  session: DayProgress;
  sprint: Sprint | null;
  baseline: Baseline | null;
  /** Compare the script's current counts with the last ones and record what was written. */
  /** `typed` is when the first and last edit being counted were made (epoch ms); `now` when left out. */
  recordCount: (scriptKey: string, words: number, pages: number, now?: Date, typed?: { from: number; to: number }) => void;
  /** With `breaks`, that many sprints in a row with a break after each but the last. */
  startSprint: (minutes: number, noBackspace: boolean, now?: number, breaks?: { minutes: number; rounds: number }) => void;
  /** Move on to the break or sprint that follows, or end after the last; returns what is running now. */
  advanceSprint: (now?: number) => Sprint | null;
  sprintSettings: SprintSettings;
  setSprintSettings: (settings: Partial<SprintSettings>) => void;
  /** Ends the sprint and returns it, or null when none was running. */
  endSprint: () => Sprint | null;
  /** Stop the sprint clock without ending the sprint. */
  pauseSprint: (now?: number) => void;
  /** Start the clock again, with the time that was left when it was paused. */
  resumeSprint: (now?: number) => void;
  /** Give the sprint more minutes. */
  extendSprint: (minutes: number) => void;
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
}

export const useWritingGoalsStore = create<WritingGoalsState>((set, get) => ({
  goals: load(STORAGE_KEY_GOALS, normalizeGoals, DEFAULT_GOALS),
  setGoals: (patch) => {
    const goals = normalizeGoals({ ...get().goals, ...patch });
    save(STORAGE_KEY_GOALS, goals);
    set({ goals });
  },
  history: load(STORAGE_KEY_HISTORY, normalizeHistory, {}),
  sessions: load(STORAGE_KEY_SESSIONS, normalizeSessions, []),
  aiInserts: load(STORAGE_KEY_AI_INSERTS, normalizeAiInserts, []),
  recordAiInsert: (script, words, now = Date.now()) => {
    if (words <= 0) return;
    const aiInserts = [...get().aiInserts, { script, at: now, words }].slice(-MAX_SESSIONS);
    save(STORAGE_KEY_AI_INSERTS, aiInserts);
    set({ aiInserts });
  },
  session: { words: 0, pages: 0 },
  sprint: null,
  baseline: null,

  recordCount: (scriptKey, words, pages, now = new Date(), typed = { from: now.getTime(), to: now.getTime() }) => {
    const s = get();
    const prev = { history: s.history, session: s.session, sprint: s.sprint, baseline: s.baseline };
    const next = applyCount(prev, scriptKey, words, pages, dayKey(now));
    if (next === prev) return;
    if (next.history === prev.history) {
      set(next);
      return;
    }
    save(STORAGE_KEY_HISTORY, next.history);
    const sessions = logSession(
      s.sessions, scriptKey, next.session.words - prev.session.words, next.session.pages - prev.session.pages, typed.to, typed.from,
    );
    if (sessions !== s.sessions) save(STORAGE_KEY_SESSIONS, sessions);
    set({ ...next, sessions });
  },

  startSprint: (minutes, noBackspace, now = Date.now(), breaks) => {
    // Not rounded to a minute: a sprint until 3:00 has to end at 3:00.
    const durationMs = Math.max(1000, Math.round(minutes * 60_000));
    const rounds = breaks && breaks.minutes > 0 && breaks.rounds > 1
      ? { round: 1, of: breaks.rounds, sprintMs: durationMs, breakMs: breaks.minutes * 60_000, onBreak: false }
      : undefined;
    set({ sprint: { endsAt: now + durationMs, durationMs, words: 0, noBackspace, ...(rounds && { rounds }) } });
  },
  advanceSprint: (now = Date.now()) => {
    const current = get().sprint;
    const sprint = current && nextSprintPhase(current, now);
    set({ sprint });
    return sprint;
  },
  sprintSettings: load(STORAGE_KEY_SPRINT, normalizeSprintSettings, DEFAULT_SPRINT_SETTINGS),
  setSprintSettings: (patch) => {
    const sprintSettings = normalizeSprintSettings({ ...get().sprintSettings, ...patch });
    save(STORAGE_KEY_SPRINT, sprintSettings);
    set({ sprintSettings });
  },
  endSprint: () => {
    const sprint = get().sprint;
    set({ sprint: null });
    return sprint;
  },
  pauseSprint: (now = Date.now()) => {
    const sprint = get().sprint;
    if (sprint && sprint.pausedAt === undefined) set({ sprint: { ...sprint, pausedAt: now } });
  },
  resumeSprint: (now = Date.now()) => {
    const sprint = get().sprint;
    if (!sprint || sprint.pausedAt === undefined) return;
    const { pausedAt, ...running } = sprint;
    set({ sprint: { ...running, endsAt: sprint.endsAt + Math.max(0, now - pausedAt) } });
  },
  extendSprint: (minutes) => {
    const sprint = get().sprint;
    if (!sprint) return;
    const ms = Math.max(1, Math.round(minutes)) * 60_000;
    set({ sprint: { ...sprint, endsAt: sprint.endsAt + ms, durationMs: sprint.durationMs + ms } });
  },

  dialogOpen: false,
  setDialogOpen: (open) => set({ dialogOpen: open }),
}));
