import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
    // Matched as cues are: an extension such as (V.O.) or (CONT'D) is not part of the name.
    expect(castFor(contacts, "MAYA (V.O.)")?.name).toBe('Ana Ruiz');
    expect(uncastCharacters(contacts, ["TOM (CONT'D)", 'TOM', 'MAYA (O.S.)'])).toEqual(["TOM (CONT'D)"]);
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

  it('closes a quote after a dash', () => {
    expect(smartPunctuation('“Wait—', '"')).toEqual({ text: '”', replace: 0 });
    expect(smartPunctuation('‘Wait–', "'")).toEqual({ text: '’', replace: 0 });
    expect(smartPunctuation('well-', '"')).toEqual({ text: '”', replace: 0 });
  });

  it('opens a quote after a line break, or after a dash with no quote open', () => {
    expect(smartPunctuation('First line\n', '"')).toEqual({ text: '“', replace: 0 });
    expect(smartPunctuation('First line\n', "'")).toEqual({ text: '‘', replace: 0 });
    expect(smartPunctuation('He turns—', '"')).toEqual({ text: '“', replace: 0 });
    expect(smartPunctuation('“One.” Then—', '"')).toEqual({ text: '“', replace: 0 });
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
    { type: 'section', content: [{ type: 'text', text: 'ACT TWO OUTLINE' }] },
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
    expect(text).not.toContain('ACT TWO OUTLINE');
  });

  it('writes a standalone, escaped web page with a class per element', () => {
    const html = exportHtml(doc, 'Harbour <Lights>', options);
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<title>Harbour &lt;Lights&gt;</title>');
    expect(html).toContain('class="el-character"');
    expect(html).toContain('&lt;Of course&gt; &amp; so on.');
    expect(html).not.toContain('private note');
    expect(html).not.toContain('ACT TWO OUTLINE');
    // Scene numbers and title-page corners follow each line's own direction.
    expect(html).toContain('.scene-number{display:inline-block;margin-inline-start:-0.75in');
    expect(html).toContain('.title-corner{text-align:start}');
  });

  it('starts a new page where the template breaks', () => {
    const template = { ...INDUSTRY_STANDARD_TEMPLATE, forceBreakBefore: ['character'] };
    expect(exportPlainText(doc, { ...options, template })).toMatch(/\f\n {10,}MAYA/);
    expect(exportHtml(doc, 'T', { ...options, template })).toContain('class="el-character new-page"');
  });

  it('starts the script on one new page after the title page, even where the script breaks before its first element', () => {
    const template = { ...INDUSTRY_STANDARD_TEMPLATE, forceBreakBefore: ['sceneHeading'] };
    const titled: JSONContent = { ...doc, content: [{ type: 'titlePage', attrs: { field: 'title', tpTitle: 'Harbour' } }, ...doc.content!] };
    const text = exportPlainText(titled, { ...options, template });
    expect(text.match(/\f/g)).toHaveLength(1);
    expect(text).toMatch(/\f\n1\s+INT\. KITCHEN/);
  });

  it('keeps a centred heading centred when its number shows', () => {
    const rules = { ...INDUSTRY_STANDARD_TEMPLATE.rules, sceneHeading: { ...INDUSTRY_STANDARD_TEMPLATE.rules.sceneHeading, textAlign: 'center' as const } };
    const template = { ...INDUSTRY_STANDARD_TEMPLATE, rules };
    const unnumbered = exportPlainText(doc, { ...options, template, sceneNumbersVisible: false }).split('\n')[0];
    const numbered = exportPlainText(doc, { ...options, template }).split('\n')[0];
    expect(numbered.indexOf('INT.')).toBe(unnumbered.indexOf('INT.'));
    expect(numbered.trimStart()).toMatch(/^1\s+INT\./);
  });

  it('writes only known alignments and cases into the styles', () => {
    const action = { ...INDUSTRY_STANDARD_TEMPLATE.rules.action, textAlign: 'left}body{color:red' as never, textTransform: 'x;y' as never };
    const html = exportHtml(doc, 'T', { ...options, template: { ...INDUSTRY_STANDARD_TEMPLATE, rules: { ...INDUSTRY_STANDARD_TEMPLATE.rules, action } } });
    expect(html).not.toContain('color:red');
    expect(html).not.toContain('x;y');
  });

  it('widens the page to the widest element', () => {
    const html = exportHtml(doc, 'T', { ...options, leftMargin: 1 });
    expect(html).toContain('max-width:6.5in');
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
      [{ pos: 0, heading: 'INT. KITCHEN - NIGHT', number: '1', frames: [frame], shots: [] }],
      'Harbour Lights',
      { title: 'Storyboard', frame: (n) => `Frame ${n}`, missing: 'Missing', page: (n, t) => `${n}/${t}` },
      { load: async () => null },
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('embeds a font for text Helvetica cannot write, and loads a shared picture once', async () => {
    const testWindow = globalThis.window as unknown as Record<string, unknown>;
    if (typeof testWindow.atob !== 'function') Object.assign(testWindow, { atob, btoa });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      try {
        const file = readFileSync(join(process.cwd(), 'public', url));
        return { ok: true, arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) };
      } catch {
        return { ok: false };
      }
    }));
    const frame = (id: string) => ({ id, assetId: 'a', projectId: 'p', filename: null, caption: 'Общий план' });
    const load = vi.fn(async () => null);
    try {
      const bytes = await storyboardToPdf(
        [{ pos: 0, heading: 'ИНТ. КУХНЯ — НОЧЬ', number: '1', frames: [frame('f1'), frame('f2')], shots: [] }],
        'Тихий Дон',
        { title: 'Раскадровка', frame: (n) => `Кадр ${n}`, missing: 'Нет', page: (n, t) => `${n}/${t}` },
        { load },
      );
      const pdf = new TextDecoder('latin1').decode(bytes);
      expect(pdf).toMatch(/\/BaseFont\s*\/[A-Za-z+]*DejaVuSansMono/);
      const mapped = new Set([...pdf.matchAll(/<[0-9a-fA-F]+>\s*<([0-9a-fA-F]+)>/g)].map((m) => parseInt(m[1], 16)));
      for (const char of 'ИНТКУХРаскдовТихийДон') expect(mapped).toContain(char.codePointAt(0));
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('paints a Hebrew heading and caption from the right, as the script export does', async () => {
    const testWindow = globalThis.window as unknown as Record<string, unknown>;
    if (typeof testWindow.atob !== 'function') Object.assign(testWindow, { atob, btoa });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      try {
        const file = readFileSync(join(process.cwd(), 'public', url));
        return { ok: true, arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) };
      } catch {
        return { ok: false };
      }
    }));
    try {
      const frame = { id: 'f', assetId: 'a', projectId: 'p', filename: null, caption: 'שלום עולם' };
      const bytes = await storyboardToPdf(
        [{ pos: 0, heading: 'פנים', number: null, frames: [frame], shots: [] }],
        '', { title: 'Storyboard', frame: (n) => `${n}`, missing: '-', page: (n, t) => `${n}/${t}` },
        { load: async () => null },
      );
      const pdf = new TextDecoder('latin1').decode(bytes);
      const glyphs = new Map<number, string>();
      for (const section of pdf.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
        for (const pair of section[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
          glyphs.set(parseInt(pair[1], 16), String.fromCodePoint(parseInt(pair[2], 16)));
        }
      }
      const painted = [...pdf.matchAll(/<([0-9a-fA-F]+)>\s*Tj/g)]
        .map((m) => m[1].match(/.{4}/g)!.map((h) => glyphs.get(parseInt(h, 16)) ?? '').join('')).join('|');
      expect(painted).toContain('םינפ');
      expect(painted).toContain('םלוע םולש');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
