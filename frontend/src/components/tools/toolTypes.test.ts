import { describe, it, expect, beforeEach } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { useEditorStore } from '../../stores/editorStore';
import { useFormattingTemplateStore } from '../../stores/formattingTemplateStore';
import { MULTICAM_SITCOM_ID } from '../../stores/templates/multicamSitcomTemplate';
import { STAGE_PLAY_ID } from '../../stores/templates/stagePlayTemplate';
import { serializeOdraft } from '../../utils/odraftFormat';
import { getSampleScript } from '../../utils/sampleScripts';
import {
  applyLoadedScriptToStores,
  loadScriptFromFile,
  loadScriptFromText,
  printedDoc,
  sampleToLoadedScript,
} from './toolTypes';

describe('standalone tool script loading', () => {
  const existingBeat = {
    id: 'open-beat',
    title: 'Open Draft Beat',
    description: 'Should survive tool preview',
    columnId: 'col-1',
    position: 0,
    color: '#3b82f6',
    imageUrl: '',
    cardWidth: 0,
    cardHeight: 0,
    x: 0,
    y: 0,
    imageHeight: 0,
  };

  beforeEach(() => {
    const store = useEditorStore.getState();
    store.setDocumentTitle('My Active Draft');
    store.setBeats([existingBeat]);
    store.setTags([{
      id: 't1',
      categoryId: 'props',
      name: 'Keep me',
      text: 'Keep me',
      notes: '',
      sceneId: null,
      elementType: 'action',
      createdAt: '2026-01-01',
    }]);
    useFormattingTemplateStore.getState().setActiveTemplateId(STAGE_PLAY_ID);
  });

  it('prints where a choice leads, and keeps the link for the editor', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'sceneHeading', attrs: { sceneUid: 'b', sceneNumber: '4' }, content: [{ type: 'text', text: 'Int. Barn' }] },
        { type: 'customElement', attrs: { customTypeId: 'choice', branch: { to: 'b' } }, content: [{ type: 'text', text: 'Hide' }] },
      ],
    };
    const words = (numbers: boolean) => printedDoc({ doc, template: null, sceneNumbersVisible: numbers }).content![1].content!.map((n) => n.text).join('');
    expect(words(false)).toBe('Hide -> INT. BARN');
    expect(words(true)).toBe('Hide -> 4. INT. BARN');
    expect(doc.content[1].attrs.branch).toEqual({ to: 'b' });
  });

  it('does not reset or mutate editor stores when loading an .odraft file in a tool', async () => {
    const odraft = serializeOdraft(
      { title: 'Sitcom Import' } as never,
      {
        type: 'doc',
        content: [{ type: 'sceneHeading', content: [{ type: 'text', text: 'INT. CAFE - DAY' }] }],
        _templateId: MULTICAM_SITCOM_ID,
        _sceneNumbersVisible: true,
        _beats: [],
        _characterProfiles: [],
      },
    );
    const file = new File([odraft], 'Sitcom.odraft', { type: 'application/json' });

    const loaded = await loadScriptFromFile(file);

    expect(loaded.title).toBe('Sitcom Import');
    expect(loaded.templateId).toBe(MULTICAM_SITCOM_ID);
    expect(loaded.sceneNumbersVisible).toBe(true);

    // Existing open draft stores must remain completely untouched.
    expect(useEditorStore.getState().documentTitle).toBe('My Active Draft');
    expect(useEditorStore.getState().beats).toEqual([existingBeat]);
    expect(useEditorStore.getState().tags).toHaveLength(1);
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(STAGE_PLAY_ID);

    // Only committing via applyLoadedScriptToStores updates the editor stores.
    applyLoadedScriptToStores(loaded);
    expect(useEditorStore.getState().documentTitle).toBe('Sitcom Import');
    expect(useEditorStore.getState().beats).toEqual([]);
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(MULTICAM_SITCOM_ID);
  });

  it('does not reset editor stores when analyzing pasted text or previewing a sample', async () => {
    const pasted = await loadScriptFromText('INT. LAB - NIGHT\n\nALICE\nHello.');
    expect(pasted.doc.type).toBe('doc');
    expect(useEditorStore.getState().beats).toEqual([existingBeat]);

    const sampleLoaded = sampleToLoadedScript(getSampleScript('tv-pilot'));
    expect(sampleLoaded.templateId).toBe(MULTICAM_SITCOM_ID);
    expect(useEditorStore.getState().documentTitle).toBe('My Active Draft');
    expect(useEditorStore.getState().beats).toEqual([existingBeat]);
    expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(STAGE_PLAY_ID);
  });

  it('preserves original PDF bytes for watermarking when loading a PDF with skipPdfReview', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const pdfBytes = await pdf.save();
    const file = new File([Uint8Array.from(pdfBytes)], 'Deck.pdf', { type: 'application/pdf' });

    const loaded = await loadScriptFromFile(file, { skipPdfReview: true });
    expect(loaded.sourcePdfBytes).toBeInstanceOf(Uint8Array);
    expect(loaded.sourcePdfBytes?.length).toBe(pdfBytes.length);
    expect(loaded.title).toBe('Deck');
  });
});
