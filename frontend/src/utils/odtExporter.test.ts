import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import { odtBytes, odfText, escapeXml, languageProps } from './odtExporter';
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

  it('starts each scene on a new page when the script\'s page settings ask for it', async () => {
    const scenes = doc(block('action', 'Before.'), block('sceneHeading', 'SCENE 1'), block('action', 'x'), block('sceneHeading', 'SCENE 2'), block('action', 'y'));
    const breaks = async (layout: typeof DEFAULT_PAGE_LAYOUT) => {
      const content = (await (await open(await odtBytes(scenes, 'T', layout))).xml('content.xml')).text;
      const names = [...content.matchAll(/style:name="([^"]+)"[^>]*>\s*<style:paragraph-properties[^>]*fo:break-before="page"/g)].map((m) => m[1]);
      // A scene heading is a heading (text:h), so that readers can list the scenes.
      return names.reduce((n, name) => n + content.split(new RegExp(`<text:[ph] text:style-name="${name}"`)).length - 1, 0);
    };
    expect(await breaks(DEFAULT_PAGE_LAYOUT)).toBe(0);
    expect(await breaks({ ...DEFAULT_PAGE_LAYOUT, pageBreaksBefore: ['sceneHeading'] })).toBe(2);
  });

  it('writes spaces and tabs as ODF keeps them', () => {
    expect(odfText(' a\tb   c')).toBe('<text:s/>a<text:tab/>b <text:s text:c="2"/>c');
  });

  it('names a face for complex scripts, and keeps a run\'s own font', async () => {
    const hindi = doc(block('sceneHeading', 'INT. ROOM - DAY'), block('dialogue', 'यह मेरा घर है और यह नहीं है।'),
      { type: 'action', content: [{ type: 'text', text: 'Typed.', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Georgia' } }] }] });
    const { xml } = await open(await odtBytes(hindi, 'Ghar', DEFAULT_PAGE_LAYOUT));
    const content = (await xml('content.xml')).text;
    expect(content).toContain('style:font-name-complex="Noto Sans Devanagari"');
    expect(content).toContain('style:font-name="Georgia"');
    expect(content).toMatch(/<style:font-face style:name="Noto Sans Devanagari"/);
  });

  it('declares the script\'s language and sets right-to-left text right to left', async () => {
    const arabic = doc(block('sceneHeading', 'INT. ROOM - DAY'),
      block('dialogue', 'هل هذا من الذي كان في التي على إلى لا ما هذا من في على'));
    const { xml } = await open(await odtBytes(arabic, 'Bayt', DEFAULT_PAGE_LAYOUT));
    expect((await xml('styles.xml')).text).toContain('style:language-complex="ar"');
    expect((await xml('content.xml')).text).toContain('style:writing-mode="rl-tb"');
    const { xml: xml2 } = await open(await odtBytes(script, 'Harbour Lights', DEFAULT_PAGE_LAYOUT));
    expect((await xml2('styles.xml')).text).not.toContain('fo:country="US"');
  });

  it('keeps an AV body\'s columns, header row and runtime', async () => {
    const av = doc({
      type: 'avBlock',
      attrs: { columns: { cue: true, image: false, widths: { cue: 1, video: 2, audio: 3, image: 1 } } },
      content: [{ type: 'avRow', attrs: { duration: 5 }, content: [
        { type: 'avCell', attrs: { kind: 'video' }, content: [block('avShot', 'wide shot')] },
        { type: 'avCell', attrs: { kind: 'audio' }, content: [block('avDirection', 'Music up.')] },
      ] }],
    });
    const { xml } = await open(await odtBytes(av, 'Spot', DEFAULT_PAGE_LAYOUT));
    const content = (await xml('content.xml')).text;
    expect(content).toContain('<table:table-header-rows>');
    expect((content.match(/<table:table-column /g) ?? []).length).toBe(3);
    expect(content).toContain('WIDE SHOT');
    expect(content).toContain('Total runtime');
  });

  it('starts the header on the page Page Setup says, however late', async () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: '', center: '', right: '{page}.' }, headerStartPage: 4 } as typeof DEFAULT_PAGE_LAYOUT;
    const { xml } = await open(await odtBytes(script, 'Harbour Lights', layout));
    const styles = (await xml('styles.xml')).text;
    const masters = [...styles.matchAll(/<style:master-page style:name="([^"]+)"[^>]*style:next-style-name="([^"]+)">(.*?)<\/style:master-page>/g)];
    const chain = masters.map((m) => [m[1], m[3].includes('<style:header>')]);
    expect(chain.slice(0, 3)).toEqual([['First_20_Script_20_Page', false], ['Script_20_Page_20_2', false], ['Script_20_Page_20_3', false]]);
    expect(styles).toMatch(/Script_20_Page_20_3"[^>]*style:next-style-name="Standard"/);
  });

  it('drops lone surrogates, which would make the file unreadable', () => {
    expect(escapeXml('a\uD800b\uDC00c\uD83D\uDE00')).toBe('abc\uD83D\uDE00');
    expect(escapeXml('\uDC00\uD83D\uDE00\uD800')).toBe('\uD83D\uDE00');
    expect(escapeXml('\uD800\uD800\uDC00')).toBe('\uD800\uDC00');
  });

  it('parses without a regex lookbehind, which the iOS 15 web view cannot read at startup', () => {
    expect(escapeXml.toString()).not.toMatch(/\(\?<[=!]/);
  });

  it('leaves the language out when it is unclear, so spell-check stays on', async () => {
    expect(languageProps(null)).toBe('');
    const short = doc(block('sceneHeading', 'INT. ZIMMER - TAG'), block('action', 'Sie lacht.'));
    const { xml } = await open(await odtBytes(short, 'Zimmer', DEFAULT_PAGE_LAYOUT));
    expect((await xml('styles.xml')).text).not.toContain('zxx');
  });

  it('gives a header in a complex script the same face as the body', async () => {
    const layout = { ...DEFAULT_PAGE_LAYOUT, headerContent: { left: '{title}', center: '', right: '{page}.' } } as typeof DEFAULT_PAGE_LAYOUT;
    const { xml } = await open(await odtBytes(script, 'घर की रोशनी', layout));
    const headerStyle = (styles: string) => /<style:style style:name="HeaderFooter".*?<\/style:style>/.exec(styles)?.[0] ?? '';
    const styles = (await xml('styles.xml')).text;
    expect(headerStyle(styles)).toContain('style:font-name-complex="Noto Sans Devanagari"');
    expect(styles).toMatch(/<style:font-face style:name="Noto Sans Devanagari"/);
    // A Latin header keeps the document's face and adds nothing.
    const { xml: plain } = await open(await odtBytes(script, 'Harbour Lights', layout));
    expect(headerStyle((await plain('styles.xml')).text)).not.toContain('<style:text-properties');
  });
});
