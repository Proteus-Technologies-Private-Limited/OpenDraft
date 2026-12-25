/**
 * Notes rounds: a producer's, reader's or editor's letter turned into a
 * checklist of notes, answered one by one, and sent back as a memo.
 *
 * A round is a name its notes share (`NoteThread.round`), so notes in the
 * script and general notes can both be in one, and nothing else is stored. A
 * letter's notes are general notes that know their scene by its stable id
 * (`GeneralNote.sceneUid`): text can carry only one script note, and a round
 * is where several people comment on the same scene.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { paginationPluginKey, sceneStartPages, type PaginationState } from '../editor/pagination';
import { useEditorStore, type GeneralNote, type NoteInfo } from '../stores/editorStore';
import { ensureSceneUid, linkableScenes, sceneUidOf, type LinkableScene } from './beatScenes';
import type { CoverageReport } from './scriptCoverage';
import { noteAnchors } from './noteAnchors';
import { noteOutcome, samePerson, type NoteOutcome, type NoteThread } from './noteThreads';
import { singleLine } from './nodeText';
import { parseHeading } from './scriptStatistics';

// ── Splitting a letter ──────────────────────────────────────────────────────

export interface LetterNote {
  text: string;
  /** The heading it stood under in the letter; empty when there was none. */
  section: string;
  /** Probably not a note, such as a line after the sign-off: listed, but not ticked. */
  off?: boolean;
}

const BULLET = /^([-–—•*▪◦‣·●○■□☐✓]|o(?=\t)|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+(?=\S)/i;
const SENTENCE_END = /[.!?…。।؟۔]["”’)]*$/;
/** Mail and typewriter-style letters break lines near this width; Word pastes one line a paragraph. */
const MIN_WRAP = 60;
const MAX_WRAP = 100;

interface Line { text: string; indent: number; bullet: string; blankBefore: boolean }

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
const isCapitals = (text: string) => text === text.toUpperCase() && text !== text.toLowerCase();

function readLines(letter: string): Line[] {
  const out: Line[] = [];
  let blankBefore = false;
  for (const raw of letter.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n')) {
    const line = raw.replace(/^(?:>\s?)+/, '').trimEnd();
    if (!line.trim()) {
      blankBefore = true;
      continue;
    }
    const lead = /^\s*/.exec(line)![0];
    const body = line.trimStart();
    const bullet = BULLET.exec(body);
    out.push({
      text: bullet ? body.slice(bullet[0].length) : body,
      indent: lead.replace(/\t/g, '    ').length,
      bullet: bullet?.[1] ?? '',
      blankBefore,
    });
    blankBefore = false;
  }
  return out;
}

/** The width a letter's lines were broken at, or 0 when each line is a whole paragraph. */
function wrapWidth(lines: readonly Line[]): number {
  const lengths = lines.map((l) => l.indent + l.text.length);
  const longest = Math.max(0, ...lengths);
  if (longest < MIN_WRAP || longest > MAX_WRAP) return 0;
  return lengths.filter((n) => n > longest - 12).length > 1 ? longest : 0;
}

/**
 * A letter as separate notes: one for each bullet, number or paragraph. A
 * bullet indented under another stays part of it. A short line that heads
 * what follows ("ACT TWO", "Scene 12:") becomes its section. The greeting and
 * the closing words are left out; what comes after them, a name or a P.S.,
 * is kept but not ticked.
 */
export function splitLetter(letter: string): LetterNote[] {
  const lines = readLines(letter);
  const width = wrapWidth(lines);
  const blocks: Array<{ text: string; bullet: boolean }> = [];
  let listIndent = 0;
  lines.forEach((line, i) => {
    const last = blocks[blocks.length - 1];
    const above = lines[i - 1];
    if (line.bullet) {
      if (last?.bullet && (line.indent > listIndent || (line.bullet === 'o' && above?.bullet !== ''))) {
        last.text += `\n- ${line.text}`;
        return;
      }
      listIndent = line.indent;
      blocks.push({ text: line.text, bullet: true });
      return;
    }
    // A line broken for width is one whose next word would not have fitted.
    const wrapped = !!width && !!above && !line.blankBefore
      && above.indent + above.text.length + 1 + line.text.split(/\s/, 1)[0].length > width;
    if (last && wrapped) last.text += ` ${line.text}`;
    else if (last?.bullet && line.indent > listIndent) last.text += `${line.blankBefore ? '\n' : ' '}${line.text}`;
    else blocks.push({ text: line.text, bullet: false });
  });

  const heads = blocks.map((block, i) => {
    const { text, bullet } = block;
    if (bullet || text.includes('\n') || text.length > 80 || SENTENCE_END.test(text) || /[,;،]$/.test(text)) return false;
    return /[:：]$/.test(text) || isCapitals(text) || wordCount(text) <= 3
      || !!sceneNumberIn(text) || blocks[i + 1]?.bullet === true;
  });
  const notes: LetterNote[] = [];
  let section = '';
  for (let i = 0; i < blocks.length; i++) {
    const { text, bullet } = blocks[i];
    // "Hi Sam," opens the letter; "Best," closes it, with the name under it.
    if (!bullet && /[,،]$/.test(text) && wordCount(text) <= 4) {
      const after = blocks.slice(i + 1);
      if (notes.length && after.length && after.length <= 3 && wordCount(after[0].text) <= 8 && !after.some((b) => b.bullet)) {
        notes.push(...after.map((b) => ({ text: b.text, section: '', off: true })));
        break;
      }
      if (notes.length) notes.push({ text, section, off: true });
      continue;
    }
    // A heading over nothing, or over another heading, may be a short note: keep it.
    if (heads[i] && i + 1 < blocks.length && !heads[i + 1]) {
      section = text.replace(/\s*[:：]$/, '');
      continue;
    }
    notes.push({ text, section });
  }
  return notes;
}

// ── Finding the scene ───────────────────────────────────────────────────────

/** A scene a letter can point at, with the pages it runs over (from 1). */
export interface LetterScene extends LinkableScene { from: number; to: number }

const NUMBER = String.raw`\s*(?:#|no\.?|nº|№)?\s*(\p{Nd}+[A-Z]{0,2}|[A-Z]{1,2}\p{Nd}+)(?![\p{L}\p{N}])`;
/** "Scene" and "page" as writers put them in the interface's languages. */
const SCENE_WORDS = 'scenes?|sc\\.?|escenas?|esc\\.?|sc[èe]nes?|séquences?|cenas?|sahne|сцен\\p{L}*|مشهد|المشهد|صحنه|سین|منظر|दृश्य|सीन|দৃশ্য|દૃશ્ય|ದೃಶ್ಯ|രംഗം|ଦୃଶ୍ୟ|ਦ੍ਰਿਸ਼|காட்சி|సన్నివేశం|దృశ్యం';
const PAGE_WORDS = 'pages?|pgs?\\.?|pp?\\.?|página|pág\\.?|sayfa|стр\\p{L}*\\.?|صفحة|صفحه|پیج|पृष्ठ|पेज|পৃষ্ঠা|પૃષ્ઠ|ಪುಟ|പേജ്|ପୃଷ୍ଠା|ਪੰਨਾ|பக்கம்|పేజీ|صفحہ';
// Not a lookbehind, `(?<!…)`: Safari before 16.4 cannot read one, and the app would not open.
const SCENE_REF = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${SCENE_WORDS})${NUMBER}`, 'iu');
const PAGE_REF = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${PAGE_WORDS})${NUMBER}`, 'iu');

function sceneNumberIn(text: string): string | null {
  return SCENE_REF.exec(text)?.[1] ?? null;
}

/** The script's scenes with the pages they run over, as the editor has them laid out. */
export function letterScenes(editor: Editor): LetterScene[] {
  const { doc } = editor.state;
  const layout = paginationPluginKey.getState(editor.state) as PaginationState | undefined;
  const starts = layout ? sceneStartPages(doc, layout.breaks) : [];
  // Pages are counted for every heading; an empty one is not a scene to link to.
  const pageAt = new Map<number, number>();
  let n = 0;
  doc.forEach((node, offset) => {
    if (node.type.name === 'sceneHeading') pageAt.set(offset, starts[n++] ?? 0);
  });
  const scenes = linkableScenes(doc);
  return scenes.map((scene, i) => {
    const next = scenes[i + 1];
    return { ...scene, from: pageAt.get(scene.pos) ?? 0, to: next ? pageAt.get(next.pos) ?? 0 : layout?.pageCount ?? 0 };
  });
}

/**
 * Where each scene of an earlier list is now, by its place in that list; one
 * that is gone, or can no longer be told from another, is missing. A scene
 * has no stable id until something links to it, so those without one are told
 * by their heading and the scenes around them. Positions cannot be mapped
 * through the changes: a collaborator's edit replaces the whole document.
 */
export function carryScenes<T extends LinkableScene>(from: readonly LinkableScene[], to: readonly T[]): Map<number, T> {
  const at = new Map<number, number>();
  const taken = new Set<number>();
  const match = (i: number, j: number) => { at.set(i, j); taken.add(j); };
  const same = (i: number, j: number) => !at.has(i) && !taken.has(j) && from[i].heading === to[j].heading
    && (!from[i].uid || !to[j].uid);
  from.forEach((scene, i) => {
    const j = scene.uid ? to.findIndex((s) => s.uid === scene.uid) : -1;
    if (j >= 0) match(i, j);
  });
  const both = Math.min(from.length, to.length);
  for (let i = 0; i < both && (at.get(i) === i || same(i, i)); i++) match(i, i);
  for (let n = 1; n <= both; n++) {
    const i = from.length - n;
    const j = to.length - n;
    if (at.get(i) !== j && !same(i, j)) break;
    match(i, j);
  }
  // Between the parts that did not change: a heading only one scene has.
  from.forEach((scene, i) => {
    if (at.has(i)) return;
    const there = to.flatMap((_, j) => (same(i, j) ? [j] : []));
    if (there.length === 1 && from.filter((s, k) => !at.has(k) && s.heading === scene.heading).length === 1) match(i, there[0]);
  });
  // A heading that was rewritten: the one scene left between the same two neighbours.
  from.forEach((scene, i) => {
    if (at.has(i)) return;
    const before = i === 0 ? -1 : at.get(i - 1);
    const after = i === from.length - 1 ? to.length : at.get(i + 1);
    if (before === undefined || after !== before + 2 || taken.has(before + 1)) return;
    if (!scene.uid || !to[before + 1].uid) match(i, before + 1);
  });
  return new Map([...at].map(([i, j]) => [i, to[j]]));
}

const words = (text: string) => ` ${text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;

/**
 * The scene some words are about: the one whose number they give, whose
 * heading or place they write in capitals, or that has the page they name to
 * itself. Null when nothing points at one scene and no other.
 */
export function findLetterScene(text: string, scenes: readonly LetterScene[]): LetterScene | null {
  const number = sceneNumberIn(text)?.toUpperCase();
  const numbered = number && scenes.find((s) => s.number.toUpperCase() === number);
  if (numbered) return numbered;

  const said = words(text);
  const only = (list: LetterScene[]) => (list.length === 1 ? list[0] : null);
  const named = (list: readonly LetterScene[], part: (s: LetterScene) => string, within = said) => list.filter((s) => {
    const name = words(part(s));
    return name.trim().length > 2 && within.includes(name);
  });
  const place = (s: LetterScene) => parseHeading(s.heading).location;
  const byName = only(named(scenes, (s) => s.heading.toUpperCase())) ?? only(named(scenes, (s) => place(s).toUpperCase()));
  if (byName) return byName;

  const page = Number(PAGE_REF.exec(text)?.[1]);
  if (!page) return null;
  const there = scenes.filter((s) => s.from > 0 && s.from <= page && page <= s.to);
  return only(there) ?? only(named(there, (s) => place(s).toLowerCase(), said.toLowerCase()));
}

// ── Adding the notes ────────────────────────────────────────────────────────

export interface NewRoundNote extends LetterNote {
  author: string;
  /** Position of its scene's heading, or null for the whole script. */
  scenePos: number | null;
}

/** The stable id of the scene at `pos`, given to it now when it has none; null when the script would not take one. */
export function linkScene(editor: Editor, pos: number): string | null {
  const given = ensureSceneUid(editor.state, pos);
  if (!given) return null;
  if (given.tr) editor.view.dispatch(given.tr);
  return sceneUidOf(editor.state.doc.nodeAt(pos)?.attrs) === given.uid ? given.uid : null;
}

export function addRoundNotes(editor: Editor, round: string, notes: readonly NewRoundNote[]): void {
  const { addGeneralNote } = useEditorStore.getState();
  for (const note of notes) {
    const sceneUid = note.scenePos === null ? null : linkScene(editor, note.scenePos);
    // A scene that could not be linked is still named.
    const named = note.scenePos !== null && !sceneUid ? singleLine(editor.state.doc.nodeAt(note.scenePos)?.textContent ?? '') : '';
    addGeneralNote({
      title: note.section || named,
      content: note.text,
      color: 'Orange',
      author: note.author.trim(),
      round,
      ...(sceneUid ? { sceneUid } : {}),
    });
  }
}

// ── The checklist ───────────────────────────────────────────────────────────

export type RoundNote =
  | { kind: 'script'; note: NoteInfo }
  | { kind: 'general'; note: GeneralNote };

export interface RoundPerson { name: string; notes: RoundNote[] }
export interface RoundScene {
  /** Null for notes on the whole script, or on a scene no longer in it. */
  scene: LinkableScene | null;
  /** Its notes by who gave them, side by side. */
  people: RoundPerson[];
}

const roundOf = (note: NoteThread) => note.round?.trim() ?? '';

/** Every round's name, the newest first. */
export function roundNames(notes: ReadonlyArray<NoteThread & { createdAt: string }>): string[] {
  const latest = new Map<string, string>();
  for (const note of notes) {
    const round = roundOf(note);
    if (round && note.createdAt >= (latest.get(round) ?? '')) latest.set(round, note.createdAt);
  }
  return [...latest].sort((a, b) => b[1].localeCompare(a[1])).map(([round]) => round);
}

/** The notes of a round (every note for ''), scene by scene in script order; the whole script first. */
export function roundScenes(
  doc: PMNode, notes: readonly NoteInfo[], generalNotes: readonly GeneralNote[], round: string,
): RoundScene[] {
  const scenes = linkableScenes(doc);
  const anchors = noteAnchors(doc);
  const byUid = new Map(scenes.flatMap((s) => (s.uid ? [[s.uid, s] as const] : [])));
  const groups = new Map<number, RoundScene>();
  const add = (scene: LinkableScene | null, item: RoundNote) => {
    const key = scene?.index ?? -1;
    let group = groups.get(key);
    if (!group) groups.set(key, group = { scene, people: [] });
    const name = item.note.author?.trim() ?? '';
    let person = group.people.find((p) => (name ? samePerson(p.name, name) : !p.name));
    if (!person) group.people.push(person = { name, notes: [] });
    person.notes.push(item);
  };
  const inRound = (note: NoteThread) => !round || roundOf(note) === round;
  for (const note of generalNotes) {
    if (inRound(note)) add((note.sceneUid && byUid.get(note.sceneUid)) || null, { kind: 'general', note });
  }
  const placed = notes.filter(inRound).map((note) => ({ note, at: anchors.get(note.id)?.position ?? null }));
  placed.sort((a, b) => (a.at ?? -1) - (b.at ?? -1));
  for (const { note, at } of placed) {
    const scene = at === null ? null : scenes.filter((s) => s.pos <= at).pop() ?? null;
    add(scene, { kind: 'script', note });
  }
  return [...groups].sort((a, b) => a[0] - b[0]).map(([, group]) => group);
}

export const groupNotes = (group: RoundScene): RoundNote[] => group.people.flatMap((p) => p.notes);

// ── The memo ────────────────────────────────────────────────────────────────

export const inMemo = ({ note }: RoundNote, includeOpen: boolean) =>
  !!roundOf(note) && (includeOpen || noteOutcome(note) !== 'open');

export interface MemoLabels {
  heading: string;
  round: string;
  date: string;
  from: string;
  summary: string;
  wholeScript: string;
  noName: string;
  changed: string;
  outcome: Record<NoteOutcome, string>;
  on: (text: string) => string;
}

/**
 * The answers to a round, for the people who gave the notes: each note as
 * they wrote it, what was done about it and what changed. Replies are left
 * out, because they are the writers talking among themselves. Laid out by
 * utils/scriptCoverageExport. A note in no round is the writer's own, and is
 * left out too.
 */
export function responseMemo(
  groups: readonly RoundScene[],
  options: { title: string; writer: string; round: string; date: string; includeOpen: boolean; plain: (text: string) => string },
  labels: MemoLabels,
): CoverageReport {
  const outcomes: NoteOutcome[] = ['done', 'partly', 'declined', 'open'];
  const listed = (item: RoundNote) => inMemo(item, options.includeOpen);
  const all = groups.flatMap(groupNotes).filter(listed);
  const people: string[] = [];
  for (const { note } of all) {
    const name = note.author?.trim();
    if (name && !people.some((p) => samePerson(p, name))) people.push(name);
  }
  const summary = outcomes.flatMap((outcome) => {
    const n = all.filter((item) => noteOutcome(item.note) === outcome).length;
    return n ? [`${labels.outcome[outcome]}: ${n}`] : [];
  });
  return {
    heading: labels.heading,
    title: options.title,
    reader: options.writer,
    facts: [
      { label: labels.round, value: options.round },
      { label: labels.date, value: options.date },
      { label: labels.from, value: people.join(', ') },
      { label: labels.summary, value: summary.join(' · ') },
    ].filter((fact) => fact.value),
    verdicts: [],
    grid: null,
    texts: { logline: null, synopsis: null, comments: null },
    characters: null,
    lists: groups.flatMap((group) => {
      const items = groupNotes(group).filter(listed);
      if (!items.length) return [];
      return [{
        heading: group.scene ? `${group.scene.number}. ${group.scene.heading}` : labels.wholeScript,
        list: items.map((item) => ({
          name: `${item.note.author?.trim() || labels.noName} · ${labels.outcome[noteOutcome(item.note)]}`,
          about: [
            item.kind === 'script' && item.note.anchorText ? labels.on(singleLine(item.note.anchorText)) : '',
            item.kind === 'general' ? item.note.title : '',
            options.plain(item.note.content),
            item.note.response?.trim() ? `${labels.changed}: ${item.note.response.trim()}` : '',
          ].filter((line) => line.trim()).join('\n'),
        })),
      }];
    }),
  };
}
