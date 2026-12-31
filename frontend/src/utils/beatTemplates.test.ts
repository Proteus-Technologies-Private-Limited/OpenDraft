import { describe, expect, it } from 'vitest';
import story from '../locales/en/story.json';
import { STRUCTURE_TEMPLATES, addTemplate, type TemplateText } from './beatTemplates';
import type { BeatColumn, BeatInfo } from '../stores/editorStore';

const lookup = (key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], story);

const text: TemplateText = (key, options) => {
  const value = lookup(key);
  if (typeof value !== 'string') throw new Error(`missing ${key}`);
  return value.replace('{{n}}', String(options?.n ?? ''));
};

const column = (id: string, position: number): BeatColumn => ({ id, title: id, position, width: 0 });
const beat = (id: string, columnId: string, y: number): BeatInfo => ({
  id, title: id, description: '', columnId, position: 0, color: '', imageUrl: '',
  cardWidth: 0, cardHeight: 0, x: 40, y, imageHeight: 0,
});

describe('addTemplate', () => {
  it.each(STRUCTURE_TEMPLATES.map((t) => [t.id, t] as const))('%s has a name, hint and text for every card', (_, template) => {
    expect(text(`beatTemplates.template.${template.id}.name`)).toBeTruthy();
    expect(text(`beatTemplates.template.${template.id}.hint`)).toBeTruthy();
    const board = addTemplate(template, { beatColumns: [], beats: [] }, text);
    expect(board.beatColumns).toHaveLength(template.columns.length);
    expect(board.beats).toHaveLength(template.columns.reduce((n, c) => n + c.beats.length, 0));
    for (const b of board.beats) expect(b.title && b.description).toBeTruthy();
  });

  it('numbers the eight sequences', () => {
    const sequences = STRUCTURE_TEMPLATES.find((t) => t.id === 'sequences')!;
    const { beats } = addTemplate(sequences, { beatColumns: [], beats: [] }, text);
    expect(beats.map((b) => b.title)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Sequence ${n}`));
  });

  it('splits the second act in two for Acts & Sequences', () => {
    const fourActs = STRUCTURE_TEMPLATES.find((t) => t.id === 'fourActs')!;
    const board = addTemplate(fourActs, { beatColumns: [], beats: [] }, text);
    expect(board.beatColumns.map((c) => c.title)).toEqual(['Act One', 'Act Two (A)', 'Act Two (B)', 'Act Three']);
    expect(board.beats.map((b) => b.title)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Sequence ${n}`));
  });

  it('heads each act of the Inner and Outer Journey with its inner stage, in a colour of its own', () => {
    const journey = STRUCTURE_TEMPLATES.find((t) => t.id === 'innerOuter')!;
    const board = addTemplate(journey, { beatColumns: [], beats: [] }, text);
    expect(board.beatColumns.map((c) => c.title)).toEqual(['Act One', 'Act Two (A)', 'Act Two (B)', 'Act Three', 'Characters']);
    const cards = board.beatColumns.map((c) => board.beats.filter((b) => b.columnId === c.id));
    expect(cards.map((column) => column.map((b) => b.title))).toEqual([
      ['Inside: Divided', 'Sequence 1', 'The Hook', 'Sequence 2', 'The Lock'],
      ['Inside: Coming Apart', 'Sequence 3', 'Sequence 4'],
      ['Inside: Coming Together', 'Sequence 5', 'Sequence 6'],
      ['Inside: Whole', 'Sequence 7', 'Sequence 8'],
      ['Main Character', 'Opponent', 'Closest Bond', 'Guide', 'Wild Card'],
    ]);
    expect(board.beats.filter((b) => b.color).map((b) => b.title)).toEqual(
      cards.slice(0, 4).map((column) => column[0].title),
    );
  });

  it('starts Idea to Draft with the story questions, then one card per act', () => {
    const idea = STRUCTURE_TEMPLATES.find((t) => t.id === 'ideaToDraft')!;
    const board = addTemplate(idea, { beatColumns: [], beats: [] }, text);
    expect(board.beatColumns.map((c) => c.title)).toEqual(['The Idea', 'Act One', 'Act Two', 'Act Three']);
    expect(board.beats.filter((b) => b.columnId === board.beatColumns[0].id)).toHaveLength(5);
  });

  it('lays out the ten Snowflake steps in order, column by column', () => {
    const snowflake = STRUCTURE_TEMPLATES.find((t) => t.id === 'snowflake')!;
    const board = addTemplate(snowflake, { beatColumns: [], beats: [] }, text);
    expect(board.beatColumns.map((c) => c.title)).toEqual(['Sum It Up', 'Expand It', 'Scenes']);
    expect(board.beats.map((b) => b.title)).toEqual([
      'One Sentence', 'One Paragraph', 'Character Summaries',
      'One Page', 'The Characters’ Stories', 'Full Synopsis', 'Character Details',
      'Scene List', 'Scene Notes', 'First Draft',
    ]);
  });

  it('keeps what is on the board and adds after it', () => {
    const existing = { beatColumns: [column('a', 0), column('b', 3)], beats: [beat('x', 'a', 400)] };
    const threeAct = STRUCTURE_TEMPLATES.find((t) => t.id === 'threeAct')!;
    const board = addTemplate(threeAct, existing, text);

    expect(board.beatColumns.slice(0, 2)).toEqual(existing.beatColumns);
    expect(board.beatColumns.slice(2).map((c) => [c.title, c.position])).toEqual([
      ['Act One', 4], ['Act Two', 5], ['Act Three', 6],
    ]);
    expect(board.beats[0]).toBe(existing.beats[0]);

    const added = board.beats.slice(1);
    const actOne = board.beatColumns[2].id;
    expect(added.filter((b) => b.columnId === actOne).map((b) => [b.title, b.position])).toEqual([
      ['Setup', 0], ['Inciting Incident', 1], ['First Plot Point', 2],
    ]);
    expect(Math.min(...added.map((b) => b.y))).toBeGreaterThan(400);
    expect(new Set(board.beats.map((b) => b.id)).size).toBe(board.beats.length);
  });
});

describe('adding a template to a board with cards', () => {
  it('places the new cards below a tall card, not over it', () => {
    const tall = { ...beat('tall', 'c', 100), cardHeight: 400 };
    const board = addTemplate(STRUCTURE_TEMPLATES[0], { beatColumns: [column('c', 0)], beats: [tall] }, text);
    const added = board.beats.filter((b) => b.id !== 'tall');
    expect(Math.min(...added.map((b) => b.y))).toBeGreaterThanOrEqual(500);
  });

  it('is its own undo step, even straight after an undo', async () => {
    const { useEditorStore } = await import('../stores/editorStore');
    const store = useEditorStore.getState();
    store.setBeatBoard({ beatColumns: [], beats: [] });
    store.addBeatColumn('Mine');
    useEditorStore.getState().beatUndo();
    expect(useEditorStore.getState().beatColumns).toEqual([]);
    useEditorStore.getState().setBeatBoard(addTemplate(STRUCTURE_TEMPLATES[0], useEditorStore.getState(), text));
    expect(useEditorStore.getState().beatColumns).toHaveLength(3);
    useEditorStore.getState().beatUndo();
    expect(useEditorStore.getState().beatColumns).toEqual([]);
  });
});
