/**
 * The script PDF is tagged: pdf.js reads back headings, paragraphs and
 * pictures in reading order, with page furniture left out — on sides and
 * behind a password too.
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

const { renderPDF } = await import('./pdfExporter');
const { markUntagged } = await import('./pdfTags');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

interface StructNode { role?: string; alt?: string; lang?: string; type?: string; children?: StructNode[] }
const flatten = (node: StructNode | null): StructNode[] =>
  node ? [node, ...(node.children ?? []).flatMap((c) => flatten(c))] : [];

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });

const script: JSONContent = {
  type: 'doc',
  attrs: {},
  content: [
    T('titlePage', 'Ferry', { field: 'title' }),
    T('titlePage', 'Written by Ana Lee', { field: 'author' }),
    T('newAct', 'ACT ONE'),
    T('sceneHeading', 'INT. HARBOUR - DAY', { sceneNumber: '1' }),
    T('action', 'Fog over the water.'),
    T('character', 'MAYA'),
    T('dialogue', 'Is that the last boat?'),
    T('dialogue', '¿Es el último barco?', { lang: 'es' }),
    // Enough to fill the page, so the next scene starts the one after.
    ...Array.from({ length: 30 }, (_, i) => T('action', `Line ${i + 1}.`)),
    T('sceneHeading', 'EXT. QUAY - NIGHT', { sceneNumber: '2' }),
    T('action', 'Rain.'),
  ],
};

let written = 0;
const open = async (options: Record<string, unknown>, password?: string, language?: string) => {
  const doc = language ? { ...script, _scriptProfile: { language } } : script;
  const { bytes } = await renderPDF(doc, 'Ferry', DEFAULT_PAGE_LAYOUT, { includeTitlePage: true, sceneNumbersVisible: true, tagged: true, ...options });
  if (process.env.OPENDRAFT_PDF_OUT) (await import('node:fs')).writeFileSync(`${process.env.OPENDRAFT_PDF_OUT}/${++written}.pdf`, bytes);
  return pdfjs.getDocument({ data: bytes, ...(password ? { password } : {}) }).promise;
};

const roles = async (doc: Awaited<ReturnType<typeof open>>, page: number) =>
  flatten(await (await doc.getPage(page)).getStructTree() as StructNode).map((n) => n.role).filter((r) => r && r !== 'Root');

const contentOf = async (doc: Awaited<ReturnType<typeof open>>, page: number) => {
  const items = (await (await doc.getPage(page)).getTextContent({ includeMarkedContent: true })).items as Array<{ type?: string; tag?: string; str?: string }>;
  const tagged: string[] = [];
  const skipped: string[] = [];
  let artifact = 0;
  let depth = 0;
  for (const item of items) {
    if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') {
      depth++;
      if (item.tag === 'Artifact') artifact = depth;
    } else if (item.type === 'endMarkedContent') {
      if (artifact === depth) artifact = 0;
      depth--;
    } else if (item.str?.trim()) {
      if (depth === 0) throw new Error(`untagged text: ${item.str}`);
      (artifact ? skipped : tagged).push(item.str.trim());
    }
  }
  return { tagged, skipped };
};

describe('tagged script PDF', () => {
  it('reads the title, acts and scenes as headings and the rest as paragraphs, and skips the page furniture', async () => {
    const doc = await open({});
    expect((await doc.getMarkInfo())?.Marked).toBe(true);
    expect(await roles(doc, 1)).toEqual(['Document', 'H1', 'P']);
    const page2 = await roles(doc, 2);
    expect(page2.slice(0, 7)).toEqual(['Document', 'H2', 'H3', 'P', 'P', 'P', 'P']);
    // A line marked as another language says so.
    const tree = flatten(await (await doc.getPage(2)).getStructTree() as StructNode);
    expect(tree.filter((n) => n.lang && n.role !== 'Document').map((n) => [n.role, n.lang])).toEqual([['P', 'es']]);
    expect(page2).not.toContain('H1');
    expect(await roles(doc, 3)).toEqual(expect.arrayContaining(['H3']));
    const two = await contentOf(doc, 2);
    expect(two.tagged.join(' ')).toContain('Is that the last boat?');
    // Scene numbers in the margins and the page number are artifacts; the heading says its number.
    expect(two.skipped).toEqual(expect.arrayContaining(['1']));
    const three = await contentOf(doc, 3);
    expect(three.skipped).toEqual(expect.arrayContaining(['2.']));
  });

  it('drops the pages sides leave out from the tree', async () => {
    const doc = await open({ includeTitlePage: false, pageSelection: { keep: (i: number) => i === script.content!.length - 1, crossOutOthers: true } });
    expect(doc.numPages).toBe(1);
    const kept = await contentOf(doc, 1);
    expect(kept.tagged).toEqual(expect.arrayContaining(['Rain.']));
    expect(kept.tagged).not.toContain('Fog over the water.');
  });

  it('is tagged behind a password too', async () => {
    const doc = await open({ security: { userPassword: 'hunter2' } }, 'hunter2');
    expect((await roles(doc, 2)).slice(0, 4)).toEqual(['Document', 'H2', 'H3', 'P']);
  });

  it('says the language the writer set', async () => {
    const doc = await open({ includeTitlePage: false }, undefined, 'en-GB');
    expect(((await doc.getMetadata()) as unknown as { info: Record<string, unknown> }).info.Language).toBe('en-GB');
  });

  it('is not tagged unless the writer turned it on', async () => {
    const doc = await open({ tagged: undefined });
    expect((await doc.getMarkInfo())?.Marked).toBeFalsy();
  });

  it('reads revision marks as decoration, not as part of the line', async () => {
    const revised: JSONContent = {
      type: 'doc', attrs: {},
      content: [{ type: 'action', content: [{ type: 'text', text: 'Changed line.', marks: [{ type: 'textStyle', attrs: { revision: 'Blue' } }] }] }],
    };
    const { bytes } = await renderPDF(revised, 'Ferry', DEFAULT_PAGE_LAYOUT, { tagged: true });
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    const { tagged, skipped } = await contentOf(doc, 1);
    expect(tagged).toEqual(['Changed line.']);
    expect(skipped).toContain('*');
  });

  it('is not tagged when pages are put two to a sheet, which keeps no structure', async () => {
    const doc = await open({ includeTitlePage: false, pageSelection: { keep: () => true, twoUp: true } });
    expect((await doc.getMarkInfo())?.Marked).toBeFalsy();
  });
});

describe('markUntagged', () => {
  it('wraps what no tag holds as an artifact and leaves tags alone', () => {
    expect(markUntagged(['0 g', 'BT (1.) Tj ET', '/P << /MCID 0 >> BDC', 'BT (Hi) Tj ET', 'EMC', '', '/Artifact BMC', 'x', 'EMC'])).toEqual([
      '/Artifact BMC', '0 g', 'BT (1.) Tj ET', 'EMC', '/P << /MCID 0 >> BDC', 'BT (Hi) Tj ET', 'EMC', '', '/Artifact BMC', 'x', 'EMC',
    ]);
  });
});
