/**
 * The exported PDF turns the page where the editor turns it.
 *
 * Issue #123: a writer's script came out of File ▸ Export as a PDF whose pages
 * held different lines from the ones on screen. The two lay a page out with
 * separate code — `computeBreaks` counts lines for the editor, the exporter
 * advances a cursor down the sheet — so nothing but a test comparing the two
 * keeps them honest.
 *
 * Each case below pins one of the ways they had drifted apart. The last one
 * lays whole generated scripts out both ways and asserts that every element
 * lands on the same page; the wide, seeded version of that sweep lives in
 * test-script/pdf-pagination-parity.test.ts.
 *
 * @vitest-environment node
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { JSONContent } from '@tiptap/react';

// ── jsPDF, faked: record what was drawn and on which sheet ──────────────
interface Draw { text: string; page: number; y: number }
const draws: Draw[] = [];
let pageCount = 1;
let currentPage = 1;

vi.mock('jspdf', () => {
  class FakeJsPDF {
    // Document info and bookmarks (utils/pdfDocumentInfo), which these tests do not look at.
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
    internal = { scaleFactor: 1 };
    saveGraphicsState() {}
    restoreGraphicsState() {}
    setCurrentTransformationMatrix() {}
    Matrix() { return {}; }
    text(text: string, _x: number, y: number) { draws.push({ text, page: currentPage, y }); }
    output() { return new ArrayBuffer(0); }
  }
  return { default: FakeJsPDF };
});

vi.mock('./fileOps', () => ({ saveFile: vi.fn(async () => true) }));

const { exportPDF } = await import('./pdfExporter');
const { computeBreaks, activeTemplateHints, getPageMetrics } = await import('../editor/pagination');
const { DEFAULT_PAGE_LAYOUT, resolveMoresContds } = await import('../stores/editorStore');
const { pmDoc } = await import('../test/screenplaySchema');
const { getTextLines } = await import('./wrapText');
const { useFormattingTemplateStore } = await import('../stores/formattingTemplateStore');
const { INDUSTRY_STANDARD_TEMPLATE } = await import('../stores/industryStandardTemplate');
const { testExtensions } = await import('../test/screenplaySchema');
const { LockedPages } = await import('../editor/extensions/LockedPages');
const { getSchema } = await import('@tiptap/core');
const lockedSchema = getSchema([...testExtensions, LockedPages]);

type Layout = typeof DEFAULT_PAGE_LAYOUT;
const LINES_PER_PAGE = getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage;

const block = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({
  type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

/** `E0007` — the tag that ties a drawn line back to the element it came from. */
const tagged = (type: string, i: number, text: string, attrs?: Record<string, unknown>) =>
  block(type, `E${String(i).padStart(4, '0')} ${text}`, attrs);

beforeEach(() => { draws.length = 0; pageCount = 1; currentPage = 1; });

/** Element index → page number, as the editor draws it. */
function editorPages(json: JSONContent, layout: Layout): number[] {
  const nodes = json.content ?? [];
  const { breaks } = computeBreaks(pmDoc(json), layout, activeTemplateHints());
  const pages: number[] = new Array(nodes.length).fill(1);
  let page = 1;
  let b = 0;
  for (let i = 0; i < nodes.length; i++) {
    while (b < breaks.length && breaks[b].nodeIndex === i) { page = breaks[b].pageNumber; b++; }
    pages[i] = page;
  }
  return pages;
}

/** Element index → page number, as the exported PDF lays it out (-1 if undrawn). */
async function pdfPages(json: JSONContent, layout: Layout, titlePage = false): Promise<number[]> {
  await exportPDF(json, 'Parity', layout);
  const found: number[] = new Array((json.content ?? []).length).fill(-1);
  for (const d of draws) {
    const m = /\bE(\d{4})\b/.exec(d.text);
    if (!m) continue;
    const idx = Number(m[1]);
    // The title page is its own unnumbered sheet in both.
    if (idx < found.length && found[idx] === -1) found[idx] = d.page - (titlePage ? 1 : 0);
  }
  return found;
}

/** Both page assignments, ready to compare element for element. */
async function bothWays(json: JSONContent, layout = DEFAULT_PAGE_LAYOUT, titlePage = false) {
  const editor = editorPages(json, layout);
  const pdf = await pdfPages(json, layout, titlePage);
  const nodes = json.content ?? [];
  const disagree = editor
    .map((p, i) => ({ i, type: nodes[i].type, editor: p, pdf: pdf[i] }))
    .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
  return { editor, pdf, disagree };
}

/** Which line of its page an element's first line was drawn on (1-based). */
function pdfLineOf(index: number, layout = DEFAULT_PAGE_LAYOUT): number {
  const tag = `E${String(index).padStart(4, '0')}`;
  const d = draws.find((x) => x.text.includes(tag));
  return d ? Math.round((d.y - layout.topMargin) / 12) : -1;
}

describe('a page break lands on the same element in both', () => {
  it('counts a wrapped paragraph the way the PDF wraps it', async () => {
    // Prose whose last word does not land flush with the margin. The editor
    // used to count ceil(characters / column), as if a line could be cut
    // mid-word, so it fitted more on the page than the file did and every
    // page after the first held different lines.
    const line = 'the quick brown fox jumps over the lazy dog and keeps running until dawn';
    // 72 characters in a 36-character column: two lines if a line could be cut
    // mid-word, three once it can only be cut between them.
    expect(getTextLines(line, 36)).toBe(3);
    const json = doc(...Array.from({ length: 40 }, (_, i) => tagged('dialogue', i, line)));
    const { disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
  });

  it('gives the first element of a page no space above it', async () => {
    // Fill a page exactly, then a scene heading, which carries two blank
    // lines. Pushed to the next page it starts at its top: the editor's break
    // decoration replaces the element's margin rather than adding to it. The
    // PDF kept the margin, so its every page after a turn ran two lines low.
    const json = doc(
      ...Array.from({ length: LINES_PER_PAGE }, (_, i) => tagged('general', i, `Line ${i}`)),
      tagged('sceneHeading', LINES_PER_PAGE, 'INT. LAB - DAY'),
      tagged('action', LINES_PER_PAGE + 1, 'She waits.'),
    );
    const { disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
    expect(pdfLineOf(LINES_PER_PAGE)).toBe(1);
  });

  it('keeps a scene heading with the whole speech that follows it', async () => {
    // Two lines short of the foot, with a heading and a speech to place. The
    // heading was kept with the character name alone, which fitted — leaving
    // a page that ended on a name with nothing said, and the editor and the
    // file disagreeing about where the speech began.
    // Five lines left: the heading takes three with its blank lines and the
    // name takes two, which is exactly the trap — they fit, and nothing said
    // does.
    const fill = LINES_PER_PAGE - 5;
    const json = doc(
      ...Array.from({ length: fill }, (_, i) => tagged('general', i, `Line ${i}`)),
      tagged('sceneHeading', fill, 'INT. LAB - NIGHT'),
      tagged('character', fill + 1, 'MAYA'),
      tagged('dialogue', fill + 2, 'We should go.'),
      tagged('dialogue', fill + 3, 'Before it gets dark.'),
    );
    const { editor, disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
    // The heading travels with the speech rather than being left behind.
    expect(editor[fill]).toBe(editor[fill + 1]);
    expect(editor[fill]).toBe(2);
  });

  it('splits a speech only where two lines stay on each side', async () => {
    // Room for the name and two paragraphs, with a one-line paragraph after
    // them. Filling the page as far as it goes leaves that single line to
    // carry over, which Final Draft's rule forbids — so the turn backs off a
    // paragraph. The PDF used to fill greedily and turn in the wrong place.
    const two = 'she waits by the door and listens to the rain';
    const three = 'she waits by the door and listens to the rain on the tin roof again and again';
    expect([getTextLines(two, 36), getTextLines(three, 36)]).toEqual([2, 3]);
    const fill = LINES_PER_PAGE - 7;
    const json = doc(
      ...Array.from({ length: fill }, (_, i) => tagged('general', i, `Line ${i}`)),
      tagged('character', fill, 'DECLAN'),
      tagged('dialogue', fill + 1, two),
      tagged('dialogue', fill + 2, three),
      tagged('dialogue', fill + 3, 'Yes.'),
    );
    const { editor, disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
    // Split after the first paragraph, not the second.
    expect(editor.slice(fill, fill + 4)).toEqual([1, 1, 2, 2]);
  });

  it('turns the page again inside a speech longer than a sheet', async () => {
    // The editor used to lay the whole remainder of a split speech out in one
    // run, so a monologue ran off the bottom of the page on screen while the
    // PDF, which does turn, put the rest somewhere else entirely.
    const long = 'she waits by the door and listens to the rain on the tin roof again';
    const json = doc(
      tagged('action', 0, 'The room empties.'),
      tagged('character', 1, 'RUTH'),
      ...Array.from({ length: 40 }, (_, k) => tagged('dialogue', k + 2, long)),
      tagged('action', 42, 'She stops.'),
    );
    const { disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
  });

  it('never lets a Note or Section carry the page break', async () => {
    // They print nothing, so they can no more open a page than fill one. A
    // Note at the turn used to take the break with it and leave the element
    // after it with its space still above it — a line the file did not have.
    const json = doc(
      ...Array.from({ length: LINES_PER_PAGE }, (_, i) => tagged('general', i, `Line ${i}`)),
      tagged('note', LINES_PER_PAGE, 'remember to cut this'),
      tagged('transition', LINES_PER_PAGE + 1, 'CUT TO:'),
      tagged('action', LINES_PER_PAGE + 2, 'Rain.'),
    );
    const { disagree } = await bothWays(json);
    expect(disagree).toEqual([]);
    expect(pdfLineOf(LINES_PER_PAGE + 1)).toBe(1);
  });

  it('starts the script under a title page with no space above it', async () => {
    const json = doc(
      {
        type: 'titlePage',
        attrs: { field: 'title', tpTitle: 'THE SCRIPT' },
        content: [{ type: 'text', text: 'THE SCRIPT' }],
      },
      tagged('sceneHeading', 1, 'INT. HOUSE - DAY'),
      ...Array.from({ length: 70 }, (_, k) => tagged('action', k + 2, `Beat ${k}.`)),
    );
    const { disagree } = await bothWays(json, DEFAULT_PAGE_LAYOUT, true);
    expect(disagree).toEqual([]);
  });

  it('gives a custom element the spacing its template asks for', async () => {
    // A custom element is `customElement` to the schema and whatever the
    // template calls it everywhere else. The exporter looked its spacing up by
    // node type and so found none, while the editor found the template's —
    // two blank lines per element, which is a page every twenty of them.
    const std = INDUSTRY_STANDARD_TEMPLATE;
    const beat = { ...std.rules.action, id: 'beat', label: 'Beat', marginTop: 24 };
    useFormattingTemplateStore.setState({
      templates: [{ ...std, id: 'test-custom', category: 'user', rules: { ...std.rules, beat } }],
      activeTemplateId: 'test-custom',
    });
    try {
      const json = doc(...Array.from({ length: 30 }, (_, i) => ({
        ...tagged('customElement', i, `Beat ${i}`),
        attrs: { customTypeId: 'beat', customLabel: 'Beat' },
      })));
      const { disagree } = await bothWays(json);
      expect(disagree).toEqual([]);
      // Three lines each — two of space and one of text — so the page turns
      // after nineteen of them, not after fifty-eight.
      expect(pdfLineOf(1)).toBe(4);
    } finally {
      useFormattingTemplateStore.setState({ templates: [], activeTemplateId: null });
    }
  });

  it('agrees with the CONT\'D label turned off', async () => {
    const layout: Layout = {
      ...DEFAULT_PAGE_LAYOUT,
      moresContds: { ...resolveMoresContds(DEFAULT_PAGE_LAYOUT), dialogueBreakContd: false },
    };
    const fill = LINES_PER_PAGE - 6;
    const long = 'she waits by the door and listens to the rain on the tin roof again';
    const json = doc(
      ...Array.from({ length: fill }, (_, i) => tagged('general', i, `Line ${i}`)),
      tagged('character', fill, 'MAYA'),
      ...Array.from({ length: 6 }, (_, k) => tagged('dialogue', fill + 1 + k, long)),
    );
    const { disagree } = await bothWays(json, layout);
    expect(disagree).toEqual([]);
  });
});

describe('whole scripts paginate alike', () => {
  /** Mulberry32 — the same scripts every run, with no fixtures on disk. */
  function rng(seed: number) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const WORDS = ('she waits by the door and listens to the rain falling on the '
    + 'tin roof while the engine idles somewhere out beyond the fence line').split(' ');
  const sentence = (r: () => number, min: number, max: number) => Array.from(
    { length: min + Math.floor(r() * (max - min + 1)) },
    () => WORDS[Math.floor(r() * WORDS.length)],
  ).join(' ');

  /** Ordinary screenplay shapes, in the proportions a script has them. */
  function script(seed: number, elements: number): JSONContent {
    const r = rng(seed);
    const content: JSONContent[] = [];
    const at = () => content.length;
    const names = ['MAYA', 'DECLAN', 'THE FOREMAN', 'RUTH'];
    while (content.length < elements) {
      const roll = r();
      if (roll < 0.10) content.push(tagged('sceneHeading', at(), 'INT. WAREHOUSE - NIGHT'));
      else if (roll < 0.14) content.push(tagged('sceneHeading', at(), 'EXT. YARD - DAWN', { startsNewPage: true }));
      else if (roll < 0.20) content.push(tagged(r() < 0.5 ? 'note' : 'section', at(), sentence(r, 2, 10)));
      else if (roll < 0.24) content.push(tagged('action', at(), `see https://example.com/${'a'.repeat(40 + Math.floor(r() * 60))}`));
      else if (roll < 0.50) content.push(tagged('action', at(), `${sentence(r, 4, 40)}.`));
      else if (roll < 0.55) content.push(tagged('transition', at(), 'CUT TO:'));
      else if (roll < 0.60) {
        // Two speeches side by side — measured by the deeper column. The
        // children are nested, so they carry no `E` tag: they are not
        // top-level elements, and the block's height is checked by where the
        // elements after it land.
        const speech = (who: string) => [
          block('character', who),
          block('dialogue', `${sentence(r, 3, 20)}.`),
        ];
        const left = speech(names[Math.floor(r() * names.length)]);
        const right = speech(names[Math.floor(r() * names.length)]);
        content.push({
          type: 'dualDialogue',
          content: [
            { type: 'dualDialogueColumn', content: left },
            { type: 'dualDialogueColumn', content: right },
          ],
        });
      }
      else {
        content.push(tagged('character', at(), names[Math.floor(r() * names.length)]));
        if (r() < 0.3) content.push(tagged('parenthetical', at(), `(${sentence(r, 1, 4)})`));
        const paras = r() < 0.1 ? 8 + Math.floor(r() * 8) : 1 + Math.floor(r() * 3);
        for (let p = 0; p < paras && content.length < elements + 16; p++) {
          content.push(tagged('dialogue', at(), `${sentence(r, 3, 30)}.`));
        }
      }
    }
    return doc(...content);
  }

  const LAYOUTS: Record<string, Layout> = {
    A4: DEFAULT_PAGE_LAYOUT,
    'US Letter': { ...DEFAULT_PAGE_LAYOUT, pageWidth: 8.5, pageHeight: 11, rightMargin: 1.0 },
    'tight margins': { ...DEFAULT_PAGE_LAYOUT, topMargin: 54, bottomMargin: 40 },
    'no CONT\'D': {
      ...DEFAULT_PAGE_LAYOUT,
      moresContds: { ...resolveMoresContds(DEFAULT_PAGE_LAYOUT), dialogueBreakContd: false },
    },
  };

  for (const [name, layout] of Object.entries(LAYOUTS)) {
    for (const seed of [1, 2, 3]) {
      it(`${name}, seed ${seed}`, async () => {
        const json = script(seed, 240);
        const { disagree, editor, pdf } = await bothWays(json, layout);
        expect(
          disagree.slice(0, 3),
          `editor ran to ${Math.max(...editor)} pages, the PDF to ${Math.max(...pdf)}`,
        ).toEqual([]);
      });
    }
  }
  /**
   * Line spacing (utils/lineSpacing): every element's lines drawn further
   * apart, in eighths of a line. The editor counts fractional lines and the PDF
   * advances its cursor in points; the two must still turn every page at the
   * same element — the sitcom's double-spaced dialogue included, alone and
   * opened up further on top.
   */
  const SPACINGS: Array<[string, { lineSpacing?: number; sitcom?: boolean }]> = [
    ['slightly open (1.125)', { lineSpacing: 1.125 }],
    ['open (1.25)', { lineSpacing: 1.25 }],
    ['1.5', { lineSpacing: 1.5 }],
    ['double (2)', { lineSpacing: 2 }],
    ['sitcom dialogue (2)', { sitcom: true }],
    ['sitcom dialogue, open (2.5)', { sitcom: true, lineSpacing: 1.25 }],
  ];
  for (const [name, opts] of SPACINGS) {
    for (const [layoutName, layout] of [['A4', DEFAULT_PAGE_LAYOUT], ['US Letter', LAYOUTS['US Letter']]] as const) {
      it(`line spacing ${name}, ${layoutName}`, async () => {
        const std = INDUSTRY_STANDARD_TEMPLATE;
        useFormattingTemplateStore.setState({
          templates: [{
            ...std,
            id: 'line-spacing-test',
            category: 'user',
            ...(opts.lineSpacing ? { lineSpacing: opts.lineSpacing } : {}),
            ...(opts.sitcom ? { lineHeightMultiplier: { dialogue: 2 } } : {}),
          }],
          activeTemplateId: 'line-spacing-test',
        });
        try {
          for (const seed of [1, 2]) {
            draws.length = 0; pageCount = 1; currentPage = 1;
            const json = script(seed, 240);
            const { disagree, editor, pdf } = await bothWays(json, layout);
            expect(
              disagree.slice(0, 3),
              `seed ${seed}: editor ran to ${Math.max(...editor)} pages, the PDF to ${Math.max(...pdf)}`,
            ).toEqual([]);
            expect(Math.max(...pdf), `seed ${seed}`).toBe(Math.max(...editor));
            // ...and the spacing really did open the script up.
            const standard = computeBreaks(pmDoc(json), layout, {
              ...activeTemplateHints(), lineSpacing: 1, lineHeightMultiplier: {},
            }).pageCount;
            expect(Math.max(...editor), `seed ${seed}`).toBeGreaterThan(standard);
          }
        } finally {
          useFormattingTemplateStore.setState({ templates: [], activeTemplateId: null });
        }
      });
    }
  }

  /**
   * Locked pages: each anchored block opens its page in both (see
   * utils/lockedPages). Lock a script where it falls, then grow some pages and
   * shrink others, and the two must still agree on every element.
   */
  for (const seed of [4, 5]) {
    it(`a locked script after edits, seed ${seed}`, async () => {
      const { lockPlan } = await import('./lockedPages');
      const json = script(seed, 240);
      const nodes = json.content ?? [];
      const { breaks } = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
      for (const p of lockPlan(nodes.length, breaks, String)) {
        nodes[p.nodeIndex] = { ...nodes[p.nodeIndex], attrs: { ...nodes[p.nodeIndex].attrs, lockedPage: p.label, lockedPageMid: p.mid } };
      }
      // Grow: a long paragraph after every 30th element. Shrink: drop every
      // 17th element that is not anchored. Tags keep their original numbers,
      // so re-tag in the new order.
      const edited: JSONContent[] = [];
      nodes.forEach((n, i) => {
        const anchored = !!n.attrs?.lockedPage;
        if (i % 17 === 5 && !anchored) return;
        edited.push(n);
        if (i % 30 === 7) edited.push(block('action', `${'added words '.repeat(40)}`));
      });
      const retagged = edited.map((n, i) => {
        const text = n.content?.[0]?.text;
        if (typeof text !== 'string' || !/^E\d{4} /.test(text)) {
          return n.content?.[0]?.type === 'text' ? { ...n, content: [{ type: 'text', text: `E${String(i).padStart(4, '0')} ${text}` }] } : n;
        }
        return { ...n, content: [{ type: 'text', text: text.replace(/^E\d{4}/, `E${String(i).padStart(4, '0')}`) }] };
      });
      const locked = doc(...retagged);
      const editor = lockedEditorPages(locked);
      const pdf = await pdfPages(locked, DEFAULT_PAGE_LAYOUT);
      const disagree = editor
        .map((p, i) => ({ i, type: retagged[i].type, editor: p, pdf: pdf[i] }))
        .filter((r) => r.pdf !== -1 && r.pdf !== r.editor);
      expect(disagree.slice(0, 3)).toEqual([]);
      // And the edits really did push pages onto A pages, or fold one away.
      const labels = computeBreaks(lockedSchema.nodeFromJSON(locked), DEFAULT_PAGE_LAYOUT, activeTemplateHints()).pageLabels ?? [];
      expect(labels.some((l) => /[A-Z]$|-/.test(l))).toBe(true);
    });
  }
});

/** As `editorPages`, on a schema that keeps the locked-page anchors. */
function lockedEditorPages(json: JSONContent): number[] {
  const nodes = json.content ?? [];
  const { breaks } = computeBreaks(lockedSchema.nodeFromJSON(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  const pages: number[] = new Array(nodes.length).fill(1);
  let page = 1;
  let b = 0;
  for (let i = 0; i < nodes.length; i++) {
    while (b < breaks.length && breaks[b].nodeIndex === i) { page = breaks[b].pageNumber; b++; }
    pages[i] = page;
  }
  return pages;
}

it.each(['action', 'dialogue'])(
  'matches every line of an oversized %s without orphans',
  async (type) => {
    const count = LINES_PER_PAGE * 3 + 1;
    const paragraph: JSONContent = {
      type,
      content: Array.from({ length: count }, (_, i) => [
        ...(i ? [{ type: 'hardBreak' }] : []),
        { type: 'text', text: `P${String(i).padStart(4, '0')} words` },
      ]).flat(),
    };
    const json = type === 'dialogue' ? doc(block('character', 'SARAH'), paragraph) : doc(paragraph);
    const source = pmDoc(json);
    const state = computeBreaks(source, DEFAULT_PAGE_LAYOUT, activeTemplateHints());
    await exportPDF(json, 'Oversized', DEFAULT_PAGE_LAYOUT);
    expect(pageCount).toBe(state.pageCount);
    const { textLineOffsets } = await import('./wrapText');
    const offsets = textLineOffsets(
      source.child(type === 'dialogue' ? 1 : 0).textContent,
      type === 'dialogue' ? 36 : 62,
    );
    for (let i = 0; i < count; i++) {
      const tag = `P${String(i).padStart(4, '0')}`;
      const found = draws.filter((d) => d.text.includes(tag));
      expect(found, tag).toHaveLength(1);
      const expected =
        state.breaks
          .filter((b) => b.contentOffset !== undefined && b.contentOffset <= offsets[i])
          .at(-1)?.pageNumber ?? 1;
      expect(found[0].page, tag).toBe(expected);
      expect(found[0].y).toBeLessThanOrEqual(
        DEFAULT_PAGE_LAYOUT.pageHeight * 72 - DEFAULT_PAGE_LAYOUT.bottomMargin,
      );
    }
    for (let page = 1; page <= pageCount; page++)
      expect(
        draws.filter((d) => d.page === page && /^P\d/.test(d.text)).length,
      ).toBeGreaterThanOrEqual(2);
  },
);

it.each(['near-footer', 'manual-break', 'template-break', 'no-continuation-labels'])(
  'keeps oversized speech pages aligned after %s',
  async (mode) => {
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      pageWidth: 8.27,
      pageHeight: 11.69,
      ...(mode === 'no-continuation-labels'
        ? { moresContds: { ...resolveMoresContds(DEFAULT_PAGE_LAYOUT), dialogueBreakContd: false } }
        : {}),
    };
    const json = doc(
      ...Array.from({ length: 26 }, () => block('action', 'Filler action.')),
      ...(mode === 'manual-break' || mode === 'template-break'
        ? [block('sceneHeading', 'INT. ROOM - DAY', { startsNewPage: mode === 'manual-break' })]
        : []),
      block('character', 'SARAH'),
      block('dialogue', Array.from({ length: 700 }, (_, i) => `word${i}`).join(' ')),
    );
    const previous = useFormattingTemplateStore.getState();
    const template = INDUSTRY_STANDARD_TEMPLATE;
    if (mode === 'template-break') {
      useFormattingTemplateStore.setState({
        templates: [
          { ...template, id: 'forced-scene', category: 'user', forceBreakBefore: ['sceneHeading'] },
        ],
        activeTemplateId: 'forced-scene',
      });
    }
    try {
      const result = computeBreaks(pmDoc(json), layout, activeTemplateHints());
      await exportPDF(json, 'Oversized speech', layout);
      expect(pageCount).toBe(result.pageCount);
      expect(result.breaks.every((b) => b.linesOnPage <= getPageMetrics(layout).linesPerPage)).toBe(
        true,
      );
      const sourceIndex = json.content!.length - 1;
      const text = json.content![sourceIndex].content![0].text!;
      for (const drawn of draws) {
        const match = /word\d+/.exec(drawn.text);
        if (!match) continue;
        const offset = text.indexOf(match[0]);
        const expected =
          result.breaks
            .filter(
              (b) =>
                b.nodeIndex < sourceIndex ||
                (b.nodeIndex === sourceIndex && (b.contentOffset ?? 0) <= offset),
            )
            .at(-1)?.pageNumber ?? 1;
        expect(drawn.page, match[0]).toBe(expected);
        expect(drawn.y).toBeLessThanOrEqual(layout.pageHeight * 72 - layout.bottomMargin);
      }
    } finally {
      useFormattingTemplateStore.setState({
        templates: previous.templates,
        activeTemplateId: previous.activeTemplateId,
      });
    }
  },
);

it('paginates dual dialogue after fragmented action using original node indices', async () => {
  const speech = (name: string) => ({
    type: 'dualDialogueColumn',
    content: [block('character', name), block('dialogue', `${name} speaks. `.repeat(300))],
  });
  const json = doc(
    block('action', 'A lengthy opening paragraph. '.repeat(500)),
    { type: 'dualDialogue', content: [speech('SARAH'), speech('JOHN')] },
    block('action', 'THE END.'),
  );
  const source = pmDoc(json);
  const result = computeBreaks(source, DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  await exportPDF(json, 'Combined', DEFAULT_PAGE_LAYOUT);
  expect(pageCount).toBe(result.pageCount);
  expect(result.breaks.some((b) => b.nodeIndex === 1 && b.dualRow !== undefined)).toBe(true);
  const { computePageBlocks } = await import('../editor/pagination');
  const preview = computePageBlocks(source, DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  expect(preview).toHaveLength(result.pageCount);
  expect(
    preview.flatMap((p) => p.blocks).filter((b) => b.typeName === 'dualDialogue').length,
  ).toBeGreaterThan(1);
});

it.each([1.25, 2])('keeps oversized speeches aligned with the editor at line spacing %s', async (lineSpacing) => {
  useFormattingTemplateStore.setState({
    templates: [{ ...INDUSTRY_STANDARD_TEMPLATE, id: 'line-spacing-stress', category: 'user', lineSpacing }],
    activeTemplateId: 'line-spacing-stress',
  });
  try {
    for (let seed = 0; seed < 12; seed++) {
      draws.length = 0;
      pageCount = 1;
      currentPage = 1;
      const json = doc(
        ...Array.from({ length: seed * 3 }, () => block('action', 'Filler action.')),
        block('sceneHeading', 'INT. ROOM - DAY'),
        block('character', 'SARAH'),
        block('dialogue', Array.from({ length: 300 + seed * 17 }, (_, i) => `word${i}`).join(' ')),
        block('action', 'After.'),
      );
      const source = pmDoc(json);
      const result = computeBreaks(source, DEFAULT_PAGE_LAYOUT, activeTemplateHints());
      await exportPDF(json, 'Stress', DEFAULT_PAGE_LAYOUT);
      expect(pageCount, `seed ${seed}`).toBe(result.pageCount);
      const index = source.childCount - 2;
      const text = source.child(index).textContent;
      for (const drawn of draws) {
        const match = /word\d+/.exec(drawn.text);
        if (!match) continue;
        const offset = text.indexOf(match[0]);
        const expected = result.breaks
          .filter((b) => b.nodeIndex < index || (b.nodeIndex === index && (b.contentOffset ?? 0) <= offset))
          .at(-1)?.pageNumber ?? 1;
        expect(drawn.page, `seed ${seed}: ${match[0]}`).toBe(expected);
      }
    }
  } finally {
    useFormattingTemplateStore.setState({ templates: [], activeTemplateId: null });
  }
});

it('keeps forty oversized speech stress scripts aligned with the editor', async () => {
  for (let seed = 0; seed < 40; seed++) {
    draws.length = 0;
    pageCount = 1;
    currentPage = 1;
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      pageHeight: 11.69,
      ...(seed % 4 === 0
        ? { moresContds: { ...resolveMoresContds(DEFAULT_PAGE_LAYOUT), dialogueBreakContd: false } }
        : {}),
    };
    const json = doc(
      ...Array.from({ length: seed % 35 }, () => block('action', 'Filler action.')),
      block('sceneHeading', 'INT. ROOM - DAY', { startsNewPage: seed % 3 === 0 }),
      block('character', 'SARAH'),
      block('dialogue', Array.from({ length: 520 + seed * 11 }, (_, i) => `word${i}`).join(' ')),
    );
    const source = pmDoc(json);
    const result = computeBreaks(source, layout, activeTemplateHints());
    await exportPDF(json, 'Stress', layout);
    expect(pageCount, `seed ${seed}`).toBe(result.pageCount);
    expect(
      result.breaks.every((b) => b.linesOnPage <= getPageMetrics(layout).linesPerPage),
      `seed ${seed}`,
    ).toBe(true);
    const index = source.childCount - 1;
    const text = source.child(index).textContent;
    for (const drawn of draws) {
      const match = /word\d+/.exec(drawn.text);
      if (!match) continue;
      const offset = text.indexOf(match[0]);
      const expected =
        result.breaks
          .filter(
            (b) =>
              b.nodeIndex < index || (b.nodeIndex === index && (b.contentOffset ?? 0) <= offset),
          )
          .at(-1)?.pageNumber ?? 1;
      expect(drawn.page, `seed ${seed}: ${match[0]}`).toBe(expected);
    }
  }
});

it.each(['manual', 'template', 'near-footer', 'no-labels'])(
  'keeps multi-paragraph oversized speech and continuation labels inside the page (%s)',
  async (mode) => {
    const previous = useFormattingTemplateStore.getState();
    if (mode === 'template') {
      useFormattingTemplateStore.setState({
        templates: [
          {
            ...INDUSTRY_STANDARD_TEMPLATE,
            id: 'forced-scene',
            category: 'user',
            forceBreakBefore: ['sceneHeading'],
          },
        ],
        activeTemplateId: 'forced-scene',
      });
    }
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      ...(mode === 'no-labels'
        ? { moresContds: { ...resolveMoresContds(DEFAULT_PAGE_LAYOUT), dialogueBreakContd: false } }
        : {}),
    };
    try {
      for (const filler of [1, 6, 26]) {
        for (const parenthetical of [false, true]) {
          draws.length = 0;
          pageCount = 1;
          currentPage = 1;
          const json = doc(
            ...Array.from({ length: filler }, () => block('action', 'Filler action.')),
            block('sceneHeading', 'INT. ROOM - DAY', { startsNewPage: mode === 'manual' }),
            block('character', 'SARAH'),
            block(
              'dialogue',
              Array.from(
                { length: 700 },
                (_, i) => `S${String(i).padStart(4, '0')}${i % 17 === 16 ? '.' : ''}`,
              ).join(' '),
            ),
            ...(parenthetical ? [block('parenthetical', '(quietly, then more urgently)')] : []),
            block(
              'dialogue',
              Array.from({ length: 120 }, (_, i) => `T${String(i).padStart(4, '0')}`).join(' '),
            ),
          );
          const source = pmDoc(json);
          const state = computeBreaks(source, layout, activeTemplateHints());
          await exportPDF(json, 'Multi-paragraph speech', layout);
          expect(pageCount, `${mode}, filler ${filler}`).toBe(state.pageCount);
          expect(
            state.breaks.every((b) => b.linesOnPage <= getPageMetrics(layout).linesPerPage),
          ).toBe(true);
          const bottom = layout.pageHeight * 72 - layout.bottomMargin;
          for (const draw of draws) {
            if (/S\d{4}|T\d{4}|SARAH|MORE|quietly/.test(draw.text)) {
              expect(draw.y, `${mode}: ${draw.text}`).toBeLessThanOrEqual(bottom);
            }
            const token = /[ST]\d{4}/.exec(draw.text)?.[0];
            if (!token) continue;
            const index = json.content!.findIndex((node) =>
              node.content?.some((n) => n.text?.includes(token)),
            );
            const offset = source.child(index).textContent.indexOf(token);
            const expected =
              state.breaks
                .filter(
                  (b) =>
                    b.nodeIndex < index ||
                    (b.nodeIndex === index && (b.contentOffset ?? 0) <= offset),
                )
                .at(-1)?.pageNumber ?? 1;
            expect(draw.page, token).toBe(expected);
          }
        }
      }
    } finally {
      useFormattingTemplateStore.setState({
        templates: previous.templates,
        activeTemplateId: previous.activeTemplateId,
      });
    }
  },
);

it('counts the continued cue when a following dialogue paragraph fills a complete page', async () => {
  const lines = getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage;
  const speech = Array.from({ length: lines }, (_, i) => `Exact line ${i}`).join('\n');
  const json = doc(
    block('character', 'SARAH'),
    block('dialogue', 'A long spoken sentence. '.repeat(700)),
    block('dialogue', speech),
  );
  const state = computeBreaks(pmDoc(json), DEFAULT_PAGE_LAYOUT, activeTemplateHints());
  await exportPDF(json, 'Full page dialogue', DEFAULT_PAGE_LAYOUT);
  expect(pageCount).toBe(state.pageCount);
  expect(state.breaks.every((turn) => turn.linesOnPage <= lines)).toBe(true);
  const bottom = DEFAULT_PAGE_LAYOUT.pageHeight * 72 - DEFAULT_PAGE_LAYOUT.bottomMargin;
  expect(
    draws
      .filter((draw) => /Exact line|SARAH|MORE/.test(draw.text))
      .every((draw) => draw.y <= bottom),
  ).toBe(true);
});

it.each(Array.from({ length: 150 }, (_, trial) => trial))(
  'keeps multi-paragraph speech shape %i within printable bounds',
  async (trial) => {
    draws.length = 0;
    pageCount = 1;
    currentPage = 1;
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      pageHeight: trial % 2 ? 11 : 11.69,
      moresContds: {
        ...resolveMoresContds(DEFAULT_PAGE_LAYOUT),
        dialogueBreakContd: trial % 4 !== 0,
      },
    };
    const speech = (prefix: string, length: number) =>
      Array.from(
        { length },
        (_, i) =>
          `${prefix}${String(i).padStart(4, '0')}${i % (7 + (trial % 19)) === 0 ? '.' : ''}`,
      ).join(' ');
    const firstLength = 500 + trial * 7;
    const secondLength = 50 + trial * 3;
    const json = doc(
      ...Array.from({ length: trial % 30 }, () => block('action', 'Filler action.')),
      block('sceneHeading', 'INT. ROOM - DAY', { startsNewPage: trial % 3 === 0 }),
      block('character', 'SARAH'),
      block('dialogue', speech('S', firstLength)),
      ...(trial % 2 ? [block('parenthetical', '(quietly)')] : []),
      block('dialogue', speech('T', secondLength)),
      ...(trial % 5 === 0
        ? [block('parenthetical', '(then)'), block('dialogue', speech('U', 90))]
        : []),
    );
    const source = pmDoc(json);
    const state = computeBreaks(source, layout, activeTemplateHints());
    await exportPDF(json, 'Speech shape sweep', layout);
    expect(pageCount, `trial ${trial}`).toBe(state.pageCount);
    expect(
      state.breaks.every((turn) => turn.linesOnPage <= getPageMetrics(layout).linesPerPage),
    ).toBe(true);
    const bottom = layout.pageHeight * 72 - layout.bottomMargin;
    const tokens: string[] = [];
    for (const draw of draws) {
      if (/SARAH|MORE|quietly|\(then\)|[STU]\d{4}/.test(draw.text)) {
        expect(draw.y, `trial ${trial}: ${draw.text}`).toBeLessThanOrEqual(bottom);
      }
      const matches = [...draw.text.matchAll(/[STU]\d{4}/g)].map((match) => match[0]);
      tokens.push(...matches);
      const token = matches[0];
      if (!token) continue;
      const index = json.content!.findIndex((node) =>
        node.content?.some((run) => run.text?.includes(token)),
      );
      const offset = source.child(index).textContent.indexOf(token);
      const expected =
        state.breaks
          .filter(
            (turn) =>
              turn.nodeIndex < index ||
              (turn.nodeIndex === index && (turn.contentOffset ?? 0) <= offset),
          )
          .at(-1)?.pageNumber ?? 1;
      expect(draw.page, `trial ${trial}: ${token}`).toBe(expected);
    }
    expect(tokens).toHaveLength(firstLength + secondLength + (trial % 5 === 0 ? 90 : 0));
    expect(new Set(tokens).size).toBe(tokens.length);
  },
);

describe('a script set at another font size (#270)', () => {
  const script = (): JSONContent => doc(
    ...Array.from({ length: 30 }, (_, s) => [
      tagged('sceneHeading', s * 4, 'INT. ROOM - DAY'),
      tagged('action', s * 4 + 1, 'Maria looks out of the window while the wind tugs at the curtains all night long.'),
      tagged('character', s * 4 + 2, 'MARIA'),
      tagged('dialogue', s * 4 + 3, 'We should leave before the storm gets any worse than this.'),
    ]).flat(),
  );
  const at = (fontSize: number): Layout => ({ ...DEFAULT_PAGE_LAYOUT, fontSize });
  const editorPageCount = (layout: Layout) =>
    computeBreaks(pmDoc(script()), layout, activeTemplateHints()).pageCount;

  it('runs to fewer pages when smaller and more when larger, as the writer expects', () => {
    const standard = editorPageCount(DEFAULT_PAGE_LAYOUT);
    expect(editorPageCount(at(8))).toBeLessThan(standard);
    expect(editorPageCount(at(18))).toBeGreaterThan(standard);
    expect(editorPageCount(at(24))).toBeGreaterThan(editorPageCount(at(18)));
  });

  it('is the same script at 12pt as with no size set', () => {
    expect(editorPageCount(at(12))).toBe(editorPageCount(DEFAULT_PAGE_LAYOUT));
  });

  it('holds fewer lines to a page when larger', () => {
    expect(getPageMetrics(at(18)).linesPerPage).toBeLessThan(getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage);
    expect(getPageMetrics(at(8)).linesPerPage).toBeGreaterThan(getPageMetrics(DEFAULT_PAGE_LAYOUT).linesPerPage);
  });

  it.each([8, 10, 14, 18, 24])('turns the page on the same element in the PDF at %ipt', async (size) => {
    const { disagree, pdf } = await bothWays(script(), at(size));
    expect(disagree).toEqual([]);
    expect(Math.max(...pdf)).toBe(editorPageCount(at(size)));
  });

  it('puts the font size back after an export, so the next one is at 12pt', async () => {
    await exportPDF(script(), 'Large', at(24));
    draws.length = 0; pageCount = 1; currentPage = 1;
    const { disagree } = await bothWays(script(), DEFAULT_PAGE_LAYOUT);
    expect(disagree).toEqual([]);
  });
});
