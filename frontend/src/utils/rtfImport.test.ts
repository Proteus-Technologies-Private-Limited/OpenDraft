import { describe, expect, it } from 'vitest';
import { layOutRtf, parseRtfScreenplay, readRtf } from './rtfImport';
import { fd, finalDraftRtf, longAction } from '../test/fixtures/finalDraftRtf';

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

  const texts = (source: string) => readRtf(source).paragraphs.map((para) => para.text);

  it('drops a \\u character\'s fallback only inside its own group', () => {
    expect(texts(rtf('\\pard {\\uc2 \\u8212}xy\\par\n'))).toEqual(['—xy']);
    expect(texts(rtf('\\pard \\uc1\\u8212\\\'97 after\\par\n'))).toEqual(['— after']);
  });

  it('decodes a double-byte code page two bytes at a time, an ASCII trail byte included', () => {
    const japanese = `{\\rtf1\\ansi\\ansicpg932\\deff0 \\pard \\'82\\'a0\\'82\\'a2 \\'83\\\\\\par\n}`;
    expect(texts(japanese)).toEqual(['あい ソ']);
  });

  it('reads bytes written as is in the document\'s code page', () => {
    expect(texts(rtf('\\pard Café \u0093yes\u0094\\par\n'))).toEqual(['Café “yes”']);
  });

  it('leaves out hidden text, binary data and the stylesheet\'s names', () => {
    const source = rtf('\\pard Seen{\\v  hidden} too{\\pict\\bin5 a{}\\b}.\\par\n');
    expect(texts(source)).toEqual(['Seen too.']);
  });

  it('makes each table cell a paragraph, so side-by-side speeches do not run together', () => {
    expect(texts(rtf('\\trowd\\cellx4000\\cellx8000\\pard\\intbl MAYA\\cell SAM\\cell\\row\n'))).toEqual(['MAYA', 'SAM']);
  });

  it('takes a paragraph\'s indents and capitals from its style', () => {
    const styled = `{\\rtf1\\ansi{\\stylesheet{\\s0 Normal;}{\\s3\\li3168\\caps\\sbasedon0 Character;}}\\margl2160 `
      + `\\pard\\plain\\s3 maya\\par\n\\pard\\plain\\s3\\li2880 sam\\par\n}`;
    const paragraphs = readRtf(styled).paragraphs;
    expect(paragraphs.map((para) => [para.text, para.left])).toEqual([['MAYA', 3168], ['SAM', 2880]]);
  });

  it('reads the file\'s bytes, not UTF-8 text', () => {
    const source = rtf(p('INT. CAFÉ - DAY'));
    const raw = Uint8Array.from(source, (ch) => ch.charCodeAt(0));
    const body = parseRtfScreenplay(raw.buffer).doc.content ?? [];
    expect(body.some((node) => JSON.stringify(node).includes('CAFÉ'))).toBe(true);
  });

  // The file as the importer reads it: each byte one character.
  const asBytes = (text: string) => String.fromCharCode(...new TextEncoder().encode(text));

  it('reads Windows-1252 quotes the same in every JavaScript engine', () => {
    expect(texts(rtf('\\pard \u0091a\u0092 \u0080 \u0085\\par\n'))).toEqual(['‘a’ € …']);
  });

  it('reads UTF-8, named as code page 65001 or not named at all', () => {
    expect(texts(asBytes('{\\rtf1\\ansi\\ansicpg65001 \\pard Café “yes”\\par\n}'))).toEqual(['Café “yes”']);
    expect(texts(asBytes('{\\rtf1\\ansi \\pard Café\\par\n}'))).toEqual(['Café']);
  });

  it('reads \\\'xx escapes in the code page, even in a file that names none', () => {
    // É and ’ together are also valid UTF-8 (U+0252), so only the whole file can say UTF-8.
    expect(texts('{\\rtf1\\ansi \\pard JOS\\\'c9\\\'92S car. \\\'c7\\\'a9\\par\n}')).toEqual(['JOSÉ’S car. Ç©']);
    // Written as is in a UTF-8 file, beside an escape in the code page.
    expect(texts(asBytes('{\\rtf1\\ansi \\pard Café \\\'93yes\\\'94\\par\n}'))).toEqual(['Café “yes”']);
    // Bytes written as is in a file that is not UTF-8 as a whole are in the code page too.
    expect(texts('{\\rtf1\\ansi \\pard JOS\xc9\x92S caf\xe9\\par\n}')).toEqual(['JOSÉ’S café']);
  });

  it('reads the Mac\'s code page', () => {
    const quoted = '\\\'d2yes\\\'d3 it\\\'d5s';
    expect(texts(`{\\rtf1\\mac \\pard ${quoted}\\par\n}`)).toEqual(['“yes” it’s']);
    expect(texts(`{\\rtf1\\ansi\\ansicpg10000 \\pard ${quoted}\\par\n}`)).toEqual(['“yes” it’s']);
  });

  it('starts a style from the one it is based on', () => {
    const styled = `{\\rtf1\\ansi{\\stylesheet{\\s1\\li2880\\caps Dialogue;}{\\s2\\ri1440\\sbasedon1 Dialogue narrow;}}\\margl2160 `
      + `\\pard\\plain\\s2 more\\par\n}`;
    const [para] = readRtf(styled).paragraphs;
    expect([para.text, para.left, para.right]).toEqual(['MORE', 2880, 1440]);
  });

  it('keeps a style\'s own settings over its parent\'s, even when they are the defaults', () => {
    const styled = `{\\rtf1\\ansi{\\stylesheet{\\s1\\li2880\\caps\\fs20 Dialogue;}{\\s2\\li0\\caps0\\fs24\\sbasedon1 Action;}}\\margl2160 `
      + `\\pard\\plain\\s2 plain\\par\n}`;
    const [para] = readRtf(styled).paragraphs;
    expect([para.text, para.left, para.size]).toEqual(['plain', 0, 12]);
  });

  it('drops the whole double-byte fallback of a \\u character, even when \\uc1 counts it as one', () => {
    const japanese = `{\\rtf1\\ansi\\ansicpg932 \\pard \\uc1\\u12354\\'82\\'a0\\u12356\\'82\\'a2 end\\par\n}`;
    expect(texts(japanese)).toEqual(['あい end']);
  });
});

describe('a Final Draft export', () => {
  type Node = { type?: string; attrs?: Record<string, unknown>; content?: Array<{ text?: string }> };
  const body = (rtf: string) => (parseRtfScreenplay(rtf).doc.content ?? []) as Node[];
  const text = (node: Node) => (node.content ?? []).map((c) => c.text ?? '').join('');
  const kinds = (rtf: string) => body(rtf).map((node) => [node.type, text(node)]);

  it('keeps each action paragraph whole, at either right indent', () => {
    const nodes = body(finalDraftRtf(fd.action(longAction(1), 720), fd.action(longAction(2), 1100), fd.action(longAction(3), 720)));
    expect(nodes.map((node) => [node.type, text(node)])).toEqual([1, 2, 3].map((n) => ['action', longAction(n)]));
  });

  it('reads a cue typed in mixed case, and leaves a parenthetical as typed', () => {
    expect(kinds(finalDraftRtf(
      fd.heading('iNT. control room - night'),
      fd.cue('Technician'), fd.paren('(beat)'), fd.dialogue('Take a look at this.'),
      fd.cue("Supervisor (CONT'D)"), fd.dialogue('What is it?'),
    ))).toEqual([
      ['sceneHeading', 'INT. CONTROL ROOM - NIGHT'],
      ['character', 'TECHNICIAN'], ['parenthetical', '(beat)'], ['dialogue', 'Take a look at this.'],
      ['character', 'SUPERVISOR'], ['dialogue', 'What is it?'],
    ]);
  });

  it('reads a cue the writer typed with the action\'s settings', () => {
    expect(kinds(finalDraftRtf(
      fd.cue('Max'), fd.dialogue('Look at the walls.'),
      fd.actionThenCue('Lex walks up behind him.', 'LEX'), fd.dialogue('Recognise these?'),
    ))).toEqual([
      ['character', 'MAX'], ['dialogue', 'Look at the walls.'],
      ['action', 'Lex walks up behind him.'], ['character', 'LEX'], ['dialogue', 'Recognise these?'],
    ]);
  });

  it('keeps a centred title card centred, and right-aligned transitions as transitions', () => {
    const nodes = body(finalDraftRtf(fd.action('The blades come down.'), fd.transition('SMASH CUT TO:'), fd.card('A Title', 'The Subtitle'),
      fd.transition('CUT TO BLACK:')));
    expect(nodes.map((node) => [node.type, text(node), node.attrs?.textAlign ?? null])).toEqual([
      ['action', 'The blades come down.', null],
      ['transition', 'SMASH CUT TO:', null],
      ['action', 'A Title', 'center'],
      ['action', 'The Subtitle', 'center'],
      ['transition', 'CUT TO BLACK:', null],
    ]);
  });

  it('carries a paragraph over a page break, and keeps every cue on the page of its speech', () => {
    const parts: string[] = [fd.heading('ext. compound - day')];
    for (let n = 1; n <= 60; n++) {
      parts.push(fd.action(longAction(n), n % 2 ? 720 : 1100));
      parts.push(fd.cue(n % 3 ? 'Miller' : 'Lex'), fd.dialogue(`Line ${n}, and a second sentence to make it run on a little.`));
    }
    const pages = layOutRtf(readRtf(finalDraftRtf(...parts)));
    expect(pages.length).toBeGreaterThan(5);
    const nodes = body(finalDraftRtf(...parts));
    expect(nodes.filter((node) => node.type === 'action').map(text)).toEqual(Array.from({ length: 60 }, (_, i) => longAction(i + 1)));
    nodes.forEach((node, i) => {
      if (node.type === 'character') expect(nodes[i + 1]?.type).toBe('dialogue');
      if (node.type === 'dialogue') expect(['character', 'parenthetical', 'dialogue']).toContain(nodes[i - 1]?.type);
    });
    expect(nodes.filter((node) => node.type === 'character')).toHaveLength(60);
  });
});

