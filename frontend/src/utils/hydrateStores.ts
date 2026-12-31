import { spellChecker } from '../editor/spellchecker';
import { normalizePluginData } from './pluginData';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { readSourceFidelity } from './sourceFidelity';
/**
 * Restore the `_`-prefixed app metadata from an imported `.odraft` payload.
 *
 * A saved script is the document plus notes, tags, beats, character profiles
 * and layout, all carried as `_`-prefixed top-level keys (see
 * `utils/saveContent.ts`). Loading a script from the library restores all of
 * them; importing an `.odraft` file did not, so an imported backup came back
 * as bare text with every note and tag silently dropped.
 *
 * Scope note: this covers the metadata that lives purely in `editorStore` and
 * the template store. The script-load path in ScreenplayEditor additionally
 * rehydrates per-document dictionary and grammar state, which is entangled
 * with project-dictionary migration I/O and is deliberately not duplicated
 * here — spell/grammar preferences fall back to the current defaults on
 * import, which is the pre-existing behaviour.
 */
import { useEditorStore, DEFAULT_TAG_CATEGORIES, DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { hasSaveMetadata } from './saveContent';
import { resolveSceneHeadingSpaceBefore } from './elementSpacing';
import { restoreRevisionState } from './revisionState';
import { normalizeScriptProfile } from './scriptProfile';
import { readDraftTree } from './draftTree';

/**
 * Some payloads store these as JSON strings rather than arrays/objects,
 * depending on which backend wrote them.
 */
function parseAttr<T>(value: unknown, fallback: T): T {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/**
 * Whether private notes go into .fdx files is decided script by script, so a
 * script that brings no page layout must not inherit the last one's answer.
 * The margins and headers kept beside it do carry over.
 */
export function forgetNotesInFdx(): void {
  const { pageLayout, setPageLayout } = useEditorStore.getState();
  if (!pageLayout.footnotes?.nonPrintingInFdx) return;
  const footnotes = { ...pageLayout.footnotes };
  delete footnotes.nonPrintingInFdx;
  setPageLayout({ ...pageLayout, footnotes });
}

/**
 * Apply an imported payload's metadata to the stores.
 *
 * Returns false and leaves metadata unchanged when the payload carries none —
 * importing a v1 file or a bare document must never wipe the state the user
 * already has with empty defaults.
 */
export function hydrateEditorStoresFromContent(
  content: Record<string, unknown> | null | undefined,
): boolean {
  spellChecker.beginDocument();
  if (!content || !hasSaveMetadata(content)) return false;

  const store = useEditorStore.getState();
  const c = content as Record<string, any>;
  useEditorStore.setState({ sourceFidelity: readSourceFidelity(c._sourceFidelity) });

  store.setNotes(parseAttr(c._notes, []));
  store.setGeneralNotes(parseAttr(c._generalNotes, []));
  store.setTags(parseAttr(c._tags, []));
  store.setTagCategories(parseAttr(c._tagCategories, DEFAULT_TAG_CATEGORIES));
  store.setCharacterProfiles(parseAttr(c._characterProfiles, []));
  store.setCharacterRelationships(parseAttr(c._characterRelationships, []));
  store.setBeats(parseAttr(c._beats, []));
  store.setBeatColumns(parseAttr(c._beatColumns, []));
  store.setPlotlines(parseAttr(c._plotlines, []));
  store.setShootingSchedule(parseAttr(c._shootingSchedule, []));
  store.setScheduleBaseline(c._scheduleBaseline);
  store.setBudget(c._budget);
  store.setShootLog(c._shootLog);
  store.setMusicCueSheet(c._musicCueSheet);
  store.setPromptBook(c._promptBook);
  store.setDistribution(c._distribution);
  store.setRights(c._rights);
  store.setLineNotes(c._lineNotes);
  store.setSelfCheck(c._selfCheck);
  store.setVisualBoards(parseAttr(c._visualBoards, []));
  store.setProductionContacts(parseAttr(c._productionContacts, []));
  store.setSceneFieldSetup(c._sceneFields ?? null);
  store.setSavedSceneFilters(c._sceneFilters);
  store.setDismissedTagSuggestions(c._dismissedTagSuggestions);
  store.setHouseStyle(c._houseStyle);
  store.setDraftTree(readDraftTree(c));
  if (c._beatArrangeMode !== undefined) {
    store.setBeatArrangeMode(parseAttr<'auto' | 'custom'>(c._beatArrangeMode, 'auto'));
  }
  if (c._sceneNumbersVisible !== undefined) {
    store.setSceneNumbersVisible(c._sceneNumbersVisible === true);
  }
  if (c._sceneNumbersLocked !== undefined) {
    store.setSceneNumbersLocked(c._sceneNumbersLocked === true);
  }
  // Always set: absent is numbered, and a script must not inherit lettering.
  store.setSceneLetters(c._sceneLetters === true);
  // Always set: absent is "shown", and a script must not inherit the previous
  // one's hidden numbers.
  store.setElementNumbersVisible(c._elementNumbersVisible !== false);
  if (c._pageLayout !== undefined) {
    store.setPageLayout(parseAttr(c._pageLayout, DEFAULT_PAGE_LAYOUT));
  } else {
    forgetNotesInFdx();
  }
  store.setSceneHeadingSpaceBefore(resolveSceneHeadingSpaceBefore(content));
  restoreRevisionState(content);
  // Always set: a script saved before profiles existed opens as Standard with
  // no genres, not with whatever the previous script had.
  store.setScriptProfile(normalizeScriptProfile(c._scriptProfile));
  usePluginDataStore.getState().setAll(normalizePluginData(c._pluginData));

  const templates = useFormattingTemplateStore.getState();
  if (c._templateId !== undefined || c._templateSnapshot !== undefined || templates.documentTemplate || templates.unreadableTemplateSnapshot != null) {
    templates.restoreDocumentTemplate(c._templateId, c._templateSnapshot);
  }

  return true;
}
