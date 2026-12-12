/**
 * The writer's own character fields: ethnicity, disability, age range, or
 * whatever else a script needs to track about its people.
 *
 * A field is a name and each profile's value for it, kept on the profile as
 * `traits`. There is no separate list of fields: the fields a script has are
 * the names its profiles use, so adding one to a character offers it on
 * every character, and removing it from all of them removes it. The
 * Representation report groups characters by each field's values.
 */
import type { CharacterProfile } from '../stores/editorStore';

const MAX_NAME = 40;
const MAX_VALUE = 120;
export const MAX_TRAIT_FIELDS = 30;
const UNSAFE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** A field name as it is kept: trimmed, single-spaced, not too long; '' for none or one that cannot be a key. */
export function cleanTraitName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return UNSAFE_NAMES.has(clean) ? '' : clean;
}

/** A profile's fields from whatever was saved; {} for none. An empty value keeps its field. */
export function cleanTraits(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const name = cleanTraitName(key);
    if (!name || typeof value !== 'string' || Object.keys(out).length >= MAX_TRAIT_FIELDS) continue;
    out[name] = value.trim().slice(0, MAX_VALUE);
  }
  return out;
}

/** Fields after merging one profile into another: the target's values win, gaps filled from the source. */
export function mergeTraits(target: Record<string, string> | undefined, source: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!target && !source) return undefined;
  const out = { ...(source ?? {}) };
  for (const [name, value] of Object.entries(target ?? {})) {
    if (value || !Object.hasOwn(out, name)) out[name] = value;
  }
  return out;
}

/** Every field the script's profiles use, in the order they first appear. */
export function traitNames(profiles: readonly Pick<CharacterProfile, 'traits'>[]): string[] {
  const seen = new Map<string, string>();
  for (const p of profiles) {
    for (const name of Object.keys(p.traits ?? {})) {
      const key = name.toLocaleLowerCase();
      if (!seen.has(key)) seen.set(key, name);
    }
  }
  return [...seen.values()];
}

/** One profile's value for a field, matching the name without regard to case. */
export function traitValue(profile: Pick<CharacterProfile, 'traits'> | undefined, name: string): string {
  if (!profile?.traits) return '';
  if (Object.hasOwn(profile.traits, name)) return profile.traits[name];
  const key = name.toLocaleLowerCase();
  const match = Object.keys(profile.traits).find((n) => n.toLocaleLowerCase() === key);
  return match ? profile.traits[match] : '';
}

/**
 * A profile's fields with one value set. A field new to the profile is added
 * when there is room, or when it is one of `known`, the fields the script
 * already lists: a value typed into a listed field is never dropped.
 */
export function withTrait(
  traits: Record<string, string> | undefined, name: string, value: string, known: readonly string[] = [],
): Record<string, string> {
  const current = traits ?? {};
  const clean = cleanTraitName(name);
  const key = clean.toLocaleLowerCase();
  const existing = Object.keys(current).find((n) => n.toLocaleLowerCase() === key);
  const listed = known.some((n) => n.toLocaleLowerCase() === key);
  if (!existing && (!clean || (!listed && Object.keys(current).length >= MAX_TRAIT_FIELDS))) return current;
  return { ...current, [existing ?? clean]: value.slice(0, MAX_VALUE) };
}

/** A profile's fields without one field. */
export function withoutTrait(traits: Record<string, string> | undefined, name: string): Record<string, string> {
  const key = name.toLocaleLowerCase();
  return Object.fromEntries(Object.entries(traits ?? {}).filter(([n]) => n.toLocaleLowerCase() !== key));
}
