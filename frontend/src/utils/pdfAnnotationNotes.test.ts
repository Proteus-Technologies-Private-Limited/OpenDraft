/**
 * Import notes from a marked-up PDF: reading annotations from a PDF, FDF and
 * XFDF, finding the words they mark, and matching those to the script.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/core';
import { DOMParser as XmlDOMParser } from '@xmldom/xmldom';
import { testExtensions, block, doc as jsonDoc } from '../test/screenplaySchema';
import { useEditorStore } from '../stores/editorStore';
import {
  addMarkupNotes, buildMarkup, indexScript, locateText, matchMarkup, parseFdf, parsePdfDate,
  parseXfdf, readPdfMarkup, textUnderBoxes, type PdfMarkup, type RawAnnotation, type TextRun,
} from './pdfAnnotationNotes';

const schema = getSchema(testExtensions);

function script() {
  return schema.nodeFromJSON(jsonDoc(
    block('sceneHeading', 'INT. KITCHEN - NIGHT'),
    block('action', 'Rain hammers the window. MAYA stirs a pot.'),
    block('character', 'MAYA'),
    block('dialogue', "We can't stay here. Not tonight."),
    block('sceneHeading', 'EXT. ROAD - NIGHT'),
    block('action', 'The car stalls. Rain hammers the window.'),
  ));
}

/** A one-page PDF with the given text lines (Courier 12) and annotation dictionaries. */
function makePdf(lines: Array<{ x: number; y: number; text: string }>, annots: string[]): ArrayBuffer {
  const stream = lines.map((l) => `BT /F1 12 Tf ${l.x} ${l.y} Td (${l.text.replace(/([()\\])/g, '\\$1')}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [${annots.map((_, i) => `${6 + i} 0 R`).join(' ')}] >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    ...annots,
  ];
  let out = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer as ArrayBuffer;
}

afterEach(() => {
  vi.unstubAllGlobals();
  useEditorStore.setState({ notes: [], generalNotes: [] });
});

describe('parsePdfDate', () => {
  it('reads PDF dates with and without a zone, and ISO dates', () => {
    expect(parsePdfDate("D:20241201153000+05'30'")).toBe('2024-12-01T10:00:00.000Z');
    expect(parsePdfDate("D:20241201153000-05'00'")).toBe('2024-12-01T20:30:00.000Z');
    expect(parsePdfDate('D:20241201')).toBe('2024-12-01T00:00:00.000Z');
    expect(parsePdfDate('2024-12-01T08:00:00Z')).toBe('2024-12-01T08:00:00.000Z');
    expect(parsePdfDate('soon')).toBeUndefined();
    expect(parsePdfDate(null)).toBeUndefined();
  });
});

describe('textUnderBoxes', () => {
  const runs: TextRun[] = [
    { str: 'Rain hammers the window.', x: 100, y: 700, width: 24 * 7.2, height: 12 },
    { str: 'MAYA stirs a pot.', x: 100, y: 686, width: 17 * 7.2, height: 12 },
  ];
  it('takes only the characters inside the box', () => {
    // "hammers" is characters 5..12.
    expect(textUnderBoxes(runs, [[100 + 5 * 7.2, 697, 100 + 12 * 7.2, 712]])).toBe('hammers');
  });
  it('joins boxes on consecutive lines', () => {
    expect(textUnderBoxes(runs, [[100 + 17 * 7.2, 697, 300, 712], [100, 683, 100 + 4 * 7.2, 698]])).toBe('window. MAYA');
  });
});

describe('buildMarkup', () => {
  it('gathers replies, oldest first, under the note they answer, including replies to replies', () => {
    const base = { page: 0, boxes: [], kind: 'note' as const };
    const raw: RawAnnotation[] = [
      { ...base, id: 'a', author: 'Producer', comment: 'Cut this?', markedText: 'MAYA stirs a pot.', date: '2024-01-01T00:00:00.000Z' },
      { ...base, id: 'c', author: 'Producer', comment: 'Fine.', inReplyTo: 'b', date: '2024-01-03T00:00:00.000Z' },
      { ...base, id: 'b', author: 'Writer', comment: 'Keep it.', inReplyTo: 'a', date: '2024-01-02T00:00:00.000Z' },
      { ...base, id: 'empty', author: '', comment: '' },
    ];
    const [m, ...rest] = buildMarkup(raw, null);
    expect(rest).toEqual([]);
    expect(m.replies.map((r) => `${r.author}: ${r.comment}`)).toEqual(['Writer: Keep it.', 'Producer: Fine.']);
  });
});

describe('matching to the script', () => {
  const markup = (markedText: string, page = 0): PdfMarkup =>
    ({ id: markedText, page, kind: 'highlight', author: '', comment: '', markedText, replies: [] });

  it('finds text across curly quotes, case and spacing', () => {
    const doc = script();
    const [m] = matchMarkup(doc, [markup('WE CAN’T   STAY here.')], 1);
    expect(m.scriptText).toBe("We can't stay here.");
  });

  it('ignores page furniture a highlight swept up', () => {
    const doc = script();
    const [m] = matchMarkup(doc, [markup("12 We can't stay here. (MORE)")], 1);
    expect(m.scriptText).toBe("We can't stay here.");
  });

  it('spans elements', () => {
    const doc = script();
    const [m] = matchMarkup(doc, [markup('a pot. MAYA')], 1);
    expect(m.scriptText).toBe('a pot. MAYA');
  });

  it('picks the occurrence nearest the page the mark was on', () => {
    const doc = script();
    const [early, late] = matchMarkup(doc, [markup('Rain hammers the window.', 0), markup('Rain hammers the window.', 9)], 10);
    expect(early.range!.from).toBeLessThan(late.range!.from);
    expect(doc.resolve(late.range!.from).parent.textContent).toMatch(/^The car stalls/);
  });

  it('matches whole words only', () => {
    const doc = schema.nodeFromJSON(jsonDoc(block('action', 'They planned it. Ann waits.')));
    const [m] = matchMarkup(doc, [markup('Ann')], 1);
    expect(m.scriptText).toBe('Ann');
    expect(m.range!.from).toBeGreaterThan(doc.textContent.indexOf('planned') + 2);
  });

  it('keeps positions right after characters that fold to two units', () => {
    const doc = schema.nodeFromJSON(jsonDoc(block('action', 'İSTANBUL 🌧 rain falls. Ann waits.')));
    const index = indexScript(doc);
    expect(index.pos).toHaveLength(index.text.length);
    const [m] = matchMarkup(doc, [markup('Ann waits.')], 1);
    expect(m.scriptText).toBe('Ann waits.');
  });

  it('falls back to a shorter prefix when the end of the line was rewritten', () => {
    const index = indexScript(script());
    expect(locateText(index, 'The car stalls. Snow covers the road.', 0)).not.toBeNull();
    expect(locateText(index, 'Nothing like this exists', 0)).toBeNull();
  });
});

describe('reading a PDF', () => {
  it('reads a highlight, its words, its author and date, and a reply', async () => {
    const pdf = makePdf(
      [{ x: 100, y: 700, text: "We can't stay here. Not tonight." }],
      [
        // "stay here." is characters 9..19 of Courier 12 (7.2pt each).
        `<< /Type /Annot /Subtype /Highlight /Rect [160 695 245 712] /QuadPoints [164.8 710 244 710 164.8 697 244 697] /Contents (Too on the nose) /T (Dana) /M (D:20241201120000Z) /NM (h1) >>`,
        `<< /Type /Annot /Subtype /Text /Rect [300 700 320 720] /Contents (Agreed) /T (Sam) /IRT 6 0 R >>`,
        `<< /Type /Annot /Subtype /Link /Rect [0 0 10 10] >>`,
      ],
    );
    const { annotations, pages } = await readPdfMarkup(pdf);
    const [m, ...rest] = buildMarkup(annotations, pages);
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ kind: 'highlight', author: 'Dana', comment: 'Too on the nose', markedText: 'stay here.', date: '2024-12-01T12:00:00.000Z' });
    expect(m.replies).toEqual([{ author: 'Sam', comment: 'Agreed', date: undefined }]);
  });
});

describe('reading FDF and XFDF', () => {
  it('reads an FDF file, with escaped and UTF-16 strings', () => {
    const fdf = [
      '%FDF-1.2',
      '1 0 obj << /FDF << /Annots [2 0 R 3 0 R] >> >> endobj',
      '2 0 obj << /Type /Annot /Subtype /StrikeOut /Page 3 /Rect [1 2 3 4] /QuadPoints [1 4 3 4 1 2 3 2] /Contents (Cut \\(all\\) of it) /T <FEFF004A006F00E9> /M (D:20240102030405Z) >> endobj',
      '3 0 obj << /Type /Annot /Subtype /Popup /Parent 2 0 R >> endobj',
      'trailer << /Root 1 0 R >>',
      '%%EOF',
    ].join('\n');
    const [a, ...rest] = parseFdf(new TextEncoder().encode(fdf).buffer as ArrayBuffer);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ kind: 'strikeout', page: 3, comment: 'Cut (all) of it', author: 'Joé', date: '2024-01-02T03:04:05.000Z', boxes: [[1, 2, 3, 4]] });
    expect(() => parseFdf(new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer)).toThrow('not-fdf');
  });

  it('reads a very long FDF comment', () => {
    const long = 'x'.repeat(300000);
    const fdf = `%FDF-1.2\n1 0 obj << /FDF << /Annots [2 0 R] >> >> endobj\n2 0 obj << /Type /Annot /Subtype /Text /Page 0 /Rect [1 2 3 4] /Contents (${long}) >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF`;
    const [a] = parseFdf(new TextEncoder().encode(fdf).buffer as ArrayBuffer);
    expect(a.comment).toHaveLength(long.length);
  });

  it('reads an XFDF file', () => {
    vi.stubGlobal('DOMParser', XmlDOMParser);
    const xfdf = `<?xml version="1.0" encoding="UTF-8"?>
<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve"><annots>
  <highlight page="1" title="Dana" date="D:20241201120000Z" name="h1" coords="10,20,30,20,10,5,30,5" rect="10,5,30,20"><contents>Tighten</contents></highlight>
  <text page="1" title="Sam" name="r1" inreplyto="h1" rect="0,0,1,1"><contents>Done</contents></text>
</annots></xfdf>`;
    const raw = parseXfdf(xfdf);
    expect(raw).toHaveLength(2);
    expect(raw[0]).toMatchObject({ kind: 'highlight', page: 1, author: 'Dana', comment: 'Tighten', boxes: [[10, 5, 30, 20]] });
    const [m] = buildMarkup(raw, null);
    expect(m.markedText).toBe('');
    expect(m.replies).toEqual([{ author: 'Sam', comment: 'Done', date: undefined }]);
    expect(() => parseXfdf('<html/>')).toThrow('not-xfdf');
  });

  it('gives annotations that share a name their own ids', () => {
    vi.stubGlobal('DOMParser', XmlDOMParser);
    const raw = parseXfdf(`<xfdf xmlns="http://ns.adobe.com/xfdf/"><annots>
  <highlight page="0" name="dup" rect="0,0,1,1"/><underline page="0" name="dup" rect="0,0,1,1"/>
</annots></xfdf>`);
    expect(new Set(raw.map((r) => r.id)).size).toBe(2);
  });
});

describe('addMarkupNotes', () => {
  function fakeEditor() {
    let state = EditorState.create({ schema, doc: script() });
    return {
      schema,
      get state() { return state; },
      view: { dispatch: (tr: ReturnType<EditorState['tr']['setMeta']>) => { state = state.apply(tr); } },
      emit: () => {},
    } as unknown as Editor & { state: EditorState };
  }

  it('anchors matched notes on the script, keeps unmatched as general notes, and keeps authors and dates', () => {
    const editor = fakeEditor();
    const markup = (id: string, markedText: string): PdfMarkup => ({
      id, page: 0, kind: 'strikeout', author: 'Dana', date: '2024-12-01T12:00:00.000Z', comment: id === 'a' ? 'Cut' : '',
      markedText, replies: [{ author: 'Sam', comment: 'Ok', date: '2024-12-02T00:00:00.000Z' }],
    });
    const matches = matchMarkup(editor.state.doc, [markup('a', 'Not tonight.'), markup('b', 'Gone from the script')], 1);
    const result = addMarkupNotes(editor, matches, (m) => m.comment || 'Strike-out', (m) => `PDF note, page ${m.page + 1}`);
    expect(result).toEqual({ anchored: 1, general: 1 });

    const [note] = useEditorStore.getState().notes;
    expect(note).toMatchObject({ content: 'Cut', author: 'Dana', createdAt: '2024-12-01T12:00:00.000Z', anchorText: 'Not tonight.', elementType: 'dialogue', contextLabel: 'MAYA', color: 'Red' });
    expect(note.replies?.[0]).toMatchObject({ author: 'Sam', content: 'Ok' });
    let marked = '';
    editor.state.doc.descendants((n) => {
      if (n.isText && n.marks.some((mk) => mk.type.name === 'scriptNote' && mk.attrs.noteId === note.id)) marked += n.text;
    });
    expect(marked).toBe('Not tonight.');

    const [general] = useEditorStore.getState().generalNotes;
    expect(general).toMatchObject({ title: 'PDF note, page 1', content: 'Strike-out', author: 'Dana', createdAt: '2024-12-01T12:00:00.000Z' });
  });

  it('leaves an existing note highlight alone and marks only the rest', () => {
    const editor = fakeEditor();
    const markup = (id: string, markedText: string): PdfMarkup =>
      ({ id, page: 0, kind: 'highlight', author: '', comment: id, markedText, replies: [] });
    addMarkupNotes(editor, matchMarkup(editor.state.doc, [markup('first', "We can't stay here.")], 1), (m) => m.comment, () => '');
    const result = addMarkupNotes(editor, matchMarkup(editor.state.doc, [
      markup('wider', "We can't stay here. Not tonight."), markup('same', "We can't stay here."),
    ], 1), (m) => m.comment, () => 'general');
    expect(result).toEqual({ anchored: 1, general: 1 });
    const [first, wider] = useEditorStore.getState().notes;
    const textOf = (id: string) => {
      let out = '';
      editor.state.doc.descendants((n) => {
        if (n.isText && n.marks.some((mk) => mk.type.name === 'scriptNote' && mk.attrs.noteId === id)) out += n.text;
      });
      return out;
    };
    expect(textOf(first.id)).toBe("We can't stay here.");
    expect(textOf(wider.id).trim()).toBe('Not tonight.');
  });
});
