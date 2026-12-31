/**
 * How many pages SAG-AFTRA lets a production ask an actor to perform in a
 * self-taped audition, and how long the scenes chosen for sides are.
 *
 * Film and TV contracts: 8 pages for a first self-tape, 12 for a later one
 * (2023 TV/Theatrical Memorandum of Agreement, "Self-Tapes", paragraph 2; the
 * union's summary of the 2026 agreement lists no change to it).
 * https://www.sagaftra.org/files/2023%20SAG-AFTRA%20TV-Theatrical%20MOA_F.pdf
 *
 * Low budget contracts: 5 pages for a first self-tape, 12 for a later one
 * (Contract Bulletin, June 2024).
 * https://www.sagaftra.org/sites/default/files/sa_documents/Contract%20Bulletin%20-%20Self-Tape%20Low%20Budget.pdf
 */
import type { JSONContent } from '@tiptap/react';
import { computeSceneTiming, type TimingOptions } from './scriptTiming';

export type SelfTapeRound = 'first' | 'firstLowBudget' | 'later';

export const SELF_TAPE_LIMITS: Record<SelfTapeRound, number> = { first: 8, firstLowBudget: 5, later: 12 };

/**
 * Length of the chosen scenes in eighths of a page, as the reports count it.
 * The limit is on what the actor performs, so parts of a page that belong to
 * other scenes do not count, nor does printing two to a sheet or in large print.
 */
export function sidesEighths(doc: JSONContent, scenes: ReadonlySet<number>, timing: TimingOptions): number {
  // A minute a page measures pages, whatever the format's own page time is.
  const { scenes: lengths } = computeSceneTiming(doc, { ...timing, pageTimeSeconds: 60, pacingMultiplier: 1 });
  const seconds = lengths.reduce((sum, scene, i) => (scenes.has(i) ? sum + scene.autoEstimateSeconds : sum), 0);
  return seconds === 0 ? 0 : Math.max(1, Math.round((seconds / 60) * 8));
}

export function overSelfTapeLimit(eighths: number, round: SelfTapeRound): boolean {
  return eighths > SELF_TAPE_LIMITS[round] * 8;
}
