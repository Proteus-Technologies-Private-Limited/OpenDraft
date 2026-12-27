/**
 * Who was sent which draft of the script: the people it goes to, and every
 * send, so that a script coordinator can see who still has an older draft.
 *
 * Saved with the script as `_distribution` (utils/saveContent); null until the
 * writer starts one. It holds other people's names and email addresses, so it
 * stays out of exported files unless the writer includes it (utils/exportPrivacy)
 * and is never shared in a live session (services/collabSync).
 */
import { findRevisionColor } from '../editor/revisionColors';
import { uuid } from './uuid';

export interface DistributionPerson {
  id: string;
  name: string;
  email: string;
  /** Who they are to the production ("Network", "Costume"), to send to together. */
  group: string;
  /** No longer sent the script. Kept, so that the record still says what they have. */
  removed?: boolean;
}

/** Complete scripts, or only the pages a revision changed. */
export type SendKind = 'script' | 'pages';

/** What was sent. The same draft can go out on several days. */
export interface SendDetails {
  /** YYYY-MM-DD */
  date: string;
  draft: string;
  /** The revision colour's name, or "" for a draft without one. */
  color: string;
  kind: SendKind;
  note: string;
}

export interface DistributionSend extends SendDetails {
  id: string;
  /** Ids of the people it went to. */
  to: string[];
}

export interface Distribution {
  people: DistributionPerson[];
  sends: DistributionSend[];
  /** The writer wants the list in the OpenDraft files and project ZIPs they export. */
  includeInExports?: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const key = (s: string) => s.trim().toLowerCase();

export const emptyDistribution = (): Distribution => ({ people: [], sends: [] });

/** The list in a stored value (an object, or its JSON), or null when there is none. */
export function normalizeDistribution(value: unknown): Distribution | null {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!isRecord(raw)) return null;
  const people = list(raw.people).filter((p) => text(p.id)).map((p): DistributionPerson => ({
    id: text(p.id), name: text(p.name), email: text(p.email), group: text(p.group), ...(p.removed === true ? { removed: true } : {}),
  }));
  const known = new Set(people.map((p) => p.id));
  const sends = list(raw.sends).filter((s) => text(s.id)).map((s): DistributionSend => ({
    id: text(s.id),
    date: /^\d{4}-\d{2}-\d{2}$/.test(text(s.date)) ? text(s.date) : '',
    draft: text(s.draft),
    color: findRevisionColor(text(s.color))?.name ?? '',
    kind: s.kind === 'pages' ? 'pages' : 'script',
    note: text(s.note),
    to: [...new Set(Array.isArray(s.to) ? s.to.map(text) : [])].filter((id) => known.has(id)),
  }));
  if (!people.length && !sends.length) return null;
  return { people, sends, ...(raw.includeInExports === true ? { includeInExports: true } : {}) };
}

/** Today where the writer is, as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// ── People ──

export const activePeople = (d: Distribution): DistributionPerson[] => d.people.filter((p) => !p.removed);

export const personName = (p: Pick<DistributionPerson, 'name' | 'email'>): string => p.name.trim() || p.email.trim();

/** The groups in use, once each whatever their case, in order of name. */
export function groupsOf(people: readonly DistributionPerson[]): string[] {
  const seen = new Map<string, string>();
  for (const { group } of people) if (group.trim() && !seen.has(key(group))) seen.set(key(group), group.trim());
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export const inGroup = (p: DistributionPerson, group: string): boolean => key(p.group) === key(group);

export type NewPerson = Pick<DistributionPerson, 'name' | 'email' | 'group'>;

/**
 * Add people, once each. Someone with an email address already on the list, or
 * with the same name and no other address to tell them apart, is the same
 * person: what is missing about them is filled in, and they are put back if
 * they had been removed.
 */
export function addPeople(d: Distribution, added: readonly NewPerson[]): Distribution {
  const people = [...d.people];
  for (const raw of added) {
    const person = { name: raw.name.trim(), email: raw.email.trim(), group: raw.group.trim() };
    if (!person.name && !person.email) continue;
    let at = person.email ? people.findIndex((p) => key(p.email) === key(person.email)) : -1;
    if (at < 0 && person.name) {
      at = people.findIndex((p) => key(p.name) === key(person.name) && (!p.email.trim() || !person.email));
    }
    if (at < 0) {
      people.push({ id: uuid(), ...person });
      continue;
    }
    const { removed, ...was } = people[at];
    const filled = { ...was, name: was.name || person.name, email: was.email || person.email, group: was.group || person.group };
    const same = !removed && filled.name === was.name && filled.email === was.email && filled.group === was.group;
    if (!same) people[at] = filled;
  }
  return { ...d, people };
}

/** Take people off the list. Those who were sent something stay in the record. */
export function removePeople(d: Distribution, ids: ReadonlySet<string>): Distribution {
  const sentTo = new Set(d.sends.flatMap((s) => s.to));
  return {
    ...d,
    people: d.people.flatMap((p) => (!ids.has(p.id) ? [p] : sentTo.has(p.id) ? [{ ...p, removed: true }] : [])),
  };
}

/** The addresses of these people, once each, for an email's Bcc line. */
export function emailAddresses(people: readonly DistributionPerson[]): string[] {
  const seen = new Map<string, string>();
  for (const { email } of people) if (email.trim() && !seen.has(key(email))) seen.set(key(email), email.trim());
  return [...seen.values()];
}

// ── Sends ──

/** Two sends are of one draft when its name and colour are the same. */
const draftKey = (s: Pick<SendDetails, 'draft' | 'color'>) => `${key(s.draft)}\n${s.color}`;

/** Add a send. Sending the same thing again on the same day adds to the send already there. */
export function recordSend(d: Distribution, details: SendDetails, to: readonly string[]): Distribution {
  if (!to.length) return d;
  const same = d.sends.find((s) => s.date === details.date && draftKey(s) === draftKey(details)
    && s.kind === details.kind && s.note.trim() === details.note.trim());
  if (same) {
    const both = [...new Set([...same.to, ...to])];
    return { ...d, sends: d.sends.map((s) => (s === same ? { ...s, to: both } : s)) };
  }
  return { ...d, sends: [...d.sends, { ...details, draft: details.draft.trim(), note: details.note.trim(), id: uuid(), to: [...new Set(to)] }] };
}

/** Record copies made for these names, adding whoever is not on the list yet. */
export function recordSendByName(d: Distribution, details: SendDetails, names: readonly string[]): Distribution {
  const next = addPeople(d, names.map((name) => ({ name, email: '', group: '' })));
  const to = names.flatMap((name) => next.people.find((p) => !p.removed && key(p.name) === key(name))?.id ?? []);
  return recordSend(next, details, to);
}

/** The sends oldest first; those on one day in the order they were recorded. */
export const sendsInOrder = (d: Distribution): DistributionSend[] => [...d.sends].sort((a, b) => a.date.localeCompare(b.date));

export interface PersonDrafts {
  /** The newest draft they were sent, or null when nothing was. */
  latest: DistributionSend | null;
  /**
   * The drafts sent out since their last complete script that did not reach
   * them, oldest first. Empty: they are up to date.
   */
  missing: DistributionSend[];
}

/** What each person has, by id. A draft's place is the day it first went out, so an old draft sent late stays old. */
export function draftsByPerson(d: Distribution): Map<string, PersonDrafts> {
  const drafts: DistributionSend[] = [];
  const place = new Map<string, number>();
  const got = new Map(d.people.map((p) => [p.id, { any: new Map<number, DistributionSend>(), complete: -1 }]));
  for (const send of sendsInOrder(d)) {
    let at = place.get(draftKey(send));
    if (at === undefined) {
      at = drafts.push(send) - 1;
      place.set(draftKey(send), at);
    }
    for (const id of send.to) {
      const mine = got.get(id);
      if (!mine) continue;
      mine.any.set(at, send);
      if (send.kind === 'script') mine.complete = Math.max(mine.complete, at);
    }
  }
  return new Map([...got].map(([id, { any, complete }]) => [id, {
    latest: any.size ? any.get(Math.max(...any.keys()))! : null,
    missing: drafts.filter((_, at) => at > complete && !any.has(at)),
  }]));
}

export type PersonStatus = 'current' | 'behind' | 'nothing';

export const statusOf = (drafts: PersonDrafts): PersonStatus =>
  (!drafts.latest ? 'nothing' : drafts.missing.length ? 'behind' : 'current');
