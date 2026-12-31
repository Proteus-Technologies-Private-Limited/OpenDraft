import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import {
  chooseWord, newLineNote, normalizeLineNotes, notesByActor, placeNotes, renameInLineNotes, spokenLines,
  type LineNote, type LineNoteKind, type WordRange,
} from './lineNotes';
import { describeNote, lineNotesParts, lineNotesReport, lineNotesTable, lineNotesText } from './lineNotesReport';
import { exportedContent } from './exportPrivacy';
import { newContact } from './productionContacts';
import type { ReportInput } from './scriptReports';

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const speech = (who: string, ...said: string[]) => [block('character', who), ...said.map((s) => block('dialogue', s))];
const play = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

const doc = play(
  block('newAct', 'ACT ONE'),
  block('sceneHeading', 'SCENE 1'),
  ...speech('FREDDY', 'I tried all the way to Charing Cross.'),
  ...speech('ELIZA', 'Yes.'),
  ...speech('FREDDY (CONT\'D)', 'Did you?'),
  ...speech('ELIZA', 'Yes.'),
  block('sceneHeading', 'SCENE 2', { sceneNumber: '7' }),
  { type: 'dualDialogue', content: [{ type: 'dualDialogueColumn', content: speech('CABBIE', 'Where to?') }, { type: 'dualDialogueColumn', content: speech('ELIZA', 'Home.') }] },
);
const lines = spokenLines(doc);
const note = (line: number, kind: LineNoteKind, date = '2026-12-10', words?: WordRange, extra: Partial<LineNote> = {}) => ({ ...newLineNote(lines[line], kind, date, words), ...extra });
const cast = (role: string, name: string) => ({ ...newContact('cast', role), name });

describe('spokenLines', () => {
  it('reads who speaks, where, and side by side speeches', () => {
    expect(lines.map((l) => [l.character, l.text, l.scene, l.nth])).toEqual([
      ['FREDDY', 'I tried all the way to Charing Cross.', 'ACT ONE · SCENE 1', 0],
      ['ELIZA', 'Yes.', 'ACT ONE · SCENE 1', 0],
      ['FREDDY', 'Did you?', 'ACT ONE · SCENE 1', 0],
      ['ELIZA', 'Yes.', 'ACT ONE · SCENE 1', 1],
      ['CABBIE', 'Where to?', 'ACT ONE · 7 SCENE 2', 0],
      ['ELIZA', 'Home.', 'ACT ONE · 7 SCENE 2', 0],
    ]);
  });

  it('keeps a speech with its character past a stage direction, and takes pages by node', () => {
    const split = spokenLines(play(...speech('ANN', 'Wait.'), block('action', 'She sits.'), block('dialogue', 'Go on.')), ['4', '4', '4', '5']);
    expect(split.map((l) => [l.character, l.page])).toEqual([['ANN', '4'], ['ANN', '5']]);
  });
});

describe('placeNotes', () => {
  it('tells two of the same line apart, also after lines are added above', () => {
    const second = note(3, 'called');
    expect(placeNotes([second], lines).get(second)).toBe(lines[3]);
    const revised = spokenLines(play(...speech('ELIZA', 'Yes.'), ...(doc.content ?? [])));
    expect(placeNotes([second], revised).get(second)).toBe(revised[4]);
  });

  it('does not place a note on a line rewritten since', () => {
    const old = { ...note(0, 'called'), text: 'I walked all the way.' };
    expect(placeNotes([old], lines).has(old)).toBe(false);
  });
});

describe('chooseWord', () => {
  it('grows, starts again from inside, and clears', () => {
    expect(chooseWord(null, 3)).toEqual({ from: 3, to: 3 });
    expect(chooseWord({ from: 3, to: 3 }, 5)).toEqual({ from: 3, to: 5 });
    expect(chooseWord({ from: 3, to: 5 }, 1)).toEqual({ from: 1, to: 5 });
    expect(chooseWord({ from: 1, to: 5 }, 2)).toEqual({ from: 2, to: 2 });
    expect(chooseWord({ from: 2, to: 2 }, 2)).toBeNull();
  });
});

describe('saving', () => {
  it('comes back as it was kept, without what is not a note', () => {
    const kept = { notes: [note(0, 'swapped', '2026-12-10', { from: 6, to: 7 }, { said: 'Victoria', comment: 'Twice' })], includeInExports: true };
    expect(normalizeLineNotes(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    expect(normalizeLineNotes({ notes: [{ kind: 'called' }, null, { ...note(0, 'called'), date: 'x' }] })).toBeNull();
    expect(normalizeLineNotes({ notes: [note(1, 'dropped', '2026-12-10', { from: 0, to: 9 })] })!.notes[0].words).toBeUndefined();
    for (const raw of [undefined, null, 'x', {}, []]) expect(normalizeLineNotes(raw)).toBeNull();
  });

  it('stays out of exported files unless asked', () => {
    const saved = { type: 'doc', _lineNotes: { notes: [note(0, 'called')], includeInExports: false } };
    expect(exportedContent(saved)).toEqual({ type: 'doc' });
    const included = { ...saved, _lineNotes: { ...saved._lineNotes, includeInExports: true } };
    expect(exportedContent(included)).toBe(included);
  });

  it('follows a renamed character', () => {
    const saved = { notes: [note(0, 'called'), note(1, 'called')], includeInExports: false };
    expect(renameInLineNotes(saved, 'Freddy', 'Alfred')!.notes.map((n) => n.character)).toEqual(['ALFRED', 'ELIZA']);
    expect(renameInLineNotes(saved, 'Nobody', 'Alfred')).toBe(saved);
  });
});

describe('giving notes', () => {
  const notes = [
    note(4, 'called'),
    note(0, 'dropped', '2026-12-12', { from: 6, to: 7 }),
    note(0, 'called', '2026-12-10'),
    note(3, 'swapped', '2026-12-12', undefined, { said: 'Yeah.' }),
    note(1, 'dropped', '2026-12-10'),
  ];

  it('gives an actor every part they play, and nobody else\'s notes', () => {
    const actors = notesByActor(notes, [cast('Freddy', 'Sam Lee'), cast('CABBIE', 'Sam Lee'), cast('ELIZA', '')]);
    expect(actors.map((a) => [a.name, a.characters, a.notes.length])).toEqual([['', ['ELIZA'], 2], ['Sam Lee', ['CABBIE', 'FREDDY'], 3]]);
  });

  it('says what happened in words', () => {
    const at = { from: 6, to: 7 };
    expect(describeNote(note(0, 'called'))).toBe('Called for the line');
    expect(describeNote(note(0, 'dropped', undefined, at))).toBe('Dropped: “Charing Cross”');
    expect(describeNote(note(0, 'added', undefined, { from: 1, to: 1 }, { said: 'walking' }))).toBe('Added “walking” after “tried”');
    expect(describeNote(note(0, 'swapped', undefined, at, { said: 'Victoria' }))).toBe('Said “Victoria” for “Charing Cross”');
    expect(describeNote(note(0, 'swapped'))).toBe('Said something else');
  });

  it('goes by rehearsal and down the script, and names earlier rehearsals of the same line only', () => {
    const table = lineNotesTable(null, notes, notes, lines);
    expect(table.rows.map((r) => [r[3], r[5]])).toEqual([
      ['FREDDY', 'Called for the line.'],
      ['ELIZA', 'Dropped.'],
      ['CABBIE', 'Called for the line.'],
      ['FREDDY', 'Dropped: “Charing Cross”. Also noted: Dec 10, 2026.'],
      ['ELIZA', 'Said “Yeah.”'],
    ]);
  });

  it('keeps a note whose line has changed, and says so', () => {
    const old = { ...note(0, 'called'), text: 'I walked all the way.', page: '12' };
    expect(lineNotesTable(null, [old], [old], lines).rows[0].slice(1)).toEqual(
      ['12', 'ACT ONE · SCENE 1', 'FREDDY', 'I walked all the way.', 'Called for the line. This line has changed in the script since.']);
  });

  it('writes one actor\'s notes as text', () => {
    const [eliza] = notesByActor(notes, []).filter((a) => a.characters[0] === 'ELIZA');
    const text = lineNotesText(eliza, eliza.notes, notes, lines);
    expect(text).toContain('ELIZA: Yes.\n- Dropped.');
    expect(text).not.toContain('FREDDY');
  });

  it('reports one actor or everyone', () => {
    const input = { doc, lineNotes: { notes, includeInExports: false }, productionContacts: [cast('FREDDY', 'Sam Lee')], characterProfiles: [], tags: [], tagCategories: [], timing: {} } as unknown as ReportInput;
    expect(lineNotesParts(input).map((p) => p.label)).toEqual(['CABBIE', 'ELIZA', 'Sam Lee (FREDDY)']);
    expect(lineNotesReport(input).rows).toHaveLength(5);
    expect(new Set(lineNotesReport({ ...input, part: 'actor:sam lee' }).rows.map((r) => r[3]))).toEqual(new Set(['FREDDY']));
    expect(lineNotesReport({ ...input, lineNotes: null }).rows).toEqual([]);
  });
});
