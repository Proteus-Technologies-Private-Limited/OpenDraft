import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import { odtBytes, odfText } from './odtExporter';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { block, doc, marked, BR } from '../test/screenplaySchema';

const titlePage = (field: string, text: string) => ({ type: 'titlePage', attrs: { field }, content: [{ type: 'text', text }] });

const script = doc(
  titlePage('title', 'Harbour Lights'),
  titlePage('author', 'by A. Writer'),
  block('sceneHeading', 'int. observatory - night'),
  block('action', 'Maya looks  up.', BR, 'Then down.'),
  block('character', 'Maya'),
  block('dialogue', 'There ', marked('dialogue', 'it', 'bold').content![0], ' is & <here>.'),
  {
    type: 'dualDialogue',
    content: [
      { type: 'dualDialogueColumn', content: [block('character', 'X'), block('dialogue', 'Left.')] },
      { type: 'dualDialogueColumn', content: [block('character', 'Y'), block('dialogue', 'Right.')] },
    ],
  },
  block('transition', 'cut to:'),
);

async function open(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = async (name: string) => {
    const text = await zip.file(name)!.async('string');
    const errors: string[] = [];
    const parsed = new DOMParser({ onError: (level, msg) => { if (level !== 'warning') errors.push(msg); } })
      .parseFromString(text, 'text/xml');
    expect(errors).toEqual([]);
    return { text, parsed };
  };
  return { zip, xml };
}

describe('ODT export', () => {
  it('is a valid OpenDocument package: mimetype first and stored, then well-formed XML', async () => {
    const bytes = await odtBytes(script, 'Harbour Lights', DEFAULT_PAGE_LAYOUT);
    // A stored first entry named "mimetype" puts its content at byte 38.
    expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe('mimetype');
    expect(new TextDecoder().decode(bytes.slice(38, 77))).toBe('application/vnd.oasis.opendocument.text');
    const { xml } = await open(bytes);
    for (const name of ['content.xml', 'styles.xml', 'meta.xml', 'META-INF/manifest.xml']) await xml(name);
    expect((await xml('meta.xml')).text).toContain('<dc:title>Harbour Lights</dc:title>');
  });

  it('writes each element in its named style, as the page shows it', async () => {
    const { xml } = await open(await odtBytes(script, 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    const styles = (await xml('styles.xml')).text;
    expect(styles).toContain('style:display-name="Scene Heading"');
    // Dialogue sits 2.5in from the page's edge and ends at 6in.
    expect(styles).toMatch(/style:name="Dialogue"[^>]*><style:paragraph-properties fo:margin-left="1in" fo:margin-right="1.5in"/);
    expect(styles).toMatch(/style:name="Transition"[\s\S]*?fo:text-align="end"/);
    const content = (await xml('content.xml')).text;
    expect(content).toContain('INT. OBSERVATORY - NIGHT');
    expect(content).toContain('CUT TO:');
    expect(content).toContain('MAYA');
    expect(content).toContain('Maya looks <text:s text:c="1"/>up.<text:line-break/>Then down.');
    expect(content).toMatch(/<text:span text:style-name="T\d+">it<\/text:span><text:s\/>is &amp; &lt;here&gt;\./);
    expect(content).toMatch(/<table:table [^>]*>.*Left\..*Right\..*<\/table:table>/);
  });

  it('puts the title page on a page of its own, and the script on pages numbered from 1', async () => {
    const { xml } = await open(await odtBytes(script, 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    const content = (await xml('content.xml')).text;
    expect(content.indexOf('HARBOUR LIGHTS')).toBeLessThan(content.indexOf('INT. OBSERVATORY'));
    expect(content).toMatch(/style:master-page-name="Title_20_Page"/);
    expect(content).toMatch(/style:master-page-name="First_20_Script_20_Page"><style:paragraph-properties [^>]*style:page-number="1"/);
    const styles = (await xml('styles.xml')).text;
    // The default header is the page number, from the second page on.
    expect(styles).toMatch(/<style:master-page style:name="Standard"[^>]*><style:header>.*<text:page-number/);
    expect(styles).toMatch(/<style:master-page style:name="First_20_Script_20_Page"[^>]*><\/style:master-page>/);

    const untitled = (await (await open(await odtBytes(script, 'H', DEFAULT_PAGE_LAYOUT, { includeTitlePage: false }))).xml('content.xml')).text;
    expect(untitled).not.toContain('HARBOUR LIGHTS');
    expect(untitled).not.toContain('Title_20_Page');
  });

  it('writes spaces and tabs as ODF keeps them', () => {
    expect(odfText(' a\tb   c')).toBe('<text:s/>a<text:tab/>b <text:s text:c="2"/>c');
  });
});
