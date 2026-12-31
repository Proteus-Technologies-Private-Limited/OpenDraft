import type { JSONContent } from '@tiptap/react';
import { normalizeSceneFieldSetup, type SceneFieldSetup } from '../../utils/sceneStatus';
import {
  DEFAULT_PAGE_LAYOUT,
  DEFAULT_TAG_CATEGORIES,
  useEditorStore,
  type BeatColumn,
  type BeatInfo,
  type CharacterProfile,
  type PageLayout,
  type TagCategory,
  type TagItem,
} from '../../stores/editorStore';
import {
  SYSTEM_TEMPLATES,
  isSystemTemplateId,
  templateForSavedContent,
} from '../../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../../stores/formattingTypes';
import { INDUSTRY_STANDARD_TEMPLATE } from '../../stores/industryStandardTemplate';
import { withPrintedTargets } from '../../utils/branches';
import { targetStyleOf } from '../../utils/branchTargetStyle';
import { hydrateEditorStoresFromContent } from '../../utils/hydrateStores';
import {
  extensionOf,
  isBinaryImportExtension,
  parseScreenplayImport,
  resetStoresForImport,
  type ImportedScreenplay,
} from '../../utils/importScreenplay';
import {
  applySampleMetadataToStores,
  getSampleScript,
  type SampleScript,
  type SampleScriptId,
} from '../../utils/sampleScripts';
import { hasSaveMetadata } from '../../utils/saveContent';
import type { ShootDay } from '../../utils/shootingSchedule';
import { normalizeContacts, type ProductionContact } from '../../utils/productionContacts';
import { normalizeBudget, type Budget } from '../../utils/budget';
import { normalizeShootLog, type ShootLog } from '../../utils/shootLog';
import { normalizeMusicCueSheet, type MusicCueSheet } from '../../utils/musicCueSheet';
import { normalizeLineNotes, type LineNotes } from '../../utils/lineNotes';
import { normalizePromptBook, type PromptBook } from '../../utils/promptBook';
import { normalizeDistribution, type Distribution } from '../../utils/distribution';
import { normalizePlotlines, type Plotline } from '../../utils/plotlines';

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
  productionContacts: ProductionContact[];
  budget: Budget | null;
  shootLog: ShootLog | null;
  musicCueSheet: MusicCueSheet | null;
  promptBook: PromptBook | null;
  distribution: Distribution | null;
  lineNotes: LineNotes | null;
  plotlines: Plotline[];
  sceneFieldSetup: SceneFieldSetup | null;
  templateId: string | null;
  template: FormattingTemplate | null;
  pageLayout: PageLayout;
  sceneNumbersVisible: boolean;
  payload: Record<string, unknown> | null;
  sampleId: SampleScriptId | null;
  sourceName: string;
  /** Original uploaded PDF bytes when the source file was a `.pdf`, so watermarking stamps original pages directly. */
  sourcePdfBytes: Uint8Array | null;
}

/**
 * The script as files and paper have it, with where each choice leads in words
 * (utils/branches). `doc` keeps the links, for opening it in the editor.
 */
export function printedDoc({ doc, template, sceneNumbersVisible }: Pick<LoadedScript, 'doc' | 'template' | 'sceneNumbersVisible'>): JSONContent {
  return withPrintedTargets(doc, targetStyleOf(template ?? INDUSTRY_STANDARD_TEMPLATE, sceneNumbersVisible));
}

function parseArray<T>(value: unknown, fallback: T[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch { /* ignore malformed JSON */ }
  }
  return fallback;
}

function parseLayout(value: unknown, template: FormattingTemplate | null): PageLayout {
  if (value && typeof value === 'object') {
    return { ...DEFAULT_PAGE_LAYOUT, ...(value as Partial<PageLayout>) };
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_PAGE_LAYOUT, ...(parsed as Partial<PageLayout>) };
      }
    } catch { /* ignore malformed JSON */ }
  }
  if (template?.pageLayout) {
    return { ...DEFAULT_PAGE_LAYOUT, ...template.pageLayout };
  }
  return DEFAULT_PAGE_LAYOUT;
}

function buildLoadedScriptFromImport(
  imported: ImportedScreenplay,
  sourceName: string,
  fallbackTitle: string,
  sourcePdfBytes: Uint8Array | null = null,
): LoadedScript {
  const payload: Record<string, unknown> = {
    ...(imported.doc as Record<string, unknown>),
    ...(imported.metadata ?? {}),
  };
  const template = templateForSavedContent(payload);
  const templateId = template?.id ?? (typeof payload._templateId === 'string' && payload._templateId ? payload._templateId : null);

  return {
    title: imported.title || fallbackTitle,
    formatLabel: imported.formatLabel,
    doc: imported.doc,
    warnings: imported.warnings,
    characterProfiles: parseArray<CharacterProfile>(payload._characterProfiles, []),
    beats: parseArray<BeatInfo>(payload._beats, []),
    beatColumns: parseArray<BeatColumn>(payload._beatColumns, []),
    tags: parseArray<TagItem>(payload._tags, []),
    tagCategories: parseArray<TagCategory>(payload._tagCategories, [...DEFAULT_TAG_CATEGORIES]),
    shootingSchedule: parseArray<ShootDay>(payload._shootingSchedule, []),
    productionContacts: normalizeContacts(parseArray<unknown>(payload._productionContacts, [])),
    budget: normalizeBudget(payload._budget),
    shootLog: normalizeShootLog(payload._shootLog),
    musicCueSheet: normalizeMusicCueSheet(payload._musicCueSheet),
    promptBook: normalizePromptBook(payload._promptBook),
    distribution: normalizeDistribution(payload._distribution),
    lineNotes: normalizeLineNotes(payload._lineNotes),
    plotlines: normalizePlotlines(parseArray<unknown>(payload._plotlines, [])),
    sceneFieldSetup: normalizeSceneFieldSetup(payload._sceneFields),
    templateId,
    template,
    pageLayout: parseLayout(payload._pageLayout, template),
    sceneNumbersVisible: payload._sceneNumbersVisible === true,
    payload: hasSaveMetadata(payload) ? payload : null,
    sampleId: null,
    sourceName,
    sourcePdfBytes,
  };
}

export interface LoadScriptOptions {
  /** Skip the screenplay element-review modal when importing a PDF solely for PDF stamping. */
  skipPdfReview?: boolean;
}

export async function loadScriptFromFile(file: File, options: LoadScriptOptions = {}): Promise<LoadedScript> {
  const ext = extensionOf(file.name);
  const data = isBinaryImportExtension(ext)
    ? await file.arrayBuffer()
    : await file.text();
  // Clone PDF bytes before pdfjs-dist can transfer/detach the ArrayBuffer.
  const sourcePdfBytes = ext === 'pdf' ? new Uint8Array(data as ArrayBuffer).slice() : null;
  const fallbackTitle = file.name.replace(/\.[^.]+$/, '') || 'Untitled';
  try {
    // Never touch global editor stores while working inside standalone web tools.
    const imported = await parseScreenplayImport(file.name, data, {
      hydrateStores: false,
      review: options.skipPdfReview ? false : true,
      reviewPurpose: 'import',
    });
    return buildLoadedScriptFromImport(imported, file.name, fallbackTitle, sourcePdfBytes);
  } catch (err) {
    // Artwork/scanned PDFs on the Watermark tool may have no extractable screenplay text;
    // keep them loadable as raw PDFs if pdf-lib can open them.
    if (ext === 'pdf' && options.skipPdfReview && sourcePdfBytes) {
      const { stampOriginalPdf } = await import('../../utils/pdfWatermark');
      await stampOriginalPdf(sourcePdfBytes, {});
      return {
        title: fallbackTitle,
        formatLabel: 'PDF',
        doc: { type: 'doc', content: [{ type: 'action' }] },
        warnings: [],
        characterProfiles: [],
        beats: [],
        beatColumns: [],
        tags: [],
        tagCategories: [...DEFAULT_TAG_CATEGORIES],
        shootingSchedule: [],
        productionContacts: [],
        budget: null,
        shootLog: null,
        musicCueSheet: null,
        promptBook: null,
        distribution: null,
        lineNotes: null,
        plotlines: [],
        sceneFieldSetup: null,
        templateId: null,
        template: null,
        pageLayout: DEFAULT_PAGE_LAYOUT,
        sceneNumbersVisible: false,
        payload: null,
        sampleId: null,
        sourceName: file.name,
        sourcePdfBytes,
      };
    }
    throw err;
  }
}

export async function loadScriptFromText(
  text: string,
  sourceName = 'script.fountain',
  fallbackTitle = 'Untitled Screenplay',
): Promise<LoadedScript> {
  const imported = await parseScreenplayImport(sourceName, text, {
    hydrateStores: false,
  });
  return buildLoadedScriptFromImport(imported, sourceName, fallbackTitle);
}

export function sampleToLoadedScript(
  sample: SampleScript,
  overrides: { title?: string; formatLabel?: string; doc?: JSONContent; sourceName?: string } = {},
): LoadedScript {
  const template = sample.templateId && isSystemTemplateId(sample.templateId)
    ? SYSTEM_TEMPLATES[sample.templateId]
    : null;
  return {
    title: overrides.title ?? sample.title,
    formatLabel: overrides.formatLabel ?? 'OpenDraft Sample',
    doc: overrides.doc ?? sample.doc,
    warnings: [],
    characterProfiles: sample.characterProfiles.map((p) => ({ ...p })),
    beats: sample.beats.map((b) => ({ ...b })),
    beatColumns: sample.beatColumns.map((c) => ({ ...c })),
    tags: [],
    tagCategories: [...DEFAULT_TAG_CATEGORIES],
    shootingSchedule: [],
    productionContacts: [],
    budget: null,
    shootLog: null,
    musicCueSheet: null,
    promptBook: null,
    distribution: null,
    lineNotes: null,
    plotlines: [],
    sceneFieldSetup: null,
    templateId: sample.templateId,
    template,
    pageLayout: template?.pageLayout ? { ...DEFAULT_PAGE_LAYOUT, ...template.pageLayout } : DEFAULT_PAGE_LAYOUT,
    sceneNumbersVisible: false,
    payload: null,
    sampleId: sample.id,
    sourceName: overrides.sourceName ?? `${sample.id}.odraft`,
    sourcePdfBytes: null,
  };
}

/** Commit a tool's loaded script metadata into the global editor stores right before opening `/` in the editor. */
export function applyLoadedScriptToStores(loaded: LoadedScript): void {
  if (loaded.sampleId) {
    applySampleMetadataToStores(getSampleScript(loaded.sampleId));
    return;
  }

  resetStoresForImport();
  const store = useEditorStore.getState();
  store.setPageLayout(DEFAULT_PAGE_LAYOUT);
  store.setFontFamily('Courier Prime');
  store.setFontSize(12);
  store.setSceneNumbersVisible(false);
  store.setSceneNumbersLocked(false);
  store.setSceneLetters(false);
  store.setElementNumbersVisible(true);
  store.setSceneHeadingSpaceBefore(null);
  useEditorStore.setState({ sourceFidelity: null });

  if (loaded.payload) {
    hydrateEditorStoresFromContent(loaded.payload);
  }
  store.setDocumentTitle(loaded.title);
  store.setImportedSource({ name: loaded.sourceName, format: loaded.formatLabel });
}
