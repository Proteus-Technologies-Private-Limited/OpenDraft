import { describe, expect, it } from 'vitest';
import { layOutRtf, parseRtfScreenplay, readRtf } from './rtfImport';

/** A paragraph as a screenwriting app saves one: indents in twips from the left margin. */
const p = (text: string, props = '', before = 240) => `\\pard${props}\\sb${before} ${text}\\par\n`;
const rtf = (body: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fmodern Courier New;}}{\\colortbl;\\red0\\green0\\blue0;}`
  + `{\\info{\\title Ignored}}\\paperw12240\\paperh15840\\margl2160\\margr1440\\margt1440\\margb1440\n`
  + `{\\header \\pard\\qr 1.\\par}\\f0\\fs24\n${body}}`;

const script = rtf([
  p('THE LAST TRAIN', '\\qc'),
  p('Written by', '\\qc'),
  p('Ana Ruiz', '\\qc'),
  '\\page\n',
  p('INT. STATION PLATFORM - NIGHT'),
  p('Rain drums on the roof. MAYA (30s) waits alone, a ticket in her fist.'),
  p('MAYA', '\\li3168'),
  p('(to herself)', '\\li2304\\ri2880', 0),
  p('It\\rquote s late. Always late \\u8212? like him.', '\\li1440\\ri2160', 0),
  p('CUT TO:', '\\qr'),
  p('EXT. TRACKS - CONTINUOUS'),
  p('A light grows in the tunnel. Caf\\\'e9 sign flickers.'),
].join(''));

describe('reading RTF', () => {
  it('keeps the body text with its escapes and Unicode, and skips tables, info and headers', () => {
    const doc = readRtf(script);
    const texts = doc.paragraphs.map((para) => para.text);
    expect(texts).toContain('It’s late. Always late — like him.');
    expect(texts).toContain('A light grows in the tunnel. Café sign flickers.');
    expect(texts.join('\n')).not.toMatch(/Courier New|Ignored|^1\.$/m);
    expect(doc.marginLeft).toBe(2160);
    expect(doc.paragraphs.find((para) => para.text === 'MAYA')?.left).toBe(3168);
  });

  it('lays paragraphs out as printed: wrapped to their width, the break starting a new page', () => {
    const pages = layOutRtf(readRtf(script));
    expect(pages).toHaveLength(2);
    const action = pages[1].lines.filter((line) => line.segments[0].x === 108);
    // The long action line wraps at the right margin, 6in of Courier at 12pt.
    expect(action.every((line) => line.segments[0].xEnd <= 540)).toBe(true);
    expect(action.length).toBeGreaterThanOrEqual(3);
  });

  it('reads the elements from where they sit, with the title page from the first page', () => {
    const parsed = parseRtfScreenplay(script);
    const body = (parsed.doc.content ?? []).filter((node) => !String(node.type).startsWith('titlePage'));
    const text = (node: { content?: Array<{ text?: string }> }) => node.content?.map((c) => c.text).join('') ?? '';
    expect(body.map((node) => [node.type, text(node)])).toEqual([
      ['sceneHeading', 'INT. STATION PLATFORM - NIGHT'],
      ['action', 'Rain drums on the roof. MAYA (30s) waits alone, a ticket in her fist.'],
      ['character', 'MAYA'],
      ['parenthetical', '(to herself)'],
      ['dialogue', 'It’s late. Always late — like him.'],
      ['transition', 'CUT TO:'],
      ['sceneHeading', 'EXT. TRACKS - CONTINUOUS'],
      ['action', 'A light grows in the tunnel. Café sign flickers.'],
    ]);
    expect(parsed.title).toBe('THE LAST TRAIN');
  });

  it('takes leading tabs as indents, as a word processor lays them out', () => {
    const tabbed = rtf([
      p('INT. ROOM - DAY'),
      p('\\tab\\tab\\tab\\tab\\tab JO'),
      p('\\tab\\tab Hello there.', '', 0),
    ].join(''));
    const body = parseRtfScreenplay(tabbed).doc.content ?? [];
    expect(body.map((node) => node.type)).toEqual(['sceneHeading', 'character', 'dialogue']);
  });

  it('refuses a file that is not RTF', () => {
    expect(() => readRtf('INT. ROOM - DAY')).toThrow();
  });
});
