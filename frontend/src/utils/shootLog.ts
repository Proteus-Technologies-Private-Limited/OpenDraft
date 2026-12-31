/**
 * The script supervisor's log of a shoot: the setups shot of each scene, the
 * takes of each setup, what part of the scene a setup covers (the lined
 * script), and what each shoot day got done.
 *
 * A setup belongs to a scene and a shoot day by the ids the Shooting Schedule
 * uses (utils/shootingSchedule), and keeps a copy of the scene's number and
 * heading, so its takes still read once the scene or the day is gone.
 *
 * Coverage never touches the script. Where a setup starts and ends is kept as
 * a line of the scene, by its place, its words and the words around it: a line
 * that moved is found by them, as a cue or a "Yes." can come many times in a
 * scene. One that was rewritten or cut, or can no longer be told from another,
 * is a guess and is marked to check. A setup without a start or an end covers the scene from its first
 * line or to its last. The lines of a character who is off camera are the ones
 * drawn wavy.
 *
 * Saved with the script as `_shootLog` (utils/saveContent); null until
 * something is logged. Not written to .fdx or .fountain, as the scene ids it
 * goes by survive neither.
 */
import type { JSONContent } from '@tiptap/react';
import { uuid } from './uuid';
import { sceneUidOf } from './beatScenes';
import { characterKey, jsonBlockText, singleLine } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { cueName } from './scriptStatistics';

export const TAKE_RATINGS = ['circled', 'hold', 'ng', 'falseStart'] as const;
export type TakeRating = (typeof TAKE_RATINGS)[number];

export interface Take {
  id: string;
  number: number;
  rating?: TakeRating;
  /** From roll to cut; absent when it was not timed. */
  seconds?: number;
  cameraRoll?: string;
  soundRoll?: string;
  note?: string;
}

/** A line of a scene: its place among the scene's lines, the heading 0, its words, and those around it. */
export interface LineAnchor {
  index: number;
  text: string;
  /** The nearest line before it that is not a cue or a parenthetical; empty when there is none. */
  before: string;
  /** The nearest such line after it: for a cue, the first line of its speech. */
  after: string;
}

export interface Setup {
  id: string;
  sceneId: string;
  /** The scene as it read when the setup was last logged. */
  scene: { number: string; heading: string };
  dayId: string;
  slate: string;
  /** Size, lens, move: "CU Anna, 50 mm". */
  shot: string;
  from?: LineAnchor;
  to?: LineAnchor;
  /** The characters who speak off camera, by characterKey. */
  off: string[];
  takes: Take[];
}

export interface DayLog {
  /** HH:MM. The crew call is on the shoot day itself. */
  firstShot?: string;
  mealFrom?: string;
  mealTo?: string;
  wrap?: string;
  notes?: string;
  /** What was shot that day of each scene, by its id: eighths of a page, and whether that finished it. */
  scenes: Record<string, { eighths: number; done: boolean }>;
}

export const DAY_TIMES = ['firstShot', 'mealFrom', 'mealTo', 'wrap'] as const;

export interface ShootLog {
  setups: Setup[];
  days: Record<string, DayLog>;
}

export const EMPTY_LOG: ShootLog = { setups: [], days: {} };

// ── Reading ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>;
const record = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
/** What this version does not know is kept, so an older app saving a newer file loses nothing. */
const others = (raw: Raw, known: readonly string[]): Raw => Object.fromEntries(Object.entries(raw).filter(([k]) => !known.includes(k)));
const filled = <T extends string>(raw: Raw, keys: readonly T[]): Partial<Record<T, string>> =>
  Object.fromEntries(keys.flatMap((k) => (str(raw[k]) ? [[k, str(raw[k])]] : []))) as Partial<Record<T, string>>;

function readTake(value: unknown, i: number): Take | null {
  const raw = record(value);
  if (!raw) return null;
  const seconds = whole(raw.seconds);
  return {
    ...others(raw, ['id', 'number', 'rating', 'seconds', 'cameraRoll', 'soundRoll', 'note']),
    id: str(raw.id) || uuid(),
    number: whole(raw.number) || i + 1,
    ...(TAKE_RATINGS.includes(raw.rating as TakeRating) ? { rating: raw.rating as TakeRating } : {}),
    ...(seconds ? { seconds } : {}),
    ...filled(raw, ['cameraRoll', 'soundRoll', 'note']),
  };
}

function readAnchor(value: unknown): LineAnchor | undefined {
  const raw = record(value);
  const index = whole(raw?.index);
  return raw && index !== null ? { index, text: str(raw.text), before: str(raw.before), after: str(raw.after) } : undefined;
}

function readSetup(value: unknown): Setup | null {
  const raw = record(value);
  if (!raw || !str(raw.sceneId)) return null;
  const from = readAnchor(raw.from);
  const to = readAnchor(raw.to);
  const scene = record(raw.scene);
  return {
    ...others(raw, ['id', 'sceneId', 'scene', 'dayId', 'slate', 'shot', 'from', 'to', 'off', 'takes']),
    id: str(raw.id) || uuid(),
    sceneId: str(raw.sceneId),
    scene: { number: str(scene?.number), heading: str(scene?.heading) },
    dayId: str(raw.dayId),
    slate: str(raw.slate),
    shot: str(raw.shot),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    off: Array.isArray(raw.off) ? raw.off.filter((c): c is string => typeof c === 'string' && !!c) : [],
    takes: (Array.isArray(raw.takes) ? raw.takes : []).map(readTake).filter((take): take is Take => !!take),
  };
}

function readDay(value: unknown): DayLog | null {
  const raw = record(value);
  if (!raw) return null;
  const times = Object.fromEntries(DAY_TIMES.flatMap((k) => (/^\d{2}:\d{2}$/.test(str(raw[k])) ? [[k, str(raw[k])]] : [])));
  const scenes: DayLog['scenes'] = {};
  for (const [id, entry] of Object.entries(record(raw.scenes) ?? {})) {
    const eighths = whole(record(entry)?.eighths);
    if (eighths !== null) scenes[id] = { eighths, done: record(entry)?.done === true };
  }
  return { ...others(raw, [...DAY_TIMES, 'notes', 'scenes']), ...times, ...filled(raw, ['notes']), scenes };
}

/** A log as a file or a collaborator sent it, made safe to use; null when nothing is logged. */
export function normalizeShootLog(value: unknown): ShootLog | null {
  let raw = value;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  const log = record(raw);
  if (!log) return null;
  const setups = (Array.isArray(log.setups) ? log.setups : []).map(readSetup).filter((s): s is Setup => !!s);
  const days: ShootLog['days'] = {};
  for (const [id, entry] of Object.entries(record(log.days) ?? {})) {
    const day = readDay(entry);
    if (day && (Object.keys(day).length > 1 || Object.keys(day.scenes).length)) days[id] = day;
  }
  const rest = others(log, ['setups', 'days']);
  return setups.length || Object.keys(days).length || Object.keys(rest).length ? { ...rest, setups, days } : null;
}

// ── Logging ─────────────────────────────────────────────────────────────────

/** A, B … Z without I and O, which read as 1 and 0 on a slate; then AA, AB … */
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function slateLetters(n: number): string {
  if (n <= 0) return '';
  const i = n - 1;
  return slateLetters(Math.floor(i / LETTERS.length)) + LETTERS[i % LETTERS.length];
}

/**
 * The slate the next setup of a scene is likely to have. Scene 12's setups are
 * 12, 12A, 12B …; on a shoot that numbers its slates from 1 whatever the
 * scene, as in Britain, it is the number after the last.
 */
export function nextSlate(setups: readonly Setup[], sceneNumber: string): string {
  const isNumber = (s: Setup) => /^\d+$/.test(s.slate);
  const last = setups[setups.length - 1];
  if (last && isNumber(last) && setups.some((s) => isNumber(s) && s.slate !== s.scene.number)) return String(Number(last.slate) + 1);
  const used = new Set(setups.map((s) => s.slate.toUpperCase()));
  for (let n = 0; ; n++) {
    const slate = `${sceneNumber}${slateLetters(n)}`;
    if (!used.has(slate.toUpperCase())) return slate;
  }
}

/** The setup's next take, on the rolls the last take was on. */
export function nextTake(setup: Setup, seconds?: number): Take {
  const last = setup.takes[setup.takes.length - 1];
  return {
    id: uuid(),
    number: Math.max(0, ...setup.takes.map((take) => take.number)) + 1,
    ...(seconds ? { seconds } : {}),
    ...(last?.cameraRoll ? { cameraRoll: last.cameraRoll } : {}),
    ...(last?.soundRoll ? { soundRoll: last.soundRoll } : {}),
  };
}

/** A running time as typed: "1:05", or seconds. Null when it is neither. */
export function parseTakeTime(text: string): number | null {
  const typed = text.trim();
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(typed);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  return /^\d{0,5}$/.test(typed) ? Number(typed) : null;
}

/** Whether anything is logged for a shoot day. */
export const dayHasLog = (log: ShootLog | null, dayId: string): boolean =>
  !!log && (dayId in log.days || log.setups.some((s) => s.dayId === dayId));

/** The log without a day taken off the schedule: its setups stay with their scenes, on no day. */
export function withoutDay(log: ShootLog | null, dayId: string): ShootLog | null {
  if (!log || !dayHasLog(log, dayId)) return log;
  return {
    ...log,
    setups: log.setups.map((s) => (s.dayId === dayId ? { ...s, dayId: '' } : s)),
    days: Object.fromEntries(Object.entries(log.days).filter(([id]) => id !== dayId)),
  };
}

/** An anchor on a renamed character's cue, by characterKey; any other is returned as it is. */
export const renameInAnchor = (a: LineAnchor, key: string, next: string): LineAnchor =>
  (characterKey(a.text) === key ? { ...a, text: a.text.toUpperCase().replace(key, next) } : a);

/** The log after a character is renamed: they stay off camera, and a line that is their cue stays found. */
export function renameInShootLog(log: ShootLog | null, from: string, to: string): ShootLog | null {
  if (!log) return log;
  const key = characterKey(from);
  const next = characterKey(to);
  const anchor = (a: LineAnchor | undefined) => a && renameInAnchor(a, key, next);
  let changed = false;
  const setups = log.setups.map((s) => {
    const start = anchor(s.from);
    const end = anchor(s.to);
    if (start === s.from && end === s.to && !s.off.includes(key)) return s;
    changed = true;
    return {
      ...s, ...(start ? { from: start } : {}), ...(end ? { to: end } : {}),
      off: [...new Set(s.off.map((c) => (c === key ? next : c)))],
    };
  });
  return changed ? { ...log, setups } : log;
}

// ── Lining ──────────────────────────────────────────────────────────────────

/** A line of a scene as the lined script shows it: one of the script's top-level blocks. */
export interface SceneLine {
  /** Its index among the document's top-level nodes. */
  nodeIndex: number;
  type: string;
  text: string;
  /** Who is speaking, by characterKey: two in a dual dialogue, none outside speech. */
  speakers: string[];
}

/** Every printed block of the script in order, with who is speaking; one without words is empty. */
export function scriptLines(doc: JSONContent): SceneLine[] {
  let speaker = '';
  return (doc.content ?? []).flatMap((node, nodeIndex) => {
    const type = node.type ?? '';
    if (isNonPrintingType(type) || type === 'titlePage') return [];
    const text = blockLine(node);
    if (!text) return [{ nodeIndex, type, text, speakers: [] }];
    if (type === 'character') speaker = characterKey(cueName(text));
    else if (type !== 'parenthetical' && type !== 'dialogue') speaker = '';
    const speakers = type === 'dualDialogue'
      ? (node.content ?? []).flatMap((column) => (column.content ?? []).filter((n) => n.type === 'character')
        .map((n) => characterKey(cueName(jsonBlockText(n)))))
      : speaker ? [speaker] : [];
    return [{ nodeIndex, type, text, speakers }];
  });
}

/** Each scene's lines, by the scene's id. A scene without an id has nothing logged and is left out. */
export function sceneLines(doc: JSONContent): Map<string, SceneLine[]> {
  const scenes = new Map<string, SceneLine[]>();
  let lines: SceneLine[] | null = null;
  for (const line of scriptLines(doc)) {
    if (line.type === 'sceneHeading' && line.text) {
      const uid = sceneUidOf(doc.content![line.nodeIndex].attrs);
      // A copied heading shares its id; it belongs to the first scene that has it.
      lines = uid && !scenes.has(uid) ? [] : null;
      if (uid && lines) scenes.set(uid, lines);
    } else if (line.type === 'newAct' || line.type === 'endOfAct') {
      lines = null;
    }
    if (line.text) lines?.push(line);
  }
  return scenes;
}

/** The characters with a line in a scene, in order of their first. */
export const speakersIn = (lines: readonly SceneLine[]): string[] => [...new Set(lines.flatMap((l) => l.speakers))];

export type Camera = 'on' | 'off';

/** What a setup covers of its scene, against the scene as it reads now. */
export interface Coverage {
  /** The first and last line covered, among the scene's lines. */
  from: number;
  to: number;
  /** The line it was set to start or end at was rewritten or cut, or could now be one of several, so the place is a guess. */
  check: boolean;
}

export function coverage(setup: Setup, lines: readonly SceneLine[]): Coverage {
  const last = Math.max(0, lines.length - 1);
  const start = setup.from ? findLine(setup.from, lines) : { index: 0, check: false };
  const end = setup.to ? findLine(setup.to, lines) : { index: last, check: false };
  return {
    from: Math.min(start.index, end.index),
    to: Math.max(start.index, end.index),
    check: start.check || end.check || start.index > end.index,
  };
}

/** Whether a covered line plays on camera: off when everyone speaking it is. */
export const cameraOn = (setup: Setup, line: SceneLine): Camera =>
  (line.speakers.length > 0 && line.speakers.every((c) => setup.off.includes(c)) ? 'off' : 'on');

/** The setup starting or ending at a line. The scene's own first and last lines are kept as such, so new ones are covered. */
export function setCoverage(setup: Setup, lines: readonly SceneLine[], edge: 'from' | 'to', index: number): Setup {
  const opposite = edge === 'from' ? 'to' : 'from';
  const next = { ...setup };
  const put = (end: 'from' | 'to') => {
    if (index === (end === 'from' ? 0 : lines.length - 1)) delete next[end];
    else next[end] = anchorAt(lines, index);
  };
  put(edge);
  // Moved past the other end, a setup covers the one line until that end is set as well.
  // Otherwise the other end is left as it is, to go on asking to be checked if it did.
  const anchor = setup[opposite];
  const at = anchor ? findLine(anchor, lines).index : null;
  if (at !== null && (edge === 'from' ? index > at : index < at)) put(opposite);
  return next;
}

/** One setup's line down the script, as the PDF draws it. */
export interface Tramline {
  slate: string;
  /** Its place among the scene's setups, which gives it its lane and colour. */
  lane: number;
  /** How many lanes its scene needs. */
  lanes: number;
  /** Where it starts or ends is a guess (Coverage.check). */
  check: boolean;
  /** The covered top-level nodes in order, on or off camera. */
  nodes: Array<{ nodeIndex: number; camera: Camera }>;
}

/** Every setup's line, for the scenes in this document. */
export function tramlines(doc: JSONContent, setups: readonly Setup[]): Tramline[] {
  const out: Tramline[] = [];
  for (const [uid, lines] of sceneLines(doc)) {
    const shot = setups.filter((s) => s.sceneId === uid);
    shot.forEach((setup, lane) => {
      const { from, to, check } = coverage(setup, lines);
      out.push({
        slate: setup.slate, lane, lanes: shot.length, check,
        nodes: lines.slice(from, to + 1).map((line) => ({ nodeIndex: line.nodeIndex, camera: cameraOn(setup, line) })),
      });
    });
  }
  return out;
}

/** The lines' colours, dark enough to read on paper; past the last they start again. */
export const LANE_COLORS = ['#b91c1c', '#1d4ed8', '#15803d', '#7e22ce', '#b45309', '#0e7490', '#be185d', '#374151'] as const;
export const laneColor = (lane: number): string => LANE_COLORS[lane % LANE_COLORS.length];

function blockLine(node: JSONContent): string {
  if (node.type !== 'dualDialogue') return singleLine(jsonBlockText(node));
  return (node.content ?? []).flatMap((column) => (column.content ?? []).map((n) => singleLine(jsonBlockText(n)))).filter(Boolean).join(' / ');
}

/** The words a line is found by. A cue gains and loses its (CONT'D) as speeches move around it. */
export const wordsOf = (text: string): string => text.split(' / ').map(cueName).join(' / ');

/** The nearest line that says something, before (-1) or after (1) a place. Cues and parentheticals repeat too much to tell lines apart. */
function neighbour(lines: readonly SceneLine[], index: number, step: 1 | -1): string {
  let i = index + step;
  while (lines[i]?.type === 'character' || lines[i]?.type === 'parenthetical') i += step;
  return lines[i]?.text ?? '';
}

/** A line as it is kept, to be found again after the script changes. */
export const anchorAt = (lines: readonly SceneLine[], index: number): LineAnchor =>
  ({ index, text: lines[index].text, before: neighbour(lines, index, -1), after: neighbour(lines, index, 1) });

/** How many of the lines around a place, before and after, are the ones an anchor remembers: 0, 1 or 2. */
export const sameAround = (anchor: LineAnchor, lines: readonly SceneLine[], i: number): number =>
  Number(wordsOf(neighbour(lines, i, -1)) === wordsOf(anchor.before)) + Number(wordsOf(neighbour(lines, i, 1)) === wordsOf(anchor.after));

/**
 * The line an anchor means, of the lines with its words: the one with the most
 * of the same words around it. It is a guess when none has any, or when several
 * have as many and none of them is still at its place. Null when there are none.
 */
export function bestLine(anchor: LineAnchor, lines: readonly SceneLine[], same: readonly number[]): { index: number; check: boolean } | null {
  const [best, next] = same.map((i) => ({ i, around: sameAround(anchor, lines, i), away: Math.abs(i - anchor.index) }))
    .sort((a, b) => b.around - a.around || a.away - b.away);
  return best ? { index: best.i, check: best.around === 0 || (best.around === next?.around && best.away > 0) } : null;
}

/** The line an anchor means in its scene; with none of its words left, a guess: whatever is at its place now. */
function findLine(anchor: LineAnchor, lines: readonly SceneLine[]): { index: number; check: boolean } {
  const words = wordsOf(anchor.text);
  return bestLine(anchor, lines, lines.flatMap((line, i) => (wordsOf(line.text) === words ? [i] : [])))
    ?? { index: Math.min(anchor.index, Math.max(0, lines.length - 1)), check: true };
}
