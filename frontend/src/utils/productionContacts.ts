/**
 * The cast and crew of a production, for its call sheets: who plays each
 * character and the crew's roles, with phone and email, and the dates each
 * can and cannot work (utils/scheduleConflicts). Saved with the script beside
 * the shooting schedule as `_productionContacts` (utils/saveContent).
 */
import { uuid } from './uuid';
import { characterKey } from './nodeText';

export type ContactDepartment = 'cast' | 'crew';

/** Dates a person cannot work, or the only dates they can. */
export interface AvailabilityPeriod {
  id: string;
  kind: 'unavailable' | 'available';
  /** YYYY-MM-DD, or empty while not set. */
  from: string;
  /** The last date, included; empty for a single day. */
  to: string;
  note: string;
}

export interface ProductionContact {
  id: string;
  department: ContactDepartment;
  /** The character played, for cast; the job, for crew. */
  role: string;
  name: string;
  phone: string;
  email: string;
  availability?: AvailabilityPeriod[];
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

function normalizeAvailability(value: unknown): AvailabilityPeriod[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): AvailabilityPeriod[] => {
    if (!raw || typeof raw !== 'object') return [];
    const p = raw as Record<string, unknown>;
    if (p.kind !== 'unavailable' && p.kind !== 'available') return [];
    return [{ id: text(p.id) || uuid(), kind: p.kind, from: date(p.from), to: date(p.to), note: text(p.note) }];
  });
}

/** The contacts in a stored value, dropping anything that is not one. */
export function normalizeContacts(value: unknown): ProductionContact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): ProductionContact[] => {
    if (!raw || typeof raw !== 'object') return [];
    const c = raw as Record<string, unknown>;
    if (typeof c.id !== 'string' || (c.department !== 'cast' && c.department !== 'crew')) return [];
    const availability = normalizeAvailability(c.availability);
    return [{
      id: c.id, department: c.department, role: text(c.role), name: text(c.name), phone: text(c.phone), email: text(c.email),
      ...(availability.length ? { availability } : {}),
    }];
  });
}

export function newContact(department: ContactDepartment, role = ''): ProductionContact {
  return { id: uuid(), department, role, name: '', phone: '', email: '' };
}

export const newPeriod = (): AvailabilityPeriod => ({ id: uuid(), kind: 'unavailable', from: '', to: '', note: '' });

/** The cast contact playing `character`, matched as cues are: without regard to case or an extension such as (V.O.). */
export function castFor(contacts: readonly ProductionContact[], character: string): ProductionContact | undefined {
  const name = characterKey(character);
  return contacts.find((c) => c.department === 'cast' && characterKey(c.role) === name);
}

/** The characters, in order and once each, that no cast contact plays yet. */
export function uncastCharacters(contacts: readonly ProductionContact[], characters: readonly string[]): string[] {
  const seen = new Set<string>();
  return characters.filter((c) => {
    const name = characterKey(c);
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return !castFor(contacts, c);
  });
}
