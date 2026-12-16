/**
 * Scene numbers, locked and unlocked.
 *
 * Unlocked, scenes are simply numbered 1, 2, 3… in order, and hiding the
 * numbers clears them.
 *
 * Locked (Tools → Production → Lock Scene Numbers) every numbered scene keeps
 * its number for good, the way a production script must once a schedule has
 * been built on it:
 *
 *  - a scene added after 12 is 12A, then 12B; one added before scene 1 is A1;
 *  - a heading that arrives with a number another scene holds is new: a
 *    pasted copy is stripped of it as it is pasted, and the second half of a
 *    heading split with Enter as it is split (newDuplicateNumbers);
 *  - duplicates already in a script — an earlier version numbered a scene
 *    inserted into a locked script by its position, which is the number of
 *    the scene after it — keep the number on the later scene, the original;
 *  - hiding the numbers hides them and nothing more. They stay on the scenes,
 *    so showing them again shows the numbers the production knows.
 *
 * A format that letters its scenes (multi-camera: A, B, C…) is numbered the
 * same way with letters. Locked, a scene added after C is C1, then C2, and
 * one between C1 and C2 is C1A. A zero in front always means "just before":
 * scenes added before A are A0, then A00; one between C and a C1 already
 * there is C01 (compareLettered).
 */

/** The letters after a scene number's digits: "12A" → ["12", "A"]. */
function split(num: string): { stem: string; letters: string } {
  const m = /^(.*?\d)([A-Z]*)$/i.exec(num);
  return m ? { stem: m[1], letters: m[2].toUpperCase() } : { stem: num, letters: '' };
}

/** "A" → "B", "Z" → "AA", "AZ" → "BA". */
function nextLetters(letters: string): string {
  if (letters === '') return 'A';
  const chars = letters.split('');
  let i = chars.length - 1;
  while (i >= 0) {
    if (chars[i] !== 'Z') {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join('');
    }
    chars[i] = 'A';
    i--;
  }
  return 'A' + chars.join('');
}

/** "A", "B" … "Z", "AA", "AB": scene `n` (from 1) of a lettered script. */
function sceneLetter(n: number): string {
  let out = '';
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    out = String.fromCharCode(65 + ((rest - 1) % 26)) + out;
  }
  return out;
}

/** Scene `index` (from 0) as an unlocked script numbers it: "3", or "C" when lettered. */
export function plainSceneNumber(index: number, letters = false): string {
  return letters ? sceneLetter(index + 1) : String(index + 1);
}

/** A lettered number's runs, letters and digits by turns: "C12B" → C, 12, B. Null for a number of another kind. */
function letteredRuns(num: string): string[] | null {
  const upper = num.trim().toUpperCase();
  if (!/^[A-Z]+(?:\d+[A-Z]*)*$/.test(upper)) return null;
  return upper.match(/[A-Z]+|\d+/g);
}

/** Rank of a run of letters as a spreadsheet column: A, B … Z, AA, AB. Absent is 0, first of all. */
function letterRank(letters: string | undefined): number {
  let rank = 0;
  for (const ch of letters ?? '') rank = rank * 26 + (ch.charCodeAt(0) - 64);
  return rank;
}

/** A run of digits: by its number, and a zero in front puts it just before. Absent is plain 0. */
function digitKey(digits: string | undefined): [number, number] {
  if (digits === undefined) return [0, 0];
  return [Number(digits), -/^0*/.exec(digits)![0].length];
}

/**
 * How two lettered numbers sort: run by run, letters then digits. A zero in
 * front always means "just before": C0 comes before C and C00 before C0, C01
 * before C1 (and after C), C1A0 before C1A. So between any two names there is
 * always another, and every name a locked script hands out sits between its
 * neighbours. Negative when `a` comes first; NaN when either is not lettered.
 */
export function compareLettered(a: string, b: string): number {
  const ra = letteredRuns(a);
  const rb = letteredRuns(b);
  if (!ra || !rb) return NaN;
  for (let i = 0; i < Math.max(ra.length, rb.length); i++) {
    if (i % 2 === 0) {
      const d = letterRank(ra[i]) - letterRank(rb[i]);
      if (d) return d;
    } else {
      const [ka, kb] = [digitKey(ra[i]), digitKey(rb[i])];
      if (ka[0] !== kb[0]) return ka[0] - kb[0];
      if (ka[1] !== kb[1]) return ka[1] - kb[1];
    }
  }
  return 0;
}

/** Whether `num` sorts strictly between `low` and `high` (either may be absent). */
function between(num: string, low: string | null, high: string | null): boolean {
  if (!letteredRuns(num)) return false;
  return (!low || compareLettered(low, num) < 0) && (!high || compareLettered(num, high) < 0);
}

/** `num` with letters after it, the first not taken: 12 → 12A, then 12B. */
function withSuffix(num: string, used: Set<string>): string {
  let candidate = `${num}A`;
  for (let guard = 0; guard < 2000 && used.has(candidate); guard++) {
    const { stem, letters } = split(candidate);
    candidate = stem + nextLetters(letters);
  }
  return candidate;
}

/**
 * A scene added after `prev` in a locked lettered script, sorting before
 * `next` (the next numbered scene, if any). The usual names first: C1, C2
 * after C; C1A, C1B between C1 and C2. When those don't fit, a zero puts the
 * name just before its neighbour: C01 between C and a C1 already there.
 */
function afterLettered(prev: string, next: string | null, used: Set<string>): string {
  const runs = letteredRuns(prev);
  if (!runs) return withSuffix(prev, used);
  const free = (num: string) => !used.has(num) && between(num, prev, next);
  const last = runs[runs.length - 1];
  const head = runs.slice(0, -1).join('');
  const candidates: string[] = [];
  const endsInDigits = runs.length % 2 === 0;
  if (endsInDigits) {
    // C1 → C2 (a run of zeros is "before", so it is not counted on from).
    if (!/^0+$/.test(last)) {
      const zeros = /^0*/.exec(last)![0];
      for (let n = Number(last) + 1; n < Number(last) + 2000; n++) {
        candidates.push(`${head}${zeros}${n}`);
        if (!used.has(`${head}${zeros}${n}`)) break;
      }
    }
    candidates.push(...suffixes(prev, used));
  } else {
    // C1A → C1B; but a scene's own letter (C, the first run) is not moved on to D.
    if (runs.length > 1) {
      let letters = nextLetters(last);
      for (let guard = 0; guard < 2000 && used.has(head + letters); guard++) letters = nextLetters(letters);
      candidates.push(head + letters);
    }
    for (let n = 1; n < 2000; n++) {
      candidates.push(`${prev}${n}`);
      if (!used.has(`${prev}${n}`)) break;
    }
    for (let zeros = '0'; zeros.length <= 20; zeros += '0') candidates.push(`${prev}${zeros}1`);
  }
  const found = candidates.find(free);
  if (found) return found;
  // Nothing after `prev` fits below `next`: just before `next` instead.
  return justBefore(next ?? prev, prev, used);
}

/** prev + A, B…: the letters after a name that ends in digits. */
function suffixes(prev: string, used: Set<string>): string[] {
  const out: string[] = [];
  let letters = 'A';
  for (let guard = 0; guard < 2000; guard++, letters = nextLetters(letters)) {
    out.push(prev + letters);
    if (!used.has(prev + letters)) break;
  }
  return out;
}

/** A name just before `next` and after `low`: next + 0 (or 00…), or next0 + A when that is taken. */
function justBefore(next: string, low: string | null, used: Set<string>): string {
  const runs = letteredRuns(next) ?? [next];
  const endsInDigits = runs.length % 2 === 0;
  const stem = endsInDigits ? runs.slice(0, -1).join('') : next;
  const tail = endsInDigits ? runs[runs.length - 1] : '';
  for (let zeros = '0'; zeros.length <= 40; zeros += '0') {
    const candidate = `${stem}${zeros}${tail}`;
    if (!used.has(candidate) && between(candidate, low, next)) return candidate;
    for (const s of suffixes(candidate, used)) if (!used.has(s) && between(s, low, next)) return s;
  }
  return withSuffix(next, used);
}

/** A scene added before `next` at the very top of a locked lettered script: A0, then A00 before that. */
function beforeLettered(next: string, used: Set<string>): string {
  if (!letteredRuns(next)) return withDigits(next, 0, used);
  return justBefore(next, null, used);
}

/** The first free `base` + digits, counting up from `from`. */
function withDigits(base: string, from: number, used: Set<string>): string {
  let n = from;
  while (n < 2000 && used.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

/** The first number of the form `stem + letters` not already taken. */
function after(prev: string, used: Set<string>): string {
  const { stem, letters } = split(prev);
  let candidate = letters ? stem + nextLetters(letters) : `${stem}A`;
  // Bounded: a script would need hundreds of inserts after one scene.
  for (let guard = 0; guard < 2000 && used.has(candidate); guard++) {
    const parts = split(candidate);
    candidate = parts.stem + nextLetters(parts.letters);
  }
  return candidate;
}

/** A1, B1… for a scene placed before the first numbered one. */
function before(next: string, used: Set<string>): string {
  let prefix = 'A';
  for (let guard = 0; guard < 2000 && used.has(prefix + next); guard++) prefix = nextLetters(prefix);
  return prefix + next;
}

export interface SceneNumberOptions {
  visible: boolean;
  locked: boolean;
  /** Letter the scenes A, B, C… (FormattingTemplate.sceneLetters). */
  letters?: boolean;
}

/**
 * The number every scene heading should carry, in document order, given what
 * each carries now (null for none). Null means "no number".
 */
export function assignSceneNumbers(current: Array<string | null | undefined>, opts: SceneNumberOptions): Array<string | null> {
  const norm = current.map((c) => (c == null ? '' : String(c).trim()));
  const fresh = (i: number) => plainSceneNumber(i, opts.letters);

  if (!opts.locked) {
    return norm.map((_c, i) => (opts.visible ? fresh(i) : null));
  }

  // Locked: a number held by a later scene is not this scene's to keep.
  const kept: Array<string | null> = new Array(norm.length).fill(null);
  const used = new Set<string>();
  for (let i = norm.length - 1; i >= 0; i--) {
    const c = norm[i];
    if (c && !used.has(c)) { kept[i] = c; used.add(c); }
  }

  // Nothing was ever numbered (locked straight from a fresh script): number
  // them, and the lock holds from here on.
  if (kept.every((k) => k === null)) {
    return opts.visible ? norm.map((_c, i) => fresh(i)) : norm.map(() => null);
  }

  const out: Array<string | null> = [...kept];
  const nextNumbered = (i: number) => out.slice(i + 1).find((n): n is string => n !== null) ?? null;
  // Scenes above the first numbered one, nearest it first, so in a lettered
  // script they count down from it: A00, A0, A.
  const firstNumbered = opts.letters ? out.findIndex((n) => n !== null) : 0;
  for (let i = firstNumbered - 1; i >= 0; i--) {
    const num = beforeLettered(out[i + 1] as string, used);
    out[i] = num;
    used.add(num);
  }
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== null) continue;
    const prev = i > 0 ? out[i - 1] : null;
    const num = !prev ? before(nextNumbered(i) ?? fresh(0), used)
      : opts.letters ? afterLettered(prev, nextNumbered(i), used) : after(prev, used);
    out[i] = num;
    used.add(num);
  }
  return out;
}

/** A node as `newDuplicateNumbers` needs it — any ProseMirror document. */
interface HeadingDoc {
  descendants(f: (node: { type: { name: string }; attrs: Record<string, unknown> }, pos: number) => boolean | void): void;
}

function headingNumbers(doc: HeadingDoc): Array<{ pos: number; num: string }> {
  const out: Array<{ pos: number; num: string }> = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'sceneHeading') {
      const n = node.attrs.sceneNumber;
      if (n != null && String(n).trim() !== '') out.push({ pos, num: String(n).trim() });
      return false;
    }
    return true;
  });
  return out;
}

/**
 * Headings an edit has just given a number another scene already holds — the
 * second half of a heading split with Enter (ProseMirror copies every
 * attribute to both halves of a mid-line split). Returned last first, so the
 * heading that had the number before the edit keeps it.
 *
 * Duplicates that were already in the document are left alone: those come
 * from an earlier version, and assignSceneNumbers resolves them.
 */
export function newDuplicateNumbers(before: HeadingDoc, after: HeadingDoc): number[] {
  const had = new Map<string, number>();
  for (const { num } of headingNumbers(before)) had.set(num, (had.get(num) ?? 0) + 1);
  const seen = new Map<string, number>();
  const clear: number[] = [];
  for (const { pos, num } of headingNumbers(after)) {
    const count = (seen.get(num) ?? 0) + 1;
    seen.set(num, count);
    if (count > Math.max(1, had.get(num) ?? 0)) clear.push(pos);
  }
  return clear.reverse();
}
