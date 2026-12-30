/**
 * A colour for each character's name on the script page (View → Highlights →
 * Character Name Colors, issue #655). Screen only: nothing here is written into
 * the script, printed or exported.
 *
 * A name's place in the palette comes from the name itself, so a character
 * keeps their colour however the scenes around them are moved. Two names that
 * want the same colour do not share it while another is free: the one that
 * appears later takes the next free colour. A character whose profile has
 * Highlight on is drawn in the colour chosen there instead.
 */
import { characterKey } from './nodeText';
import { contrastRatio, mix, normalizeHex, textOn } from './colorThemes';

/** Hues far enough apart to tell side by side, before they are fitted to the page. */
export const CHARACTER_NAME_PALETTE = [
  '#2563eb', '#dc2626', '#15803d', '#a16207',
  '#7c3aed', '#0891b2', '#db2777', '#65a30d',
] as const;

/** WCAG AA for text, and AAA while Increase Contrast is on. */
export const NAME_CONTRAST = { standard: 4.5, more: 7 } as const;

const WHITE = '#ffffff';

/** `color` moved towards black or white, just enough to read on `paper`. */
export function readableOn(color: string, paper: string, minContrast: number): string {
  const page = normalizeHex(paper) ?? WHITE;
  const start = normalizeHex(color) ?? textOn(page);
  const target = textOn(page);
  for (let amount = 0; amount < 1; amount += 0.05) {
    const shade = mix(start, target, amount);
    if (contrastRatio(shade, page) >= minContrast) return shade;
  }
  return target;
}

function preferredIndex(name: string): number {
  let hash = 0x811c9dc5; // FNV-1a
  for (const ch of name) {
    hash ^= ch.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % CHARACTER_NAME_PALETTE.length;
}

/**
 * Which palette colour each of `names` gets. `names` are in order of first
 * appearance. A name already in `previous` keeps its colour, so writing in a
 * new character never recolours the others.
 */
export function assignNameColors(
  names: readonly string[], previous: ReadonlyMap<string, number> = new Map(),
): Map<string, number> {
  const size = CHARACTER_NAME_PALETTE.length;
  const out = new Map<string, number>();
  const uses = new Array<number>(size).fill(0);
  const give = (name: string, index: number) => { out.set(name, index); uses[index]++; };
  for (const name of names) {
    const kept = previous.get(name);
    if (kept !== undefined && !out.has(name)) give(name, kept);
  }
  for (const name of names) {
    if (out.has(name)) continue;
    // More characters than colours: every colour is used once before any is
    // used twice, and so on.
    const fewest = Math.min(...uses);
    let index = preferredIndex(name);
    while (uses[index] > fewest) index = (index + 1) % size;
    give(name, index);
  }
  return out;
}

/** The colours writers chose themselves: profiles with Highlight on, by character key. */
export function chosenNameColors(
  profiles: readonly { name: string; color: string; highlighted: boolean }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const profile of profiles) {
    // A colour alone is no choice: every new profile is given one.
    const color = profile.highlighted ? normalizeHex(profile.color) : null;
    if (color) out.set(characterKey(profile.name), color);
  }
  return out;
}
