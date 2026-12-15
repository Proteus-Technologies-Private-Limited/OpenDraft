import { describe, it, expect, beforeAll } from 'vitest';
import JSZip from 'jszip';
import { DOMParser as XmlDOMParser } from '@xmldom/xmldom';
import { draftTexts, isScrivenerZip, parseScrivener, scrivenerFolderZip } from './scrivenerImport';

beforeAll(() => {
  (globalThis as { DOMParser?: unknown }).DOMParser ??= XmlDOMParser;
});

/** A scene as Scrivener's script mode writes it: each element by its indents. */
function sceneRtf(heading: string, action: string, cue: string, line: string): string {
  return [
    '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2761',
    '{\\fonttbl\\f0\\fmodern\\fcharset0 Courier;}',
    '\\paperw12240\\paperh15840\\margl2160\\margr1440',
    `\\pard\\li0\\ri0\\sb240\\f0\\fs24 ${heading}\\par`,
    `\\pard\\li0\\ri0\\sb240 ${action}\\par`,
    `\\pard\\li3168\\ri0\\sb240 ${cue}\\par`,
    `\\pard\\li1440\\ri2160\\sb0 ${line}\\par`,
    '}',
  ].join('\n');
}

const item = (attr: string, title: string, children = '', include = 'Yes') => `
  <BinderItem ${attr} Type="Text">
    <Title>${title}</Title>
    <MetaData><IncludeInCompile>${include}</IncludeInCompile></MetaData>
    ${children ? `<Children>${children}</Children>` : ''}
  </BinderItem>`;

function binder(draftChildren: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ScrivenerProject Version="2.0">
  <Binder>
    <BinderItem UUID="D" Type="DraftFolder"><Title>Draft</Title><Children>${draftChildren}</Children></BinderItem>
    <BinderItem UUID="R" Type="ResearchFolder"><Title>Research</Title><Children>${item('UUID="R1"', 'Notes')}</Children></BinderItem>
  </Binder>
</ScrivenerProject>`;
}

async function project(files: Record<string, string>): Promise<ArrayBuffer> {
  const zip = new JSZip();
  for (const [path, text] of Object.entries(files)) zip.file(path, text);
  return zip.generateAsync({ type: 'arraybuffer' });
}

const v3 = () => project({
  'Harbour.scriv/Harbour.scrivx': binder(
    item('UUID="A"', 'Observatory', item('UUID="A2"', 'Later')) + item('UUID="X"', 'Cut scene', '', 'No'),
  ),
  'Harbour.scriv/Files/Data/A/content.rtf': sceneRtf('INT. OBSERVATORY - NIGHT', 'Maya looks up.', 'MAYA', 'There it is.'),
  'Harbour.scriv/Files/Data/A2/content.rtf': sceneRtf('EXT. HARBOUR - DAWN', 'The boats come in.', 'JOE', 'Told you.'),
  'Harbour.scriv/Files/Data/X/content.rtf': sceneRtf('INT. CUT - DAY', 'Gone.', 'NOBODY', 'Never seen.'),
  'Harbour.scriv/Files/Data/R1/content.rtf': sceneRtf('INT. RESEARCH - DAY', 'Not script.', 'NOTE', 'Ignore.'),
});

const elements = (doc: { content?: Array<{ type?: string; content?: Array<{ text?: string }> }> }) =>
  (doc.content ?? []).map((n) => [n.type, (n.content ?? []).map((c) => c.text ?? '').join('')]);

describe('Scrivener import', () => {
  it('lists the Draft documents in binder order, without those left out of the compile', () => {
    expect(draftTexts(binder(item('UUID="A"', 'One', item('UUID="B"', 'Two')) + item('UUID="C"', 'Off', '', 'No'))))
      .toEqual([
        { paths: ['Files/Data/A/content.rtf'], title: 'One' },
        { paths: ['Files/Data/B/content.rtf'], title: 'Two' },
      ]);
    expect(draftTexts(binder(item('ID="7"', 'Old'))).map((t) => t.paths))
      .toEqual([['Files/Docs/7.rtf', 'Files/Docs/7.rtfd/TXT.rtf']]);
  });

  it('leaves out documents whose IncludeInCompile is missing, as Scrivener writes an unticked box', () => {
    const unticked = `<BinderItem UUID="U" Type="Text"><Title>Unticked</Title><MetaData></MetaData></BinderItem>`;
    expect(draftTexts(binder(item('UUID="A"', 'One') + unticked)).map((t) => t.title)).toEqual(['One']);
    // A binder with no compile flags at all keeps every document.
    const bare = `<BinderItem UUID="A" Type="Text"><Title>One</Title></BinderItem>`;
    expect(draftTexts(binder(bare)).map((t) => t.title)).toEqual(['One']);
  });

  it('refuses binder ids that would reach outside the project', () => {
    expect(draftTexts(binder(item('UUID="../../../../etc"', 'Bad') + item('ID="../x"', 'Bad2') + item('UUID="A"', 'Ok'))))
      .toEqual([{ paths: ['Files/Data/A/content.rtf'], title: 'Ok' }]);
  });

  it('reads a Scrivener 2 document kept as an .rtfd bundle', async () => {
    const parsed = await parseScrivener(await project({
      'Old.scrivx': binder(item('ID="4"', 'Pictures')),
      'Files/Docs/4.rtfd/TXT.rtf': sceneRtf('INT. GALLERY - DAY', 'Frames.', 'ANN', 'Look.'),
    }));
    expect(elements(parsed.doc)[0]).toEqual(['sceneHeading', 'INT. GALLERY - DAY']);
  });

  it('tells a Scrivener zip from any other zip', async () => {
    expect(await isScrivenerZip(await v3())).toBe(true);
    expect(await isScrivenerZip(await project({ 'notes.txt': 'x' }))).toBe(false);
    expect(await isScrivenerZip(new TextEncoder().encode('not a zip').buffer as ArrayBuffer)).toBe(false);
  });

  it('reads a zipped Scrivener 3 project as one script, by layout', async () => {
    const parsed = await parseScrivener(await v3());
    expect(elements(parsed.doc)).toEqual([
      ['sceneHeading', 'INT. OBSERVATORY - NIGHT'],
      ['action', 'Maya looks up.'],
      ['character', 'MAYA'],
      ['dialogue', 'There it is.'],
      ['sceneHeading', 'EXT. HARBOUR - DAWN'],
      ['action', 'The boats come in.'],
      ['character', 'JOE'],
      ['dialogue', 'Told you.'],
    ]);
    expect(parsed.title).toBe('Harbour');
  });

  it('reads a Scrivener 2 project zipped without its folder', async () => {
    const parsed = await parseScrivener(await project({
      'Old.scrivx': binder(item('ID="3"', 'Only')),
      'Files/Docs/3.rtf': sceneRtf('INT. ROOM - DAY', 'Quiet.', 'ANN', 'Hello.'),
    }));
    expect(elements(parsed.doc)[0]).toEqual(['sceneHeading', 'INT. ROOM - DAY']);
  });

  it('says what to do when the zip holds no project, or the Draft no text', async () => {
    await expect(parseScrivener(await project({ 'script.fountain': 'INT. A' }))).rejects.toThrow(/scrivenerNoProject|Scrivener/);
    await expect(parseScrivener(await project({ 'E.scrivx': binder(item('UUID="Z"', 'Empty')) })))
      .rejects.toThrow(/scrivenerEmpty|Draft/);
  });

  it('builds the zip from a folder on disk with only the binder and the Draft texts', async () => {
    const files = new Map(Object.entries({
      'Harbour.scrivx': binder(item('UUID="A"', 'Observatory')),
      'Files/Data/A/content.rtf': sceneRtf('INT. OBSERVATORY - NIGHT', 'Maya looks up.', 'MAYA', 'There it is.'),
    }));
    const bytes = await scrivenerFolderZip({
      binders: async () => ['Harbour.scrivx'],
      readText: async (p) => files.get(p)!,
      readBytes: async (p) => (files.has(p) ? new TextEncoder().encode(files.get(p)!).buffer as ArrayBuffer : null),
    });
    expect(Object.keys((await JSZip.loadAsync(bytes)).files).filter((n) => !n.endsWith('/')).sort())
      .toEqual(['Files/Data/A/content.rtf', 'Harbour.scrivx']);
    expect(elements((await parseScrivener(bytes)).doc)[0]).toEqual(['sceneHeading', 'INT. OBSERVATORY - NIGHT']);
  });
});
