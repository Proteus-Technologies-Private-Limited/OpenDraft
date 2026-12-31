/**
 * The stage manager's prompt book: numbered light, sound and scenery cues, the
 * place in the words each is called on, and the actors' moves.
 *
 * Nothing is written into the script. A place is a line of the script and a
 * word in it, kept as utils/shootLog keeps where a setup starts: by the line's
 * place, its words and the words around it, so a cue follows its line when the
 * script is revised. One whose words are gone is a guess and is marked to
 * check. Places go by the whole script rather than by scene, so a play in one
 * act with no scene headings can have a prompt book too.
 *
 * Saved with the script as `_promptBook` (utils/saveContent); null until
 * something is added. Not written to .fdx or .fountain.
 */
import type { JSONContent } from '@tiptap/react';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { uuid } from './uuid';
import { roman } from './actStructure';
import { characterKey } from './nodeText';
import { anchorAt, bestLine, renameInAnchor, sameAround, scriptLines, wordsOf, type LineAnchor, type SceneLine } from './shootLog';

export const DEPARTMENTS = ['light', 'sound', 'scenery', 'fly', 'followspot', 'video'] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** What stands before a cue's number until the writer changes it. They are called this way in every language, so they are not translated. */
export const DEFAULT_PREFIXES: Record<Department, string> = { light: 'LX', sound: 'SQ', scenery: 'SC', fly: 'FLY', followspot: 'FS', video: 'VID' };

/** Dark enough to read on paper. */
export const MARK_COLORS: Record<Department | 'move', string> = {
  light: '#1d4ed8', sound: '#15803d', scenery: '#b45309', fly: '#7e22ce', followspot: '#be185d', video: '#0e7490', move: '#374151',
};

/** A word of the script: its line, and its place among the line's words from 0. */
export interface Place {
  line: LineAnchor;
  word: number;
}

export interface Cue {
  id: string;
  department: Department;
  /** "12", "12.5", as the desk has it. */
  number: string;
  /** What happens. */
  text: string;
  at: Place;
  /** Where the crew are told to stand by. */
  standby?: Place;
}

/** An actor's move, or any other blocking note. */
export interface Move {
  id: string;
  text: string;
  at: Place;
}

export interface PromptBook {
  cues: Cue[];
  moves: Move[];
  /** The departments' own prefixes, where they differ from DEFAULT_PREFIXES. */
  prefixes: Partial<Record<Department, string>>;
}

export const EMPTY_BOOK: PromptBook = { cues: [], moves: [], prefixes: {} };

/** Whether this format is for the stage, where a prompt book belongs. */
export const isStageFormat = (template: Pick<FormattingTemplate, 'scriptTypeGroup'> | null | undefined): boolean => template?.scriptTypeGroup === 'Stage';

// ── Reading ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const record = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
/** What this version does not know is kept, so an older app saving a newer file loses nothing. */
const others = (raw: Raw, known: readonly string[]): Raw => Object.fromEntries(Object.entries(raw).filter(([k]) => !known.includes(k)));
const list = <T extends object>(v: unknown, read: (item: unknown) => T | null): T[] => (Array.isArray(v) ? v : []).map(read).filter((item): item is T => !!item);

function readPlace(value: unknown): Place | null {
  const line = record(record(value)?.line);
  return line ? { line: { index: whole(line.index), text: str(line.text), before: str(line.before), after: str(line.after) }, word: whole(record(value)?.word) } : null;
}

function readCue(value: unknown): Cue | null {
  const raw = record(value);
  const at = readPlace(raw?.at);
  if (!raw || !at || !DEPARTMENTS.includes(raw.department as Department)) return null;
  const standby = readPlace(raw.standby);
  return {
    ...others(raw, ['id', 'department', 'number', 'text', 'at', 'standby']),
    id: str(raw.id) || uuid(), department: raw.department as Department, number: str(raw.number), text: str(raw.text), at,
    ...(standby ? { standby } : {}),
  };
}

function readMove(value: unknown): Move | null {
  const raw = record(value);
  const at = readPlace(raw?.at);
  return raw && at ? { ...others(raw, ['id', 'text', 'at']), id: str(raw.id) || uuid(), text: str(raw.text), at } : null;
}

/** A prompt book as a file or a collaborator sent it, made safe to use; null when there is nothing in it. */
export function normalizePromptBook(value: unknown): PromptBook | null {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const book = record(raw);
  if (!book) return null;
  const cues = list(book.cues, readCue);
  const moves = list(book.moves, readMove);
  const named = record(book.prefixes) ?? {};
  const prefixes = Object.fromEntries(DEPARTMENTS.flatMap((d) => {
    const prefix = str(named[d]).trim();
    return prefix && prefix !== DEFAULT_PREFIXES[d] ? [[d, prefix]] : [];
  })) as PromptBook['prefixes'];
  const rest = others(book, ['cues', 'moves', 'prefixes']);
  return cues.length || moves.length || Object.keys(prefixes).length || Object.keys(rest).length ? { ...rest, cues, moves, prefixes } : null;
}

export const hasMarks = (book: PromptBook | null | undefined): book is PromptBook => !!book && book.cues.length + book.moves.length > 0;

/** The book after a character is renamed: a place on their cue stays found. */
export function renameInPromptBook(book: PromptBook | null, from: string, to: string): PromptBook | null {
  if (!book) return book;
  const key = characterKey(from);
  const next = characterKey(to);
  let changed = false;
  const place = (p: Place): Place => {
    const line = renameInAnchor(p.line, key, next);
    if (line === p.line) return p;
    changed = true;
    return { ...p, line };
  };
  const cues = book.cues.map((c) => ({ ...c, at: place(c.at), ...(c.standby ? { standby: place(c.standby) } : {}) }));
  const moves = book.moves.map((m) => ({ ...m, at: place(m.at) }));
  return changed ? { ...book, cues, moves } : book;
}

// ── Places ──────────────────────────────────────────────────────────────────

/** The script a prompt book is read against. */
export interface PromptScript {
  /** Its printed lines that have words. */
  lines: SceneLine[];
  /** The act and scene each is in: "II-1", or empty before the first. */
  scenes: string[];
  /** The lines by their words, as wordsOf gives them. */
  byWords: Map<string, number[]>;
}

export function promptScript(doc: JSONContent): PromptScript {
  const lines = scriptLines(doc).filter((line) => line.text);
  const byWords = new Map<string, number[]>();
  let act = 0;
  let scene = 0;
  const scenes = lines.map((line, i) => {
    const words = wordsOf(line.text);
    const same = byWords.get(words);
    if (same) same.push(i); else byWords.set(words, [i]);
    if (line.type === 'newAct') { act++; scene = 0; } else if (line.type === 'sceneHeading') scene++;
    return [act ? roman(act) : '', scene || ''].filter(Boolean).join('-');
  });
  return { lines, scenes, byWords };
}

/** A line's words, as a place counts them. */
export const lineWords = (text: string): string[] => text.split(/\s+/).filter(Boolean);

export const placeAt = (script: PromptScript, line: number, word: number): Place => ({ line: anchorAt(script.lines, line), word });

/** Where a place is in the script as it reads now. */
export interface Found {
  line: number;
  word: number;
  /** Its words were rewritten or cut, stand among other lines, or could now be one of several, so this is a guess. */
  check: boolean;
}

/** Null only for a script without a line in it. */
export function findPlace(place: Place, script: PromptScript): Found | null {
  const { lines, byWords } = script;
  if (lines.length === 0) return null;
  const same = byWords.get(wordsOf(place.line.text)) ?? [];
  const found = bestLine(place.line, lines, same);
  if (found) return { line: found.index, word: Math.min(place.word, lineWords(lines[found.index].text).length - 1), check: found.check };
  // Rewritten: the line that now stands where it stood, between the same two.
  let line = Math.min(place.line.index, lines.length - 1);
  let between = false;
  lines.forEach((_, i) => {
    if (sameAround(place.line, lines, i) < 2 || (between && Math.abs(i - place.line.index) >= Math.abs(line - place.line.index))) return;
    line = i;
    between = true;
  });
  const before = lineWords(place.line.text);
  const now = lineWords(lines[line].text);
  const word = before[place.word];
  const at = now.flatMap((w, i) => (w === word ? [i] : []));
  // The word is still there and is the only one like it, before and now: only the rest of the line changed.
  if (between && at.length === 1 && before.filter((w) => w === word).length === 1) return { line, word: at[0], check: false };
  const nearest = at.sort((a, b) => Math.abs(a - place.word) - Math.abs(b - place.word))[0];
  return { line, word: nearest ?? Math.min(place.word, now.length - 1), check: true };
}

/**
 * The book with every place that is certain kept as the script reads now, so a
 * later guess starts from where the line last was and not from where it was
 * when the cue was set. Guesses are left alone; the same book when nothing moved.
 */
export function refreshPlaces(book: PromptBook, script: PromptScript): PromptBook {
  let changed = false;
  const fresh = (place: Place): Place => {
    const found = findPlace(place, script);
    if (!found || found.check) return place;
    const now = placeAt(script, found.line, found.word);
    const { index, text, before, after } = place.line;
    if (now.word === place.word && now.line.index === index && now.line.text === text && now.line.before === before && now.line.after === after) return place;
    changed = true;
    return now;
  };
  const cues = book.cues.map((c) => ({ ...c, at: fresh(c.at), ...(c.standby ? { standby: fresh(c.standby) } : {}) }));
  const moves = book.moves.map((m) => ({ ...m, at: fresh(m.at) }));
  return changed ? { ...book, cues, moves } : book;
}

/** The word a number of words on, or back, from a place, over the ends of lines; the same place at the script's own ends. */
export function stepPlace(script: PromptScript, at: { line: number; word: number }, step: 1 | -1): { line: number; word: number } {
  const word = at.word + step;
  if (word >= 0 && word < lineWords(script.lines[at.line].text).length) return { line: at.line, word };
  const line = at.line + step;
  if (!script.lines[line]) return at;
  return { line, word: step > 0 ? 0 : lineWords(script.lines[line].text).length - 1 };
}

const QUOTED_WORDS = 7;

/** The words up to and with the one a cue goes on, as they are said before it: "MARY: …never come back". */
export function calledOn(script: PromptScript, at: { line: number; word: number }): string {
  const line = script.lines[at.line];
  const words = lineWords(line.text);
  const from = Math.max(0, at.word - QUOTED_WORDS + 1);
  const said = (from > 0 ? '…' : '') + words.slice(from, at.word + 1).join(' ') + (at.word < words.length - 1 ? '…' : '');
  return line.type === 'dialogue' && line.speakers.length ? `${line.speakers.join(' / ')}: ${said}` : said;
}

// ── Marks ───────────────────────────────────────────────────────────────────

/** Something in the margin at a place: a cue, a cue's standby, or a move. */
export interface Mark {
  kind: 'cue' | 'standby' | 'move';
  id: string;
  color: string;
  cue?: Cue;
  move?: Move;
  at: Found;
}

/** Every mark in the order it comes in the script; at one word, a standby is given before anything goes. */
export function marksOf(book: PromptBook | null, script: PromptScript): Mark[] {
  const rank = { standby: 0, cue: 1, move: 2 };
  const mark = (kind: Mark['kind'], id: string, color: string, place: Place, what: Pick<Mark, 'cue' | 'move'>): Mark[] => {
    const at = findPlace(place, script);
    return at ? [{ kind, id, color, at, ...what }] : [];
  };
  return [
    ...(book?.cues ?? []).flatMap((cue) => [
      ...mark('cue', cue.id, MARK_COLORS[cue.department], cue.at, { cue }),
      ...(cue.standby ? mark('standby', cue.id, MARK_COLORS[cue.department], cue.standby, { cue }) : []),
    ]),
    ...(book?.moves ?? []).flatMap((move) => mark('move', move.id, MARK_COLORS.move, move.at, { move })),
  ].sort((a, b) => a.at.line - b.at.line || a.at.word - b.at.word || rank[a.kind] - rank[b.kind]);
}

export const prefixOf = (book: PromptBook | null, department: Department): string => book?.prefixes[department] ?? DEFAULT_PREFIXES[department];
/** "LX 12", as it is called. */
export const cueLabel = (book: PromptBook | null, cue: Pick<Cue, 'department' | 'number'>): string => `${prefixOf(book, cue.department)} ${cue.number}`.trim();

// ── Numbers ─────────────────────────────────────────────────────────────────

const valueOf = (number: string): number | null => {
  const n = parseFloat(number);
  return Number.isFinite(n) ? n : null;
};

/** A number between two others: the next whole one, or a point cue when there is none, so no cue on the desk has to change. */
export function numberBetween(before: number | null, after: number | null): string {
  const next = before === null ? 1 : Math.floor(before) + 1;
  if (after === null || next < after) return String(next);
  const low = before ?? 0;
  if (after <= low) return String(next);
  for (const places of [1, 2, 3]) {
    const unit = 10 ** places;
    const first = Math.floor(low * unit + 1e-6) + 1;
    const last = Math.ceil(after * unit - 1e-6) - 1;
    if (first <= last) return String(Math.floor((first + last) / 2) / unit);
  }
  return String(next);
}

/** The number for a new cue at a place, between those of its department before and after it. */
export function nextNumber(marks: readonly Mark[], department: Department, at: { line: number; word: number }): string {
  const cues = marks.filter((m) => m.kind === 'cue' && m.cue!.department === department && valueOf(m.cue!.number) !== null);
  const isBefore = (m: Mark) => m.at.line < at.line || (m.at.line === at.line && m.at.word <= at.word);
  const before = cues.filter(isBefore).pop();
  const after = cues.find((m) => !isBefore(m));
  const number = numberBetween(before ? valueOf(before.cue!.number) : null, after ? valueOf(after.cue!.number) : null);
  // Numbers that were out of order already can offer one that is taken.
  const used = cues.map((m) => valueOf(m.cue!.number)!);
  return used.includes(Number(number)) ? numberBetween(Math.max(...used), null) : number;
}

/** The book with a department's cues numbered 1, 2, 3 in the order they are called. */
export function renumbered(book: PromptBook, script: PromptScript, department: Department): PromptBook {
  const order = marksOf(book, script).filter((m) => m.kind === 'cue' && m.cue!.department === department).map((m) => m.id);
  return { ...book, cues: book.cues.map((c) => (c.department === department && order.includes(c.id) ? { ...c, number: String(order.indexOf(c.id) + 1) } : c)) };
}

export type CueProblem = 'noNumber' | 'duplicate' | 'order' | 'lateStandby';

/** What is wrong with a cue's number or its standby, by the cue's id. */
export function cueProblems(marks: readonly Mark[]): Map<string, CueProblem> {
  const out = new Map<string, CueProblem>();
  for (const department of DEPARTMENTS) {
    const cues = marks.filter((m) => m.kind === 'cue' && m.cue!.department === department).map((m) => m.cue!);
    const key = (c: Cue) => c.number.trim().toUpperCase();
    let highest = -Infinity;
    for (const cue of cues) {
      const value = valueOf(cue.number);
      if (!key(cue)) out.set(cue.id, 'noNumber');
      else if (cues.some((c) => c !== cue && key(c) === key(cue))) out.set(cue.id, 'duplicate');
      else if (value !== null && value < highest) out.set(cue.id, 'order');
      if (value !== null) highest = Math.max(highest, value);
    }
  }
  marks.forEach((m, i) => {
    if (m.kind === 'standby' && !out.has(m.id) && marks.slice(0, i).some((c) => c.kind === 'cue' && c.id === m.id)) out.set(m.id, 'lateStandby');
  });
  return out;
}
