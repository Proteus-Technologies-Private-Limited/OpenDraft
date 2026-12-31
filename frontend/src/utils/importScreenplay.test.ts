import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { DOMParser as XmlDOMParser } from '@xmldom/xmldom';
import { newBoard } from './visualBoards';
import JSZip from 'jszip';
import {
  extensionOf,
  isBinaryImportExtension,
  isImportableExtension,
  importFormatLabel,
  parseScreenplayImport,
  resetStoresForImport,
  importAccept,
  SCREENPLAY_IMPORT_EXTENSIONS,
} from './importScreenplay';
import { DEFAULT_FOOTNOTES, DEFAULT_PAGE_LAYOUT, resolveFootnotes, useEditorStore } from '../stores/editorStore';
import { exportFDX, notesLeftOutOfFdx } from './fdxExporter';
import { hydrateEditorStoresFromContent } from './hydrateStores';
import { pluginRegistry } from '../plugins/registry';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { STAGE_PLAY_ID } from '../stores/templates/stagePlayTemplate';
import { serializeOdraft } from './odraftFormat';
import { titleRegionOf, bodyTypesOf } from '../test/titlePage';

beforeAll(() => {
  if (typeof globalThis.DOMParser === 'undefined') {
    (globalThis as unknown as { DOMParser: unknown }).DOMParser = XmlDOMParser;
  }
});

interface Node {
  type: string;
  content?: Node[];
  text?: string;
}

const typesOf = (doc: unknown) => ((doc as { content: Node[] }).content ?? []).map((n) => n.type);

describe('extension helpers', () => {
  it('reads the extension case-insensitively', () => {
    expect(extensionOf('My Script.FadeIn')).toBe('fadein');
    expect(extensionOf('/path/to/Draft 3.fountain')).toBe('fountain');
    expect(extensionOf('no-extension')).toBe('');
  });

  it('knows which formats are archives', () => {
    expect(isBinaryImportExtension('fadein')).toBe(true);
    expect(isBinaryImportExtension('pdf')).toBe(true);
    expect(isBinaryImportExtension('fdx')).toBe(false);
    expect(isBinaryImportExtension(null)).toBe(false);
  });

  it('accepts every listed extension and rejects others', () => {
    for (const ext of SCREENPLAY_IMPORT_EXTENSIONS) {
      expect(isImportableExtension(ext)).toBe(true);
    }
    expect(isImportableExtension('rtf')).toBe(true);
    expect(isImportableExtension('docx')).toBe(false);
    expect(isImportableExtension(undefined)).toBe(false);
  });

  it('names each format', () => {
    expect(importFormatLabel('fadein')).toBe('Fade In (.fadein)');
    expect(importFormatLabel('osf')).toBe('Open Screenplay Format (.osf)');
    expect(importFormatLabel('rtf')).toBe('Rich Text Format (.rtf)');
    expect(importFormatLabel('docx')).toBe('Microsoft Word (.docx)');
    expect(importFormatLabel('xyz')).toBe('.xyz');
    expect(importFormatLabel(null)).toBe('imported file');
  });

  it('builds an accept string covering every extension', () => {
    expect(importAccept().split(',')).toEqual(
      SCREENPLAY_IMPORT_EXTENSIONS.map((e) => `.${e}`),
    );
  });
});

describe('parseScreenplayImport', () => {
  const OSF_XML = `<?xml version="1.0" encoding="utf-8"?>
<document type="Open Screenplay Format document" version="30">
  <styles>
    <style name="Scene Heading" builtin="1" builtin_index="1" basestylename="Normal Text"/>
    <style name="Action" builtin="1" builtin_index="2" basestylename="Normal Text"/>
  </styles>
  <paragraphs>
    <para><style basestylename="Scene Heading"/><text>EXT. PARK - DAY</text></para>
    <para><style basestylename="Action"/><text>A dog speaks.</text></para>
  </paragraphs>
  <titlepage>
    <para bookmark="Title"><style basestylename="Normal Text"/><text>Troubled Sleep</text></para>
  </titlepage>
</document>`;

  it('dispatches .fountain to the Fountain parser', async () => {
    const result = await parseScreenplayImport('Draft.fountain', 'INT. LAB - NIGHT\n\nShe waits.');

    expect(typesOf(result.doc)).toEqual(['sceneHeading', 'action']);
    expect(result.formatLabel).toBe('Fountain (.fountain)');
    expect(result.title).toBe('');
  });

  it('keeps a lettered Fountain script lettered, and production numbering locked', async () => {
    useEditorStore.getState().setSceneLetters(false);
    const lettered = await parseScreenplayImport('Sitcom.fountain', 'INT. BAR - DAY #A#\n\nHi.\n\nINT. BAR - NIGHT #B#\n\nBye.');
    expect(lettered.metadata?._sceneLetters).toBe(true);
    expect(useEditorStore.getState().sceneLetters).toBe(true);
    const locked = await parseScreenplayImport('Shoot.fountain', 'INT. BAR - DAY #12#\n\nHi.\n\nINT. BAR - NIGHT #12A#\n\nBye.');
    expect(locked.metadata).toMatchObject({ _sceneNumbersVisible: true, _sceneNumbersLocked: true });
    expect(locked.metadata?._sceneLetters).toBeUndefined();
    expect(useEditorStore.getState().sceneLetters).toBe(false);
  });

  it('reads an .rtf screenplay by its layout, through the same path as a PDF', async () => {
    const para = (text: string, props: string, before = 240) => `\\pard${props}\\sb${before} ${text}\\par `;
    const rtf = `{\\rtf1\\ansi\\margl2160\\margr1440 ${para('INT. LAB - NIGHT', '')}${para('She waits.', '')}`
      + `${para('DR. VOSS', '\\li3168')}${para('Again.', '\\li1440\\ri2160', 0)}}`;
    const result = await parseScreenplayImport('Draft.rtf', new TextEncoder().encode(rtf).buffer as ArrayBuffer, { review: false });
    expect(result.formatLabel).toBe('Rich Text Format (.rtf)');
    expect((result.doc.content ?? []).map((n) => n.type)).toEqual(['sceneHeading', 'action', 'character', 'dialogue']);
  });

  it('dispatches .osf to the OSF parser and recovers the title', async () => {
    const result = await parseScreenplayImport('Script.osf', OSF_XML);

    expect(titleRegionOf(result.doc).isReal).toBe(true);
    expect(bodyTypesOf(result.doc)).toEqual(['sceneHeading', 'action']);
    expect(result.title).toBe('Troubled Sleep');
    expect(result.formatLabel).toBe('Open Screenplay Format (.osf)');
  });

  it('unwraps a .fadein archive', async () => {
    const zip = new JSZip();
    zip.file('document.xml', OSF_XML);
    const buf = await zip.generateAsync({ type: 'arraybuffer' });

    const result = await parseScreenplayImport('Script.fadein', buf);

    expect(titleRegionOf(result.doc).isReal).toBe(true);
    expect(bodyTypesOf(result.doc)).toEqual(['sceneHeading', 'action']);
    expect(result.title).toBe('Troubled Sleep');
    expect(result.formatLabel).toBe('Fade In (.fadein)');
  });

  describe('document font', () => {
    /** OSF_XML rewritten in another typeface, as Fade In writes a template. */
    const inFont = (font: string, size = '12') =>
      OSF_XML.replace(
        '<styles>',
        `<styles><style name="Normal Text" builtin="1" builtin_index="0" font="${font}" size="${size}"/>`,
      );

    it('puts the file’s typeface on the page', async () => {
      await parseScreenplayImport('Stage Play.osf', inFont('Times New Roman'));
      expect(useEditorStore.getState().fontFamily).toBe('Times New Roman');
    });

    it('keeps Courier Prime for a file written in any Courier', async () => {
      useEditorStore.getState().setFontFamily('Courier Prime');
      await parseScreenplayImport('Screenplay.osf', inFont('Courier Screenplay'));
      expect(useEditorStore.getState().fontFamily).toBe('Courier Prime');
    });

    it('carries the point size across', async () => {
      await parseScreenplayImport('Manuscript.osf', inFont('Times New Roman', '11'));
      expect(useEditorStore.getState().fontSize).toBe(11);
    });

    it('leaves the open document alone when not hydrating stores', async () => {
      useEditorStore.getState().setFontFamily('Courier Prime');
      await parseScreenplayImport('Stage Play.osf', inFont('Arial'), { hydrateStores: false });
      expect(useEditorStore.getState().fontFamily).toBe('Courier Prime');
    });
  });

  describe('other apps’ archives', () => {
    it('treats .highland, .wdz and .celtx as archives with their own names', () => {
      for (const ext of ['highland', 'wdz', 'celtx']) {
        expect(isImportableExtension(ext)).toBe(true);
        expect(isBinaryImportExtension(ext)).toBe(true);
      }
      expect(importFormatLabel('highland')).toBe('Highland (.highland)');
      expect(importFormatLabel('wdz')).toBe('WriterDuet (.wdz)');
      expect(importFormatLabel('celtx')).toBe('Celtx (.celtx)');
    });

    it('gives a plugin every .zip that is not a Scrivener project', async () => {
      const doc = { type: 'doc', content: [{ type: 'action', content: [{ type: 'text', text: 'From plugin.' }] }] };
      pluginRegistry.register({ id: 'zip-claim', name: 'Zip claim', version: '1', importers: [
        { id: 'z', label: 'Plugin zip', extensions: ['zip'], binary: true, parse: async () => ({ doc, title: 'P' }) },
      ] });
      try {
        const other = new JSZip();
        other.file('pages.txt', 'x');
        const result = await parseScreenplayImport('bundle.zip', await other.generateAsync({ type: 'arraybuffer' }), { review: false });
        expect(result.title).toBe('P');
        const scriv = new JSZip();
        scriv.file('S.scriv/S.scrivx', '<ScrivenerProject><Binder></Binder></ScrivenerProject>');
        await expect(parseScreenplayImport('S.zip', await scriv.generateAsync({ type: 'arraybuffer' }), { review: false }))
          .rejects.toThrow(/scrivenerEmpty|Draft/);
      } finally {
        pluginRegistry.unregister('zip-claim');
      }
    });

    it('dispatches .highland to the Fountain inside it', async () => {
      const zip = new JSZip();
      zip.file('text.fountain', 'Title: Night Swim\n\nINT. POOL - NIGHT\n\nWater.\n');
      const result = await parseScreenplayImport('Night Swim.highland', await zip.generateAsync({ type: 'arraybuffer' }));
      expect(bodyTypesOf(result.doc)).toEqual(['sceneHeading', 'action']);
      expect(result.title).toBe('Night Swim');
      expect(result.formatLabel).toBe('Highland (.highland)');
    });

    it('opens a WriterDuet template (.wdt) as a new script in its own formatting', async () => {
      const zip = new JSZip();
      zip.file(
        'script.json',
        JSON.stringify({
          b: {
            '-': {
              h: {
                '-': {
                  a: 's',
                  l: '',
                  v: JSON.stringify({
                    data: { a0: { type: 'Slugline', content: {} } },
                    formatting: {
                      margins: { pages: { pageMargins: { left: 144, right: 96, top: 96, bottom: 96 } } },
                      types: { Slugline: { bold: true } },
                      custom_line_types: { list: { Ward: { name: 'Ward', behaves_like: 'Action' } } },
                    },
                  }),
                },
              },
            },
          },
        }),
      );
      const result = await parseScreenplayImport('Hospital Drama.wdt', await zip.generateAsync({ type: 'arraybuffer' }));
      expect(result.formatLabel).toBe('WriterDuet template (.wdt)');
      expect(result.doc.content?.map((n) => n.type)).toEqual(['sceneHeading']);
      const format = result.metadata?._templateSnapshot as FormattingTemplate;
      expect(format.name).toBe('Hospital Drama');
      expect(result.metadata?._templateId).toBe(format.id);
      expect(format.rules.sceneHeading.bold).toBe(true);
      expect(format.rules.Ward).toMatchObject({ label: 'Ward', isBuiltIn: false });
      expect(result.metadata?._pageLayout).toMatchObject({ leftMargin: 1.5, rightMargin: 1, topMargin: 72 });
      expect(useFormattingTemplateStore.getState().getActiveTemplate().id).toBe(format.id);
    });

    it('dispatches .celtx and locks production scene numbers', async () => {
      const zip = new JSZip();
      zip.file(
        'script-a.html',
        '<html><head><title>T</title></head><body>' +
          '<p class="sceneheading" scenestr="4A">INT. A - DAY<br></p><p class="action">Hi.<br></p></body></html>',
      );
      const result = await parseScreenplayImport('T.celtx', await zip.generateAsync({ type: 'arraybuffer' }));
      expect(bodyTypesOf(result.doc)).toEqual(['sceneHeading', 'action']);
      expect(result.metadata).toMatchObject({ _sceneNumbersVisible: true, _sceneNumbersLocked: true });
      expect(useEditorStore.getState().sceneNumbersLocked).toBe(true);
    });

    it('dispatches .wdz to the WriterDuet reader', async () => {
      const zip = new JSZip();
      zip.file('script.json', JSON.stringify({ data: { a: { type: 'Slugline', text: 'EXT. SEA - DAY' } } }));
      const result = await parseScreenplayImport('Sea.wdz', await zip.generateAsync({ type: 'arraybuffer' }));
      expect(typesOf(result.doc)).toEqual(['sceneHeading']);
      expect(result.formatLabel).toBe('WriterDuet (.wdz)');
    });

    it('names the right app when an archive arrives as text', async () => {
      await expect(parseScreenplayImport('Script.wdz', 'garbled')).rejects.toThrow(/Export the script from WriterDuet/);
      await expect(parseScreenplayImport('Script.celtx', 'garbled')).rejects.toThrow(/Export the script from Celtx/);
    });

    it('leaves the open script’s state alone when the archive is corrupt', async () => {
      const openScene = { id: 'open-2', heading: 'INT. OPEN - DAY' } as never;
      useEditorStore.getState().setScenes([openScene]);
      const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]).buffer;
      for (const name of ['Broken.highland', 'Broken.wdz', 'Broken.celtx']) {
        await expect(parseScreenplayImport(name, bytes)).rejects.toThrow(/not a valid/);
      }
      expect(useEditorStore.getState().scenes).toEqual([openScene]);
    });
  });

  describe('StudioBinder', () => {
    const sbx = (number: string) =>
      `<div class="divtype0" id="par1" data-scene="${number}">INT. A - DAY</div><div class="divtype2" id="par2">Hi.</div>`;

    it('dispatches .sbx as text, and locks production scene numbers', async () => {
      expect(isImportableExtension('sbx')).toBe(true);
      expect(isBinaryImportExtension('sbx')).toBe(false);
      const result = await parseScreenplayImport('Pilot.SBX', sbx('4A'));
      expect(result.formatLabel).toBe('StudioBinder (.sbx)');
      expect(bodyTypesOf(result.doc)).toEqual(['sceneHeading', 'action']);
      expect(result.metadata).toMatchObject({ _sceneNumbersVisible: true, _sceneNumbersLocked: true });
      expect(useEditorStore.getState().sceneNumbersLocked).toBe(true);
    });

    it('leaves plain numbering unlocked', async () => {
      await parseScreenplayImport('Pilot.sbx', sbx('1'));
      expect(useEditorStore.getState().sceneNumbersLocked).toBe(false);
    });

    it('leaves the open script’s state alone when the file is not a script', async () => {
      const openScene = { id: 'open-3', heading: 'INT. OPEN - DAY' } as never;
      useEditorStore.getState().setScenes([openScene]);
      await expect(parseScreenplayImport('Broken.sbx', '<html><body><p>Sign in</p></body></html>')).rejects.toThrow(/not a valid/i);
      expect(useEditorStore.getState().scenes).toEqual([openScene]);
    });
  });

  it('explains why a .fadein cannot be read from text content', async () => {
    await expect(parseScreenplayImport('Script.fadein', 'garbled')).rejects.toThrow(
      /compressed archives.*Export the script from Fade In/s,
    );
  });

  it('leaves the replaced script\'s plotlines, shooting schedule, cast & crew and visual boards behind', () => {
    const store = useEditorStore.getState();
    store.setPlotlines([{ id: 'p1', name: 'A story', color: '#f00' }] as never);
    store.setShootingSchedule([{ id: 'd1', label: 'Day 1', date: '', sceneIds: ['s1'] }]);
    store.setProductionContacts([{ id: 'c1', department: 'cast', name: 'Ana', role: 'Mara', phone: '555 0100', email: 'ana@example.com' }]);
    store.setVisualBoards([newBoard('mind', 'Ideas', 'The heist')]);
    resetStoresForImport();
    expect(useEditorStore.getState().visualBoards).toEqual([]);
    expect(useEditorStore.getState().plotlines).toEqual([]);
    expect(useEditorStore.getState().shootingSchedule).toEqual([]);
    expect(useEditorStore.getState().productionContacts).toEqual([]);
  });

  describe('the script format of the script being replaced', () => {
    const active = () => useFormattingTemplateStore.getState().activeTemplateId;
    beforeEach(() => useFormattingTemplateStore.getState().setActiveTemplateId(STAGE_PLAY_ID));
    afterEach(() => useFormattingTemplateStore.getState().setActiveTemplateId(null));

    it('is cleared by the reset every import path goes through', () => {
      // Final Draft, PDF, Highland, WriterDuet, Celtx and plugin imports all
      // reset through here; none of their files name a format.
      resetStoresForImport();
      expect(active()).toBeNull();
    });

    it('is not carried into a Fountain import', async () => {
      await parseScreenplayImport('Film.fountain', 'INT. LAB - NIGHT\n\nShe waits.');
      expect(active()).toBeNull();
    });

    it('stays when the import only adds a script to a project', async () => {
      await parseScreenplayImport('Film.fountain', 'INT. LAB - NIGHT\n\nShe waits.', { hydrateStores: false });
      expect(active()).toBe(STAGE_PLAY_ID);
    });

    it('stays when the file cannot be read', async () => {
      await expect(parseScreenplayImport('Broken.fdx', '<?xml version="1.0"?><FinalDraft><Content><Paragraph')).rejects.toThrow();
      expect(active()).toBe(STAGE_PLAY_ID);
    });

    it('gives way to the format an .odraft names', async () => {
      useFormattingTemplateStore.getState().setActiveTemplateId(null);
      const file = serializeOdraft(
        { title: 'Play' } as never,
        { type: 'doc', content: [{ type: 'sceneHeading', content: [{ type: 'text', text: 'SCENE 1' }] }], _templateId: STAGE_PLAY_ID },
      );
      await parseScreenplayImport('Play.odraft', file);
      expect(active()).toBe(STAGE_PLAY_ID);
    });
  });

  it('reports a malformed .odraft with a readable message', async () => {
    await expect(parseScreenplayImport('Script.odraft', 'not json')).rejects.toThrow(/Invalid \.odraft file/);
  });

  it('rejects a truncated .fdx instead of importing a blank script', async () => {
    // xmldom throws on its own here; a browser's DOMParser returns <parsererror>,
    // which the parser turns into "Not a valid Final Draft file".
    await expect(
      parseScreenplayImport('Broken.fdx', '<?xml version="1.0"?><FinalDraft><Content><Paragraph'),
    ).rejects.toThrow();
  });

  it('rejects XML that is not a Final Draft document', async () => {
    await expect(
      parseScreenplayImport('Other.fdx', '<?xml version="1.0"?><document><paragraphs/></document>'),
    ).rejects.toThrow(/missing <FinalDraft> root/);
  });

  describe('a file that fails to parse', () => {
    const openScene = { id: 'open-1', heading: 'INT. OPEN SCRIPT - DAY' } as never;

    it.each([
      ['Broken.fdx', '<FinalDraft><Content><Paragraph'],
      ['Broken.osf', '<document><paragraphs'],
      ['Broken.odraft', 'not json'],
    ])('leaves the open script’s state alone (%s)', async (name, data) => {
      useEditorStore.getState().setScenes([openScene]);

      await expect(parseScreenplayImport(name, data)).rejects.toThrow();

      expect(useEditorStore.getState().scenes).toEqual([openScene]);
    });

    it('leaves it alone for a corrupt .fadein archive too', async () => {
      useEditorStore.getState().setScenes([openScene]);
      const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 4, 5]).buffer;

      await expect(parseScreenplayImport('Broken.fadein', bytes)).rejects.toThrow();

      expect(useEditorStore.getState().scenes).toEqual([openScene]);
    });

    it('leaves it alone for an unreadable .pdf', async () => {
      useEditorStore.getState().setScenes([openScene]);
      const bytes = new TextEncoder().encode('%PDF-1.4 not really a pdf').buffer;

      await expect(parseScreenplayImport('Broken.pdf', bytes)).rejects.toThrow();

      expect(useEditorStore.getState().scenes).toEqual([openScene]);
    });

    it('still clears it when the file parses', async () => {
      useEditorStore.getState().setScenes([openScene]);

      await parseScreenplayImport('Good.fountain', 'INT. LAB - NIGHT');

      expect(useEditorStore.getState().scenes).toEqual([]);
    });
  });

  describe('private notes in Final Draft files, chosen for the script before', () => {
    const chosen = () => useEditorStore.getState().setPageLayout({
      ...DEFAULT_PAGE_LAYOUT, leftMargin: 2, footnotes: { ...DEFAULT_FOOTNOTES, startAt: 5, nonPrintingInFdx: true },
    });
    afterEach(() => useEditorStore.getState().setPageLayout(DEFAULT_PAGE_LAYOUT));

    it('is off for an imported Fountain file, which keeps the margins', async () => {
      chosen();
      const { doc } = await parseScreenplayImport('Next.fountain', 'INT. LAB - NIGHT\n\nShe waits.\n\n[[a private note]]\n');
      const { pageLayout } = useEditorStore.getState();
      expect(resolveFootnotes(pageLayout)).toEqual({ ...DEFAULT_FOOTNOTES, startAt: 5 });
      expect(pageLayout.leftMargin).toBe(2);

      const fdx = exportFDX(doc, 'Next', undefined, undefined, undefined, undefined, undefined, pageLayout);
      expect(fdx).not.toContain('a private note');
      expect(notesLeftOutOfFdx(doc, pageLayout)).toContain('were left out');
    });

    it('is off for a saved script that brings no page layout, and as saved for one that does', () => {
      chosen();
      hydrateEditorStoresFromContent({ type: 'doc', content: [], _notes: [] });
      expect(useEditorStore.getState().pageLayout.footnotes).not.toHaveProperty('nonPrintingInFdx');
      expect(useEditorStore.getState().pageLayout.leftMargin).toBe(2);

      chosen();
      const saved = useEditorStore.getState().pageLayout;
      resetStoresForImport();
      hydrateEditorStoresFromContent({ type: 'doc', content: [], _notes: [], _pageLayout: saved });
      expect(resolveFootnotes(useEditorStore.getState().pageLayout).nonPrintingInFdx).toBe(true);
    });
  });

  it('treats an unknown extension as Fountain text', async () => {
    const result = await parseScreenplayImport('notes.md', 'INT. LAB - NIGHT');

    expect(typesOf(result.doc)).toEqual(['sceneHeading']);
    expect(result.formatLabel).toBe('.md');
  });
});
