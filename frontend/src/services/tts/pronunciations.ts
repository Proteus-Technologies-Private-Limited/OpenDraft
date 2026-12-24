import type { Pronunciation } from './script';

/** The pronunciations written on character and location profiles. */
export function profilePronunciations(
  characters: readonly { name: string; pronunciation?: string }[],
  locations: readonly { name: string; aliases?: string[]; pronunciation?: string }[],
): Pronunciation[] {
  return [
    ...characters.map((p) => ({ names: [p.name], say: p.pronunciation })),
    ...locations.map((l) => ({ names: [l.name, ...(l.aliases ?? [])], say: l.pronunciation })),
  ].flatMap(({ names, say }) => (say?.trim() ? names.map((name) => ({ name, say })) : []));
}
