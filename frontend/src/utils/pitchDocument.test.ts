/**
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import type { CharacterProfile } from '../stores/editorStore';

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') { testWindow.atob = atob; testWindow.btoa = btoa; }

const { pitchCharacters, pitchDocumentPdf } = await import('./pitchDocument');
const { extractPdfPages } = await import('./pdfImport');

const el = (type: string, text: string): JSONContent => ({ type, content: [{ type: 'text', text }] });
const script: JSONContent = { type: 'doc', content: [
  el('sceneHeading', 'INT. DOME - NIGHT'),
  el('character', 'SAM'), el('dialogue', 'One.'),
  el('character', 'SAM'), el('dialogue', 'Two.'),
  el('character', 'ROSA'), el('dialogue', 'Three.'),
] };
const profile = (name: string, patch: Partial<CharacterProfile>): CharacterProfile => ({
  name, description: '', color: '', highlighted: false, gender: '', age: '', role: '', backstory: '', arc: '',
  speechPattern: '', vocabulary: '', verbalTics: '', sampleDialogue: '', images: [], ...patch,
});

const details = {
  title: 'Night Watch', author: 'A. Writer', genre: 'Drama', logline: 'A comet slows down, and only one astronomer notices.',
  comparables: '', synopsis: 'Maya watches the sky.\nThen the sky watches back.', bio: '', contact: 'a@example.com', representation: '',
};
const text = {
  writtenBy: (a: string) => `Written by ${a}`, story: 'The Story', logline: 'Logline', synopsis: 'Synopsis', glance: 'At a Glance',
  genre: 'Genre', length: 'Length', comparables: 'Comparable titles', characters: 'Characters', writer: 'About the writer',
  contact: 'Contact', representation: 'Representation', page: (n: number, t: number) => `${n} of ${t}`,
};
const pageText = async (bytes: Uint8Array) => (await extractPdfPages(bytes.slice().buffer as ArrayBuffer))
  .map((p) => p.lines.map((l) => l.segments.map((s) => s.text).join(' ')).join('\n'));

describe('pitch document', () => {
  it('puts leads first, then whoever speaks most, with a profile picture and plain text', () => {
    const chars = pitchCharacters(script, [
      profile('ROSA', { role: 'Lead', description: '<p>An <b>astronomer</b>.</p>', images: ['img1'] }),
      profile('MAYA', { arc: '<p>Learns to look up.</p>' }),
    ], (id) => `asset://${id}`);
    expect(chars.map((c) => c.name)).toEqual(['ROSA', 'SAM', 'MAYA']);
    expect(chars[0]).toMatchObject({ description: 'An astronomer.', imageUrl: 'asset://img1' });
    expect(chars[2].description).toBe('Learns to look up.');
  });

  it('lists a character once when the profile and the cue are spelled differently', () => {
    const doc: JSONContent = { type: 'doc', content: [
      el('character', 'SAM (YOUNG)'), el('dialogue', 'Hi.'), el('character', 'ROSA'), el('dialogue', 'Hey.'),
    ] };
    const chars = pitchCharacters(doc, [profile('Rosa', { role: 'Lead', images: ['r'] }), profile('SAM', { role: 'Supporting' })], (id) => id);
    expect(chars.map((c) => [c.name, c.role, c.imageUrl])).toEqual([['Rosa', 'Lead', 'r'], ['SAM', 'Supporting', null]]);
  });

  it('keeps Contact and Representation together, with their labels, after a long bio', async () => {
    const bio = Array.from({ length: 22 }, (_, i) => `Line ${i} of a long biography that goes on.`).join('\n');
    const pages = await pageText(await pitchDocumentPdf({
      details: { ...details, logline: '', synopsis: '', genre: '', bio, contact: 'a@example.com\n555 0100', representation: 'Agency\nAgent' },
      length: '', characters: [],
    }, text, async () => null));
    const last = pages[pages.length - 1];
    expect(last).toContain('CONTACT');
    expect(last).toContain('a@example.com');
    expect(last).toContain('REPRESENTATION');
    expect(last).toContain('Agent');
  });

  it('never splits short Contact and Representation onto two new pages, whatever room the bio leaves', async () => {
    // Each bio length leaves a different gap at the foot of the page; somewhere in
    // this range it is under the three lines a label wants but over the blocks' height.
    for (let n = 14; n <= 40; n++) {
      const bio = Array.from({ length: n }, (_, i) => `Line ${i} of a biography.`).join('\n');
      const pages = await pageText(await pitchDocumentPdf({
        details: { ...details, logline: '', synopsis: '', genre: '', bio, contact: 'a@example.com', representation: 'Agency' },
        length: '', characters: [],
      }, text, async () => null));
      const contact = pages.findIndex((p) => p.includes('CONTACT'));
      const representation = pages.findIndex((p) => p.includes('REPRESENTATION'));
      expect({ n, page: representation }).toEqual({ n, page: contact });
      expect(pages[contact]).toContain('a@example.com');
      expect(pages[contact]).toContain('Agency');
      // No page is left holding only one of them: the pair ends the document.
      expect({ n, page: contact }).toEqual({ n, page: pages.length - 1 });
    }
  });

  it('writes the cover, the story, the glance, characters and the writer, leaving out empty pages', async () => {
    const characters = pitchCharacters(script, [profile('ROSA', { role: 'Lead', description: 'An astronomer.' })], () => null);
    const pages = await pageText(await pitchDocumentPdf({ details, length: '3 pages · about 0:30', characters }, text, async () => null));
    expect(pages).toHaveLength(5);
    expect(pages[0]).toContain('Night Watch');
    expect(pages[0]).toContain('Written by A. Writer');
    expect(pages[1]).toContain('The Story');
    expect(pages[1]).toContain('Then the sky watches back.');
    expect(pages[2]).toContain('3 pages · about 0:30');
    expect(pages[2]).not.toContain('Comparable titles');
    expect(pages[3]).toContain('ROSA');
    expect(pages[3]).toContain('Lead');
    expect(pages[4]).toContain('a@example.com');
    expect(pages[4]).toContain('5 of 5');
  });

  it('has only a cover when there is nothing else to say', async () => {
    const bare = { ...details, logline: '', synopsis: '', genre: '', contact: '' };
    expect(await pageText(await pitchDocumentPdf({ details: bare, length: '', characters: [] }, text, async () => null))).toHaveLength(1);
  });
});
