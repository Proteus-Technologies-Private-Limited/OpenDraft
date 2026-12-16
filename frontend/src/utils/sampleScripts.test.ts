import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_PAGE_LAYOUT, useEditorStore } from '../stores/editorStore';
import { newBoard } from './visualBoards';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { MULTICAM_SITCOM_ID } from '../stores/templates/multicamSitcomTemplate';
import {
  SAMPLE_SCRIPTS,
  applySampleMetadataToStores,
  getSampleScript,
  resolveSampleParam,
} from './sampleScripts';

describe('sampleScripts', () => {
  it('provides four distinct curated samples with title pages, characters, and beats', () => {
    expect(SAMPLE_SCRIPTS.length).toBe(4);
    const ids = new Set(SAMPLE_SCRIPTS.map((s) => s.id));
    expect(ids.size).toBe(4);

    for (const sample of SAMPLE_SCRIPTS) {
      expect(sample.title.trim().length).toBeGreaterThan(0);
      expect(sample.doc.type).toBe('doc');
      const content = sample.doc.content ?? [];
      expect(content.some((n) => n.type === 'titlePage')).toBe(true);
      expect(content.some((n) => n.type === 'sceneHeading')).toBe(true);
      expect(content.some((n) => n.type === 'dialogue')).toBe(true);
      expect(sample.characterProfiles.length).toBeGreaterThan(0);
      expect(sample.beats.length).toBeGreaterThan(0);
      expect(sample.beatColumns.length).toBeGreaterThan(0);
    }
  });

  it('resolves known sample IDs and falls back to thriller for unknown ones', () => {
    expect(getSampleScript('short-film').id).toBe('short-film');
    expect(getSampleScript('TV-PILOT').id).toBe('tv-pilot');
    expect(getSampleScript('stage-play').id).toBe('stage-play');
    expect(getSampleScript('unknown').id).toBe('thriller');
    expect(getSampleScript(null).id).toBe('thriller');
  });

  it('parses ?sample=... URL search parameters safely', () => {
    expect(resolveSampleParam('')).toBeNull();
    expect(resolveSampleParam('?foo=bar')).toBeNull();
    expect(resolveSampleParam('?sample=0')).toBeNull();
    expect(resolveSampleParam('?sample=false')).toBeNull();
    expect(resolveSampleParam('?sample=short-film')).toBe('short-film');
    expect(resolveSampleParam('?sample=1')).toBe('thriller');
    expect(resolveSampleParam('?sample=true')).toBe('thriller');
  });

  describe('applySampleMetadataToStores', () => {
    beforeEach(() => {
      useFormattingTemplateStore.getState().setActiveTemplateId(MULTICAM_SITCOM_ID);
      const store = useEditorStore.getState();
      store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT, leftMargin: 2.0 });
      store.setFontFamily('Times New Roman');
      store.setFontSize(14);
      store.setSceneNumbersVisible(true);
      store.setSceneNumbersLocked(true);
      store.setElementNumbersVisible(false);
      useEditorStore.setState({ sourceFidelity: { format: 'fdx', warnings: ['warn'], uncertain: true } });
    });

    it('resets inherited import layout, font, numbering, and source fidelity when loading a sample', () => {
      const sample = getSampleScript('short-film');
      applySampleMetadataToStores(sample);

      const store = useEditorStore.getState();
      expect(useFormattingTemplateStore.getState().activeTemplateId).toBe(sample.templateId);
      expect(store.documentTitle).toBe(sample.title);
      expect(store.pageLayout).toEqual(DEFAULT_PAGE_LAYOUT);
      expect(store.fontFamily).toBe('Courier Prime');
      expect(store.fontSize).toBe(12);
      expect(store.sceneNumbersVisible).toBe(false);
      expect(store.sceneNumbersLocked).toBe(false);
      expect(store.elementNumbersVisible).toBe(true);
      expect(store.sourceFidelity).toBeNull();
    });

    it('drops the previous script\'s cast and crew and visual boards when loading a sample', () => {
      useEditorStore.getState().setProductionContacts([{ id: 'c1', department: 'crew', name: 'Ana Ruiz', role: 'Director' }]);
      useEditorStore.getState().setVisualBoards([newBoard('mood', 'Look')]);
      expect(useEditorStore.getState().productionContacts).toHaveLength(1);
      applySampleMetadataToStores(getSampleScript('short-film'));
      expect(useEditorStore.getState().productionContacts).toEqual([]);
      expect(useEditorStore.getState().visualBoards).toEqual([]);
    });
  });
});
