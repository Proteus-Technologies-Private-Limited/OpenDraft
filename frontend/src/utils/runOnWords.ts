/**
 * Where words went when a paragraph was split, or several were joined.
 *
 * Following a line from draft to draft pairs one line with one line, so of a
 * paragraph broken in two only one half is followed. Here the drafts are read
 * as running text: words not accounted for are looked for where the older text
 * runs on, across the line breaks of either draft.
 */

/** A word of the older draft. */
export interface OlderWord {
  key: string;
  line: number;
}

/** A word of the newer draft. */
export interface NewerWord extends OlderWord {
  /** The older word it is already known to be, or -1. */
  from: number;
  /** Not accounted for: to be looked for. */
  open: boolean;
}

/** This many words in a row are recognised anywhere; fewer only where the text runs on. */
const RUN = 5;
/** Runs starting with the same words that are compared, before the search gives up on more. */
const MAX_STARTS = 40;
/** The share of a line that has to be found for its words to count as the same text. */
const FOUND_SHARE = 0.5;

/** The older word each newer word is, or -1. Words that were not open keep what they had. */
export function runOnWords(older: OlderWord[], newer: NewerWord[]): number[] {
  const from = newer.map((w) => w.from);
  if (!newer.some((w) => w.open)) return from;
  const used = new Set(from.filter((o) => o >= 0));

  const startKey = (words: OlderWord[], at: number) => words.slice(at, at + RUN).map((w) => w.key).join(' ');
  const starts = new Map<string, number[]>();
  for (let o = 0; o + RUN <= older.length; o++) {
    let free = 0;
    for (let k = o; k < o + RUN; k++) if (!used.has(k)) free++;
    if (free * 2 < RUN) continue;
    const key = startKey(older, o);
    const known = starts.get(key);
    if (!known) starts.set(key, [o]);
    else if (known.length < MAX_STARTS) known.push(o);
  }

  // Where both drafts begin a line, one line follows another: that is no run.
  const breaks = (o: number, n: number) => o > 0 && n > 0 && o < older.length && n < newer.length
    && older[o].line !== older[o - 1].line && newer[n].line !== newer[n - 1].line;
  const alike = (o: number, n: number) => o >= 0 && o < older.length && n >= 0 && n < newer.length && older[o].key === newer[n].key;
  const runLength = (o: number, n: number) => {
    let length = 0;
    while (alike(o + length, n + length) && (length === 0 || !breaks(o + length, n + length))) length++;
    return length;
  };

  const found = new Map<number, number>();
  const at = (n: number) => found.get(n) ?? from[n];
  // On from the words before, or a run recognised by itself.
  let last = -1;
  for (let n = 0; n < newer.length; n++) {
    if (!newer[n].open) {
      if (from[n] >= 0) last = from[n];
      continue;
    }
    let start = -1;
    let length = 0;
    if (last >= 0 && !breaks(last + 1, n) && !used.has(last + 1)) {
      length = runLength(last + 1, n);
      if (length) start = last + 1;
    }
    for (const o of starts.get(startKey(newer, n)) ?? []) {
      const run = runLength(o, n);
      if (run > length) { start = o; length = run; }
    }
    if (!length) continue;
    let k = 0;
    for (; k < length && newer[n + k].open; k++) found.set(n + k, start + k);
    last = start + k - 1;
    n += k - 1;
  }
  // Back from the words after.
  for (let n = newer.length - 2; n >= 0; n--) {
    if (!newer[n].open || found.has(n) || at(n + 1) <= 0) continue;
    const o = at(n + 1) - 1;
    if (alike(o, n) && !used.has(o) && !breaks(o + 1, n + 1)) found.set(n, o);
  }

  // How much of each line is accounted for, and how much of it by each other line.
  const count = (map: Map<number, number>, key: number) => map.set(key, (map.get(key) ?? 0) + 1);
  const olderLength = new Map<number, number>();
  const newerLength = new Map<number, number>();
  const olderFound = new Map<number, number>();
  const newerFound = new Map<number, number>();
  for (const w of older) count(olderLength, w.line);
  for (const w of newer) count(newerLength, w.line);
  const pairs = new Map<string, number[]>();
  const taken = new Set<number>();
  newer.forEach((w, n) => {
    const o = at(n);
    if (o < 0) return;
    count(newerFound, w.line);
    if (!taken.has(o)) { taken.add(o); count(olderFound, older[o].line); }
    if (!found.has(n)) return;
    const key = `${older[o].line} ${w.line}`;
    const pair = pairs.get(key);
    if (pair) pair.push(n);
    else pairs.set(key, [n]);
  });

  for (const words of pairs.values()) {
    const oldLine = older[found.get(words[0])!].line;
    const newLine = newer[words[0]].line;
    const [oldLength, newLength] = [olderLength.get(oldLine)!, newerLength.get(newLine)!];
    const enough = words.length >= FOUND_SHARE * Math.min(oldLength, newLength)
      || olderFound.get(oldLine)! >= FOUND_SHARE * oldLength
      || (words.length >= RUN && newerFound.get(newLine)! >= FOUND_SHARE * newLength);
    // Text still in its place and copied elsewhere is new where it was copied to.
    const free = words.filter((n) => !used.has(found.get(n)!)).length;
    if (!enough || free * 2 < words.length) continue;
    for (const n of words) {
      from[n] = found.get(n)!;
      used.add(from[n]);
    }
  }
  return from;
}
