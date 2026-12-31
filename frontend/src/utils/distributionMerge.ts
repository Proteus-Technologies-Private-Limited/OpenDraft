/**
 * The distribution list as it goes into a merge of two copies of a script
 * (utils/scriptMerge), which matches its people and its sends by id. What can
 * be settled within one record is settled here, so that the writer is asked
 * only about a detail changed differently on both sides.
 */
import { emptyDistribution, normalizeDistribution, type Distribution } from './distribution';

export const DISTRIBUTION_KEY = '_distribution';
/** What a conflict over one person, or one send, is filed under. */
export const DISTRIBUTION_PEOPLE_KEY = '_distributionPeople';
export const DISTRIBUTION_SENDS_KEY = '_distributionSends';

export interface DistributionCopies {
  /** Null when there is no common copy to compare with. */
  base: Distribution | null;
  device: Distribution;
  cloud: Distribution;
  includeInExports: boolean;
}

export function distributionCopies(base: unknown, device: unknown, cloud: unknown, twoWay: boolean): DistributionCopies {
  const read = (value: unknown) => normalizeDistribution(value) ?? emptyDistribution();
  const b = twoWay ? null : read(base);
  let d = read(device);
  let c = read(cloud);
  // Someone taken off the list on one side and sent something on the other is still part of the record.
  d = keepRecipients(d, c, b);
  c = keepRecipients(c, d, b);
  const people = settleRecords(b?.people, d.people, c.people);
  const sends = settleRecords(b?.sends, d.sends, c.sends);
  return {
    base: b && { people: people.base, sends: sends.base },
    device: { people: people.device, sends: sends.device },
    cloud: { people: people.cloud, sends: sends.cloud },
    includeInExports: settleIncluded(b, d, c),
  };
}

type Included = { includeInExports?: boolean };

/** Whether exported files carry an owner-only record after a merge: only when that is certain. */
export function settleIncluded(base: Included | null, device: Included, cloud: Included): boolean {
  const [b, d, c] = [base, device, cloud].map((copy) => !!copy?.includeInExports);
  return d === c ? d : !!base && (d === b ? c : d);
}

function keepRecipients(list: Distribution, other: Distribution, base: Distribution | null): Distribution {
  const here = new Set(list.people.map((p) => p.id));
  const before = new Set(base?.people.map((p) => p.id));
  const sentTo = new Set(other.sends.flatMap((s) => s.to));
  const back = other.people.filter((p) => !here.has(p.id) && before.has(p.id) && sentTo.has(p.id));
  return back.length ? { ...list, people: [...list.people, ...back.map((p) => ({ ...p, removed: true }))] } : list;
}

type Settle = (was: { value: unknown } | undefined, mine: unknown, theirs: unknown) => { value: unknown } | null;

/** Give every copy of a record the value of each detail that only one side changed. */
export function settleRecords<T extends { id: string }>(base: T[] | undefined, device: T[], cloud: T[], settle: Settle = settleValue) {
  const b = new Map((base ?? []).map((r) => [r.id, { ...r }]));
  const d = new Map(device.map((r) => [r.id, { ...r }]));
  const c = new Map(cloud.map((r) => [r.id, { ...r }]));
  for (const [id, mine] of d) {
    const theirs = c.get(id);
    if (!theirs) continue;
    const was = b.get(id);
    const copies = was ? [was, mine, theirs] : [mine, theirs];
    for (const field of new Set([...Object.keys(mine), ...Object.keys(theirs)]) as Set<keyof T>) {
      const settled = settle(was && { value: was[field] }, mine[field], theirs[field]);
      if (!settled) continue;
      for (const copy of copies) {
        if (settled.value === undefined) delete copy[field];
        else copy[field] = settled.value as T[keyof T];
      }
    }
  }
  return { base: [...b.values()], device: [...d.values()], cloud: [...c.values()] };
}

/** The value both sides can agree on, or null when the writer has to choose. */
export function settleValue(was: { value: unknown } | undefined, mine: unknown, theirs: unknown): { value: unknown } | null {
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const before = new Set(Array.isArray(was?.value) ? was.value : []);
    const both = [...new Set([...mine, ...theirs])];
    return { value: both.filter((id) => !before.has(id) || (mine.includes(id) && theirs.includes(id))) };
  }
  if (mine === theirs) return { value: mine };
  if (was) return mine === was.value ? { value: theirs } : theirs === was.value ? { value: mine } : null;
  // `removed` on one side only, with nothing to say which came first: they stay on the list.
  return mine === undefined || theirs === undefined ? { value: undefined } : null;
}
