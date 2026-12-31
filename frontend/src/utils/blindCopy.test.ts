/**
 * Export PDF's blind copy: the writer off the title page, header, footer, file
 * name and file properties, and the lines of the script that still name them.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const { buildTitlePageBlocks } = await import('./titlePageBlocks');
const { blindDocument, blindFrontPages, blindTitle, blindWriter, namesLeft, titleNames } = await import('./blindCopy');
const { anonymousLayout } = await import('./submissionPackage');
const { bandWithoutWriter, namesInStory, namesWriter, writersIn } = await import('./writerNames');
const { renderPDF } = await import('./pdfExporter');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const JANE = { author: 'Jane Doe', contact: 'London\njane@example.com\n555 0100' };
const script = (body: JSONContent[], page: Record<string, string> = {}): JSONContent => ({
  type: 'doc',
  content: [
    ...(buildTitlePageBlocks({ tpTitle: 'Harbour Light', tpWrittenBy: 'Jane Doe', tpContact: JANE.contact, tpCopyright: '© 2026 Jane Doe', ...page }, DEFAULT_PAGE_LAYOUT) as JSONContent[]),
    ...body,
  ],
});

describe('the writers in a credit', () => {
  it('are found one by one, without the credit, the source or a suffix', () => {
    expect(writersIn('Jane Doe & Sam Roe')).toEqual(['Jane Doe', 'Sam Roe']);
    expect(writersIn('Written by\nJane Doe and Sam Roe')).toEqual(['Jane Doe', 'Sam Roe']);
    expect(writersIn('Screenplay by Jane Doe, based on the novel by Ann Lee')).toEqual(['Jane Doe']);
    expect(writersIn('Martin King, Jr.')).toEqual(['Martin King']);
    expect(writersIn('José Ortega y Gasset')).toEqual(['José Ortega y Gasset']);
    expect(writersIn('王伟')).toEqual(['王伟']);
    expect(writersIn('J')).toEqual([]);
  });

  it('match as whole words, whatever the case, apostrophe or spacing', () => {
    expect(namesWriter('The Annual', ['Ann'])).toBe(false);
    expect(namesWriter('(ANN) waves', ['Ann'])).toBe(true);
    expect(namesWriter('Zoë’s', ['Zoë'])).toBe(true);
    expect(namesWriter('SEAN O’NEIL', ["Sean O'Neil"])).toBe(true);
    expect(namesWriter('Jane\u00a0Doe', ['Jane Doe'])).toBe(true);
    expect(namesWriter('作者王伟的剧本', ['王伟'])).toBe(true);
    expect(namesWriter('Anything', [])).toBe(false);
  });

  it('looks in the story for contact lines that could only be the writer’s', () => {
    expect(namesInStory(JANE)).toEqual(['Jane Doe', 'jane@example.com', '555 0100']);
  });
});

describe('taking the writer out of a line', () => {
  it('keeps the other parts of a running head, and the page number', () => {
    expect(bandWithoutWriter('Doe / {title} / {page}', JANE)).toBe('{title} / {page}');
    expect(bandWithoutWriter('{title} - Jane Doe - {page}', JANE)).toBe('{title} - {page}');
    expect(bandWithoutWriter('by Jane Doe {page}', JANE)).toBe('{page}');
    expect(bandWithoutWriter('Jane Doe', JANE)).toBe('');
    expect(bandWithoutWriter('{title} / {page}', JANE)).toBe('{title} / {page}');
    expect(bandWithoutWriter('King / {page}', { author: 'Martin King Jr.', contact: '' })).toBe('{page}');
    expect(bandWithoutWriter('https://jane.example/me {page}', { author: '', contact: 'https://jane.example/me' })).toBe('{page}');
  });

  it('cleans a title, falling back to the title page’s', () => {
    const doc = script([]);
    expect(blindTitle('Harbour - Jane Doe', doc, JANE)).toBe('Harbour');
    expect(blindTitle('Jane Doe', doc, JANE)).toBe('Harbour Light');
    // A surname alone may be a character's: "Doe" stays in a title.
    expect(blindTitle('Doe Season', doc, JANE)).toBe('Doe Season');
    expect(blindTitle('Harbour by Jane Doe', doc, JANE)).toBe('Harbour');
    expect(blindTitle('Harbour - Written by Jane Doe', doc, JANE)).toBe('Harbour');
    expect(blindTitle('Harbour written by Jane Doe', doc, JANE)).toBe('Harbour');
    expect(blindTitle('Harbour - Jane Doe & Sam Roe', doc, { author: 'Jane Doe, Sam Roe', contact: '' })).toBe('Harbour');
  });

  it('never wipes a title that only shares a word with the contact details', () => {
    const doc = script([], { tpTitle: '' });
    expect(blindTitle('London Calling', doc, JANE)).toBe('London Calling');
    expect(blindTitle('London', doc, JANE)).toBe('London');
    expect(titleNames('London Calling', JANE)).toBe(false);
    const line = (field: string, text: string) => T('titlePage', text, { field, tpCustom: true });
    const page = blindDocument({ type: 'doc', content: [line('title', 'LONDON'), line('note', 'London, 1890'), line('note', 'London')] }, JANE, DEFAULT_PAGE_LAYOUT);
    expect(page.content?.map((n) => n.content?.[0]?.text ?? '')).toEqual(['LONDON', 'London, 1890', '']);
  });

  it('keeps a title that is nothing without the name, and says it names the writer', () => {
    const doc = script([], { tpTitle: '' });
    for (const title of ['Jane Doe', 'Being Jane Doe']) {
      expect(blindTitle(title, doc, JANE)).toBe(title);
      expect(titleNames(title, JANE)).toBe(true);
    }
    expect(blindTitle('Being Jane Doe', script([]), JANE)).toBe('Harbour Light');
  });

  it('takes only the name out of a header', () => {
    const KING = { author: 'Martin King', contact: 'London\njane@example.com' };
    expect(bandWithoutWriter('{title} by Jane Doe', JANE)).toBe('{title}');
    expect(bandWithoutWriter('HARBOUR by Jane Doe / {page}', JANE)).toBe('HARBOUR / {page}');
    expect(bandWithoutWriter('{title} (Jane Doe) {page}', JANE)).toBe('{title} {page}');
    expect(bandWithoutWriter('© 2026 Jane Doe', JANE)).toBe('');
    expect(bandWithoutWriter('Jane Doe and Sam Roe - {page}', { author: 'Jane Doe & Sam Roe', contact: '' })).toBe('{page}');
    expect(bandWithoutWriter('Jane Doe Sam Roe', { author: 'Jane Doe & Sam Roe', contact: '' })).toBe('');
    expect(bandWithoutWriter('LONDON CALLING', KING)).toBe('LONDON CALLING');
    expect(bandWithoutWriter('KING OF THE HILL / {page}', KING)).toBe('KING OF THE HILL / {page}');
    expect(bandWithoutWriter('KING / KING OF THE HILL / London', KING)).toBe('KING OF THE HILL');
    expect(bandWithoutWriter('M. King {page}', KING)).toBe('{page}');
  });

  it('finds a surname of two letters in a header', () => {
    const NG = { author: 'Amy Ng', contact: '' };
    expect(bandWithoutWriter('Ng / {title} / {page}', NG)).toBe('{title} / {page}');
    expect(bandWithoutWriter('NG', NG)).toBe('');
    expect(bandWithoutWriter('Ngaio / {page}', NG)).toBe('Ngaio / {page}');
  });
});

describe('who a blind copy leaves out', () => {
  it('joins the project’s writer to the title page’s', () => {
    expect(blindWriter(script([]), { author: 'J. D. Smith', contact: '555 0100' })).toEqual({
      author: 'J. D. Smith, Jane Doe', contact: '555 0100\nLondon\njane@example.com',
    });
    expect(blindWriter(script([]), { author: 'JANE DOE', contact: '' }).author).toBe('JANE DOE');
  });

  it('reads a title page designed line by line', () => {
    const doc: JSONContent = { type: 'doc', content: [
      T('titlePage', 'HARBOUR', { field: 'title', tpCustom: true }),
      T('titlePage', 'by Jane Doe', { field: 'author', tpCustom: true }),
      T('titlePage', 'jane@example.com', { field: 'contact', tpCustom: true }),
    ] };
    expect(blindWriter(doc, { author: '', contact: '' })).toEqual({ author: 'Jane Doe', contact: 'jane@example.com' });
  });

  it('blanks the actor where the writer plays a part', () => {
    const pages = [{ title: 'Cast', columns: [{ rows: [{ text: 'MAYA', value: 'Jane Doe', leader: true }, { text: 'TOM', value: 'Jack London', leader: true }] }] }];
    expect(blindFrontPages(pages, JANE)[0].columns[0].rows).toEqual([
      { text: 'MAYA', value: undefined, leader: false }, { text: 'TOM', value: 'Jack London', leader: true },
    ]);
  });
});

describe('where the script still names the writer', () => {
  const left = (doc: JSONContent) => namesLeft(blindDocument(doc, JANE, DEFAULT_PAGE_LAYOUT), JANE);

  it('lists the lines by scene, and leaves out the title page it cleaned', () => {
    expect(left(script([
      T('action', 'A film by JANE DOE.'),
      T('sceneHeading', 'EXT. LONDON - DAY'),
      T('action', 'Doe eyes. Rain.'),
      T('sceneHeading', 'INT. OFFICE - DAY'),
      { type: 'dualDialogue', content: [{ type: 'dualDialogueColumn', content: [T('dialogue', 'Call 555 0100.'), T('dialogue', 'No.')] }] },
    ]))).toEqual([
      { scene: null, titlePage: false, text: 'A film by JANE DOE.' },
      { scene: 1, titlePage: false, text: 'Call 555 0100.' },
    ]);
  });

  it('leaves out lines that never print', () => {
    expect(left(script([T('note', 'Jane Doe to check'), T('section', 'Jane Doe act')]))).toEqual([]);
  });

  it('says when the title itself has the name in it', () => {
    expect(left(script([], { tpTitle: 'The Jane Doe Story' }))).toEqual([{ scene: null, titlePage: true, text: 'The Jane Doe Story' }]);
  });
});

describe('the PDF', () => {
  it('has the writer nowhere: pages, header, footer, file name or properties', async () => {
    const layout = {
      ...DEFAULT_PAGE_LAYOUT,
      headerContent: { left: 'Doe / {title}', center: '', right: '{page}.' },
      footerContent: { left: 'jane@example.com', center: '', right: '' },
      headerStartPage: 1,
      footerStartPage: 1,
    };
    const doc = script([T('sceneHeading', 'INT. HOUSE - DAY'), T('action', 'Rain.')]);
    const read = async (d: JSONContent, l: typeof layout, title: string) => {
      const { bytes, filename } = await renderPDF(d, title, l, { documentTitle: title });
      const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: false }).promise;
      let text = '';
      for (let i = 1; i <= pdf.numPages; i++) {
        text += (await (await pdf.getPage(i)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' ');
      }
      return `${filename}\n${JSON.stringify((await pdf.getMetadata()).info)}\n${text}`;
    };
    const named = /Doe|jane@|555 0100/i;
    const ordinary = await read(doc, layout, 'Harbour - Jane Doe');
    expect(ordinary).toMatch(/"Author":"Jane Doe"/);
    expect(ordinary).toContain('jane@example.com');

    const blind = await read(blindDocument(doc, JANE, layout), anonymousLayout(layout, JANE), blindTitle('Harbour - Jane Doe', doc, JANE));
    expect(blind).not.toMatch(named);
    expect(blind).not.toContain('"Author"');
    expect(blind).toContain('Harbour');
    expect(blind).toContain('Rain.');
  });
});
