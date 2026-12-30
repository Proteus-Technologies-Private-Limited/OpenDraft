/**
 * Tools → Analytics → Self-Check…: questions a reader is likely to ask of a
 * script, for the writer to answer before sending it out. Each draft gets a
 * check of its own, so its answers can be read beside an earlier draft's.
 *
 * The app only asks. It answers nothing itself, and adds up no score.
 *
 * Saved with the script as `_selfCheck` (utils/saveContent), for its owner
 * alone: not sent to a live session or anyone the script is shared with, and
 * left out of exported files (utils/exportPrivacy).
 */
import i18next from 'i18next';
import { coverageDate } from './scriptCoverage';
import { singleLine } from './nodeText';
import { readSceneRef, type SceneRef } from './storyBible';
import { uuid } from './uuid';

/** The questions by area, in the order they are asked. An id is kept in scripts, so it never changes meaning. */
export const SELF_CHECK_QUESTIONS = {
  concept: ['hook', 'fresh', 'audience', 'stakes', 'meaning'],
  plot: ['opening', 'goal', 'pressure', 'cause', 'surprise', 'ending'],
  character: ['choices', 'believable', 'entrance', 'change', 'care'],
  voice: ['distinct', 'tone', 'own', 'world'],
  craft: ['needed', 'late', 'shown', 'filmable', 'clean'],
} as const;
export const SELF_CHECK_ANSWERS = ['yes', 'notYet', 'notApplicable'] as const;

export type SelfCheckArea = keyof typeof SELF_CHECK_QUESTIONS;
export type SelfCheckQuestion = (typeof SELF_CHECK_QUESTIONS)[SelfCheckArea][number];
export type SelfCheckAnswer = (typeof SELF_CHECK_ANSWERS)[number];

export const SELF_CHECK_AREAS = Object.keys(SELF_CHECK_QUESTIONS) as SelfCheckArea[];
const ALL_QUESTIONS: SelfCheckQuestion[] = SELF_CHECK_AREAS.flatMap((area) => [...SELF_CHECK_QUESTIONS[area]]);

/** What the writer said to one question. */
export interface SelfCheckEntry {
  answer?: SelfCheckAnswer;
  note?: string;
  scenes?: SceneRef[];
}

/** One draft's check. `date` is the day it was started, `YYYY-MM-DD`. */
export interface SelfCheckDraft {
  id: string;
  name: string;
  date: string;
  /** By question id. One this version does not ask, from a newer version of the app, is kept as it is. */
  entries: Record<string, SelfCheckEntry>;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

function readEntry(raw: unknown): SelfCheckEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const scenes = (Array.isArray(value.scenes) ? value.scenes : [])
    .flatMap((scene) => (scene && typeof scene === 'object' ? [readSceneRef(scene as Record<string, unknown>)] : []))
    .filter((scene) => scene.sceneUid || scene.heading);
  return tidyEntry({
    answer: SELF_CHECK_ANSWERS.find((answer) => answer === value.answer),
    note: text(value.note),
    scenes,
  });
}

/** The entry with only what it says, or null when it says nothing. */
function tidyEntry({ answer, note, scenes }: SelfCheckEntry): SelfCheckEntry | null {
  const entry: SelfCheckEntry = {
    ...(answer ? { answer } : {}),
    ...(note?.trim() ? { note: note.trim() } : {}),
    ...(scenes?.length ? { scenes } : {}),
  };
  return Object.keys(entry).length ? entry : null;
}

/** The checks a script holds, oldest first, with anything unreadable left out. */
export function readSelfChecks(raw: unknown): SelfCheckDraft[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((item): SelfCheckDraft[] => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    const id = text(value.id);
    if (!id || seen.has(id)) return [];
    seen.add(id);
    const given = value.entries && typeof value.entries === 'object' ? Object.entries(value.entries) : [];
    return [{
      id,
      name: singleLine(text(value.name)),
      date: text(value.date),
      entries: Object.fromEntries(given.flatMap(([question, entry]) => {
        const read = readEntry(entry);
        return read ? [[question, read]] : [];
      })),
    }];
  });
}

export function newSelfCheck(name: string, now = new Date()): SelfCheckDraft {
  return { id: uuid(), name, date: coverageDate(now), entries: {} };
}

/** The check with one question's entry changed. */
export function withEntry(
  draft: SelfCheckDraft, question: SelfCheckQuestion, change: (entry: SelfCheckEntry) => SelfCheckEntry,
): SelfCheckDraft {
  const entries = { ...draft.entries };
  const next = tidyEntry(change(entries[question] ?? {}));
  if (next) entries[question] = next; else delete entries[question];
  return { ...draft, entries };
}

/** Whether the answer is not the one the other draft was given. Notes and scenes are not compared. */
export function answerChanged(draft: SelfCheckDraft, other: SelfCheckDraft, question: SelfCheckQuestion): boolean {
  return draft.entries[question]?.answer !== other.entries[question]?.answer;
}

export const SELF_CHECK_FILTERS = ['all', 'unanswered', 'notYet', 'changed'] as const;
export type SelfCheckFilter = (typeof SELF_CHECK_FILTERS)[number];

/** The questions a filter shows. `changed` needs another draft to compare with, and shows none without. */
export function filterQuestions(filter: SelfCheckFilter, draft: SelfCheckDraft, other: SelfCheckDraft | null): SelfCheckQuestion[] {
  return ALL_QUESTIONS.filter((question) => {
    const answer = draft.entries[question]?.answer;
    if (filter === 'unanswered') return !answer;
    if (filter === 'notYet') return answer === 'notYet';
    if (filter === 'changed') return !!other && answerChanged(draft, other, question);
    return true;
  });
}

export const SELF_CHECK_TOTAL = ALL_QUESTIONS.length;

/** A check in one line, for choosing between two copies of it: how far it got, and its notes. */
export function selfCheckLine(draft: SelfCheckDraft): string {
  const entries = Object.values(draft.entries ?? {});
  const progress = i18next.t('dialogs:selfCheck.progress', {
    done: entries.filter((entry) => entry.answer).length, total: SELF_CHECK_TOTAL, notYet: entries.filter((entry) => entry.answer === 'notYet').length,
  });
  const notes = entries.flatMap((entry) => (entry.note ? [singleLine(entry.note)] : [])).join(' · ');
  return notes ? `${progress} · ${notes}` : progress;
}
