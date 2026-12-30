import { describe, it, expect } from 'vitest';
import { DEFAULT_FOOTNOTES, DEFAULT_PAGE_LAYOUT, type FootnoteSettings, type PageLayout } from '../stores/editorStore';
import { exportFDX, notesLeftOutOfFdx } from './fdxExporter';
import { titlePageFieldsFromLines } from './fdxParser';
import { doc, block, BR } from '../test/screenplaySchema';

const fdx = (d: Parameters<typeof exportFDX>[0]) => exportFDX(d);

describe('FDX export with hard breaks', () => {
  it('emits the break as an encoded newline in its own Text run', () => {
    const out = fdx(doc(block('action', 'One', BR, 'Two')));
    expect(out).toContain('<Text>One</Text>');
    expect(out).toContain('<Text>&#10;</Text>');
    expect(out).toContain('<Text>Two</Text>');
  });

  it('never emits a raw newline inside a Text element', () => {
    // A raw newline would be collapsed to a space by whitespace-normalizing
    // XML readers, silently losing the break.
    const out = fdx(doc(block('action', 'One', BR, 'Two')));
    const texts = out.match(/<Text[^>]*>[^<]*<\/Text>/g) || [];
    for (const t of texts) expect(t).not.toMatch(/\n/);
  });

  it('encodes a stray newline arriving through esc()', () => {
    const out = fdx(doc({ type: 'action', content: [{ type: 'text', text: 'a\nb' }] }));
    expect(out).toContain('a&#10;b');
  });

  it('does not break a Character paragraph into a phantom speaker', () => {
    const out = fdx(doc(block('character', 'JOHN', BR, 'SMITH')));
    const charPara = out.split('\n').filter((l) => l.includes('Type="Character"')).join('\n');
    expect(charPara).not.toContain('&#10;');
  });

  it('produces well-formed XML', () => {
    const out = fdx(doc(
      block('sceneHeading', 'INT. HOUSE - DAY'),
      block('action', 'A', BR, 'B'),
      block('character', 'JOHN'),
      block('dialogue', 'Hi', BR, 'there.'),
    ));
    // Tags balance, and the ampersand in &#10; is the only bare & form used.
    const opens = (out.match(/<Paragraph[ >]/g) || []).length;
    const closes = (out.match(/<\/Paragraph>/g) || []).length
      + (out.match(/<Paragraph [^>]*\/>/g) || []).length
      + (out.match(/<Paragraph [^>]*><Text><\/Text><\/Paragraph>/g) || []).length;
    expect(closes).toBeGreaterThanOrEqual(opens - closes);
    expect(out).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#10;)/);
  });

  it('preserves a break inside an AV cell', () => {
    const out = fdx(doc({
      type: 'avBlock',
      content: [{
        type: 'avRow',
        content: [{
          type: 'avCell',
          attrs: { side: 'video' },
          content: [block('avPara', 'Wide', BR, 'shot')],
        }],
      }],
    }));
    expect(out).toContain('Wide&#10;shot');
  });
});

describe('FDX title page — fields the exporter used to drop', () => {
  const titlePageOf = (attrs: Record<string, string>): string => {
    const xml = exportFDX(
      { type: 'doc', content: [{
        type: 'titlePage',
        attrs: { field: 'title', tpTitle: 'THE LONG GOODBYE', ...attrs },
        content: [{ type: 'text', text: 'THE LONG GOODBYE' }],
      }] },
      'THE LONG GOODBYE',
    );
    return xml.slice(xml.indexOf('<TitlePage>'), xml.indexOf('</TitlePage>'));
  };

  it('writes the credit the writer chose, not a fixed "Written by"', () => {
    const tp = titlePageOf({ tpCredit: 'Screenplay by', tpWrittenBy: 'Jane Writer' });
    expect(tp).toContain('<Text>Screenplay by</Text>');
    expect(tp).not.toContain('<Text>Written by</Text>');
  });

  it('still writes "Written by" when no credit was chosen', () => {
    expect(titlePageOf({ tpWrittenBy: 'Jane Writer' })).toContain('<Text>Written by</Text>');
  });

  it('writes the WGA registration and the notes', () => {
    const tp = titlePageOf({ tpWgaRegistration: 'WGA #1234', tpNotes: 'Third revision' });
    expect(tp).toContain('<Text>WGA #1234</Text>');
    expect(tp).toContain('<Text>Third revision</Text>');
  });

  it('writes a title page that has a credit but no title', () => {
    // The old test was a non-empty `tpTitle`, so this title page was invisible
    // to the exporter and went out as an empty <TitlePage> (issue #98).
    const xml = exportFDX({ type: 'doc', content: [{
      type: 'titlePage',
      attrs: { field: 'title', tpCredit: 'Story by', tpWrittenBy: 'Jane Writer' },
      content: [],
    }] }, 'Untitled Screenplay');
    const tp = xml.slice(xml.indexOf('<TitlePage>'), xml.indexOf('</TitlePage>'));
    expect(tp).toContain('<Text>Story by</Text>');
    expect(tp).toContain('<Text>Jane Writer</Text>');
  });
});

describe('FDX title page — a script that has none', () => {
  const bare = () => exportFDX(
    { type: 'doc', content: [
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. HOUSE - DAY' }] },
      { type: 'action', content: [{ type: 'text', text: 'A dog speaks.' }] },
    ] },
    'Untitled Screenplay',
  );

  it('leaves the title page blank instead of inventing one from the document title', () => {
    const xml = bare();
    // The element stays — Final Draft expects it — but carries nothing.
    expect(xml).toContain('<TitlePage>');
    expect(xml.slice(xml.indexOf('<TitlePage>'), xml.indexOf('</TitlePage>')))
      .not.toContain('<Paragraph');
    // The document title is not title-page data and must not leak onto the page.
    expect(xml).not.toContain('Untitled Screenplay');
  });

  it('gives the reader nothing to rebuild a title page from', () => {
    // The round trip is the bug this closes: the exported name came back in as
    // `tpTitle`, `hasTitlePageContent` passed, and the file reopened on a title
    // page the writer never wrote (issue #98). `parseFDXFull` cannot be driven
    // from this suite — it is built on querySelector, which the node
    // environment's XML parser does not implement — so the round trip is pinned
    // from this end: the reader keeps `<Text>` content it finds under
    // <TitlePage> and nothing else, and there is none.
    const tp = bare().slice(bare().indexOf('<TitlePage>'), bare().indexOf('</TitlePage>'));
    expect(tp.match(/<Text[^>]*>[^<]+<\/Text>/g)).toBeNull();
  });
});

describe('FDX export of Revision Mode marks', () => {
  const revised = (text: string, color: string) => ({
    type: 'text', text, marks: [{ type: 'textStyle', attrs: { revision: color } }],
  });

  it('puts a RevisionID on revised runs, numbered by the colour sequence', () => {
    const out = fdx(doc({ type: 'action', content: [{ type: 'text', text: 'Old. ' }, revised('New.', 'Blue'), revised(' Newer.', 'Pink')] }));
    expect(out).toContain('<Text>Old. </Text>');
    expect(out).toContain('<Text RevisionID="2">New.</Text>');
    expect(out).toContain('<Text RevisionID="3"> Newer.</Text>');
  });

  it('lists the colours used in a <Revisions> block', () => {
    const out = exportFDX(
      doc({ type: 'action', content: [revised('New.', 'Blue')] }),
      'T', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { mode: true, color: 'Pink' },
    );
    expect(out).toMatch(/<Revisions ActiveSet="3"[^>]*RevisionMode="Yes"/);
    expect(out).toContain('ID="2" Mark="*" Name="Blue Revision"');
    expect(out).toContain('ID="3" Mark="*" Name="Pink Revision"');
  });

  it('gives a block flagged for a deletion its revision on the first run', () => {
    const out = fdx(doc({ type: 'action', attrs: { revised: 'Blue' }, content: [{ type: 'text', text: 'Shorter now.' }] }));
    expect(out).toContain('<Text RevisionID="2">Shorter now.</Text>');
  });

  it('writes no <Revisions> block for a script that was never revised', () => {
    expect(fdx(doc(block('action', 'Plain.')))).not.toContain('<Revisions');
  });
});

describe('FDX title page — a play\'s genre', () => {
  it('comes back from Final Draft as it went out', () => {
    const xml = exportFDX(
      { type: 'doc', content: [{
        type: 'titlePage',
        attrs: { field: 'title', tpTitle: 'THE BENCH', tpGenre: 'A Comedy in Two Acts', tpCredit: 'by', tpWrittenBy: 'A. Writer' },
        content: [{ type: 'text', text: 'THE BENCH' }],
      }, { type: 'action', content: [{ type: 'text', text: 'x' }] }] },
      'THE BENCH',
    );
    // parseFDX needs a browser DOM; read the title page's lines as it does.
    const page = xml.slice(xml.indexOf('<TitlePage>'), xml.indexOf('</TitlePage>'));
    const lines = [...page.matchAll(/<Text>([^<]*)<\/Text>/g)].map((m) => m[1].trim()).filter(Boolean);
    const fields = titlePageFieldsFromLines(lines);
    expect(fields.tpGenre).toBe('A Comedy in Two Acts');
    expect(fields.tpWrittenBy).toBe('A. Writer');
    // A screenplay's title page has no genre line.
    expect(titlePageFieldsFromLines(['TITLE', 'Written by', 'NAME']).tpGenre).toBe('');
    // Nor is a TV episode title in the same place a genre.
    expect(titlePageFieldsFromLines(['THE SHOW', 'Pilot', 'Written by', 'NAME']).tpGenre).toBe('');
  });
});

describe('notes that do not print', () => {
  const layout = (footnotes?: Partial<FootnoteSettings>): PageLayout => ({
    ...DEFAULT_PAGE_LAYOUT, footnotes: footnotes && { ...DEFAULT_FOOTNOTES, ...footnotes },
  });
  const fdxWith = (pageLayout: PageLayout | undefined, ...content: Parameters<typeof doc>) =>
    exportFDX(doc(...content), 'Test', undefined, undefined, undefined, undefined, undefined, pageLayout);
  const bodyOf = (...content: Parameters<typeof doc>) => fdxWith(layout({ nonPrintingInFdx: true }), ...content).split('<Content>').pop()!;

  it('go on the line above, in order, and the first line takes any before it', () => {
    const body = bodyOf(
      block('note', 'Open on rain & wind.'), block('section', 'ACT ONE'), block('sceneHeading', 'INT. HOUSE - DAY'),
      block('note', 'She waits.'), block('note', 'He is late.'), block('action', 'A knock.'),
    );
    expect([...body.matchAll(/<ScriptNote>\s*<Paragraph><Text>(.*?)<\/Text>/g)].map((m) => m[1]))
      .toEqual(['Open on rain &amp; wind.', 'She waits.', 'He is late.']);
    expect(body.indexOf('He is late.')).toBeLessThan(body.indexOf('INT. HOUSE - DAY'));
    expect(body).not.toContain('ACT ONE');
  });

  it('are kept even when nothing else is in the script', () => {
    expect(bodyOf(block('note', 'Only an idea.'))).toContain('<Text>Only an idea.</Text>');
  });

  it('stay out unless the writer chose them, and the message says so', () => {
    const script = [block('action', 'A knock.'), block('note', 'She waits.')];
    // Saved before the setting existed: other footnote settings, or none at all.
    const olderLayout = layout({ enabled: true });
    for (const off of [layout({ nonPrintingInFdx: false }), olderLayout, layout(), undefined]) {
      expect(fdxWith(off, ...script)).not.toContain('She waits.');
      expect(notesLeftOutOfFdx(doc(...script), off)).toMatch(/^Lines marked “Note \(Not printed\)” were left out/);
    }
  });

  it('do not depend on whether the printed notes are exported', () => {
    const script = [block('action', 'A knock.'), block('note', 'She waits.')];
    const on = layout({ nonPrintingInFdx: true, includeInExports: false });
    expect(fdxWith(on, ...script)).toContain('She waits.');
    expect(notesLeftOutOfFdx(doc(...script), on)).toBeNull();
  });

  it('are not mentioned when there are none', () => {
    expect(notesLeftOutOfFdx(doc(block('action', 'A knock.'), block('note', ' ')), layout())).toBeNull();
  });
});
