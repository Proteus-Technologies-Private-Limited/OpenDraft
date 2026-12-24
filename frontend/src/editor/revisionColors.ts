/**
 * The production revision colours, and the two orders a script can go
 * through them in.
 *
 * - **Standard**, for scripts that start revising now: White, Blue, Pink,
 *   Yellow, Green, Goldenrod, Buff, Salmon, Cherry, Tan, then the same ten as
 *   Double White … Double Tan, and a third time as Triple. A Double round
 *   prints on its first round's paper, as productions do; on screen it has an
 *   ink of its own.
 * - **Classic**, the order OpenDraft used before: White … Cherry, then 2nd
 *   Blue, 2nd Pink, 2nd Yellow and 2nd Green, each with its own paper, ink and
 *   FDX colour. A script that was already being revised keeps this order (and
 *   its colour names) unless the writer switches in Revision Settings.
 *
 * `REVISION_COLORS` lists every colour once. Its order is what FDX revision
 * IDs and Fade In indexes are made from, so the classic thirteen come first,
 * exactly where they always were, and the colours added since follow them.
 *
 * `slug` is what the DOM and CSS use (`data-rev`, `data-color`); `fdx` is the
 * colour Final Draft writes for that revision in an FDX `<Revisions>` block.
 */
export interface RevisionColor {
  name: string;
  slug: string;
  fdx: string;
  /** The tint a revised page prints on (File → Print / PDF with coloured
   *  pages): light enough that black text stays crisp on a home printer. */
  paper: string;
  /** The first-round colour this one repeats ('blue' for Double Blue). */
  base: string;
  /** 1 for the first time through the cycle, 2 for Double (and 2nd), 3 for Triple. */
  round: number;
  /** One of the classic "2nd" colours. */
  classic?: boolean;
}

export type RevisionSequence = 'standard' | 'classic';

interface BaseColor { name: string; slug: string; fdx: string; paper: string }

const BASE_COLORS: readonly BaseColor[] = [
  { name: 'White', slug: 'white', fdx: '#FFFFFFFFFFFF', paper: '#FFFFFF' },
  { name: 'Blue', slug: 'blue', fdx: '#6F6FA8A8DCDC', paper: '#DCE8F6' },
  { name: 'Pink', slug: 'pink', fdx: '#E0E06C6C9F9F', paper: '#F8DCE7' },
  { name: 'Yellow', slug: 'yellow', fdx: '#F4F4D3D35E5E', paper: '#FBF3C2' },
  { name: 'Green', slug: 'green', fdx: '#6A6ABFBF6969', paper: '#DDF0D8' },
  { name: 'Goldenrod', slug: 'goldenrod', fdx: '#DADAA5A52020', paper: '#F3DFA2' },
  { name: 'Buff', slug: 'buff', fdx: '#D2D2B4B48C8C', paper: '#EFE3CB' },
  { name: 'Salmon', slug: 'salmon', fdx: '#FAFA80807272', paper: '#F9D5CB' },
  { name: 'Cherry', slug: 'cherry', fdx: '#CCCC33333333', paper: '#F1C0C4' },
  { name: 'Tan', slug: 'tan', fdx: '#BCBC9A9A6A6A', paper: '#E7D5BC' },
];

const first = (b: BaseColor): RevisionColor => ({ ...b, base: b.slug, round: 1 });

/** The classic second round, exactly as it was saved and exported before. */
const CLASSIC_SECOND: readonly RevisionColor[] = [
  { name: '2nd Blue', slug: '2nd-blue', fdx: '#46468282B4B4', paper: '#CCDDF0', base: 'blue', round: 2, classic: true },
  { name: '2nd Pink', slug: '2nd-pink', fdx: '#C7C761619393', paper: '#F2CDDD', base: 'pink', round: 2, classic: true },
  { name: '2nd Yellow', slug: '2nd-yellow', fdx: '#E0E0C8C84E4E', paper: '#F6EBB2', base: 'yellow', round: 2, classic: true },
  { name: '2nd Green', slug: '2nd-green', fdx: '#4E4EA6A64E4E', paper: '#CDE8C6', base: 'green', round: 2, classic: true },
];

/** A later round's Final Draft page colour: a shade darker per round, so each
 *  revision in a file has a colour of its own. White stays white: Final Draft
 *  would show anything else as grey pages. */
function laterFdx(b: BaseColor, round: number): string {
  if (b.slug === 'white') return b.fdx;
  const h = b.fdx.replace('#', '');
  const factor = 1 - 0.12 * (round - 1);
  return '#' + [0, 4, 8]
    .map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * factor).toString(16).toUpperCase().padStart(2, '0').repeat(2))
    .join('');
}

const laterRound = (prefix: string, round: number) => (b: BaseColor): RevisionColor => ({
  name: `${prefix} ${b.name}`,
  slug: `${prefix.toLowerCase()}-${b.slug}`,
  fdx: laterFdx(b, round),
  paper: b.paper,
  base: b.slug,
  round,
});

/** The standard order: ten colours, then Double, then Triple. */
const STANDARD: readonly RevisionColor[] = [
  ...BASE_COLORS.map(first),
  ...BASE_COLORS.map(laterRound('Double', 2)),
  ...BASE_COLORS.map(laterRound('Triple', 3)),
];

/** The classic order: nine colours, then four 2nd colours. */
const CLASSIC: readonly RevisionColor[] = [...STANDARD.slice(0, 9), ...CLASSIC_SECOND];

export const REVISION_COLORS: readonly RevisionColor[] = [
  ...CLASSIC,
  ...STANDARD.filter((c) => !CLASSIC.includes(c)),
];

export const DEFAULT_REVISION_COLOR = REVISION_COLORS[0].name;

/** "Second Blue", "Double Pink", "3rd Tan": other spellings of a later round. */
const ROUND_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/^(2nd|second)$/i, '2nd'],
  [/^(double|dbl\.?)$/i, 'Double'],
  [/^(triple|3rd|third)$/i, 'Triple'],
];

export function findRevisionColor(name: string | null | undefined): RevisionColor | undefined {
  if (!name) return undefined;
  const lower = name.trim().toLowerCase();
  const exact = REVISION_COLORS.find((c) => c.name.toLowerCase() === lower || c.slug === lower);
  if (exact) return exact;
  const m = /^(\S+?)[\s-]+(.+)$/.exec(lower);
  if (!m) return undefined;
  const word = ROUND_WORDS.find(([re]) => re.test(m[1]))?.[1];
  const base = BASE_COLORS.find((b) => b.slug === m[2] || b.name.toLowerCase() === m[2]);
  if (!word || !base) return undefined;
  // "Second Blue" is the classic 2nd Blue; a colour that never had a 2nd is its Double.
  const prefix = word === '2nd' ? (CLASSIC_SECOND.some((c) => c.base === base.slug) ? '2nd' : 'Double') : word;
  return REVISION_COLORS.find((c) => c.name === `${prefix} ${base.name}`);
}

/** The DOM/CSS slug for a colour name; unknown names still get a stable slug. */
export function revisionSlug(name: string): string {
  return findRevisionColor(name)?.slug ?? name.toLowerCase().trim().replace(/\s+/g, '-');
}

/** Where a classic 2nd colour sits in the standard order: its Double's place. */
function standardIndex(c: RevisionColor): number {
  const i = STANDARD.indexOf(c);
  return i >= 0 ? i : STANDARD.findIndex((s) => s.base === c.base && s.round === c.round);
}

/**
 * The colour after `current` in the script's order. After the last it stays
 * on the last — a production that runs past it names its own colours.
 */
export function nextRevisionColor(current: string | null | undefined, sequence?: RevisionSequence): string {
  const c = findRevisionColor(current);
  if (!c) return REVISION_COLORS[0].name;
  if ((sequence ?? inferRevisionSequence([current])) === 'classic') {
    const i = CLASSIC.indexOf(c);
    if (i >= 0) return CLASSIC[Math.min(i + 1, CLASSIC.length - 1)].name;
  }
  const i = standardIndex(c);
  return STANDARD[Math.min(i + 1, STANDARD.length - 1)].name;
}

/**
 * Position in the production sequence; a colour not in it ranks before all.
 * A classic 2nd colour ranks with its Double: after Cherry and Tan.
 */
export function revisionRank(name: string | null | undefined): number {
  const c = findRevisionColor(name);
  return c ? standardIndex(c) : -1;
}

/**
 * The colours a picker offers: the script's order, without the Triple round
 * until the script reaches it, plus any colour the script already uses.
 */
export function pickerColors(sequence: RevisionSequence, used: Iterable<string | null | undefined>): RevisionColor[] {
  const usedColors = [...used].map((u) => findRevisionColor(u)).filter((c): c is RevisionColor => !!c);
  const base = sequence === 'classic'
    ? CLASSIC
    : STANDARD.filter((c) => c.round < 3 || usedColors.some((u) => u.round === 3));
  const out = new Set<RevisionColor>(base);
  for (const c of usedColors) out.add(c);
  return [...out].sort((a, b) => standardIndex(a) - standardIndex(b) || Number(!!a.classic) - Number(!!b.classic));
}

/**
 * The order a script that names none follows, from the colours it has used:
 * standard when one of them is only in the standard order (Tan, a Double or
 * Triple), classic when it was otherwise already being revised (any colour
 * past White), and standard for a script not yet revised.
 */
export function inferRevisionSequence(colors: Iterable<string | null | undefined>): RevisionSequence {
  let revised = false;
  for (const c of colors) {
    if (!c) continue;
    const found = findRevisionColor(c);
    if (found && !CLASSIC.includes(found)) return 'standard';
    if (!found || found.slug !== 'white') revised = true;
  }
  return revised ? 'classic' : 'standard';
}

/** The order a script follows: the one its settings name, else the one its
 *  colours imply (a peer on an older build sends settings without one). */
export function revisionSequenceFor(
  settings: Pick<RevisionSettings, 'sequence'> | null | undefined,
  current: string | null | undefined,
  history: ReadonlyArray<{ color: string }> = [],
): RevisionSequence {
  return settings?.sequence ?? inferRevisionSequence([current, ...history.map((h) => h.color)]);
}

/** The latest round among `colors` — the one a line or page is marked for. */
export function latestRevision(colors: Iterable<string | null | undefined>): string | null {
  let best: string | null = null;
  let bestRank = -2;
  for (const c of colors) {
    if (!c) continue;
    const r = revisionRank(c);
    if (r > bestRank) { best = c; bestRank = r; }
  }
  return best;
}

/** The paper tint for a revision colour, or null for a White round / an unknown one. */
export function revisionPaper(name: string | null | undefined): string | null {
  const c = findRevisionColor(name);
  return c && c.base !== 'white' ? c.paper : null;
}

// ── The mark printed beside a revised line ──────────────────────────────

/**
 * How revised lines are marked. Saved with the script (`_revisionSettings`).
 *
 * `markChar` is the default mark; `marks` overrides it for one revision, so a
 * production can tell the Blue changes (*) from the Pink ones (+) on a page
 * that carries both. A line holding several rounds takes the latest round's.
 */
export interface RevisionSettings {
  markChar: string;
  marks: Record<string, string>;
  /** Print revised pages on their revision colour's paper. */
  colorPages: boolean;
  /** The order Next Revision Color goes in. Absent: worked out from the
   *  script's history when it is read (see readRevisionState). */
  sequence?: RevisionSequence;
}

export const DEFAULT_REVISION_MARK = '*';

export const DEFAULT_REVISION_SETTINGS: RevisionSettings = {
  markChar: DEFAULT_REVISION_MARK,
  marks: {},
  colorPages: false,
  sequence: 'standard',
};

/** A usable mark: the first visible character of `raw` (an emoji or other
 *  astral character counts as one), else null. */
export function cleanMark(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const ch = Array.from(raw.trim())[0];
  return ch ?? null;
}

/** The mark for a line marked in `color`. */
export function revisionMarkFor(settings: RevisionSettings | null | undefined, color: string | null | undefined): string {
  const s = settings ?? DEFAULT_REVISION_SETTINGS;
  const named = color ? findRevisionColor(color)?.name ?? color : null;
  return (named && cleanMark(s.marks[named])) || cleanMark(s.markChar) || DEFAULT_REVISION_MARK;
}

/** Read settings from anything (a saved payload, a peer); bad fields fall back. */
export function normalizeRevisionSettings(value: unknown): RevisionSettings {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return { markChar: DEFAULT_REVISION_MARK, marks: {}, colorPages: false }; }
  }
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const marks: Record<string, string> = {};
  if (o.marks && typeof o.marks === 'object') {
    for (const [k, m] of Object.entries(o.marks as Record<string, unknown>)) {
      const ch = cleanMark(m);
      if (ch) marks[findRevisionColor(k)?.name ?? k] = ch;
    }
  }
  return {
    markChar: cleanMark(o.markChar) ?? DEFAULT_REVISION_MARK,
    marks,
    colorPages: o.colorPages === true,
    ...(o.sequence === 'classic' || o.sequence === 'standard' ? { sequence: o.sequence } : {}),
  };
}
