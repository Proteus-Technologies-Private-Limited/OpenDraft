/**
 * Line notes: what a stage manager marks while the actors rehearse off book —
 * a line called for, words dropped, added or changed — and gives each actor
 * afterwards, to look at the line as written.
 *
 * A note keeps a copy of the line and where it was, so it still reads once the
 * line is rewritten. It never touches the script: the line is found again by
 * who speaks it, its words and the line before it, as a "Yes." can come many
 * times in a play.
 *
 * Saved with the script as `_lineNotes` (utils/saveContent); null until one is
 * taken. Only the script's owner sees them, and they go into exported files
 * only when asked, as everyone in them is meant to get their own notes alone.
 */
import type { JSONContent } from '@tiptap/react';
import { characterKey, jsonBlockText } from './nodeText';
import { castFor, type ProductionContact } from './productionContacts';
import { uuid } from './uuid';

export const LINE_NOTE_KINDS = ['called', 'dropped', 'added', 'swapped', 'jumped', 'order'] as const;
export type LineNoteKind = (typeof LINE_NOTE_KINDS)[number];

/** The kinds with something said that the script does not have. */
export const saysMore = (kind: LineNoteKind): boolean => kind === 'added' || kind === 'swapped';

/** Words of a line, by their place in it, both ends included. */
export interface WordRange {
  from: number;
  to: number;
}

export interface LineNote {
  id: string;
  /** The rehearsal: YYYY-MM-DD. */
  date: string;
  kind: LineNoteKind;
  /** Who speaks the line, by characterKey. */
  character: string;
  /** The line as it was written that day. */
  text: string;
  /** The words the note is about; absent for the whole line. */
  words?: WordRange;
  /** What was said: the words added, or those said instead. */
  said?: string;
  comment?: string;
  /** The line spoken before it, and how many the same by the same character came earlier, to tell it from those. */
  before: string;
  nth: number;
  /** Its act and scene, and its page, that day. */
  scene: string;
  page: string;
}

export interface LineNotes {
  notes: LineNote[];
  /** Whether exported files carry them (utils/exportPrivacy). */
  includeInExports: boolean;
}

// ── Reading ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const record = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

export const wordsOf = (text: string): string[] => text.split(' ').filter(Boolean);

function readNote(value: unknown): LineNote | null {
  const raw = record(value);
  const kind = LINE_NOTE_KINDS.find((k) => k === raw?.kind);
  if (!raw || !kind || !str(raw.character) || !str(raw.text) || !/^\d{4}-\d{2}-\d{2}$/.test(str(raw.date))) return null;
  const range = record(raw.words);
  const from = whole(range?.from);
  const to = whole(range?.to);
  const inLine = from !== null && to !== null && from <= to && to < wordsOf(str(raw.text)).length;
  return {
    id: str(raw.id) || uuid(),
    date: str(raw.date), kind, character: str(raw.character), text: str(raw.text),
    ...(inLine ? { words: { from, to } } : {}),
    ...(str(raw.said) ? { said: str(raw.said) } : {}),
    ...(str(raw.comment) ? { comment: str(raw.comment) } : {}),
    before: str(raw.before), nth: whole(raw.nth) ?? 0, scene: str(raw.scene), page: str(raw.page),
  };
}

/** Line notes as a file has them, made safe to use; null when there are none. */
export function normalizeLineNotes(value: unknown): LineNotes | null {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const saved = record(raw);
  const notes = (Array.isArray(saved?.notes) ? saved.notes : []).map(readNote).filter((n): n is LineNote => !!n);
  return notes.length ? { notes, includeInExports: saved?.includeInExports === true } : null;
}

// ── The script's lines ──────────────────────────────────────────────────────

/** One spoken line of the script: a dialogue or lyrics block. */
export interface SpokenLine {
  /** The top-level node it is in. */
  nodeIndex: number;
  character: string;
  text: string;
  before: string;
  nth: number;
  /** Which of the script's scenes it is in, from 0; -1 before the first. */
  sceneIndex: number;
  scene: string;
  page: string;
}

/** Blocks that hold other blocks. */
const CONTAINERS = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

const lineKey = (line: { character: string; text: string }) => `${line.character}\n${line.text}`;
const oneLine = (node: JSONContent) => jsonBlockText(node).replace(/\s+/g, ' ').trim();

/**
 * Every spoken line, in order. `pages` is the printed page each top-level node
 * starts on (utils/printedPages). A speech a stage direction breaks into goes
 * on being that character's until the next cue.
 */
export function spokenLines(doc: JSONContent, pages: readonly string[] = []): SpokenLine[] {
  const lines: SpokenLine[] = [];
  const seen = new Map<string, number>();
  let act = '';
  let heading = '';
  let sceneIndex = -1;
  let speaker = '';
  const visit = (node: JSONContent, nodeIndex: number) => {
    const type = node.type ?? '';
    if (CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child, nodeIndex);
      return;
    }
    if (type === 'newAct') { act = oneLine(node); heading = ''; speaker = ''; }
    else if (type === 'endOfAct') speaker = '';
    else if (type === 'sceneHeading') {
      const text = oneLine(node);
      if (!text) return;
      const own = node.attrs?.sceneNumber;
      heading = [own != null ? String(own).trim() : '', text].filter(Boolean).join(' ');
      sceneIndex++;
      speaker = '';
    } else if (type === 'character') speaker = characterKey(jsonBlockText(node));
    else if ((type === 'dialogue' || type === 'lyrics') && speaker) {
      const text = oneLine(node);
      if (!text) return;
      const key = lineKey({ character: speaker, text });
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      lines.push({
        nodeIndex, character: speaker, text, before: lines[lines.length - 1]?.text ?? '', nth, sceneIndex,
        scene: [act, heading].filter(Boolean).join(' · '), page: pages[nodeIndex] ?? '',
      });
    }
  };
  (doc.content ?? []).forEach((node, i) => visit(node, i));
  return lines;
}

/** The line each note is about, as the script has it now; a note whose line was rewritten or cut has none. */
export function placeNotes(notes: readonly LineNote[], lines: readonly SpokenLine[]): Map<LineNote, SpokenLine> {
  const same = new Map<string, SpokenLine[]>();
  for (const line of lines) {
    const key = lineKey(line);
    const known = same.get(key);
    if (known) known.push(line); else same.set(key, [line]);
  }
  const placed = new Map<LineNote, SpokenLine>();
  for (const note of notes) {
    const candidates = same.get(lineKey(note));
    if (!candidates) continue;
    const alike = candidates.filter((line) => line.before === note.before);
    placed.set(note, (alike.length ? alike : candidates)
      .reduce((best, line) => (Math.abs(line.nth - note.nth) < Math.abs(best.nth - note.nth) ? line : best)));
  }
  return placed;
}

// ── Taking notes ────────────────────────────────────────────────────────────

export function newLineNote(line: SpokenLine, kind: LineNoteKind, date: string, words?: WordRange | null): LineNote {
  const { character, text, before, nth, scene, page } = line;
  return { id: uuid(), date, kind, character, text, ...(words ? { words } : {}), before, nth, scene, page };
}

/** The chosen words after one is clicked: the choice grows to reach it, starts again from one inside it, and goes when it was the only one. */
export function chooseWord(chosen: WordRange | null, word: number): WordRange | null {
  if (!chosen) return { from: word, to: word };
  if (word < chosen.from) return { from: word, to: chosen.to };
  if (word > chosen.to) return { from: chosen.from, to: word };
  return chosen.from === chosen.to ? null : { from: word, to: word };
}

/** The notes after a character is renamed. */
export function renameInLineNotes(saved: LineNotes | null, from: string, to: string): LineNotes | null {
  const key = characterKey(from);
  if (!saved?.notes.some((n) => n.character === key)) return saved;
  return { ...saved, notes: saved.notes.map((n) => (n.character === key ? { ...n, character: characterKey(to) } : n)) };
}

// ── Giving notes ────────────────────────────────────────────────────────────

/** Someone who gets notes: an actor with every part they play, or a part no one is cast in yet. */
export interface NotedActor {
  id: string;
  /** The actor's name; empty for a part no one is cast in. */
  name: string;
  characters: string[];
  notes: LineNote[];
}

/** The notes sorted by who gets them, in order of name. Who plays whom is in Cast & Crew (utils/productionContacts). */
export function notesByActor(notes: readonly LineNote[], contacts: readonly ProductionContact[]): NotedActor[] {
  const actors = new Map<string, NotedActor>();
  for (const note of notes) {
    const name = castFor(contacts, note.character)?.name.trim() ?? '';
    const id = name ? `actor:${name.toLowerCase()}` : `part:${note.character}`;
    const actor = actors.get(id) ?? { id, name, characters: [], notes: [] };
    if (!actor.characters.includes(note.character)) actor.characters.push(note.character);
    actor.notes.push(note);
    actors.set(id, actor);
  }
  const label = (a: NotedActor) => a.name || a.characters[0];
  return [...actors.values()].sort((a, b) => label(a).localeCompare(label(b)));
}

/** The rehearsals with a note, the latest first. */
export const rehearsals = (notes: readonly LineNote[]): string[] => [...new Set(notes.map((n) => n.date))].sort().reverse();

/** The rehearsals before a note's at which the same line was noted, in order. `placed` is every note's line (placeNotes). */
export function earlierDates(note: LineNote, placed: ReadonlyMap<LineNote, SpokenLine>, all: readonly LineNote[]): string[] {
  const line = placed.get(note);
  return rehearsals(all.filter((n) => n.date < note.date && lineKey(n) === lineKey(note)
    && (line ? placed.get(n) === line : n.before === note.before))).reverse();
}
