/**
 * A project's submissions: who has the script, since when, and how it is
 * going. The log lives in the project's properties (`submissions`); the
 * Submissions tab shows it and records each change of status.
 *
 * A status is stored as one of the keys below and shown in the writer's
 * language. Logs written before the tracker, or typed by hand in Project
 * Properties, hold free text: it is shown as it was typed.
 */
import type { SubmissionDeadline, SubmissionDeal, SubmissionEntry, SubmissionUpdate } from '../services/api';
import { t } from '../i18n';

export const SUBMISSION_STATUSES = ['planned', 'sent', 'considering', 'requested', 'meeting', 'offer', 'passed'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_DEALS = ['option', 'purchase'] as const satisfies SubmissionDeal[];

/** Where a submission stands: not sent yet, still out, going somewhere, or over. */
export type SubmissionTone = 'planned' | 'open' | 'good' | 'closed';

export function isKnownStatus(status: string): status is SubmissionStatus {
  return (SUBMISSION_STATUSES as readonly string[]).includes(status);
}

/** What a step in the history says: its status, that the writer followed up, or the deal made. */
export function updateLabel(update: SubmissionUpdate): string {
  if (update.kind === 'followUp') return t('projects:tracker.followUp.done');
  if (isDeal(update.kind)) return labelled('deal', dealLabel(update.kind));
  return statusLabel(update.status);
}

function isDeal(kind: string | undefined): kind is SubmissionDeal {
  return (SUBMISSION_DEALS as readonly (string | undefined)[]).includes(kind);
}

export function dealLabel(deal: SubmissionDeal): string {
  return t(`projects:tracker.deals.${deal}`);
}

export function statusLabel(status: string): string {
  if (isKnownStatus(status)) return t(`projects:tracker.status.${status}`);
  return status.trim() || t('projects:tracker.status.none');
}

const labelled = (field: 'agency' | 'management' | 'buyer' | 'deal', value: string) =>
  t('projects:tracker.labelled', { label: t(`projects:tracker.${field}`), value });

/** Under a submission's name: the deal, the buyer and who represents the writer, whichever are filled in. */
export function submissionParties(entry: SubmissionEntry): string[] {
  const parties = (['buyer', 'agency', 'management'] as const)
    .flatMap((field) => (entry[field]?.trim() ? [labelled(field, entry[field].trim())] : []));
  return entry.deal ? [labelled('deal', dealLabel(entry.deal)), ...parties] : parties;
}

export function statusTone(status: string): SubmissionTone {
  if (status === 'planned') return 'planned';
  if (status === 'passed') return 'closed';
  if (status === 'requested' || status === 'meeting' || status === 'offer') return 'good';
  return 'open';
}

/** Where the whole entry stands: a deal is going somewhere, whatever its status still says, unless it passed. */
export function submissionTone(entry: SubmissionEntry): SubmissionTone {
  const tone = statusTone(entry.status);
  return entry.deal && (tone === 'open' || tone === 'planned') ? 'good' : tone;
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
 * 1 October, whenever it was written down. Later steps keep their own days,
 * and so does a first step that was only a plan to send it.
 */
export function submissionHistory(entry: SubmissionEntry): SubmissionUpdate[] {
  if (!entry.history?.length) return entry.status.trim() ? [{ date: entry.date, status: entry.status }] : [];
  const [first, ...rest] = entry.history;
  // A deal on an entry with no status is the first step, and has a day of its own.
  if (first.kind || first.status === 'planned') return entry.history;
  return [{ ...first, date: entry.date || first.date }, ...rest];
}

/**
 * The entry with its status changed on `date`, the change kept in its history.
 * A planned entry goes out that day, unless the writer gave an earlier one.
 * One logged as sent today and set to planned was never sent, so its log starts
 * again from the plan; an earlier date is when it went out, and is kept. Going
 * back from planned on the same day undoes a slip and leaves no trace.
 */
export function withStatus(entry: SubmissionEntry, status: string, date: string): SubmissionEntry {
  if (status === entry.status) return entry;
  const history = submissionHistory(entry);
  if (status === 'planned' && history.length < 2 && !entry.deal && (!entry.date || entry.date === date)) {
    return { ...entry, status, date: '', history: [{ date, status }] };
  }
  if (entry.status === 'planned') {
    const last = history.at(-1);
    const before = history.slice(0, -1);
    if (last?.status === 'planned' && !last.kind && last.date === date && before.at(-1)?.status === status) {
      return { ...entry, status, history: before };
    }
    // Only ever a plan until now, so this is the day it goes out.
    if (status !== 'passed' && history.every((step) => step.status === 'planned')) {
      const sent = entry.date && entry.date < date ? entry.date : date;
      return { ...entry, status, date: sent, history: [...history, { date: sent, status }] };
    }
  }
  return { ...entry, status, history: [...history, { date, status }] };
}

/**
 * The entry with its deal changed on `date`, the deal kept in its history. A
 * second choice on the same day corrects the first; a later one is a new step,
 * as when an option is taken up.
 */
export function withDeal(entry: SubmissionEntry, deal: SubmissionDeal | '', date: string): SubmissionEntry {
  if (deal === (entry.deal ?? '')) return entry;
  const history = submissionHistory(entry).filter((step) => !(isDeal(step.kind) && step.date === date));
  return { ...entry, deal, history: deal ? [...history, { date, status: entry.status, kind: deal }] : history };
}

/** When anything last happened to it: the last step in its history, or when it went out. */
export function lastActivity(entry: SubmissionEntry): string {
  const history = submissionHistory(entry);
  return history[history.length - 1]?.date || entry.date;
}

/** What is still to enter first, the soonest to close on top; then most recent activity first, an entry with no date last. */
export function sortSubmissions(entries: SubmissionEntry[], today: Date): SubmissionEntry[] {
  const closes = new Map(entries.map((entry) => [entry, plannedDeadline(entry, today)?.date]));
  return [...entries].sort((a, b) => {
    const [closesA, closesB] = [closes.get(a), closes.get(b)];
    if (closesA && closesB) return closesA.localeCompare(closesB);
    if (closesA || closesB) return closesA ? -1 : 1;
    return lastActivity(b).localeCompare(lastActivity(a));
  });
}

export function submissionCounts(entries: SubmissionEntry[]): Record<SubmissionTone, number> {
  const counts: Record<SubmissionTone, number> = { planned: 0, open: 0, good: 0, closed: 0 };
  for (const entry of entries) counts[submissionTone(entry)]++;
  return counts;
}

// ── Follow-ups ──────────────────────────────────────────────────────────────

export const DEFAULT_FOLLOW_UP_WEEKS = 6;
export const MAX_FOLLOW_UP_WEEKS = 52;

/** A number of weeks to wait, kept between 1 and the most allowed: 0 is 1 week, nonsense the default. */
export function clampFollowUpWeeks(weeks: number): number {
  if (!Number.isFinite(weeks)) return DEFAULT_FOLLOW_UP_WEEKS;
  return Math.min(MAX_FOLLOW_UP_WEEKS, Math.max(1, Math.round(weeks)));
}

/** What the weeks box holds once the writer leaves it: their number, or what it was when it holds none. */
export function parseFollowUpWeeks(text: string, current: number): number {
  const n = Number(text.trim());
  return text.trim() === '' || !Number.isFinite(n) ? current : clampFollowUpWeeks(n);
}

/** Still waiting on the other side. A status typed by hand may as well mean "passed", so it is left alone. */
const AWAITING: readonly string[] = ['sent', 'considering', 'requested'] satisfies SubmissionStatus[];

/** Whole days from a logged date to `today`, by the calendar; null for a date that is not one. */
export function daysSince(date: string, today: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const then = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.floor((now - then) / 86_400_000);
}

/** How many whole weeks it has been quiet, when that is long enough to chase it up; otherwise null. */
export function followUpDue(entry: SubmissionEntry, today: Date, weeks: number): number | null {
  if (entry.deal || !AWAITING.includes(entry.status)) return null;
  const days = daysSince(lastActivity(entry), today);
  return days !== null && days >= weeks * 7 ? Math.floor(days / 7) : null;
}

/** The entry followed up on `date`: kept in its history, which starts the wait again. */
export function withFollowUp(entry: SubmissionEntry, date: string): SubmissionEntry {
  return { ...entry, history: [...submissionHistory(entry), { date, status: entry.status, kind: 'followUp' }] };
}

/** A short note to send, to start from. */
export function followUpNote(entry: SubmissionEntry, title: string, locale?: string): string {
  const name = entry.submitted_to.trim();
  return t('projects:tracker.followUp.note', {
    greeting: name ? t('projects:tracker.followUp.greeting', { name }) : t('projects:tracker.followUp.greetingBlank'),
    title,
    date: formatLogDate(entry.date, locale),
  });
}

// ── Contest deadlines ───────────────────────────────────────────────────────

export const DEFAULT_REMIND_DAYS = 7;
export const MAX_REMIND_DAYS = 90;

/** The closing dates filled in, earliest first. */
function datedDeadlines(entry: SubmissionEntry): SubmissionDeadline[] {
  return (entry.deadlines ?? []).filter(({ date }) => date).sort((a, b) => a.date.localeCompare(b.date));
}

/** The deadline an entry sent on `date` makes, which sets its fee; undefined once all have closed. A closing date is itself in time. */
export function deadlineOn(entry: SubmissionEntry, date: string): SubmissionDeadline | undefined {
  return datedDeadlines(entry).find((deadline) => deadline.date >= date);
}

/** The next deadline of an entry still to be sent. */
export function plannedDeadline(entry: SubmissionEntry, today: Date): SubmissionDeadline | undefined {
  return entry.status === 'planned' ? deadlineOn(entry, logDate(today)) : undefined;
}

/** When a contest the writer never entered closed for good; null while it is open, or for anything else. */
export function missedDeadline(entry: SubmissionEntry, today: Date): SubmissionDeadline | null {
  if (entry.status !== 'planned' || plannedDeadline(entry, today)) return null;
  return datedDeadlines(entry).at(-1) ?? null;
}

/** Whether the next deadline of an entry still to be sent is close enough to remind the writer of it. */
export function deadlineDue(entry: SubmissionEntry, today: Date): boolean {
  const days = entry.remind_days === undefined ? DEFAULT_REMIND_DAYS : entry.remind_days;
  const next = plannedDeadline(entry, today);
  const since = next && daysSince(next.date, today);
  return days !== null && typeof since === 'number' && -since <= days;
}

/** Under a contest's name: the deadline it is entered under, or would be today, and its fee. */
export function deadlineDetails(entry: SubmissionEntry, today: Date): string[] {
  const deadline = entry.status === 'planned' ? plannedDeadline(entry, today) : entry.date && deadlineOn(entry, entry.date);
  if (!deadline) return [];
  return (['name', 'fee'] as const).flatMap((field) => (deadline[field].trim()
    ? [t('projects:tracker.labelled', { label: t(`projects:tracker.deadlines.${field}`), value: deadline[field].trim() })]
    : []));
}

/** What the reminder box holds once the writer leaves it: a number of days, null when emptied, or what it was. */
export function parseRemindDays(text: string, current: number | null): number | null {
  if (text.trim() === '') return null;
  const n = Number(text.trim());
  return Number.isFinite(n) ? Math.min(MAX_REMIND_DAYS, Math.max(0, Math.round(n))) : current;
}

export function newDeadline(id: string): SubmissionDeadline {
  return { id, name: '', date: '', fee: '' };
}

/** A contest to enter, with its first deadline to fill in. */
export function newContest(id: string, deadlineId: string, date: string): SubmissionEntry {
  return {
    id, date: '', submitted_to: '', type: t('projects:tracker.contest'), status: 'planned', notes: '',
    history: [{ date, status: 'planned' }], deadlines: [newDeadline(deadlineId)], remind_days: DEFAULT_REMIND_DAYS,
  };
}

/**
 * Names to offer in a field: those the log already uses, and for the writer's
 * representation the project's own agent or manager.
 */
export function partyNames(entries: SubmissionEntry[], field: 'agency' | 'management' | 'buyer', own = ''): string[] {
  const names = [own, ...entries.map((entry) => entry[field] ?? '')].map((name) => name.trim()).filter(Boolean);
  return [...new Set(names)];
}

export type TextField = 'submitted_to' | 'type' | 'date' | 'agency' | 'management' | 'buyer' | 'notes';

export type DeadlineField = 'name' | 'date' | 'fee';

/** The field the writer is typing in, and whose: an entry's own, or one of its deadlines'. */
export type TypedField = { id: string; field: TextField } | { id: string; deadline: string; field: DeadlineField };

/** The log with one field set to `value`. */
export function withFieldValue(log: SubmissionEntry[], typed: TypedField, value: string): SubmissionEntry[] {
  return log.map((entry) => {
    if (entry.id !== typed.id) return entry;
    if (!('deadline' in typed)) return { ...entry, [typed.field]: value };
    return {
      ...entry,
      deadlines: (entry.deadlines ?? []).map((d) => (d.id === typed.deadline ? { ...d, [typed.field]: value } : d)),
    };
  });
}

/**
 * The log with one field taken from `local`, where it was typed, and all else
 * left as it is: another device may have filled in the entry's other fields
 * since `local` was read.
 */
export function withTypedField(log: SubmissionEntry[], local: SubmissionEntry[], typed: TypedField): SubmissionEntry[] {
  const entry = local.find(({ id }) => id === typed.id);
  if (!entry) return log;
  if (!('deadline' in typed)) return withFieldValue(log, typed, entry[typed.field] ?? '');
  const deadline = entry.deadlines?.find(({ id }) => id === typed.deadline);
  return deadline ? withFieldValue(log, typed, deadline[typed.field]) : log;
}

/** A new entry: sent today, to be filled in. */
export function newSubmission(id: string, date: string): SubmissionEntry {
  return { id, date, submitted_to: '', type: '', status: 'sent', notes: '', history: [{ date, status: 'sent' }] };
}
