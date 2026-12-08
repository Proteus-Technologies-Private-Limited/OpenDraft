/**
 * Breakdown sheets: each scene's place, length, cast with costumes and tagged
 * elements, on a page of its own.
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

const { breakdownLayout, breakdownSheetDocument } = await import('./breakdownSheets');
const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_TIMING_OPTIONS } = await import('./scriptTiming');
const { DEFAULT_PAGE_LAYOUT, DEFAULT_TAG_CATEGORIES } = await import('../stores/editorStore');
const { jsonBlockText } = await import('./nodeText');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const T = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, ...(attrs ? { attrs } : {}), content: [{ type: 'text', text }] });
const INPUT = {
  doc: {
    type: 'doc',
    content: [
      T('sceneHeading', 'INT. HARBOUR OFFICE - DAY', {
        synopsis: 'Maya waits for news.',
        sceneDetails: { present: ['ELLEN'], costumes: { MAYA: [{ costumeId: 'coat', when: '' }] }, lookId: null, setting: 'Storm shutters closed' },
      }),
      { type: 'action', content: [{ type: 'text', text: 'Maya grips the ' }, { type: 'text', text: 'radio', marks: [{ type: 'productionTag', attrs: { tagId: 't1' } }] }, { type: 'text', text: '.' }] },
      T('character', 'MAYA'),
      T('dialogue', 'Where is he?'),
      T('sceneHeading', 'EXT. QUAY - NIGHT'),
      T('action', 'Fog.'),
    ],
  } as JSONContent,
  characterProfiles: [{ name: 'MAYA', costumes: [{ id: 'coat', name: 'Yellow raincoat', imageAssetId: null, notes: '' }] } as never],
  tags: [
    { id: 't1', categoryId: 'props', name: 'Radio', text: 'radio', notes: '', sceneId: null, elementType: 'action' },
    { id: 't2', categoryId: 'cast', name: 'MAYA', text: 'Maya', notes: '', sceneId: null, elementType: 'action' },
  ] as never,
  tagCategories: DEFAULT_TAG_CATEGORIES,
  timing: DEFAULT_TIMING_OPTIONS,
};

const lines = (doc: JSONContent) => (doc.content ?? []).map((n) => jsonBlockText(n));

describe('breakdown sheets', () => {
  it('gives each scene its place, length, synopsis, cast and what is tagged in it', () => {
    const doc = breakdownSheetDocument(INPUT, 'Harbour');
    const first = lines(doc).slice(0, lines(doc).indexOf('HARBOUR: BREAKDOWN SHEET', 1));
    expect(first).toEqual(expect.arrayContaining([
      'HARBOUR: BREAKDOWN SHEET',
      '1.  INT. HARBOUR OFFICE - DAY',
      'Int/Ext: INT.',
      'Location: HARBOUR OFFICE',
      'Time of day: DAY',
      'Synopsis: Maya waits for news.',
      'Setting: Storm shutters closed',
      'CAST',
      '• MAYA, wearing Yellow raincoat',
      '• ELLEN (not speaking)',
      'PROPS',
      '• Radio',
    ]));
    // Cast tags are the cast: not listed twice.
    expect(first.filter((l) => l.includes('MAYA')).length).toBe(1);
    expect(first.some((l) => /^Length \(pages · screen time\): 1\/8 · 0:\d\d$/.test(l))).toBe(true);
  });

  it('starts every sheet on a page of its own, and says when nothing is tagged', () => {
    const doc = breakdownSheetDocument(INPUT, 'Harbour');
    const titles = (doc.content ?? []).filter((n) => jsonBlockText(n) === 'HARBOUR: BREAKDOWN SHEET');
    expect(titles.map((n) => n.attrs?.startsNewPage === true)).toEqual([false, true]);
    expect(lines(doc).slice(-1)).toEqual(['Nothing tagged in this scene yet.']);
    // The first scene has a tagged prop, so it says nothing of the kind.
    expect(lines(doc).filter((l) => l === 'Nothing tagged in this scene yet.')).toHaveLength(1);
  });

  it('lists cast who never speak, as the Cast Report does, and a Cast tag counts as tagged', () => {
    const doc = breakdownSheetDocument({
      ...INPUT,
      doc: { type: 'doc', content: [
        T('sceneHeading', 'EXT. QUAY - NIGHT'),
        { type: 'action', content: [{ type: 'text', text: 'BOB', marks: [{ type: 'productionTag', attrs: { tagId: 'bob' } }] }, { type: 'text', text: ' waits in the fog.' }] },
      ] },
      tags: [{ id: 'bob', categoryId: 'cast', name: 'BOB', text: 'BOB', notes: '', sceneId: null, elementType: 'action' }] as never,
    }, 'Harbour');
    expect(lines(doc)).toContain('• BOB (not speaking)');
    expect(lines(doc)).not.toContain('Nothing tagged in this scene yet.');
  });

  it('finds a speaker’s costumes whatever the cue’s extension, with when each change happens, and counts a tag once in any case', () => {
    const doc = breakdownSheetDocument({
      ...INPUT,
      doc: { type: 'doc', content: [
        T('sceneHeading', 'INT. FERRY - DAY', { sceneDetails: { present: [], costumes: { SAM: [{ costumeId: 'coat', when: '' }, { costumeId: 'suit', when: 'after the fight' }] }, lookId: null, setting: '' } }),
        T('character', 'SAM (YOUNG)'), T('dialogue', 'Hi.'),
        // Named in the action too: still the one SAM, speaking, not a second SAM who doesn't.
        { type: 'action', content: [{ type: 'text', text: 'SAM', marks: [{ type: 'productionTag', attrs: { tagId: 'sam' } }] }, { type: 'text', text: ' sits.' }] },
        { type: 'action', content: [{ type: 'text', text: 'gun', marks: [{ type: 'productionTag', attrs: { tagId: 'g1' } }] }, { type: 'text', text: ' and ' }, { type: 'text', text: 'Gun', marks: [{ type: 'productionTag', attrs: { tagId: 'g2' } }] }] },
      ] },
      characterProfiles: [{ name: 'SAM', costumes: [{ id: 'coat', name: 'Coat' }, { id: 'suit', name: 'Suit' }] } as never],
      tags: [
        { id: 'sam', categoryId: 'cast', name: 'SAM', text: 'SAM', notes: '', sceneId: null, elementType: 'action' },
        { id: 'g1', categoryId: 'props', name: 'Gun', text: 'gun', notes: '', sceneId: null, elementType: 'action' },
        { id: 'g2', categoryId: 'props', name: 'gun', text: 'Gun', notes: '', sceneId: null, elementType: 'action' },
      ] as never,
    }, 'Harbour');
    expect(lines(doc)).toContain('• SAM (YOUNG), wearing Coat, Suit (after the fight)');
    expect(lines(doc).some((l) => l.includes('not speaking'))).toBe(false);
    expect(lines(doc).filter((l) => /^• gun$/i.test(l))).toHaveLength(1);
  });

  it('prints one page a scene, without the script’s header', async () => {
    const layout = breakdownLayout({ ...DEFAULT_PAGE_LAYOUT, headerContent: { left: '', center: 'DRAFT', right: '{page}.' } });
    const { bytes } = await renderPDF(breakdownSheetDocument(INPUT, 'Harbour'), 'B', layout, { includeTitlePage: false });
    const pdf = await pdfjs.getDocument({ data: bytes }).promise;
    expect(pdf.numPages).toBe(2);
    const text = (await (await pdf.getPage(2)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' ');
    expect(text).toContain('EXT. QUAY - NIGHT');
    expect(text).not.toContain('DRAFT');
  });
});
