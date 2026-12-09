import { describe, it, expect } from 'vitest';
import { EditorState } from '@tiptap/pm/state';
import { buildTemplateHints, charsPerLine } from '../editor/pagination';
import { DEFAULT_PAGE_LAYOUT, type NoteInfo } from '../stores/editorStore';
import { BR, block, doc, marked, pmDoc } from '../test/screenplaySchema';
import { buildFootnotePlan } from './footnotes';
import { getTextLines } from './wrapText';
import { closeUpSpaces, closeUpSpacesIn, findShortenings } from './shortenScript';

const hints = buildTemplateHints(null);
const find = (json: ReturnType<typeof doc>, maxChars?: number) =>
  findShortenings(pmDoc(json), DEFAULT_PAGE_LAYOUT, hints, { maxChars });

const ACTION = charsPerLine('action', 1);
const DIALOGUE = charsPerLine('dialogue', 1);
// One character too long for a line, until the extra space comes out.
const twoLinesWithDoubleSpace = `${'a'.repeat(ACTION - 31)}  ${'b'.repeat(30)}`;
// A full first line, then "end." on its own.
const shortLast = `${'a'.repeat(ACTION - 8)} bbbb end.`;

describe('findShortenings', () => {
  it('offers to close up extra spaces where that saves a line', () => {
    expect(getTextLines(twoLinesWithDoubleSpace, ACTION)).toBe(2);
    expect(getTextLines(closeUpSpaces(twoLinesWithDoubleSpace), ACTION)).toBe(1);
    const { findings } = find(doc(block('sceneHeading', 'INT. HALL - DAY'), block('action', twoLinesWithDoubleSpace)));
    expect(findings).toEqual([expect.objectContaining({ kind: 'spaces', index: 1, spaces: 1, scene: 'INT. HALL - DAY' })]);
  });

  it('leaves extra spaces alone where closing them up saves nothing', () => {
    expect(find(doc(block('action', 'Two  spaces here.'))).findings).toEqual([]);
  });

  it('keeps a leading indent', () => {
    expect(closeUpSpaces('   Indented  text.  ')).toBe('   Indented text.  ');
    expect(closeUpSpaces('I  am   here.')).toBe('I am   here.');
  });

  it('leaves a run of three or more spaces, lyrics and transitions alone', () => {
    const threeSpaces = `${'a'.repeat(ACTION - 32)}   ${'b'.repeat(30)}`;
    expect(find(doc(
      block('action', threeSpaces),
      block('lyrics', twoLinesWithDoubleSpace),
      block('transition', twoLinesWithDoubleSpace),
    )).findings.filter((f) => f.kind === 'spaces')).toEqual([]);
  });

  it('reads the last line back past a footnote marker on it', () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, footnotes: { ...DEFAULT_PAGE_LAYOUT.footnotes!, enabled: true, markerStyle: 'bracketed' as const } };
    const note: NoteInfo = {
      id: 'n1', content: 'Source.', anchorText: '', elementType: 'action', contextLabel: '',
      color: 'Yellow', createdAt: '2026-01-01T00:00:00.000Z', sceneId: null, printInScript: true,
    };
    const json = doc(marked('action', shortLast, { type: 'scriptNote', attrs: { noteId: 'n1', color: '#f4d35e' } }));
    const plan = buildFootnotePlan(json, layout, [note], { assets: [], assetUrl: () => null });
    expect(findShortenings(pmDoc(json), layout, hints, { plan }).findings)
      .toEqual([expect.objectContaining({ kind: 'shortLine', lastLine: 'end.', chars: 4 })]);
  });

  it('counts characters, not columns, on a wide-script last line', () => {
    const speech = `${'a'.repeat(ACTION - 3)} 他他`;
    expect(find(doc(block('action', speech))).findings)
      .toEqual([expect.objectContaining({ kind: 'shortLine', lastLine: '他他', chars: 2 })]);
  });

  it('names a paragraph whose last line holds only a few characters', () => {
    expect(getTextLines(shortLast, ACTION)).toBe(2);
    const { findings } = find(doc(block('action', shortLast)));
    expect(findings).toEqual([expect.objectContaining({ kind: 'shortLine', index: 0, lastLine: 'end.', chars: 4 })]);
  });

  it('uses the longest last line the writer chose', () => {
    expect(find(doc(block('action', shortLast)), 3).findings).toEqual([]);
  });

  it('measures dialogue at its own width', () => {
    const speech = `${'a'.repeat(DIALOGUE - 7)} bbb yes.`;
    expect(getTextLines(speech, DIALOGUE)).toBe(2);
    const { findings } = find(doc(block('character', 'ANA'), block('dialogue', speech)));
    expect(findings).toEqual([expect.objectContaining({ kind: 'shortLine', typeName: 'dialogue', lastLine: 'yes.' })]);
  });

  it('ignores one-line paragraphs, cues, and a last line the writer broke onto', () => {
    expect(find(doc(
      block('action', 'Short.'),
      block('character', 'ANA'),
      block('action', 'First line.', BR, 'Hi.'),
    )).findings).toEqual([]);
  });

  it('measures a paragraph with the room its footnote marker takes', () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, footnotes: { ...DEFAULT_PAGE_LAYOUT.footnotes!, enabled: true, markerStyle: 'bracketed' as const } };
    const note: NoteInfo = {
      id: 'n1', content: 'Source.', anchorText: '', elementType: 'action', contextLabel: '',
      color: 'Yellow', createdAt: '2026-01-01T00:00:00.000Z', sceneId: null, printInScript: true,
    };
    const json = doc(marked('action', twoLinesWithDoubleSpace, { type: 'scriptNote', attrs: { noteId: 'n1', color: '#f4d35e' } }));
    const plan = buildFootnotePlan(json, layout, [note], { assets: [], assetUrl: () => null });
    expect(plan).not.toBeNull();
    // Closed up, the text fills the line exactly, so the marker still wraps onto a second one.
    expect(findShortenings(pmDoc(json), layout, hints, { plan }).findings).toEqual([]);
    expect(findShortenings(pmDoc(json), layout, hints).findings).toHaveLength(1);
  });

  it('counts the pages with every line saved, using the same pagination', () => {
    const paragraphs = Array.from({ length: 20 }, () => block('action', shortLast));
    const result = find(doc(...paragraphs));
    expect(result.findings).toHaveLength(20);
    expect(result.pagesNow).toBe(2);
    expect(result.pagesWithoutSpaces).toBe(2);
    expect(result.pagesWithAll).toBe(1);
  });
});

describe('closeUpSpacesIn', () => {
  it('removes extra spaces across a change of style, keeping the style', () => {
    const json = doc(block('action', { type: 'text', text: 'Bold ', marks: [{ type: 'bold' }] }, ' then  plain.'));
    const state = EditorState.create({ doc: pmDoc(json) });
    const tr = state.tr;
    const removed = closeUpSpacesIn(state.doc, [0], (from, to) => tr.delete(from, to));
    expect(removed).toBe(2);
    const para = tr.doc.child(0);
    expect(para.textContent).toBe('Bold then plain.');
    expect(para.child(0).marks.map((m) => m.type.name)).toEqual(['bold']);
  });

  it('touches only the paragraphs asked for', () => {
    const state = EditorState.create({ doc: pmDoc(doc(block('action', 'a  b'), block('action', 'c  d'))) });
    const tr = state.tr;
    closeUpSpacesIn(state.doc, [1], (from, to) => tr.delete(from, to));
    expect([tr.doc.child(0).textContent, tr.doc.child(1).textContent]).toEqual(['a  b', 'c d']);
  });
});
