/**
 * The cast and crew of a production, for its call sheets: who plays each
 * character and the crew's roles, with phone and email. Saved with the script
 * beside the shooting schedule as `_productionContacts` (utils/saveContent).
 */
import { uuid } from './uuid';

export type ContactDepartment = 'cast' | 'crew';

export interface ProductionContact {
  id: string;
  department: ContactDepartment;
  /** The character played, for cast; the job, for crew. */
  role: string;
  name: string;
  phone: string;
  email: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** The contacts in a stored value, dropping anything that is not one. */
export function normalizeContacts(value: unknown): ProductionContact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): ProductionContact[] => {
    if (!raw || typeof raw !== 'object') return [];
    const c = raw as Record<string, unknown>;
    if (typeof c.id !== 'string' || (c.department !== 'cast' && c.department !== 'crew')) return [];
    return [{ id: c.id, department: c.department, role: text(c.role), name: text(c.name), phone: text(c.phone), email: text(c.email) }];
  });
}

export function newContact(department: ContactDepartment, role = ''): ProductionContact {
  return { id: uuid(), department, role, name: '', phone: '', email: '' };
}

const key = (s: string) => s.trim().toLocaleUpperCase();

/** The cast contact playing `character`, matched without regard to case. */
export function castFor(contacts: readonly ProductionContact[], character: string): ProductionContact | undefined {
  return contacts.find((c) => c.department === 'cast' && key(c.role) === key(character));
}

/** The characters, in order, that no cast contact plays yet. */
export function uncastCharacters(contacts: readonly ProductionContact[], characters: readonly string[]): string[] {
  return [...new Set(characters)].filter((c) => !castFor(contacts, c));
}
