/** How the distribution list (utils/distribution) reads: its labels, and its two reports. */
import type { ReportTable } from '../plugins/registry';
import { revisionColorLabel } from '../editor/elementLabels';
import { t } from '../i18n';
import { formatDate, formatList, formatNumber } from '../i18n/format';
import {
  activePeople, draftsByPerson, emptyDistribution, personName, sendsInOrder, statusOf,
  type Distribution, type DistributionPerson, type DistributionSend, type SendDetails, type SendKind,
} from './distribution';

/** "Shooting Script (Blue)", or whichever of the two there is. */
export function draftLabel(s: Pick<SendDetails, 'draft' | 'color'>): string {
  const color = s.color ? revisionColorLabel(s.color) : '';
  return s.draft && color ? t('tools:distribution.draftColor', { draft: s.draft, color }) : s.draft || color;
}

/** A send's day, as the interface language writes it. */
export function sendDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return date ? formatDate(new Date(y, m - 1, d), { year: 'numeric', month: 'short', day: 'numeric' }) : '';
}

/** One person's details on a line. */
export const personLine = (p: Pick<DistributionPerson, 'name' | 'email' | 'group'>): string =>
  [p.name, p.email, p.group].map((s) => s.trim()).filter(Boolean).join(' · ');

/** What a send was, on a line. */
export const sendLine = (s: DistributionSend): string =>
  [sendDate(s.date), draftLabel(s), kindLabel(s.kind), t('tools:distribution.peopleCount', { number: formatNumber(s.to.length) }), s.note]
    .filter(Boolean).join(' · ');

const kindLabel = (kind: SendKind) => t(kind === 'pages' ? 'tools:distribution.pages' : 'tools:distribution.script');

/** Tools → Analytics → Reports → Script Distribution: each person, what they have and what they lack. */
export function distributionReport(distribution: Distribution | null | undefined): ReportTable {
  const d = distribution ?? emptyDistribution();
  const drafts = draftsByPerson(d);
  const people = activePeople(d);
  const counts = { current: 0, behind: 0, nothing: 0 };
  const rows = people.map((p) => {
    const mine = drafts.get(p.id)!;
    counts[statusOf(mine)]++;
    return [
      personName(p), p.group, p.email, mine.latest ? draftLabel(mine.latest) : t('tools:distribution.nothing'),
      mine.latest ? sendDate(mine.latest.date) : '', formatList(mine.missing.map(draftLabel)),
    ];
  });
  return {
    title: t('tools:distribution.reportTitle'),
    summary: t('tools:distribution.summary', { people: people.length, ...counts }),
    columns: [
      t('tools:castCrew.name'), t('tools:distribution.group'), t('tools:castCrew.email'),
      t('tools:distribution.latest'), t('tools:distribution.date'), t('tools:distribution.missing'),
    ],
    rows,
  };
}

/** Tools → Analytics → Reports → Distribution Log: every copy sent, newest first. */
export function distributionLogReport(distribution: Distribution | null | undefined): ReportTable {
  const d = distribution ?? emptyDistribution();
  const people = new Map(d.people.map((p) => [p.id, p]));
  return {
    title: t('tools:distribution.logTitle'),
    columns: [
      t('tools:distribution.date'), t('tools:distribution.draft'), t('tools:distribution.what'),
      t('tools:castCrew.name'), t('tools:distribution.group'), t('tools:distribution.note'),
    ],
    rows: sendsInOrder(d).reverse().flatMap((s) => s.to.map((id) => people.get(id)).filter((p) => !!p)
      .map((p) => [sendDate(s.date), draftLabel(s), kindLabel(s.kind), personName(p), p.group, s.note])),
  };
}
