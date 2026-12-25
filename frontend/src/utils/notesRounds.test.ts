import { beforeEach, describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import { SceneHeading } from '../editor/extensions/SceneHeading';
import { ScriptNoteMark } from '../editor/extensions/ScriptNoteMark';
import { useEditorStore, type GeneralNote } from '../stores/editorStore';
import {
  addRoundNotes, carryScenes, findLetterScene, letterScenes, responseMemo, roundNames, roundScenes, splitLetter, type LetterScene, type MemoLabels,
} from './notesRounds';
import { mergeNote, normalizeNoteThread, noteOutcome, setNoteOutcome, setNoteResolved } from './noteThreads';

const texts = (letter: string) => splitLetter(letter).map((n) => n.text);

describe('splitting a letter', () => {
  it('makes a note of each bullet and number, under the heading it stands under', () => {
    expect(splitLetter([
      'Hi Sam,', '', 'GENERAL', '• The opening is slow.', '• We lose Anna for too long.', '',
      'Scene 12:', '1. She is too mean here.', '2) Cut the dog.', '', 'Best,', 'Jane',
    ].join('\n'))).toEqual([
      { text: 'The opening is slow.', section: 'GENERAL' },
      { text: 'We lose Anna for too long.', section: 'GENERAL' },
      { text: 'She is too mean here.', section: 'Scene 12' },
      { text: 'Cut the dog.', section: 'Scene 12' },
      { text: 'Jane', section: '', off: true },
    ]);
  });

  it('lists what follows the sign-off without ticking it', () => {
    expect(splitLetter(['1. Cut the dog.', '', 'Best,', 'Jane', '', 'P.S. The last page still has the old title on it, and so does the cover.'].join('\n'))).toEqual([
      { text: 'Cut the dog.', section: '' },
      { text: 'Jane', section: '', off: true },
      { text: 'P.S. The last page still has the old title on it, and so does the cover.', section: '', off: true },
    ]);
    // A short line with a comma in the middle of a letter is not dropped either.
    expect(splitLetter('- Cut the dog.\n\nJane,\n\n- More jokes.')).toEqual([
      { text: 'Cut the dog.', section: '' }, { text: 'Jane,', section: '', off: true }, { text: 'More jokes.', section: '' },
    ]);
  });

  it('keeps indented bullets with the note they belong to', () => {
    expect(texts('- Anna needs a reason.\n    - Her job?\n    - Her brother?\n- Lose the cat.'))
      .toEqual(['Anna needs a reason.\n- Her job?\n- Her brother?', 'Lose the cat.']);
    // Word pastes a second-level bullet as an "o" and a tab.
    expect(texts('•\tAnna needs a reason.\no\tHer job?\n•\tLose the cat.')).toEqual(['Anna needs a reason.\n- Her job?', 'Lose the cat.']);
  });

  it('joins lines a mail program broke, and not lines that are whole notes', () => {
    expect(texts([
      'The second act loses its way once they reach the island, because nobody',
      'wants anything there. Could the storm arrive sooner and force them all to',
      'choose?', '', 'The ending works.',
    ].join('\n'))).toEqual([
      'The second act loses its way once they reach the island, because nobody wants anything there. Could the storm arrive sooner and force them all to choose?',
      'The ending works.',
    ]);
    expect(texts('The opening is slow.\nWe lose Anna for too long.\nCut the dog.')).toHaveLength(3);
  });

  it('keeps a short line that heads nothing as a note', () => {
    expect(texts('More jokes')).toEqual(['More jokes']);
    expect(texts('')).toEqual([]);
  });
});

const scene = (index: number, number: string, heading: string, from: number, to: number): LetterScene =>
  ({ index, number, heading, from, to, pos: index * 10, uid: null });
const SCENES = [
  scene(0, '1', 'INT. KITCHEN - DAY', 1, 2), scene(1, '2', 'EXT. BEACH - NIGHT', 2, 5),
  scene(2, '12A', 'INT. KITCHEN - NIGHT', 6, 6), scene(3, '13', 'INT. CAR - DAY', 6, 7),
];

describe('finding the scene a note is about', () => {
  const found = (text: string) => findLetterScene(text, SCENES)?.number ?? null;
  it('reads scene numbers, in other languages too', () => {
    expect(found('In scene 12a she is too mean')).toBe('12A');
    expect(found('Sc. 2: longer')).toBe('2');
    expect(found('La escena 13 sobra')).toBe('13');
    expect(found('सीन 2 छोटा करें')).toBe('2');
    expect(found('Obscene 2 jokes')).toBeNull();
  });
  it('reads headings and places written in capitals, only when they name one scene', () => {
    expect(found('The BEACH scene drags')).toBe('2');
    expect(found('INT. KITCHEN - NIGHT: why here?')).toBe('12A');
    expect(found('The KITCHEN scenes blur')).toBeNull();
    expect(found('More time at the beach')).toBeNull();
  });
  it('reads a page, when one scene has it or the note names the place', () => {
    expect(found('p. 4: too long')).toBe('2');
    expect(found('Page 6: what is this?')).toBeNull();
    expect(found('On page 6, the car is confusing')).toBe('13');
  });
});

describe('finding a scene again after a collaborator edits', () => {
  const list = (...headings: string[]) => headings.map((h, i) => {
    const [heading, uid = null] = h.split('#');
    return { index: i, pos: i * 7, number: String(i + 1), heading, uid };
  });
  const carried = (from: ReturnType<typeof list>, to: ReturnType<typeof list>) => {
    const now = carryScenes(from, to);
    return from.map((_, i) => now.get(i)?.index ?? null);
  };
  it('follows scenes past ones added, cut and moved', () => {
    expect(carried(list('A', 'B', 'C'), list('X', 'A', 'B', 'C'))).toEqual([1, 2, 3]);
    expect(carried(list('A', 'B', 'C'), list('A', 'C'))).toEqual([0, null, 1]);
    expect(carried(list('A', 'B', 'C', 'D'), list('A', 'C', 'B', 'D'))).toEqual([0, 2, 1, 3]);
  });
  it('tells scenes with the same heading apart by their neighbours, or leaves them out', () => {
    expect(carried(list('A', 'B', 'A'), list('A', 'X', 'B', 'A'))).toEqual([0, 2, 3]);
    expect(carried(list('A', 'A', 'B', 'C'), list('X', 'A', 'B', 'Y'))).toEqual([null, null, 2, 3]);
  });
  it('follows a rewritten heading, and an id wherever it goes', () => {
    expect(carried(list('A', 'B', 'C'), list('X', 'A', 'B2', 'C'))).toEqual([1, 2, 3]);
    expect(carried(list('A#1', 'B', 'C'), list('B', 'C', 'Z#1'))).toEqual([2, 0, 1]);
    expect(carried(list('A#1', 'B'), list('A#2', 'B'))).toEqual([null, 1]);
  });
});

const schema = getSchema([StarterKit, SceneHeading, ScriptNoteMark]);
const heading = (text: string) => ({ type: 'sceneHeading', content: [{ type: 'text', text }] });
const line = (text: string, noteId?: string) => ({
  type: 'paragraph', content: [{ type: 'text', text, ...(noteId ? { marks: [{ type: 'scriptNote', attrs: { noteId } }] } : {}) }],
});
function fakeEditor(): Editor {
  const editor = {
    state: EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content: [heading('INT. KITCHEN - DAY'), line('Anna cooks.', 's1'), heading('EXT. BEACH - NIGHT'), line('Waves.')] }) }),
    view: { dispatch: (tr: Transaction) => { editor.state = editor.state.apply(tr); } },
  };
  return editor as unknown as Editor;
}

const LABELS: MemoLabels = {
  heading: 'Response to Notes', round: 'Round', date: 'Date', from: 'Notes from', summary: 'Summary', wholeScript: 'Whole script', noName: 'No name',
  changed: 'What changed', outcome: { open: 'Open', done: 'Done', partly: 'Partly done', declined: 'Not taken' }, on: (text) => `On: ${text}`,
};

describe('a round', () => {
  beforeEach(() => useEditorStore.setState({ notes: [], generalNotes: [] }));

  it('puts notes from different people on one scene side by side, script notes included', () => {
    const editor = fakeEditor();
    const kitchen = letterScenes(editor)[0];
    addRoundNotes(editor, 'Studio', [
      { text: 'Too long', section: '', author: 'Jane', scenePos: kitchen.pos },
      { text: 'Too short', section: '', author: 'Ben', scenePos: kitchen.pos },
      { text: 'New title?', section: 'General', author: 'jane', scenePos: null },
    ]);
    useEditorStore.setState({ notes: [{
      id: 's1', content: 'Why cook?', anchorText: 'Anna cooks.', elementType: 'action', contextLabel: '', color: 'Yellow',
      createdAt: '2020-01-01', sceneId: null, author: 'Ben', round: 'Studio',
    }] });
    const { notes, generalNotes } = useEditorStore.getState();
    const groups = roundScenes(editor.state.doc, notes, generalNotes, 'Studio');
    expect(groups.map((g) => [g.scene?.heading ?? null, g.people.map((p) => [p.name, p.notes.map((n) => n.note.content)])])).toEqual([
      [null, [['jane', ['New title?']]]],
      ['INT. KITCHEN - DAY', [['Jane', ['Too long']], ['Ben', ['Too short', 'Why cook?']]]],
    ]);
    // Both notes link to one id, given to the heading once.
    expect(new Set(generalNotes.slice(0, 2).map((n) => n.sceneUid)).size).toBe(1);
    expect(roundScenes(editor.state.doc, notes, generalNotes, 'Other')).toEqual([]);
  });

  it('lists rounds with the newest first', () => {
    const at = (round: string | undefined, createdAt: string) => ({ round, createdAt });
    expect(roundNames([at('One', '2026-01-01'), at('Two', '2026-02-01'), at(undefined, '2026-03-01'), at('One', '2026-01-02')])).toEqual(['Two', 'One']);
  });

  it('writes the memo without replies, and leaves open notes out when asked', () => {
    const editor = fakeEditor();
    const note = (id: string, extra: Partial<GeneralNote>): GeneralNote => ({ id, title: '', content: id, color: 'Orange', createdAt: '', round: 'Studio', ...extra });
    const groups = roundScenes(editor.state.doc, [], [
      note('Slow', { author: 'Jane', ...setNoteOutcome('partly', 'Sam'), response: 'Cut a page.', replies: [{ id: 'r', author: 'Sam', content: 'Ugh, really?', createdAt: '' }] }),
      note('Dog', {}), note('Private', { round: undefined }),
    ], '');
    const options = { title: 'Film', writer: 'Sam', round: 'Studio', date: 'Today', includeOpen: true, plain: (text: string) => text };
    const memo = responseMemo(groups, options, LABELS);
    expect(memo.facts.at(-1)).toEqual({ label: 'Summary', value: 'Partly done: 1 · Open: 1' });
    expect(memo.lists).toEqual([{ heading: 'Whole script', list: [
      { name: 'Jane · Partly done', about: 'Slow\nWhat changed: Cut a page.' }, { name: 'No name · Open', about: 'Dog' },
    ] }]);
    expect(responseMemo(groups, { ...options, includeOpen: false }, LABELS).lists?.[0].list).toHaveLength(1);
  });
});

describe('how a note was answered', () => {
  it('follows resolving and reopening', () => {
    const declined = { ...setNoteOutcome('declined', 'Sam') };
    expect(declined).toMatchObject({ resolved: true, resolvedBy: 'Sam' });
    expect(noteOutcome(declined)).toBe('declined');
    const reopened = { ...declined, ...setNoteResolved(false, '') };
    expect(noteOutcome(reopened)).toBe('open');
    expect(noteOutcome({ ...reopened, ...setNoteResolved(true, 'Sam') })).toBe('done');
  });

  it('drops an answer it does not know, and one a new reply reopened', () => {
    expect(normalizeNoteThread({ id: 'n', outcome: 'maybe', round: 3, response: 'ok' })).toEqual({ id: 'n', response: 'ok' });
    const reply = { id: 'r', author: 'Jane', content: 'Wait', createdAt: '2026-01-01' };
    const merged = mergeNote({ id: 'n', replies: [reply] }, { id: 'n', resolved: true, outcome: 'declined' }, { isDeleted: () => false });
    expect(merged).toEqual({ id: 'n', resolved: false, replies: [reply] });
  });
});
