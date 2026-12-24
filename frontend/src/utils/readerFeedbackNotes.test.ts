import { afterEach, describe, expect, it } from 'vitest';
import { getSchema, type Editor, type JSONContent } from '@tiptap/core';
import { EditorState, type Transaction } from '@tiptap/pm/state';
import { testExtensions, block, doc as jsonDoc } from '../test/screenplaySchema';
import type { ReaderFeedback } from '../services/readerCopies';
import { useEditorStore } from '../stores/editorStore';
import { knownPeople, noteIsForPerson } from './noteThreads';
import { addFeedbackNotes, addedFeedbackIds } from './readerFeedbackNotes';

const schema = getSchema(testExtensions);
const SCRIPT: JSONContent[] = [
  block('sceneHeading', 'INT. KITCHEN - NIGHT'),
  block('action', 'Rain hammers the window. MAYA stirs a pot.'),
  block('character', 'MAYA'),
  block('dialogue', "We can't stay here. Not here."),
  { type: 'action' },
  block('character', 'MAYA'),
  block('dialogue', 'Now.'),
];
const labels = { anonymous: 'Anonymous', title: 'Reader feedback', about: (quote: string, text: string) => `[${quote}] ${text}` };

function editorOn(...blocks: JSONContent[]) {
  let state = EditorState.create({ schema, doc: schema.nodeFromJSON(jsonDoc(...blocks)) });
  return {
    get state() { return state; },
    view: { dispatch: (tr: Transaction) => { state = state.apply(tr); } },
    emit: () => {},
  } as unknown as Editor;
}

let nextId = 0;
const said = (paragraph: number | null, paragraph_text: string | null, text: string, more: Partial<ReaderFeedback> = {}): ReaderFeedback => ({
  id: `f${nextId++}`, paragraph, paragraph_text, paragraph_type: null, text, name: 'Ana', created_at: '2026-12-01T10:00:00.000Z', ...more,
});

/** The text each note marks, with how far into the document it starts. */
function marked(editor: Editor, noteId: string) {
  let text = '';
  let from = -1;
  editor.state.doc.descendants((node, pos) => {
    if (!node.marks.some((m) => m.type.name === 'scriptNote' && m.attrs.noteId === noteId)) return;
    if (from < 0) from = pos;
    text += node.text;
  });
  return { text, from };
}
const notes = () => useEditorStore.getState().notes;
const generalNotes = () => useEditorStore.getState().generalNotes;

afterEach(() => useEditorStore.setState({ notes: [], generalNotes: [] }));

describe('addFeedbackNotes', () => {
  it("puts a note on its paragraph, with the reader's name and date", () => {
    const editor = editorOn(...SCRIPT);
    const item = said(1, 'Rain hammers the window. MAYA stirs a pot.', 'Lovely.');
    expect(addFeedbackNotes(editor, [item], 6, labels)).toEqual({ anchored: 1, general: 0 });
    expect(notes()[0]).toMatchObject({ content: 'Lovely.', author: 'Ana', createdAt: item.created_at, elementType: 'action', readerFeedbackIds: [item.id] });
    expect(marked(editor, notes()[0].id).text).toBe('Rain hammers the window. MAYA stirs a pot.');
  });

  it('marks only the words the reader selected, and the right ones when they are repeated', () => {
    const editor = editorOn(...SCRIPT);
    const text = "We can't stay here. Not here.";
    addFeedbackNotes(editor, [said(3, text, 'Cut?', { quote: 'here', quote_start: 24 })], 6, labels);
    const { text: words, from } = marked(editor, notes()[0].id);
    expect(words).toBe('here');
    expect(editor.state.doc.textBetween(from - 4, from + 5)).toBe('Not here.');
  });

  it('counts paragraphs as the reader saw them, without blank ones, to tell repeated ones apart', () => {
    const editor = editorOn(...SCRIPT);
    addFeedbackNotes(editor, [said(4, 'MAYA', 'Which Maya?')], 6, labels);
    let second = 0;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'character') second = pos + 1; });
    expect(marked(editor, notes()[0].id)).toEqual({ text: 'MAYA', from: second });
  });

  it('finds words after a line break where they are', () => {
    const editor = editorOn({ type: 'action', content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'text', text: 'two three' }] });
    addFeedbackNotes(editor, [said(0, 'One\ntwo three', 'Hm', { quote: 'two', quote_start: 4 })], 1, labels);
    expect(marked(editor, notes()[0].id).text).toBe('two');
  });

  it('follows a paragraph that moved, or was partly rewritten', () => {
    const editor = editorOn(SCRIPT[3], block('action', 'Rain hammers the window. SAM waits.'));
    addFeedbackNotes(editor, [
      said(3, "We can't stay here. Not here.", 'Moved'),
      said(1, 'Rain hammers the window. MAYA stirs a pot.', 'Rewritten', { quote: 'Rain hammers the window', quote_start: 0 }),
    ], 6, labels);
    expect(notes().map((n) => marked(editor, n.id).text)).toEqual(["We can't stay here. Not here.", 'Rain hammers the window']);
  });

  it('keeps feedback on the whole script, or on words that are gone, as general notes', () => {
    const editor = editorOn(...SCRIPT);
    const result = addFeedbackNotes(editor, [
      said(null, null, 'Great read.', { name: '' }), said(2, 'SAM', 'Who?'), said(5, 'Later that night, he left.', 'Why?'),
    ], 6, labels);
    expect(result).toEqual({ anchored: 0, general: 3 });
    expect(generalNotes().map((n) => [n.title, n.author, n.content])).toEqual([
      ['Reader feedback', 'Anonymous', 'Great read.'],
      ['Reader feedback', 'Ana', '[SAM] Who?'],
      ['Reader feedback', 'Ana', '[Later that night, he left.] Why?'],
    ]);
  });

  it('says which words a note was on when only their paragraph is found', () => {
    const start = 'word '.repeat(110);
    const editor = editorOn(block('action', `${start}and the end has changed.`));
    const kept = `${start.slice(0, 500)}…`;
    addFeedbackNotes(editor, [said(0, kept, 'Cut?', { quote: 'the old ending', quote_start: 560 })], 1, labels);
    expect(notes()[0].content).toBe('[the old ending] Cut?');
    expect(marked(editor, notes()[0].id).from).toBe(1);
  });

  it("does not take a reader's name for a collaborator's", () => {
    const editor = editorOn(...SCRIPT);
    addFeedbackNotes(editor, [
      said(6, 'Now.', '@Jane_Doe look', { name: 'Jane Doe' }), said(6, 'Now.', '@Jane_Doe', { name: 'Sam' }), said(null, null, 'Good', { name: 'Kim' }),
    ], 6, labels);
    expect(knownPeople([...notes(), ...generalNotes()], ['Writer'])).toEqual(['Writer']);
    expect(noteIsForPerson(notes()[0], 'Jane Doe')).toBe(false);
    expect(noteIsForPerson({ ...notes()[0], assignee: 'Jane Doe' }, 'Jane Doe')).toBe(true);
  });

  it("puts a second reader's note on the same words under the first, and adds nothing twice", () => {
    const editor = editorOn(...SCRIPT);
    const items = [said(6, 'Now.', 'Strong'), said(6, 'Now.', 'Too short', { name: 'Ben' })];
    addFeedbackNotes(editor, items.slice(0, 1), 6, labels);
    expect(addFeedbackNotes(editor, items, 6, labels)).toEqual({ anchored: 1, general: 0 });
    expect(addFeedbackNotes(editor, items, 6, labels)).toEqual({ anchored: 0, general: 0 });
    expect(notes()).toHaveLength(1);
    expect(notes()[0].replies).toMatchObject([{ author: 'Ben', content: 'Too short', createdAt: items[1].created_at, readerFeedbackId: items[1].id }]);
    expect(addedFeedbackIds(notes())).toEqual(new Set(items.map((i) => i.id)));
  });

  it("leaves the writer's own note on the words alone", () => {
    const editor = editorOn(block('dialogue', 'Now.'));
    const id = useEditorStore.getState().addNote({ content: 'mine', anchorText: 'Now.', elementType: 'dialogue', contextLabel: '', color: 'Yellow', sceneId: null });
    editor.view.dispatch(editor.state.tr.addMark(1, 5, schema.marks.scriptNote.create({ noteId: id, color: '#f4d35e' })));
    expect(addFeedbackNotes(editor, [said(0, 'Now.', 'Strong')], 1, labels)).toEqual({ anchored: 0, general: 1 });
    expect(notes()[0].replies).toBeUndefined();
  });
});
