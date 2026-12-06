/**
 * A project's submissions: who has the script, since when, and how it is
 * going. The log lives in the project's properties (`submissions`); the
 * Submissions tab shows it and records each change of status.
 *
 * A status is stored as one of the keys below and shown in the writer's
 * language. Logs written before the tracker, or typed by hand in Project
 * Properties, hold free text: it is shown as it was typed.
 */
import type { SubmissionEntry, SubmissionUpdate } from '../services/api';
import { t } from '../i18n';

export const SUBMISSION_STATUSES = ['sent', 'considering', 'requested', 'meeting', 'offer', 'passed'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/** Where a submission stands: still out, going somewhere, or over. */
export type SubmissionTone = 'open' | 'good' | 'closed';

export function isKnownStatus(status: string): status is SubmissionStatus {
  return (SUBMISSION_STATUSES as readonly string[]).includes(status);
}

export function statusLabel(status: string): string {
  if (isKnownStatus(status)) return t(`projects:tracker.status.${status}`);
  return status.trim() || t('projects:tracker.status.none');
}

export function statusTone(status: string): SubmissionTone {
  if (status === 'passed') return 'closed';
  if (status === 'requested' || status === 'meeting' || status === 'offer') return 'good';
  return 'open';
}

/** A date as the log stores it: the writer's own calendar day, YYYY-MM-DD. */
export function logDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A logged date in the writer's language, or as stored when it is not a date. */
export function formatLogDate(date: string, locale?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(locale, { dateStyle: 'medium' });
}

/**
 * The changes of status, oldest first, beginning with the one it was logged
 * with. That first step is when the submission went out, so it takes the
 * entry's own date: an entry added today and dated 1 October went out on
 * 1 October, whenever it was written down. Later steps keep their own days.
 */
export function submissionHistory(entry: SubmissionEntry): SubmissionUpdate[] {
  if (!entry.history?.length) return entry.status.trim() ? [{ date: entry.date, status: entry.status }] : [];
  const [first, ...rest] = entry.history;
  return [{ ...first, date: entry.date || first.date }, ...rest];
}

/** The entry with its status changed on `date`, the change kept in its history. */
export function withStatus(entry: SubmissionEntry, status: string, date: string): SubmissionEntry {
  if (status === entry.status) return entry;
  return { ...entry, status, history: [...submissionHistory(entry), { date, status }] };
}

/** When anything last happened to it: its last change of status, or when it went out. */
export function lastActivity(entry: SubmissionEntry): string {
  const history = submissionHistory(entry);
  return history[history.length - 1]?.date || entry.date;
}

/** Most recent activity first; an entry with no date last. */
export function sortSubmissions(entries: SubmissionEntry[]): SubmissionEntry[] {
  return [...entries].sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
}

export function submissionCounts(entries: SubmissionEntry[]): Record<SubmissionTone, number> {
  const counts: Record<SubmissionTone, number> = { open: 0, good: 0, closed: 0 };
  for (const entry of entries) counts[statusTone(entry.status)]++;
  return counts;
}

/** A new entry: sent today, to be filled in. */
export function newSubmission(id: string, date: string): SubmissionEntry {
  return { id, date, submitted_to: '', type: '', status: 'sent', notes: '', history: [{ date, status: 'sent' }] };
}
