import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/react';
import { castFor, newContact, normalizeContacts, uncastCharacters } from './productionContacts';
import { smartPunctuation } from '../editor/smartPunctuation';
import { exportHtml, exportPlainText, wrapText } from './textExport';
import { fitPicture, storyboardToPdf } from './storyboardPdf';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';

describe('production contacts', () => {
  it('keeps only well-formed contacts and matches cast by character', () => {
    const maya = { ...newContact('cast', 'Maya'), name: 'Ana Ruiz' };
    const contacts = normalizeContacts([maya, { department: 'stunt' }, 'x', { ...newContact('crew', 'Director'), name: 'Lee' }]);
    expect(contacts).toHaveLength(2);
    expect(castFor(contacts, 'MAYA')?.name).toBe('Ana Ruiz');
    expect(uncastCharacters(contacts, ['MAYA', 'TOM'])).toEqual(['TOM']);
    expect(normalizeContacts(null)).toEqual([]);
  });
});

describe('smart punctuation', () => {
  it('curls quotes by what comes before them', () => {
    expect(smartPunctuation('', '"')).toEqual({ text: '“', replace: 0 });
    expect(smartPunctuation('She said ', '"')).toEqual({ text: '“', replace: 0 });
    expect(smartPunctuation('Hello', '"')).toEqual({ text: '”', replace: 0 });
    expect(smartPunctuation('don', "'")).toEqual({ text: '’', replace: 0 });
    expect(smartPunctuation('(', "'")).toEqual({ text: '‘', replace: 0 });
  });

  it('turns two hyphens into an em dash, once', () => {
    expect(smartPunctuation('wait-', '-')).toEqual({ text: '—', replace: 1 });
    expect(smartPunctuation('wait--', '-')).toBeNull();
    expect(smartPunctuation('wait', '-')).toBeNull();
    expect(smartPunctuation('x', 'a')).toBeNull();
  });
});

const el = (type: string, text: string, attrs?: Record<string, unknown>): JSONContent => ({ type, attrs, content: [{ type: 'text', text }] });
const doc: JSONContent = {
  type: 'doc',
  content: [
    el('sceneHeading', 'int. kitchen - night', { sceneNumber: '1' }),
    el('action', 'Maya opens the fridge. It is empty, apart from a single egg sitting in the door.'),
    el('character', 'Maya'),
    el('dialogue', 'Of course. <Of course> & so on.'),
    { type: 'note', content: [{ type: 'text', text: 'private note' }] },
  ],
};
const options = { template: INDUSTRY_STANDARD_TEMPLATE, leftMargin: 1.5, sceneNumbersVisible: true };

describe('plain text and web page export', () => {
  it('wraps at word boundaries and breaks overlong words', () => {
    expect(wrapText('one two three', 7)).toEqual(['one two', 'three']);
    expect(wrapText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('lays plain text out by the template', () => {
    const text = exportPlainText(doc, options);
    const lines = text.split('\n');
    expect(lines.find((l) => l.includes('INT. KITCHEN'))).toMatch(/^1\s+INT\. KITCHEN - NIGHT$/);
    expect(lines.find((l) => l.trim() === 'MAYA')).toMatch(/^ {10,}MAYA$/);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(70);
    expect(text).not.toContain('private note');
  });

  it('writes a standalone, escaped web page with a class per element', () => {
    const html = exportHtml(doc, 'Harbour <Lights>', options);
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<title>Harbour &lt;Lights&gt;</title>');
    expect(html).toContain('class="el-character"');
    expect(html).toContain('&lt;Of course&gt; &amp; so on.');
    expect(html).not.toContain('private note');
  });
});

describe('storyboard PDF', () => {
  it('fits a picture inside its box, centred', () => {
    expect(fitPicture(200, 100, 100, 100)).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(fitPicture(100, 200, 100, 100)).toEqual({ x: 25, y: 0, w: 50, h: 100 });
  });

  it('writes a PDF, with a placeholder for a missing picture', async () => {
    const testWindow = globalThis.window as unknown as Record<string, unknown>;
    if (typeof testWindow.atob !== 'function') Object.assign(testWindow, { atob, btoa });
    const frame = { id: 'f', assetId: 'a', projectId: 'p', filename: null, caption: 'Wide' };
    const bytes = await storyboardToPdf(
      [{ pos: 0, target: { pos: 0, sceneUid: null, shot: null }, heading: 'INT. KITCHEN - NIGHT', number: '1', frames: [frame], shots: [] }],
      'Harbour Lights',
      { title: 'Storyboard', frame: (n) => `Frame ${n}`, missing: 'Missing', page: (n, t) => `${n}/${t}` },
      { load: async () => null },
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });
});
