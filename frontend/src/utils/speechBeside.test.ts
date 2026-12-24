/**
 * A speech beside its character name — the Malayalam two-column layout
 * (issue #481, utils/speechBeside).
 *
 * The editor, pagination and the PDF each place the pair, so the tests check
 * that they agree: the first line of the speech is drawn on the name's line,
 * and every element lands on the same page on screen and in the file.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';

// ── jsPDF, faked: record what was drawn, where, and on which sheet ──────
interface Draw { text: string; page: number; x: number; y: number }
const draws: Draw[] = [];
let pageCount = 1;
let currentPage = 1;

vi.mock('jspdf', () => {
  class FakeJsPDF {
    outline = { root: { children: [] }, add: () => ({}), objStart: () => {}, makeString: (s: string) => s };
    setDocumentProperties() { return this; }
    viewerPreferences() { return this; }
    setLanguage() { return this; }
    setDisplayMode() { return this; }
    private font = 'courier';
    setFont(font: string) { this.font = font; }
    getFont() { return { fontName: this.font, fontStyle: 'normal' }; }
    addFileToVFS() {}
    addFont() {}
    setFontSize() {}
    setLineWidth() {}
    line() {}
    rect() {}
    addPage() { pageCount++; currentPage = pageCount; }
    setPage(n: number) { currentPage = n; }
    addImage() {}
    getTextWidth(text: string) { return 7.2 * text.length; }
    text(text: string, x: number, y: number) { draws.push({ text, page: currentPage, x, y }); }
    output() { return new ArrayBuffer(0); }
  }
  return { default: FakeJsPDF };
});

vi.mock('./fileOps', () => ({ saveFile: vi.fn(async () => true) }));

const { exportPDF } = await import('./pdfExporter');
const {
  computeBreaks, activeTemplateHints, buildTemplateHints, besidePlacements, charsPerLineFor, computeSceneLengths,
} = await import('../editor/pagination');
const { speechBesideDecorations } = await import('../editor/speechBeside');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const { pmDoc } = await import('../test/screenplaySchema');
const { useFormattingTemplateStore } = await import('../stores/formattingTemplateStore');
const { INDUSTRY_STANDARD_TEMPLATE } = await import('../stores/industryStandardTemplate');
const { generateSpeechBesideCss } = await import('./templateCss');
const { speechBesideOn, templateColumns, besideSpeechIds, columnCharsPerLine, continuesBesideName } = await import('./speechBeside');
const { parseTemplateSnapshot } = await import('./templateSnapshot');

import type { FormattingTemplate } from '../stores/formattingTypes';

/** A Malayalam-style format: action in the left half, the name right-aligned
 *  to the middle of the page, the speech in the right-hand column. */
function malayalamTemplate(speechBeside = true): FormattingTemplate {
  const std = INDUSTRY_STANDARD_TEMPLATE;
  return {
    ...std,
    id: 'test-malayalam',
    name: 'Malayalam',
    category: 'user',
    rules: {
      ...std.rules,
      action: { ...std.rules.action, leftIndent: 1.5, rightIndent: 4.5 },
      character: { ...std.rules.character, leftIndent: 1.5, rightIndent: 4.0, textAlign: 'right', speechBeside },
      parenthetical: { ...std.rules.parenthetical, leftIndent: 4.2, rightIndent: 7.0, marginTop: 0 },
      dialogue: { ...std.rules.dialogue, leftIndent: 4.2, rightIndent: 7.5, marginTop: 0 },
    },
  };
}

const use = (template: FormattingTemplate | null) => useFormattingTemplateStore.setState(
  template ? { templates: [template], activeTemplateId: template.id } : { templates: [], activeTemplateId: null },
);

const block = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const tagged = (type: string, i: number, text: string) => block(type, `E${String(i).padStart(4, '0')} ${text}`);

beforeEach(() => { draws.length = 0; pageCount = 1; currentPage = 1; });
afterEach(() => use(null));

/** Element index → page, as the editor paginates. */
function editorPages(json: JSONContent): number[] {
  const nodes = json.content ?? [];
  const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  const pages: number[] = new Array(nodes.length).fill(1);
  let page = 1;
  let b = 0;
  for (let i = 0; i < nodes.length; i++) {
    // The page an element STARTS on: a turn inside a paragraph (contentOffset)
    // moves what follows it, not where the paragraph began.
    let start = page;
    while (b < breaks.length && breaks[b].nodeIndex === i) {
      page = breaks[b].pageNumber;
      if (!breaks[b].contentOffset) start = page;
      b++;
    }
    pages[i] = start;
  }
  return pages;
}

/** Element index → its first drawn line, as the PDF lays it out. */
async function pdfDraws(json: JSONContent): Promise<Map<number, Draw>> {
  await exportPDF(json, 'Beside', DEFAULT_PAGE_LAYOUT);
  const found = new Map<number, Draw>();
  for (const d of draws) {
    const m = /\bE(\d{4})\b/i.exec(d.text);
    if (m && !found.has(Number(m[1]))) found.set(Number(m[1]), d);
  }
  return found;
}

/** A scene of speeches: name, then one to three lines of dialogue each. */
function scene(speeches: number, start = 0): JSONContent[] {
  const out: JSONContent[] = [tagged('sceneHeading', start, 'INT. RESORT - DAY')];
  let i = start + 1;
  for (let s = 0; s < speeches; s++) {
    out.push(tagged('character', i++, s % 2 ? 'DENNY' : 'PRIYALAL'));
    if (s % 5 === 3) out.push(tagged('parenthetical', i++, '(looking at the sea)'));
    const words = 'nobody asks when I sleep or when I wake up and nobody minds '.repeat(1 + (s % 3));
    out.push(tagged('dialogue', i++, words.trim()));
    if (s % 7 === 6) out.push(tagged('action', i++, 'He keeps looking at the sea for a long while.'));
  }
  return out;
}

describe('the template option', () => {
  it('is off unless the Character rule turns it on', () => {
    expect(speechBesideOn(INDUSTRY_STANDARD_TEMPLATE)).toBe(false);
    // Text Message has no standard column to keep, so its own is the only one here.
    expect(templateColumns(INDUSTRY_STANDARD_TEMPLATE)).toEqual({ textMessage: [2.5, 6] });
    expect(besideSpeechIds(INDUSTRY_STANDARD_TEMPLATE).size).toBe(0);
    expect(speechBesideOn(malayalamTemplate(false))).toBe(false);
    expect(speechBesideOn(malayalamTemplate())).toBe(true);
  });

  it('places beside the name only the speech parts whose column clears it', () => {
    expect([...besideSpeechIds(malayalamTemplate())].sort()).toEqual(['dialogue', 'parenthetical']);
    const overlapping = malayalamTemplate();
    overlapping.rules.dialogue = { ...overlapping.rules.dialogue, leftIndent: 3.5 };
    expect(besideSpeechIds(overlapping).has('dialogue')).toBe(false);
  });

  it('wraps on the template\'s own columns only when it is on', () => {
    const on = buildTemplateHints(malayalamTemplate());
    const off = buildTemplateHints(malayalamTemplate(false));
    expect(charsPerLineFor(on, 'action', 'action', 1)).toBe(columnCharsPerLine([1.5, 4.5]));
    expect(charsPerLineFor(off, 'action', 'action', 1)).toBe(62);
  });

  it('survives a saved template being read back, and a malformed value does not', () => {
    const template = malayalamTemplate();
    const back = parseTemplateSnapshot(JSON.stringify(template), template.id);
    expect(back?.rules.character.speechBeside).toBe(true);
    const bad = { ...template, rules: { ...template.rules, character: { ...template.rules.character, speechBeside: 'yes' } } };
    expect(parseTemplateSnapshot(JSON.stringify(bad), template.id)).toBeNull();
  });
});

describe('on screen', () => {
  it('lifts the first speech part onto the name\'s line', () => {
    const hints = buildTemplateHints(malayalamTemplate());
    const json = doc(
      block('character', 'DENNY'), block('dialogue', 'What time is it?'),
      block('character', 'PRIYALAL'), block('parenthetical', '(looking at the sea)'), block('dialogue', 'However long it takes.'),
    );
    const placed = besidePlacements(pmDoc(json), hints, 1);
    // The dialogue after DENNY and the parenthetical after PRIYALAL — not the
    // dialogue under the parenthetical, which follows it in the right column.
    expect(placed.map((p) => p.index)).toEqual([1, 3]);
    expect(placed.every((p) => p.nameLines === 1)).toBe(true);
    const set = speechBesideDecorations(pmDoc(json), DEFAULT_PAGE_LAYOUT, hints);
    expect(set.find().length).toBe(2);
  });

  it('draws nothing different for a template without it', () => {
    const json = doc(block('character', 'DENNY'), block('dialogue', 'What time is it?'));
    const hints = buildTemplateHints(malayalamTemplate(false));
    expect(besidePlacements(pmDoc(json), hints, 1)).toEqual([]);
    expect(speechBesideDecorations(pmDoc(json), DEFAULT_PAGE_LAYOUT, hints).find()).toEqual([]);
    expect(generateSpeechBesideCss(malayalamTemplate(false), DEFAULT_PAGE_LAYOUT)).toBe('');
    expect(generateSpeechBesideCss(malayalamTemplate(), DEFAULT_PAGE_LAYOUT)).toContain('.dialogue.sp-beside');
  });
});

describe('pagination', () => {
  it('counts the pair as max(name, speech) lines', () => {
    use(malayalamTemplate());
    // Fifty speeches of a name and one line: two lines each (a blank and the
    // shared line) beside the name, three when the speech is below it.
    const speeches = Array.from({ length: 50 }, (_, i) => [
      tagged('character', i * 2, 'DENNY'), tagged('dialogue', i * 2 + 1, 'Yes.'),
    ]).flat();
    const json = doc(...speeches);
    const beside = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    use(malayalamTemplate(false));
    const below = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    expect(beside.pageCount).toBeLessThan(below.pageCount);
    // 50 pairs × 2 lines, less the first one's blank line: 99 lines.
    expect(beside.pageCount).toBe(Math.ceil(99 / 54));
  });

  it('measures scenes the same way', () => {
    use(malayalamTemplate());
    const json = doc(...scene(10));
    const [length] = computeSceneLengths(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    use(malayalamTemplate(false));
    const [standard] = computeSceneLengths(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    expect(length).toBeGreaterThan(0);
    expect(length).not.toBe(standard);
  });
});

describe('the PDF', () => {
  it('prints the first line of the speech on the name\'s line, in its own column', async () => {
    use(malayalamTemplate());
    const json = doc(
      tagged('sceneHeading', 0, 'INT. RESORT - DAY'),
      tagged('character', 1, 'DENNY'),
      tagged('dialogue', 2, 'What time is it?'),
      tagged('character', 3, 'PRIYALAL'),
      tagged('parenthetical', 4, '(looking at the sea)'),
      tagged('dialogue', 5, 'However long it takes.'),
    );
    const drawn = await pdfDraws(json);
    expect(drawn.get(2)!.y).toBe(drawn.get(1)!.y);
    expect(drawn.get(4)!.y).toBe(drawn.get(3)!.y);
    // The dialogue under the parenthetical takes the next line.
    expect(drawn.get(5)!.y).toBe(drawn.get(4)!.y + 12);
    // Speech in the right-hand column, name ending before it.
    expect(drawn.get(2)!.x).toBeCloseTo(4.2 * 72, 0);
    expect(drawn.get(1)!.x).toBeLessThan(drawn.get(2)!.x);
    // Right-aligned in its own column, not at the standard 3.5" name indent.
    expect(drawn.get(1)!.x).not.toBeCloseTo(3.5 * 72, 0);
  });

  it('keeps the standard layout for a template without it', async () => {
    use(malayalamTemplate(false));
    const drawn = await pdfDraws(doc(tagged('character', 0, 'DENNY'), tagged('dialogue', 1, 'What time is it?')));
    expect(drawn.get(1)!.y).toBe(drawn.get(0)!.y + 12);
    // Standard screenplay columns, as every format prints today.
    expect(drawn.get(1)!.x).toBeCloseTo(2.5 * 72, 0);
  });

  it('turns every page where the editor turns it', async () => {
    use(malayalamTemplate());
    const json = doc(...scene(60), ...scene(45, 400));
    const editor = editorPages(json);
    const drawn = await pdfDraws(json);
    const disagree = editor
      .map((page, i) => ({ i, type: json.content![i].type, editor: page, pdf: drawn.get(i)?.page ?? -1 }))
      .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
    expect(editor[editor.length - 1]).toBeGreaterThan(3);
    expect(disagree).toEqual([]);
  });

  it('agrees on a speech split over a page, and one longer than a page', async () => {
    use(malayalamTemplate());
    const para = 'and then the sea came in over the rocks and nobody said a word about it '.repeat(3).trim();
    const json = doc(
      ...scene(20),
      // Several paragraphs of one speech: it has to turn the page with a (MORE).
      tagged('character', 100, 'PRIYALAL'),
      ...Array.from({ length: 6 }, (_, k) => tagged('dialogue', 101 + k, para)),
      // A monologue taller than a sheet: turned inside the paragraph.
      tagged('character', 113, 'DENNY'),
      tagged('dialogue', 114, para.repeat(12)),
      tagged('action', 115, 'Silence.'),
    );
    // Tags are not consecutive here; index by position instead.
    const retagged = doc(...json.content!.map((node, i) => tagged(node.type!, i, (node.content![0] as { text: string }).text.replace(/^E\d{4} /, ''))));
    const editor = editorPages(retagged);
    const drawn = await pdfDraws(retagged);
    const disagree = editor
      .map((page, i) => ({ i, type: retagged.content![i].type, editor: page, pdf: drawn.get(i)?.page ?? -1 }))
      .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
    expect(disagree).toEqual([]);
    expect(draws.some((d) => d.text.includes('(MORE)'))).toBe(true);
  });

  it('agrees wherever on the page a speech falls', async () => {
    use(malayalamTemplate());
    const para = 'and then the sea came in over the rocks and nobody said a word '.repeat(2).trim();
    for (let fill = 30; fill < 56; fill++) {
      draws.length = 0; pageCount = 1; currentPage = 1;
      const json = doc(
        ...Array.from({ length: fill }, (_, i) => tagged('general', i, `Line ${i}`)),
        tagged('character', fill, 'PRIYALAL'),
        tagged('parenthetical', fill + 1, '(quietly)'),
        ...Array.from({ length: 4 }, (_, k) => tagged('dialogue', fill + 2 + k, para)),
        tagged('character', fill + 6, 'DENNY'),
        tagged('dialogue', fill + 7, 'Yes.'),
      );
      const editor = editorPages(json);
      const drawn = await pdfDraws(json);
      const disagree = editor
        .map((page, i) => ({ fill, i, editor: page, pdf: drawn.get(i)?.page ?? -1 }))
        .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
      expect(disagree).toEqual([]);
    }
  });
});

describe('a speech continued over a page turn', () => {
  const para = 'and then the sea came in over the rocks and nobody said a word about it '.repeat(3).trim();
  /** Filler, then one speech of several paragraphs that has to turn the page. */
  const longSpeech = (name: string) => doc(
    ...Array.from({ length: 40 }, (_, i) => tagged('general', i, `Line ${i}`)),
    tagged('character', 40, name),
    ...Array.from({ length: 8 }, (_, k) => tagged('dialogue', 41 + k, para)),
    tagged('action', 49, 'Silence.'),
  );
  /** Each CONT'D label drawn, with the first line of speech on the same sheet. */
  const continued = (drawn: Draw[]) => drawn
    // The name carries its test tag (E0040), so the label reads "E0040 NAME (CONT'D)".
    .filter((d) => /CONT.D/.test(d.text))
    .map((label) => ({
      label,
      speech: drawn.find((d) => d.page === label.page && /\bE00(4[1-8])\b/.test(d.text))!,
    }));

  it('goes on from the CONT\'D line, in the speech\'s own column, when the format sets it beside the name', async () => {
    use(malayalamTemplate());
    const json = longSpeech('PRIYALAL');
    const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    const splits = breaks.filter((b) => b.isDialogueSplit);
    expect(splits.length).toBeGreaterThan(0);
    // Pagination knows the label costs no line, and where to draw it.
    expect(splits.every((b) => b.contdBeside?.[0] === 1.5 && b.contdBeside?.[1] === 4.0)).toBe(true);

    await pdfDraws(json);
    const pairs = continued(draws);
    expect(pairs.length).toBe(splits.length);
    for (const { label, speech } of pairs) {
      expect(speech).toBeDefined();
      expect(speech.y).toBe(label.y);                 // the same line
      expect(label.x).toBeCloseTo(1.5 * 72, 0);       // in the name's column
      expect(speech.x).toBeCloseTo(4.2 * 72, 0);      // speech in its own
    }
    // (MORE) closes the page in the name's column too.
    expect(draws.filter((d) => d.text.includes('(MORE)')).every((d) => Math.abs(d.x - 1.5 * 72) < 1)).toBe(true);
  });

  it('keeps the CONT\'D on a line of its own in a format without it', async () => {
    use(malayalamTemplate(false));
    const json = longSpeech('PRIYALAL');
    const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    expect(breaks.some((b) => b.isDialogueSplit)).toBe(true);
    expect(breaks.some((b) => b.contdBeside)).toBe(false);

    await pdfDraws(json);
    const pairs = continued(draws);
    expect(pairs.length).toBeGreaterThan(0);
    for (const { label, speech } of pairs) expect(speech.y).toBe(label.y + 12);
  });

  it('keeps the CONT\'D on a line of its own when the label does not fit the name\'s column', async () => {
    use(malayalamTemplate());
    // 2.5" holds about 26 characters; this label is longer.
    const json = longSpeech('THE OLD FISHERMAN OF KOCHI');
    const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    expect(breaks.some((b) => b.isDialogueSplit)).toBe(true);
    expect(breaks.some((b) => b.contdBeside)).toBe(false);
    await pdfDraws(json);
    for (const { label, speech } of continued(draws)) expect(speech.y).toBe(label.y + 12);
  });

  it('turns the same pages on screen and in the PDF, beside the name or not', async () => {
    for (const beside of [true, false]) {
      use(malayalamTemplate(beside));
      for (const fill of [30, 38, 44, 50]) {
        draws.length = 0; pageCount = 1; currentPage = 1;
        const json = doc(
          ...Array.from({ length: fill }, (_, i) => tagged('general', i, `Line ${i}`)),
          tagged('character', fill, 'PRIYALAL'),
          ...Array.from({ length: 9 }, (_, k) => tagged('dialogue', fill + 1 + k, para)),
          tagged('action', fill + 10, 'Silence.'),
        );
        const editor = editorPages(json);
        const drawn = await pdfDraws(json);
        const disagree = editor
          .map((page, i) => ({ beside, fill, i, editor: page, pdf: drawn.get(i)?.page ?? -1 }))
          .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
        expect(disagree).toEqual([]);
      }
    }
  });

  it('decides by the element that opens the page and the label\'s width', () => {
    const ids = new Set(['dialogue', 'parenthetical']);
    expect(continuesBesideName(ids, 'dialogue', "MAYA (CONT'D)", 26)).toBe(true);
    expect(continuesBesideName(ids, 'lyrics', "MAYA (CONT'D)", 26)).toBe(false);
    expect(continuesBesideName(ids, 'dialogue', "THE OLD FISHERMAN OF KOCHI (CONT'D)", 26)).toBe(false);
    expect(continuesBesideName(new Set(), 'dialogue', "MAYA (CONT'D)", 26)).toBe(false);
  });
});
