/**
 * A project's saved script as a PDF, Final Draft or OpenDraft file, laid out
 * by its own saved settings rather than by whichever script the editor has
 * open: its page layout, its format (page breaks, spacing, line spacing,
 * element numbering), its scene and element number display, its revisions
 * and its printing notes. The writer's own preferences — the document font,
 * text colours, whether the title page prints — apply as they do everywhere.
 *
 * Used by a project's export of one script and of several at once.
 */
import type { JSONContent } from '@tiptap/react';
import type { ScriptMeta } from '../services/api';
import { DEFAULT_PAGE_LAYOUT, useEditorStore, type BeatColumn, type BeatInfo, type CharacterProfile, type NoteInfo, type GeneralNote, type PageLayout, type TagCategory, type TagItem } from '../stores/editorStore';
import { useSettingsStore } from '../stores/settingsStore';
import { templateForSavedContent } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { labelSavedContent } from './elementNumbers';
import { withPrintedTargets } from './branches';
import { targetStyleOf } from './branchTargetStyle';
import { resolveSceneHeadingSpaceBefore } from './elementSpacing';
import { readRevisionState } from './revisionState';
import { buildExportFootnotePlan } from './exportFootnotes';
import { normalizePluginData } from './pluginData';
import { renderPDF } from './pdfExporter';
import { exportFDX, notesLeftOutOfFdx } from './fdxExporter';
import { serializeOdraft } from './odraftFormat';
import { exportedContent } from './exportPrivacy';
import { sanitizeExportFilename } from './exportFilename';
import { READING_COPY, recipientWatermark } from './readingCopy';
import type { SavedExportFormat } from './savedExportFormats';

export { SAVED_EXPORT_EXTENSIONS, SAVED_EXPORT_FORMATS, SAVED_EXPORT_LABELS, type SavedExportFormat } from './savedExportFormats';

/** How a PDF is printed for someone else; the other formats carry the script whole. */
export interface SavedExportOptions {
  /** The pages only, without the writer's working marks (utils/readingCopy). */
  readingCopy?: boolean;
  /** Laid across every page: whose copy it is. */
  watermark?: string;
}

export interface SavedScriptFile {
  data: Uint8Array | string;
  /** What the exporter could not carry, to show the writer. */
  warning?: string;
  /** What the writer chose to leave out, which is not a problem but worth saying. */
  notice?: string;
}

/** A saved value that may be stored as JSON text or as the object itself. */
function parsed<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try { return JSON.parse(value) as T; } catch { return fallback; }
  }
  return value as T;
}

/** The script's own page layout, or the default for one saved without one. */
export function savedPageLayout(content: Record<string, unknown>): PageLayout {
  return { ...DEFAULT_PAGE_LAYOUT, ...parsed<Partial<PageLayout>>(content._pageLayout, {}) };
}

/** A saved script in one format, laid out by its own settings. */
export async function exportSavedScript(
  meta: ScriptMeta,
  saved: Record<string, unknown>,
  format: SavedExportFormat,
  options: SavedExportOptions = {},
): Promise<SavedScriptFile> {
  if (format === 'odraft') return { data: serializeOdraft(meta, exportedContent(saved)) };

  // Pending suggestions stay out of every file but .odraft (editor/suggestions).
  const content = { ...saved, ...(withoutSuggestionsJSON(saved as JSONContent) as Record<string, unknown>) };
  const title = meta.title || 'Untitled'; // i18n-ignore: becomes the exported file's name
  const layout = savedPageLayout(content);
  const template = templateForSavedContent(content) ?? INDUSTRY_STANDARD_TEMPLATE;
  const doc = withPrintedTargets(labelSavedContent(content as JSONContent, content), targetStyleOf(template, content._sceneNumbersVisible === true));
  const revisions = readRevisionState(content);
  const notes = parsed<NoteInfo[]>(content._notes, []);
  const generalNotes = parsed<GeneralNote[]>(content._generalNotes, []);
  const footnotes = buildExportFootnotePlan(doc, layout, notes, generalNotes);
  const { fontFamily: documentFont, fontSize } = useEditorStore.getState();
  // Shown only when the script turned them on, the same for every format, as
  // the editor does for a script that never set it.
  const sceneNumbersVisible = content._sceneNumbersVisible === true;

  if (format === 'fdx') {
    const data = exportFDX(
      doc, title,
      parsed<CharacterProfile[]>(content._characterProfiles, []),
      parsed<TagCategory[] | undefined>(content._tagCategories, undefined),
      parsed<TagItem[]>(content._tags, []),
      parsed<BeatInfo[]>(content._beats, []),
      parsed<BeatColumn[]>(content._beatColumns, []),
      layout, { family: documentFont, size: fontSize }, footnotes,
      { mode: revisions.revisionMode, color: revisions.revisionColor, settings: revisions.revisionSettings },
      {
        sceneNumbersVisible,
        elementNumbersVisible: content._elementNumbersVisible !== false,
        pluginData: normalizePluginData(content._pluginData),
        template,
      },
    );
    return { data, notice: notesLeftOutOfFdx(doc, layout) ?? undefined };
  }

  const { bytes, warning } = await renderPDF(doc, title, layout, {
    template,
    sceneHeadingSpaceBefore: resolveSceneHeadingSpaceBefore(content),
    sceneNumbersVisible,
    elementNumbersVisible: content._elementNumbersVisible !== false,
    documentTitle: title,
    documentFont,
    revisionColor: revisions.revisionMode ? revisions.revisionColor : '',
    revisionSettings: revisions.revisionSettings,
    colorRevisedPages: revisions.revisionSettings.colorPages,
    footnotes,
    includeTitlePage: useEditorStore.getState().includeTitlePageInOutput,
    // The writer's last answer in File → Export → PDF (#226).
    textColors: useSettingsStore.getState().pdfTextColors,
    ...(options.readingCopy ? READING_COPY : {}),
    watermark: recipientWatermark(options.watermark ?? ''),
  });
  return { data: bytes, warning };
}

/**
 * File names for several scripts in one archive: each script's title, made
 * unique where two share one ("Pilot.pdf", "Pilot (2).pdf").
 */
export function uniqueFileNames(titles: string[], extension: string): string[] {
  const used = new Set<string>();
  return titles.map((title) => {
    const base = sanitizeExportFilename(title || 'Untitled'); // i18n-ignore: written to disk
    let name = `${base}.${extension}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).${extension}`;
    used.add(name.toLowerCase());
    return name;
  });
}
