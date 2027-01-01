/**
 * The authorship record (Tools → Authorship Record): a dated PDF that sums up
 * how a script was written, for a writer asked to show that a person wrote it.
 *
 * It is built from what OpenDraft already keeps: the writing sessions logged
 * on this device (stores/writingGoalsStore), the project's check-ins with
 * their version hashes, Who Wrote What (editor/authorship), and a SHA-256
 * fingerprint of its plain text export, which anyone given that file can check. Nothing is sent anywhere and
 * nothing is judged: the record states what this device logged, and says that
 * it is the writer's own record, not proof of authorship.
 */
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatDate, formatNumber } from '../i18n/format';
import { dayKey, type WritingSession } from './writingGoals';
import { sha256Hex } from './sha256';
import { KDP_AI_KINDS, type KdpAiUse } from './kdpAiUse';

export interface CheckIn {
  /** A git commit hash on the web app, a generated id in the apps: an id, not a fingerprint. */
  hash: string;
  date: string;
  message: string;
}

export interface AuthorshipInput {
  scriptTitle: string;
  /** The script as File → Export → Plain Text writes it, so the fingerprint is that file's. */
  text: string;
  words: number;
  pages: number;
  /** Sessions logged for this script, oldest first. */
  sessions: WritingSession[];
  /** Check-ins of this script, in any order; null when they could not be read. */
  checkIns: CheckIn[] | null;
  /** Who Wrote What, most text first. */
  authors: Array<{ name: string; chars: number }>;
  /** Words the AI Assistant add-on put in this script from a language model. */
  aiWords: number;
  /** The writer's own answers to KDP's questions about AI (utils/kdpAiUse). */
  kdpAi: KdpAiUse;
  generatedAt: Date;
}

const dateTime = (d: Date) => formatDate(d, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = (d: Date) => formatDate(d, { year: 'numeric', month: 'short', day: 'numeric' });
const time = (d: Date) => formatDate(d, { hour: '2-digit', minute: '2-digit' });

/** Minutes as "2 h 05 min" / "45 min". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m >= 60
    ? t('tools:authorship.hoursMinutes', { hours: Math.floor(m / 60), minutes: String(m % 60).padStart(2, '0') })
    : t('tools:authorship.minutes', { minutes: m });
}

/** Words and pages per day across the sessions, with how many sessions each day had, oldest first. */
export function sessionDays(sessions: WritingSession[]): Array<{ key: string; words: number; pages: number; sessions: number; minutes: number }> {
  const days = new Map<string, { key: string; words: number; pages: number; sessions: number; minutes: number }>();
  for (const s of sessions) {
    const key = dayKey(new Date(s.start));
    const day = days.get(key) ?? { key, words: 0, pages: 0, sessions: 0, minutes: 0 };
    day.words += s.words;
    day.pages += s.pages;
    day.sessions++;
    day.minutes += (s.end - s.start) / 60_000;
    days.set(key, day);
  }
  return [...days.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const keyDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** The record's tables, in the order the PDF prints them. */
export function authorshipRecord(input: AuthorshipInput): ReportTable[] {
  const sessions = [...input.sessions].sort((a, b) => a.start - b.start);
  const checkIns = [...(input.checkIns ?? [])].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const days = sessionDays(sessions);
  const sessionWords = sessions.reduce((n, s) => n + s.words, 0);
  const minutes = sessions.reduce((n, s) => n + (s.end - s.start) / 60_000, 0);
  const totalChars = input.authors.reduce((n, a) => n + a.chars, 0);
  const none = t('tools:authorship.none');

  const summary: ReportTable = {
    title: t('tools:authorship.title'),
    summary: t('tools:authorship.generated', { date: dateTime(input.generatedAt) }),
    columns: [t('tools:authorship.col.item'), t('tools:authorship.col.value')],
    rows: [
      [t('tools:authorship.row.script'), input.scriptTitle || t('tools:authorship.untitled')],
      [t('tools:authorship.row.length'), t('tools:authorship.row.lengthValue', { words: formatNumber(input.words), pages: formatNumber(input.pages) })],
      [t('tools:authorship.row.fingerprint', { format: t('menu:file.exportPlainText') }), sha256Hex(input.text)],
      [t('tools:authorship.row.firstSession'), sessions.length ? dateTime(new Date(sessions[0].start)) : none],
      [t('tools:authorship.row.lastSession'), sessions.length ? dateTime(new Date(sessions[sessions.length - 1].end)) : none],
      [t('tools:authorship.row.sessions'), formatNumber(sessions.length)],
      [t('tools:authorship.row.days'), formatNumber(days.length)],
      [t('tools:authorship.row.time'), formatMinutes(minutes)],
      [t('tools:authorship.row.wordsWritten'), formatNumber(sessionWords)],
      [t('tools:authorship.row.checkIns'), input.checkIns ? formatNumber(checkIns.length) : t('tools:authorship.checkInsUnreadable')],
      [t('tools:authorship.row.firstCheckIn'), checkIns.length ? dateTime(new Date(checkIns[0].date)) : none],
      [t('tools:authorship.row.authors'), input.authors.length ? input.authors.map((a) => a.name).join(', ') : none],
      [t('tools:authorship.row.method'), t('tools:authorship.method')],
      [t('tools:authorship.row.limits'), t('tools:authorship.limits')],
    ],
  };

  const sessionTable: ReportTable = {
    title: t('tools:authorship.sessionsTitle'),
    summary: t('tools:authorship.sessionsSummary'),
    columns: [
      t('tools:authorship.col.date'), t('tools:authorship.col.start'), t('tools:authorship.col.end'),
      t('tools:authorship.col.duration'), t('tools:authorship.col.words'), t('tools:authorship.col.pages'),
    ],
    rows: sessions.map((s) => [
      dateOnly(new Date(s.start)), time(new Date(s.start)), time(new Date(s.end)),
      formatMinutes((s.end - s.start) / 60_000), s.words, s.pages,
    ]),
  };

  const dayTable: ReportTable = {
    title: t('tools:authorship.daysTitle'),
    columns: [
      t('tools:authorship.col.date'), t('tools:authorship.col.sessions'), t('tools:authorship.col.duration'),
      t('tools:authorship.col.words'), t('tools:authorship.col.pages'),
    ],
    rows: days.map((d) => [dateOnly(keyDate(d.key)), d.sessions, formatMinutes(d.minutes), d.words, d.pages]),
  };

  const checkInTable: ReportTable = {
    title: t('tools:authorship.checkInsTitle'),
    summary: input.checkIns ? t('tools:authorship.checkInsSummary') : t('tools:authorship.checkInsUnreadable'),
    columns: [t('tools:authorship.col.date'), t('tools:authorship.col.version'), t('tools:authorship.col.message')],
    rows: checkIns.map((c) => [dateTime(new Date(c.date)), c.hash, c.message]),
  };

  const authorTable: ReportTable = {
    title: t('tools:authorship.authorsTitle'),
    summary: t('tools:authorship.authorsSummary'),
    columns: [t('tools:authorship.col.name'), t('tools:authorship.col.characters'), t('tools:authorship.col.share')],
    rows: input.authors.map((a) => [a.name, a.chars, formatNumber(totalChars ? a.chars / totalChars : 0, { style: 'percent', maximumFractionDigits: 1 })]),
  };

  // Only for a script with something to say about AI: most have nothing logged
  // and no KDP questions to answer.
  const answered = KDP_AI_KINDS.flatMap((kind) => {
    const amount = input.kdpAi[kind];
    return amount ? [[t(`tools:kdpAi.${kind}`), t(`tools:kdpAi.options.${amount}`)]] : [];
  });
  const tools = input.kdpAi.tools.trim();
  const aiTables: ReportTable[] = input.aiWords || answered.length || tools ? [{
    title: t('tools:kdpAi.recordTitle'),
    summary: `${t('tools:kdpAi.recordSummary')} ${t('tools:kdpAi.earlier')}`,
    columns: [t('tools:authorship.col.item'), t('tools:authorship.col.value')],
    rows: [
      [t('tools:kdpAi.inserted'), input.aiWords ? formatNumber(input.aiWords) : t('tools:kdpAi.noneLogged')],
      ...answered,
      ...(tools ? [[t('tools:kdpAi.tools'), tools]] : []),
    ],
  }] : [];

  return [summary, sessionTable, dayTable, checkInTable, authorTable, ...aiTables];
}
