/**
 * Rights and source material: what a script is based on and who allowed it,
 * whether real people are in it, and which rights the writer has sold, where
 * and until when.
 *
 * It belongs to one script and is kept with it, as the writer typed it, but
 * only the script's owner sees it, because it can hold contract terms: the
 * server leaves it out for anyone else (owner_only_fields.py), a live session
 * never gets it (services/collabSync), and exported files only when the writer
 * says so (exportPrivacy). Nothing here decides a legal question: `sourceWarnings`
 * and `saleWarnings` only point at what the writer should look into.
 */
import type { JSONContent } from '@tiptap/core';
import type { ReportTable } from '../plugins/registry';
import { t } from '../i18n';
import { formatDate } from '../i18n/format';
import { singleLine } from './nodeText';

export const WORK_KINDS = ['book', 'story', 'play', 'screen', 'article', 'comic', 'game', 'audio', 'other'] as const;
export type WorkKind = typeof WORK_KINDS[number];

/** How the writer may use the work; empty until they say it is settled. */
export const SOURCE_STATUSES = ['own', 'option', 'licensed', 'permission', 'publicDomain'] as const;
export type SourceStatus = typeof SOURCE_STATUSES[number];

export const SOLD_RIGHTS = ['ebook', 'print', 'audiobook', 'translation', 'screen', 'stage', 'audio', 'other'] as const;
export type SoldRight = typeof SOLD_RIGHTS[number];

export type RealPeople = 'yes' | 'no';

const SOURCE_TEXT = ['title', 'author', 'year', 'holder', 'from', 'until', 'note'] as const;
const SALE_TEXT = ['language', 'territory', 'buyer', 'from', 'until', 'note'] as const;

export interface SourceWork extends Record<typeof SOURCE_TEXT[number], string> {
  kind: WorkKind | '';
  status: SourceStatus | '';
}

export interface RightsSale extends Record<typeof SALE_TEXT[number], string> {
  right: SoldRight | '';
  exclusive: boolean;
}

export interface RightsRecord {
  sources: SourceWork[];
  realPeople: RealPeople | '';
  /** Who they are, and what they agreed to. */
  peopleNote: string;
  sales: RightsSale[];
  /** Whether exported OpenDraft files and project ZIPs hold the record too. */
  includeInExports: boolean;
}

const record = (value: unknown): Record<string, unknown> =>
  (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const records = (value: unknown) => (Array.isArray(value) ? value : []).map(record);
const textOf = (value: unknown) => (typeof value === 'string' ? value : '');
const texts = <K extends string>(saved: Record<string, unknown>, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, textOf(saved[k])])) as Record<K, string>;

const readSource = (saved: Record<string, unknown>): SourceWork => ({
  ...texts(saved, SOURCE_TEXT),
  kind: WORK_KINDS.find((k) => k === saved.kind) ?? '',
  status: SOURCE_STATUSES.find((s) => s === saved.status) ?? '',
});
const readSale = (saved: Record<string, unknown>): RightsSale => ({
  ...texts(saved, SALE_TEXT),
  right: SOLD_RIGHTS.find((r) => r === saved.right) ?? '',
  exclusive: saved.exclusive === true,
});

export const newSource = () => readSource({});
export const newSale = () => readSale({});

/** Whatever a script holds as its rights record, with every field present. */
export function normalizeRights(raw: unknown): RightsRecord {
  const saved = record(raw);
  return {
    sources: records(saved.sources).map(readSource),
    realPeople: saved.realPeople === 'yes' || saved.realPeople === 'no' ? saved.realPeople : '',
    peopleNote: textOf(saved.peopleNote),
    sales: records(saved.sales).map(readSale),
    includeInExports: saved.includeInExports === true,
  };
}

const filled = (entry: SourceWork | RightsSale) => Object.values(entry).some((v) => (typeof v === 'string' ? v.trim() !== '' : v));

/** The record without works and sales that were added but never filled in. */
export const withoutBlanks = (rights: RightsRecord): RightsRecord =>
  ({ ...rights, sources: rights.sources.filter(filled), sales: rights.sales.filter(filled) });

export function isEmptyRights(rights: RightsRecord): boolean {
  const { sources, sales, realPeople, peopleNote } = withoutBlanks(rights);
  return !sources.length && !sales.length && !realPeople && !peopleNote.trim();
}

/** The record as a script keeps it: null when nothing was filled in. */
export function storedRights(raw: unknown): RightsRecord | null {
  const rights = withoutBlanks(normalizeRights(raw));
  return isEmptyRights(rights) ? null : rights;
}

/** Whether the work is used under an agreement with someone, which has a rights holder and dates. */
export const hasAgreement = (status: SourceStatus | '') => status === 'option' || status === 'licensed' || status === 'permission';

const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** A saved day in the writer's own language, or as it was saved when it is not a date. */
const dayText = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? formatDate(new Date(`${day}T12:00:00`), { dateStyle: 'medium' }) : day);

/** How long before an agreement ends it is pointed out. */
const SOON_DAYS = 90;

function periodWarning(entry: { from: string; until: string }, now: Date): string | null {
  const { from, until } = entry;
  if (!until) return null;
  if (from && until < from) return t('tools:rights.warnings.dates');
  if (until < isoDay(now)) return t('tools:rights.warnings.ended', { date: dayText(until) });
  const soon = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + SOON_DAYS));
  return until <= soon ? t('tools:rights.warnings.endsSoon', { date: dayText(until) }) : null;
}

/** The year a work came out, when what was typed holds exactly one. */
function publicationYear(typed: string): number | null {
  const years = (typed.match(/\d+/g) ?? []).filter((run) => run.length === 4);
  return years.length === 1 ? Number(years[0]) : null;
}

/** What to look into about a work the script is based on. */
export function sourceWarnings(source: SourceWork, now = new Date()): string[] {
  if (!filled(source)) return [];
  if (!source.status) return [t('tools:rights.warnings.unsettled')];
  if (source.status === 'publicDomain') {
    const year = publicationYear(source.year);
    // US protection runs to the end of the 95th year after publication (Copyright Office, Circular 15a).
    const recent = year !== null && year >= now.getFullYear() - 95;
    return [...(recent ? [t('tools:rights.warnings.recent', { year })] : []), t('tools:rights.warnings.publicDomain')];
  }
  const period = hasAgreement(source.status) ? periodWarning(source, now) : null;
  return period ? [period] : [];
}

/** What to look into about a right that was sold. */
export function saleWarnings(sale: RightsSale, now = new Date()): string[] {
  const period = periodWarning(sale, now);
  return period ? [period] : [];
}

/** What the script's title page says it is based on, or empty. */
export function titlePageSource(doc: JSONContent): string {
  const node = (doc.content ?? []).find((n) => typeof n.attrs?.tpBasedOn === 'string' && n.attrs.tpBasedOn.trim());
  return node ? singleLine(String(node.attrs?.tpBasedOn)).trim() : '';
}

/** One labelled line for each field that was filled in. */
const lines = (fields: Array<[label: string, value: string]>) =>
  fields.flatMap(([label, value]) => (value.trim() ? [`${label}: ${value.trim()}`] : [])).join('\n');

/** The record as tables to send or file: one for each part that has something in it. */
export function rightsTables(rights: RightsRecord): ReportTable[] {
  const { sources, sales, realPeople, peopleNote } = withoutBlanks(rights);
  const tables: ReportTable[] = [];
  if (sources.length) {
    tables.push({
      title: t('tools:rights.sources'),
      portrait: true,
      columns: [t('tools:rights.workTitle'), t('tools:rights.details')],
      rows: sources.map((s) => [s.title.trim(), lines([
        [t('tools:rights.author'), s.author],
        [t('tools:rights.kind'), s.kind && t(`tools:rights.kinds.${s.kind}`)],
        [t('tools:rights.year'), s.year],
        [t('tools:rights.status'), t(`tools:rights.statuses.${s.status || 'unsettled'}`)],
        ...(hasAgreement(s.status) ? [
          [t('tools:rights.holder'), s.holder], [t('tools:rights.from'), dayText(s.from)], [t('tools:rights.until'), dayText(s.until)],
        ] as Array<[string, string]> : []),
        [t('tools:rights.note'), s.note],
      ])]),
    });
  }
  // The note is only shown, and so only goes out, when the script is about real people.
  if (realPeople) {
    tables.push({
      title: t('tools:rights.people'),
      portrait: true,
      columns: [t('tools:rights.realPeople'), t('tools:rights.peopleNote')],
      rows: [[t(`tools:rights.answers.${realPeople}`), realPeople === 'yes' ? peopleNote.trim() : '']],
    });
  }
  if (sales.length) {
    tables.push({
      title: t('tools:rights.sales'),
      portrait: true,
      columns: [t('tools:rights.right'), t('tools:rights.details')],
      rows: sales.map((s) => [s.right && t(`tools:rights.soldRights.${s.right}`), lines([
        [t('tools:rights.language'), s.language],
        [t('tools:rights.territory'), s.territory],
        [t('tools:rights.buyer'), s.buyer],
        [t('tools:rights.exclusive'), t(`tools:rights.answers.${s.exclusive ? 'yes' : 'no'}`)],
        [t('tools:rights.from'), dayText(s.from)],
        [t('tools:rights.until'), dayText(s.until)],
        [t('tools:rights.note'), s.note],
      ])]),
    });
  }
  if (tables.length) tables[tables.length - 1].notes = [t('tools:rights.pdfNote')];
  return tables;
}
