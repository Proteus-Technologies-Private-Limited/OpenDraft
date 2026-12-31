/**
 * One place that turns an imported file into editor content.
 *
 * The app can start an import from five different places (File ▸ Import, the
 * welcome dialog, an OS file association, a drop onto the editor, and the
 * project view).  Each used to carry its own copy of the extension→parser
 * dispatch, which meant a new format had to be added five times and the copies
 * drifted.  They all call through here instead.
 *
 * Callers still own what happens *after* the parse — setting the document
 * title, clearing project context, marking the source — because those differ
 * between entry points.
 */
import { restoreSceneNumbering } from './sceneNumbering';
import { plainSceneNumber } from './sceneNumbers';
import { extractFountainPluginData, hasPluginData } from './pluginData';
import { fountainLanguage } from './documentInfoFormats';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { spellChecker } from '../editor/spellchecker';
import type { JSONContent } from '@tiptap/react';
import { importedFormat, restoreImportedFormat, importedLineSpacingFormat } from './importedFormat';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { DEFAULT_PAGE_LAYOUT, type PageLayout } from '../stores/editorStore';
import { parseFountain } from './fountainParser';
import { DEFAULT_SCRIPT_PROFILE } from './scriptProfile';
import { parseFDXFull } from './fdxParser';
import { parseOSF, parseFadeIn, type DocumentFont } from './osfParser';
import { COURIER_FONTS } from './fonts';
import { parseOdraft } from './odraftFormat';
import { parseHighland } from './highlandParser';
import { parseWriterDuet, parseWriterDuetTemplate } from './writerDuetParser';
import { parseCeltx } from './celtxParser';
import { parseStudioBinder } from './studioBinderParser';
import { parseDocx } from './docxImporter';
import { forgetNotesInFdx, hydrateEditorStoresFromContent } from './hydrateStores';
import { restoreRevisionState } from './revisionState';
import { useEditorStore, DEFAULT_TAG_CATEGORIES } from '../stores/editorStore';
import { pluginRegistry, type PluginImporter } from '../plugins/registry';
import { reviewPdfImport, type PdfReviewPurpose } from './pdfImportReview';
import { t } from '../i18n';

export { ImportCancelledError, isImportCancelled } from './pdfImportReview';

/** Every built-in extension File ▸ Import, drag-and-drop and the OS can hand us. */
export const SCREENPLAY_IMPORT_EXTENSIONS = [
  'fountain',
  'fdx',
  'fadein',
  'osf',
  'odraft',
  'pdf',
  'rtf',
  'txt',
  'highland',
  'wdz',
  'wdt',
  'celtx',
  'sbx',
  'scriv',
  'scrivx',
  'zip',
] as const;

/**
 * Built-in extensions whose files are archives or binary rather than text, so
 * they have to be read as bytes.  Reading one as UTF-8 corrupts it.
 */
export const BINARY_IMPORT_EXTENSIONS = ['fadein', 'pdf', 'rtf', 'highland', 'wdz', 'wdt', 'celtx', 'docx', 'scriv', 'zip'];

/**
 * A Word document is read by best guess, so the editor's File > Import keeps
 * it behind its own item and warning. Importing into a project, where several
 * files are read at once and each is listed with its notes, takes it as well.
 */
const PROJECT_ONLY_EXTENSIONS = ['docx'];

/**
 * Built-in extensions a plugin may also read. A .zip is Scrivener's only when
 * it holds a .scrivx; any other zip goes to a plugin that takes .zip.
 */
const SHARED_EXTENSIONS = ['zip'];

/**
 * The app each archive format comes from, so the "cannot be opened on this
 * platform" message names the app to export from rather than always Fade In.
 */
const ARCHIVE_SOURCE_APPS: Record<string, string> = {
  fadein: 'Fade In',
  highland: 'Highland',
  wdz: 'WriterDuet',
  wdt: 'WriterDuet',
  celtx: 'Celtx',
  scriv: 'Scrivener',
  zip: 'Scrivener',
};

export function extensionOf(filename: string): string {
  const match = /\.([^.\\/]+)$/.exec(filename);
  return match ? match[1].toLowerCase() : '';
}

function isBuiltInExtension(ext: string): boolean {
  return (SCREENPLAY_IMPORT_EXTENSIONS as readonly string[]).includes(ext);
}

/**
 * The plugin importer that owns `ext`. A built-in format is never handed to a
 * plugin, so a plugin cannot quietly change how an .fdx opens.
 */
function pluginImporterFor(ext: string): PluginImporter | null {
  if (!ext || (isBuiltInExtension(ext) && !SHARED_EXTENSIONS.includes(ext)) || PROJECT_ONLY_EXTENSIONS.includes(ext)) return null;
  return pluginRegistry.getImporterFor(ext);
}

/**
 * Every extension the import paths accept right now: the built-in ones, then
 * whatever registered plugins add. A function rather than a constant because
 * plugins register after this module loads.
 */
export function importExtensions(): string[] {
  const all: string[] = [...SCREENPLAY_IMPORT_EXTENSIONS];
  for (const importer of pluginRegistry.getImporters()) {
    for (const e of importer.extensions) {
      const ext = e.toLowerCase();
      // A plugin adds formats; it never takes over a built-in one, Word included.
      if (!all.includes(ext) && !PROJECT_ONLY_EXTENSIONS.includes(ext)) all.push(ext);
    }
  }
  return all;
}

/** Extensions that must be read as bytes — built-in archives and binary plugin formats. */
export function binaryImportExtensions(): string[] {
  return importExtensions().filter((ext) => isBinaryImportExtension(ext));
}

/** Every extension a project's Import accepts: the importer's, and Word. */
export function projectImportExtensions(): string[] {
  return [...importExtensions(), ...PROJECT_ONLY_EXTENSIONS];
}

/** File-dialog filter matching {@link importExtensions}. */
export function importFilters(): Array<{ name: string; extensions: string[] }> {
  return [{ name: 'Screenplay', extensions: importExtensions() }];
}

/** Comma-separated accept string for a bare <input type="file">. */
export function importAccept(): string {
  return importExtensions().map((e) => `.${e}`).join(',');
}

export function isBinaryImportExtension(ext: string | null | undefined): boolean {
  if (!ext) return false;
  const lower = ext.toLowerCase();
  if (BINARY_IMPORT_EXTENSIONS.includes(lower)) return true;
  return pluginImporterFor(lower)?.binary === true;
}

export function isImportableExtension(ext: string | null | undefined): boolean {
  if (!ext) return false;
  const lower = ext.toLowerCase();
  return isBuiltInExtension(lower) || pluginImporterFor(lower) !== null;
}

const FORMAT_LABELS: Record<string, string> = {
  fdx: 'Final Draft (.fdx)',
  fountain: 'Fountain (.fountain)',
  fadein: 'Fade In (.fadein)',
  osf: 'Open Screenplay Format (.osf)',
  odraft: 'OpenDraft (.odraft)',
  pdf: 'PDF (.pdf)',
  rtf: 'Rich Text Format (.rtf)',
  highland: 'Highland (.highland)',
  wdz: 'WriterDuet (.wdz)',
  wdt: 'WriterDuet template (.wdt)',
  celtx: 'Celtx (.celtx)',
  sbx: 'StudioBinder (.sbx)',
  docx: 'Microsoft Word (.docx)',
  scriv: 'Scrivener (.scriv)',
  scrivx: 'Scrivener (.scrivx)',
  // A .scriv is a folder, so it usually travels zipped.
  zip: 'Scrivener (.scriv, zipped)',
};

/** Human-readable name for the format an extension denotes. */
export function importFormatLabel(ext: string | null | undefined): string {
  if (!ext) return 'imported file';
  const lower = ext.toLowerCase();
  return FORMAT_LABELS[lower] || pluginImporterFor(lower)?.label || `.${lower}`;
}

export interface ImportedScreenplay {
  /** ProseMirror document to hand to editor.commands.setContent(). */
  doc: JSONContent;
  /** Title carried by the file itself; empty when the format has none. */
  title: string;
  /** e.g. "Fade In (.fadein)" — for setImportedSource(). */
  formatLabel: string;
  /** Non-fatal notes worth surfacing to the user. */
  warnings: string[];
  /**
   * Script settings the file carries, under the keys a saved script stores
   * them (`_revisionMode`, `_sceneNumbersLocked`…). Already applied to the
   * stores when they were hydrated; a caller saving the import straight into
   * a project merges them into the content it saves.
   */
  metadata?: Record<string, unknown>;
}

/**
 * Clear the per-document collections so an import does not inherit beats,
 * notes, tags, character profiles or script format from the document it
 * replaces.
 */
export function resetStoresForImport(): void {
  spellChecker.beginDocument();
  // The script format belongs to the script being replaced, too. A Final Draft,
  // PDF or Fountain file imported while a Stage Play was open came in laid out
  // as a stage play: centred, underlined scene headings and full-width
  // dialogue. Those files name no format, so they start on the standard
  // screenplay one (null). Formats that do carry one — Fade In and OSF element
  // settings, an .odraft's _templateId — set it after this reset.
  useFormattingTemplateStore.getState().setActiveTemplateId(null);
  const store = useEditorStore.getState();
  store.setBeats([]);
  store.setBeatColumns([]);
  store.setPlotlines([]);
  store.setSavedSceneFilters([]);
  store.setShootingSchedule([]);
  store.setScheduleBaseline(null);
  store.setBudget(null);
  store.setShootLog(null);
  store.setMusicCueSheet(null);
  store.setPromptBook(null);
  store.setDistribution(null);
  store.setRights(null);
  store.setLineNotes(null);
  store.setSelfCheck([]);
  store.setProductionContacts([]);
  store.setHouseStyle(null);
  store.setSceneFieldSetup(null);
  store.setDismissedTagSuggestions([]);
  store.setDraftTree(null);
  store.setVisualBoards([]);
  store.setBeatArrangeMode('auto');
  store.setNotes([]);
  store.setGeneralNotes([]);
  forgetNotesInFdx();
  store.setTags([]);
  store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
  store.setCharacterProfiles([]);
  store.setCharacterRelationships([]);
  restoreSceneNumbering(null);
  store.setScenes([]);
  store.resetRevisionState();
  // Genre & pacing belong to the script being replaced, not the import.
  store.setScriptProfile(DEFAULT_SCRIPT_PROFILE);
  usePluginDataStore.getState().setAll({});
}

type ImportedDoc = { content?: Array<{ type?: string; attrs?: Record<string, unknown> }> };

/** Whether a script arrived lettered A, B, C… (a multi-camera script), so it stays lettered. */
export function importedSceneLetters(doc: ImportedDoc): boolean {
  const numbered = (doc.content ?? [])
    .filter((n) => n.type === 'sceneHeading')
    .map((n) => (n.attrs?.sceneNumber == null ? '' : String(n.attrs.sceneNumber).trim()))
    .filter(Boolean);
  return numbered.length > 0 && /^[A-Z]/i.test(numbered[0]) && numbered.every((n) => /^[A-Z]+(\d+[A-Z]*)*$/i.test(n));
}

/**
 * The language a file declared for the script (utils/documentInfoFormats),
 * kept as the script's own (Format › Genre & Pacing), so the
 * files exported from it declare it too.
 */
function withLanguage(result: ImportedScreenplay, language: string | null, hydrateStores: boolean): ImportedScreenplay {
  if (!language) return result;
  const profile = { ...DEFAULT_SCRIPT_PROFILE, language };
  if (hydrateStores) useEditorStore.getState().setScriptProfile(profile);
  // Any app setting marks a payload as OpenDraft's; say it is a new script, as fdxMetadata does.
  return { ...result, metadata: { _sceneHeadingSpaceBefore: null, ...result.metadata, _scriptProfile: profile } };
}

/**
 * Scene numbers a production script arrived with.
 *
 * Only production numbering — an A-number such as 12A, or a gap left by a cut
 * scene — changes anything: it is shown and locked, because opening it with
 * numbers hidden would clear them and showing them unlocked would renumber
 * them, and either undoes the numbers a schedule was built on. Plain 1, 2, 3
 * numbering leaves the script's settings as they were, exactly as before:
 * it is what renumbering would produce anyway. Null means "leave them alone".
 */
export function importedSceneNumbering(doc: ImportedDoc): { visible: boolean; locked: boolean } | null {
  const numbered = (doc.content ?? [])
    .filter((n) => n.type === 'sceneHeading')
    .map((n) => (n.attrs?.sceneNumber == null ? '' : String(n.attrs.sceneNumber).trim()))
    .filter(Boolean);
  if (numbered.length === 0) return null;
  // Plain 1, 2, 3… or A, B, C… (a multi-camera script) is a script's own
  // running order; anything else is a production's numbering, kept locked.
  const plain = (letters: boolean) => numbered.every((n, i) => n.toUpperCase() === plainSceneNumber(i, letters));
  return plain(false) || plain(true) ? null : { visible: true, locked: true };
}

/**
 * The scene-numbering settings an imported script arrives with (production
 * numbering, A/B/C lettering), as saved-script keys, and put into the stores
 * when the import hydrates them. Call after resetStoresForImport. Empty when
 * the script carries nothing to keep.
 */
function importedNumberingMetadata(doc: ImportedDoc, hydrateStores: boolean): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  const numbering = importedSceneNumbering(doc);
  if (numbering) {
    meta._sceneNumbersVisible = numbering.visible;
    meta._sceneNumbersLocked = numbering.locked;
  }
  if (importedSceneLetters(doc)) meta._sceneLetters = true;
  if (!Object.keys(meta).length) return meta;
  // With metadata the payload reads as OpenDraft's, so it says it is a new
  // script, as fdxMetadata does, or it would be taken for a pre-2-line one.
  meta._sceneHeadingSpaceBefore = null;
  if (hydrateStores) {
    const store = useEditorStore.getState();
    if (numbering) {
      store.setSceneNumbersVisible(numbering.visible);
      store.setSceneNumbersLocked(numbering.locked);
    }
    store.setSceneLetters(meta._sceneLetters === true);
  }
  return meta;
}

/**
 * The script settings an .fdx carries, as the keys a saved script stores them
 * under (see utils/saveContent): its revisions — the mode, the active colour,
 * every colour used and the marks — and its scene numbering.
 */
export function fdxMetadata(parsed: ReturnType<typeof parseFDXFull>): Record<string, unknown> {
  const meta: Record<string, unknown> = {};
  if (parsed.pageLayout) meta._pageLayout = { ...DEFAULT_PAGE_LAYOUT, ...parsed.pageLayout };
  const r = parsed.revisions;
  if (r) {
    meta._revisionMode = r.mode;
    meta._revisionColor = r.color ?? r.colors[r.colors.length - 1] ?? undefined;
    meta._revisionHistory = r.colors.map((color) => ({ color, date: '' }));
    meta._revisionSettings = r.settings;
  }
  Object.assign(meta, importedNumberingMetadata(parsed.doc as ImportedDoc, false));
  // Any app setting in a saved payload marks it as written by OpenDraft, and
  // one with no spacing key is then taken for a script from before the
  // two-line scene-heading standard (utils/elementSpacing). An import is new,
  // so it says so: null follows the template, exactly as a bare import did.
  if (hasPluginData(parsed.pluginData)) meta._pluginData = parsed.pluginData;
  if (Object.keys(meta).length > 0) meta._sceneHeadingSpaceBefore = null;
  return meta;
}

/**
 * Make an imported file's own formatting the new script's: its page layout and
 * element rules, as the metadata saved with the script and, when the import
 * opens in the editor, in the stores. Null `template` follows the default.
 */
function adoptImportedFormat(
  template: FormattingTemplate | null,
  pageLayout: Partial<PageLayout> | undefined,
  hydrateStores: boolean,
  applyFonts: () => void = () => {},
): Record<string, unknown> {
  const metadata: Record<string, unknown> = { _pageLayout: { ...DEFAULT_PAGE_LAYOUT, ...pageLayout }, _sceneHeadingSpaceBefore: null };
  if (template) { metadata._templateSnapshot = template; metadata._templateId = template.id; }
  if (hydrateStores) {
    resetStoresForImport();
    applyFonts();
    applyImportedLayout(pageLayout);
    if (template) restoreImportedFormat(template);
    else useFormattingTemplateStore.getState().restoreDocumentTemplate(null);
  }
  return metadata;
}

export function applyImportedLayout(layout?: Partial<PageLayout>): void {
  if (layout) useEditorStore.getState().setPageLayout({ ...DEFAULT_PAGE_LAYOUT, ...layout });
}

/** Apply the page layout, beats and cast an .fdx carries alongside its text. */
function applyFdxSideEffects(parsed: ReturnType<typeof parseFDXFull>): void {
  const store = useEditorStore.getState();

  // Revisions and scene numbering: what fdxMetadata() reads, put into the
  // store exactly as reopening a saved script would.
  const meta = fdxMetadata(parsed);
  if (meta._revisionHistory) restoreRevisionState(meta);
  if (typeof meta._sceneNumbersVisible === 'boolean') store.setSceneNumbersVisible(meta._sceneNumbersVisible);
  if (typeof meta._sceneNumbersLocked === 'boolean') store.setSceneNumbersLocked(meta._sceneNumbersLocked);
  store.setSceneLetters(meta._sceneLetters === true);

  applyImportedLayout(parsed.pageLayout ?? undefined);

  if (parsed.beats.length > 0) {
    store.setBeats(parsed.beats);
    if (parsed.beatColumns.length > 0) store.setBeatColumns(parsed.beatColumns);
  }

  if (parsed.castList.length > 0 || parsed.characterHighlighting.length > 0) {
    const highlightMap = new Map(parsed.characterHighlighting.map((h) => [h.name.toUpperCase(), h]));
    for (const member of parsed.castList) {
      const hl = highlightMap.get(member.name.toUpperCase());
      store.upsertCharacterProfile(member.name, {
        description: member.description,
        color: hl?.color || '',
        highlighted: hl?.highlighted || false,
      });
      highlightMap.delete(member.name.toUpperCase());
    }
    // Highlights for characters with no cast-list entry of their own.
    for (const [, hl] of highlightMap) {
      store.upsertCharacterProfile(hl.name, { color: hl.color, highlighted: hl.highlighted });
    }
  }
}

/**
 * Put the file's own typeface on the page.
 *
 * A Fade In stage play set in Times New Roman, a BBC radio script in Arial, or
 * a Final Draft script in anything but Courier all carry the typeface on their
 * element settings rather than their text, so without this the script imports
 * in whatever the editor already had — Courier Prime — and the format the
 * writer chose is lost.
 *
 * Courier variants are left alone deliberately: Courier Prime is OpenDraft's
 * own screenplay face and is metric-compatible with the Couriers files name,
 * so switching to a worse one would be a downgrade, not fidelity.
 */
function applyDocumentFont(font: DocumentFont): void {
  const store = useEditorStore.getState();
  if (font.family && !COURIER_FONTS.includes(font.family)) store.setFontFamily(font.family);

  const size = parseInt(font.size, 10);
  if (Number.isFinite(size) && size > 0 && size !== store.fontSize) store.setFontSize(size);
}

export interface ParseScreenplayOptions {
  /**
   * Whether to push the file's beats, cast, page layout, notes and tags into
   * the editor stores.  True when the import replaces the open document;
   * false when it only creates a script in a project, where clobbering the
   * open document's state would be wrong.
   */
  hydrateStores?: boolean;
  /**
   * Whether a PDF goes through the import preview, where the writer corrects
   * misread element types before anything is replaced. Default true; a
   * headless caller passes false. Cancelling the preview rejects with an
   * ImportCancelledError (see isImportCancelled) — callers say nothing then.
   */
  review?: boolean;
  /** What the preview tells the writer the file is for: opening it (the default) or comparing against it. */
  reviewPurpose?: PdfReviewPurpose;
}

/**
 * Parse an imported screenplay and, unless told otherwise, restore whatever
 * editor state the format carries.  `data` must be an ArrayBuffer for archive
 * formats (see {@link isBinaryImportExtension}) and a string otherwise.
 *
 * Throws with a user-facing message when the file cannot be read.
 */
async function parseScreenplayImportInternal(
  filename: string,
  data: string | ArrayBuffer,
  options: ParseScreenplayOptions = {},
): Promise<ImportedScreenplay> {
  const { hydrateStores = true, review = true, reviewPurpose = 'import' } = options;
  const ext = extensionOf(filename);
  const formatLabel = importFormatLabel(ext);

  // The binder alone, without the folder of documents around it. The desktop
  // app reads that folder when a .scrivx is picked (utils/fileOps), so this is
  // only reached where a picked file is all there is.
  if (ext === 'scrivx') throw new Error(t('messages:import.scrivenerZip'));
  if (isBinaryImportExtension(ext) && typeof data === 'string') {
    throw new Error(
      t('messages:import.archiveNotOpenable', { format: formatLabel, app: ARCHIVE_SOURCE_APPS[ext] ?? 'Fade In' }),
    );
  }
  if (!isBinaryImportExtension(ext) && typeof data !== 'string') {
    throw new Error(t('messages:import.expectedText', { format: formatLabel }));
  }

  // Every branch parses before it touches the stores. Resetting first meant a
  // file that failed to parse had already wiped the open script's beats, notes,
  // tags, cast and scene list, while its text stayed on screen — and saving it
  // then saved it without them.
  const scrivenerZip = ext === 'zip' && await (await import('./scrivenerImport')).isScrivenerZip(data as ArrayBuffer);
  const plugin = scrivenerZip ? null : pluginImporterFor(ext);
  if (plugin) {
    const parsed = await plugin.parse(filename, data);
    if (hydrateStores) resetStoresForImport();
    return { doc: parsed.doc, title: parsed.title || '', formatLabel, warnings: parsed.warnings ?? [] };
  }

  // A PDF and an RTF keep no element types, only where each line sits; both
  // are read by layout and go through the same preview. So is a Scrivener
  // project, whose documents are RTF files.
  if (ext === 'pdf' || ext === 'rtf' || ext === 'scriv' || ext === 'zip') {
    // Loaded on demand: the PDF reader is large, and only these imports need it.
    const parsed = ext === 'pdf'
      ? await (await import('./pdfImport')).parsePdfScreenplay(data as ArrayBuffer)
      : ext === 'rtf'
        ? (await import('./rtfImport')).parseRtfScreenplay(data as ArrayBuffer | string)
        : await (await import('./scrivenerImport')).parseScrivener(data as ArrayBuffer);
    // The preview comes before anything touches the stores: Cancel must leave
    // the open script exactly as it was.
    if (review) parsed.doc = await reviewPdfImport(filename, parsed, reviewPurpose);
    // A shooting script's scene numbers come across as printed. Production
    // numbering (12A, gaps) is shown and locked exactly as an .fdx's would be.
    if (hydrateStores) resetStoresForImport();
    const metadata = importedNumberingMetadata(parsed.doc as ImportedDoc, hydrateStores);
    return {
      doc: parsed.doc,
      title: parsed.title,
      formatLabel,
      warnings: parsed.warnings,
      ...(Object.keys(metadata).length ? { metadata } : {}),
    };
  }

  if (ext === 'fadein' || ext === 'osf') {
    const parsed = ext === 'fadein' ? await parseFadeIn(data as ArrayBuffer) : parseOSF(data as string);
    const template = parsed.elementRules && Object.keys(parsed.elementRules).length ? importedFormat(parsed.elementRules) : null;
    const metadata = adoptImportedFormat(template, parsed.pageLayout ?? undefined, hydrateStores, () => applyDocumentFont(parsed.documentFont));
    return { doc: parsed.doc, title: parsed.scriptTitle, formatLabel, warnings: parsed.warnings, metadata };
  }

  if (ext === 'docx') {
    const parsed = await parseDocx(data as ArrayBuffer);
    if (hydrateStores) resetStoresForImport();
    const metadata = importedNumberingMetadata(parsed.doc as ImportedDoc, hydrateStores);
    return {
      doc: parsed.doc as JSONContent, title: parsed.scriptTitle, formatLabel, warnings: parsed.warnings,
      ...(Object.keys(metadata).length ? { metadata } : {}),
    };
  }

  // A WriterDuet template: a new script that starts as the template does, in its formatting.
  if (ext === 'wdt') {
    const parsed = await parseWriterDuetTemplate(data as ArrayBuffer);
    const { rules, customRules, forceBreakBefore, lineHeightMultiplier, pageLayout } = parsed.format;
    const template = importedFormat(rules, {
      name: filename.replace(/^.*[\\/]/, '').replace(/\.wdt$/i, '') || formatLabel,
      customRules, forceBreakBefore, lineHeightMultiplier,
    });
    const metadata = adoptImportedFormat(template, pageLayout, hydrateStores);
    return { doc: parsed.doc as JSONContent, title: parsed.title, formatLabel, warnings: parsed.warnings, metadata };
  }

  // Other screenwriting apps' archives: Highland's zipped Fountain, WriterDuet's
  // operation log, Celtx's HTML project. See each parser for the format.
  if (ext === 'highland' || ext === 'wdz' || ext === 'celtx') {
    const parse = ext === 'highland' ? parseHighland : ext === 'wdz' ? parseWriterDuet : parseCeltx;
    const parsed = await parse(data as ArrayBuffer);
    // Celtx and Highland carry scene numbers; production numbering is shown
    // and locked exactly as an .fdx's would be, and lettering is kept.
    if (hydrateStores) resetStoresForImport();
    const metadata = importedNumberingMetadata(parsed.doc as ImportedDoc, hydrateStores);
    return {
      doc: parsed.doc as JSONContent,
      title: parsed.title,
      formatLabel,
      warnings: parsed.warnings,
      ...(Object.keys(metadata).length ? { metadata } : {}),
    };
  }

  const text = data as string;

  if (ext === 'sbx') {
    const parsed = parseStudioBinder(text);
    if (hydrateStores) resetStoresForImport();
    const metadata = importedNumberingMetadata(parsed.doc as ImportedDoc, hydrateStores);
    return {
      doc: parsed.doc as JSONContent,
      title: parsed.title,
      formatLabel,
      warnings: parsed.warnings,
      ...(Object.keys(metadata).length ? { metadata } : {}),
    };
  }

  if (ext === 'fdx') {
    const parsed = parseFDXFull(text);
    // Line spacing travels as the script's own format, as a Fade In file's
    // element rules do. Single-spaced files — nearly all — get none.
    const spacingFormat = parsed.lineSpacing ? importedLineSpacingFormat(parsed.lineSpacing) : null;
    const metadata = fdxMetadata(parsed);
    if (spacingFormat) {
      metadata._templateId = spacingFormat.id;
      metadata._templateSnapshot = spacingFormat;
      // Any app setting marks a payload as OpenDraft's; say it is a new one,
      // as fdxMetadata does, or it would be taken for a pre-2-line script.
      metadata._sceneHeadingSpaceBefore = null;
    }
    if (hydrateStores) {
      resetStoresForImport();
      usePluginDataStore.getState().setAll(parsed.pluginData);
      applyFdxSideEffects(parsed);
      applyDocumentFont(parsed.documentFont);
      if (spacingFormat && !useFormattingTemplateStore.getState().restoreDocumentTemplate(spacingFormat.id, spacingFormat)) {
        console.warn('[import] the .fdx line spacing could not be applied; the script opens single-spaced');
      }
    }
    return withLanguage({ doc: parsed.doc, title: '', formatLabel, warnings: [], metadata }, parsed.language, hydrateStores);
  }

  if (ext === 'odraft') {
    let parsed;
    try {
      parsed = parseOdraft(text);
    } catch (err) {
      throw new Error(t('messages:import.invalidOdraft', { message: err instanceof Error ? err.message : String(err) }));
    }
    // Bring back notes, tags, beats and character profiles — without this an
    // imported .odraft comes back as bare text with all of that dropped.
    if (hydrateStores) {
      resetStoresForImport();
      if (!hydrateEditorStoresFromContent(parsed.content)) useFormattingTemplateStore.getState().restoreDocumentTemplate(null);
    }
    // Images travel in the envelope's `assets` array. They were ignored here
    // entirely, so even a backup that had carefully packed them came back with
    // every picture broken. Restoring them under their original ids is what
    // makes the document's own references resolve again.
    if (parsed.assets?.length) {
      try {
        const { unpackScratchAssets } = await import('../services/snapshotAssets');
        await unpackScratchAssets(parsed.assets);
      } catch (err) {
        console.warn('[import] could not restore images from the .odraft file:', err);
      }
    }
    return {
      doc: parsed.content,
      title: parsed.meta.title || '',
      formatLabel,
      warnings: [],
    };
  }

  // .fountain, .txt, and anything else we were handed as plain text. Plugin
  // data rides in a boneyard block of its own, taken out before parsing.
  const { text: fountainText, data: pluginData } = extractFountainPluginData(text);
  const doc = parseFountain(fountainText);
  if (hydrateStores) {
    resetStoresForImport();
    usePluginDataStore.getState().setAll(pluginData);
  }
  // Fountain keeps scene numbers (#12A#), so production numbering and
  // lettering come across as from any other import.
  const metadata = importedNumberingMetadata(doc as ImportedDoc, hydrateStores);
  // With metadata the payload reads as OpenDraft's, so it says it is a new
  // script, as fdxMetadata does, or it would be taken for a pre-2-line one.
  if (hasPluginData(pluginData)) Object.assign(metadata, { _pluginData: pluginData, _sceneHeadingSpaceBefore: null });
  return withLanguage(
    { doc, title: '', formatLabel, warnings: [], ...(Object.keys(metadata).length ? { metadata } : {}) },
    fountainLanguage(fountainText), hydrateStores,
  );
}

/** A successful conversion is not a promise that an external format is lossless. */
export async function parseScreenplayImport(filename: string, data: string | ArrayBuffer, options: ParseScreenplayOptions = {}): Promise<ImportedScreenplay> {
  const result = await parseScreenplayImportInternal(filename, data, options);
  const format = extensionOf(filename);
  if (format !== 'odraft') {
    const fidelity = { format, warnings: [...result.warnings], uncertain: true };
    result.metadata = { ...result.metadata, _sourceFidelity: fidelity };
    if (options.hydrateStores !== false) useEditorStore.setState({ sourceFidelity: fidelity });
  }
  return result;
}
