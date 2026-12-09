import type { JSONContent } from '@tiptap/react';
import type { BeatColumn, BeatInfo, CharacterProfile, TagCategory, TagItem } from '../../stores/editorStore';
import type { ShootDay } from '../../utils/shootingSchedule';
import { useEditorStore } from '../../stores/editorStore';
import { useFormattingTemplateStore } from '../../stores/formattingTemplateStore';
import { extensionOf, isBinaryImportExtension, parseScreenplayImport } from '../../utils/importScreenplay';
import type { SampleScriptId } from '../../utils/sampleScripts';

export interface LoadedScript {
  title: string;
  formatLabel: string;
  doc: JSONContent;
  warnings: string[];
  characterProfiles: CharacterProfile[];
  beats: BeatInfo[];
  beatColumns: BeatColumn[];
  tags: TagItem[];
  tagCategories: TagCategory[];
  shootingSchedule: ShootDay[];
  templateId: string | null;
  sampleId: SampleScriptId | null;
  sourceName: string;
}

export async function loadScriptFromFile(file: File): Promise<LoadedScript> {
  const ext = extensionOf(file.name);
  const data = isBinaryImportExtension(ext)
    ? await file.arrayBuffer()
    : await file.text();
  const imported = await parseScreenplayImport(file.name, data, {
    hydrateStores: true,
    reviewPurpose: 'import',
  });
  const store = useEditorStore.getState();
  const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Untitled';
  return {
    title: imported.title || fallbackTitle,
    formatLabel: imported.formatLabel,
    doc: imported.doc,
    warnings: imported.warnings,
    characterProfiles: store.characterProfiles,
    beats: store.beats,
    beatColumns: store.beatColumns,
    tags: store.tags,
    tagCategories: store.tagCategories,
    shootingSchedule: store.shootingSchedule,
    templateId: useFormattingTemplateStore.getState().activeTemplateId,
    sampleId: null,
    sourceName: file.name,
  };
}
