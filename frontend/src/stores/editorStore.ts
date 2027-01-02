import { cleanAltMap, type AltTextMap } from '../utils/altText';
import { create } from 'zustand';
import type { IntimacyRequirement } from '../utils/intimacy';
import type { AppCommand } from '../utils/appCommands';
import { useShallow } from 'zustand/react/shallow';
import { skipUnchanged } from './skipUnchanged';
import { uuid } from '../utils/uuid';
import { characterKey } from '../utils/nodeText';
import { DESIRE_KINDS } from '../utils/sceneDetails';
import { cleanCostumes, mergeCostumes, type CharacterCostume } from '../utils/characterCostumes';
import { cleanStoryDate } from '../utils/characterAges';
import { cleanTraits, mergeTraits } from '../utils/characterTraits';
import { newPlotline, normalizePlotlines, type Plotline } from '../utils/plotlines';
import { normalizeSceneFieldSetup, type SceneFieldSetup } from '../utils/sceneStatus';
import { normalizeSavedSceneFilters, type SavedSceneFilter } from '../utils/sceneFilters';
import { normalizeHouseStyle, type HouseStyle } from '../utils/houseStyleData';
import type { DraftTree } from '../utils/draftTree';
import { normalizeSchedule, type ShootDay } from '../utils/shootingSchedule';
import { normalizeBudget, type Budget } from '../utils/budget';
import { normalizeShootLog, type ShootLog } from '../utils/shootLog';
import { normalizeScheduleBaseline, type ScheduleBaseline } from '../utils/scheduleBaseline';
import { normalizeMusicCueSheet, type MusicCueSheet } from '../utils/musicCueSheet';
import { normalizePromptBook, type PromptBook } from '../utils/promptBook';
import { normalizeBoards, type VisualBoard } from '../utils/visualBoards';
import { normalizeDistribution, type Distribution } from '../utils/distribution';
import { normalizeLineNotes, type LineNotes } from '../utils/lineNotes';
import { storedRights, type RightsRecord } from '../utils/rightsRecord';
import { readSelfChecks, type SelfCheckDraft } from '../utils/selfCheck';
import { normalizeContacts, type ProductionContact } from '../utils/productionContacts';
import { applyAppearance, applyNativeTheme, readAppearance, saveAppearance, themeOf, type Appearance } from '../utils/appearance';
import {
  appearanceFor, applyColorTheme, findTheme, MAX_CUSTOM_THEMES, readColorThemeState, saveColorThemeState,
  type ColorTheme, type ColorThemeState, type ThemePages,
} from '../utils/colorThemes';
import { DEFAULT_SCRIPT_PROFILE, normalizeScriptProfile, type ScriptProfile } from '../utils/scriptProfile';
import { DEFAULT_REVISION_COLOR, DEFAULT_REVISION_SETTINGS, nextRevisionColor, revisionSequenceFor, type RevisionSettings } from '../editor/revisionColors';
import { spellChecker, PROJECT_DICT_TARGET } from '../editor/spellchecker';
import { findLanguage, urlsFor } from '../editor/languageCatalog';
import { isPhoneDevice } from '../utils/phoneDevice';
import { currentPostureKey, currentZoomLayout, postureChoices, migratePosturePreferences, savePostureChoice, type PosturePreferences } from '../utils/posturePreferences';
import {
  NOTE_NUMBER_FORMATS,
  type NoteNumberFormat,
  type FootnoteMarkerStyle,
} from '../utils/noteNumbering';
import { normalizeNoteThread, type NoteThread } from '../utils/noteThreads';
import type { StoryRole } from '../utils/setupPayoff';
import type { ContentMark } from '../utils/contentNotes';
import {
  classicToolbarLayout,
  defaultToolbarLayout,
  findToolbarPreset,
  normaliseSavedToolbarLayouts,
  normaliseToolbarLayout,
  type SavedToolbarLayout,
  type ToolbarLayoutState,
} from '../utils/toolbarLayout';
import {
  DEFAULT_WORKSPACE_PRESET,
  isWorkspacePreset,
  NAVIGATOR_PANELS,
  normaliseSavedWorkspaceLayouts,
  normaliseWorkspaceLayout,
  placeOfPanel,
  workspacePreset,
  type NavigatorPanelId,
  type SavedWorkspaceLayout,
  type WorkspaceLayout,
  namedLayout,
} from '../utils/workspaceLayout';
import { formatActScenePage, type ActScene } from '../utils/actScenePages';
import { useSettingsStore } from './settingsStore';
import { t } from '../i18n';

/** The zoom saved for a layout; Speed uses the page zoom until it has its own. */
function savedZoom(saved: { zoomLevel?: number; phoneZoomLevel?: number; speedZoomLevel?: number }, layout: 'page' | 'phone' | 'speed'): number {
  return (layout === 'phone' ? saved.phoneZoomLevel : layout === 'speed' ? (saved.speedZoomLevel ?? saved.zoomLevel) : saved.zoomLevel) ?? 100;
}

// ── View-state persistence helpers ──
const VIEW_STATE_KEY = 'opendraft:viewState';
interface ViewState extends PosturePreferences {
  navigatorOpen?: boolean;
  navigatorClosed?: NavigatorPanelId[];
  navigatorHeadingFont?: NavigatorHeadingFont;
  indexCardsOpen?: boolean;
  beatBoardOpen?: boolean;
  storyMapOpen?: boolean;
  parallelOutlineOpen?: boolean;
  storyMapUnits?: 'pages' | 'time';
  scriptNotesOpen?: boolean;
  characterProfilesOpen?: boolean;
  tagsPanelOpen?: boolean;
  locationDatabaseOpen?: boolean;
  sceneDetailsOpen?: boolean;
  dialogueTunerOpen?: boolean;
  notesVisible?: boolean;
  tagsVisible?: boolean;
  authorsVisible?: boolean;
  structureBandsVisible?: boolean;
  storyLinksVisible?: boolean;
  characterNameColorsVisible?: boolean;
  notesActiveTab?: 'script' | 'general';
  notesShowResolved?: boolean;
  zoomLevel?: number;
  /** Zoom in the phone view, kept apart: there it sets the size of the text,
   *  and the page view's zoom on a phone is fitted to the screen every time. */
  phoneZoomLevel?: number;
  speedZoomLevel?: number;
  viewLayout?: ViewLayout;
  /** The highlighter's colour: the one used last. */
  highlightColor?: string;
  toolbarMode?: 'compact' | 'comfortable' | 'hidden';
  /** The toolbar's and footer's controls, sides and labels (toolbarLayout.ts). */
  toolbarLayout?: ToolbarLayoutState;
  /** PR #217's single list of toolbar controls, read once into toolbarLayout. */
  toolbarItems?: string[];
  /** The preset the bars came from, a saved layout's id, or 'custom'. */
  toolbarPreset?: string;
  /** Toolbar layouts the writer saved under their own names. */
  toolbarLayouts?: SavedToolbarLayout[];
  /** Where every panel goes (workspaceLayout.ts). */
  workspaceLayout?: WorkspaceLayout;
  /** The layout preset, a saved layout's id, or 'custom'. */
  workspacePreset?: string;
  /** Workspace layouts the writer saved under their own names. */
  workspaceLayouts?: SavedWorkspaceLayout[];
  focusTypewriter?: boolean;
  focusDim?: 'off' | 'element' | 'scene';
  focusTypewriterMark?: 'off' | 'underline' | 'frame';
  selectionBubble?: boolean;
  focusStrip?: boolean;
  focusPlain?: boolean;
  focusSound?: boolean;
  characterSortBy?: 'name' | 'importance' | 'scenes' | 'dialogues' | 'appearance';
  grammarRulesEnabled?: Record<string, boolean>;
  spellingSettings?: SpellingSettings;
  includeTitlePageInOutput?: boolean;
}

/**
 * The font the Navigator lists scene headings in. The interface font keeps the
 * list from competing with the page; the script font matches it.
 */
export type NavigatorHeadingFont = 'interface' | 'script';

/** One colour a script has been revised in. */
export interface RevisionHistoryEntry {
  color: string;
  /** ISO date the colour was first used. */
  date: string;
}

/** `history` with `color` recorded, if it isn't already. */
export function withRevisionColor(history: RevisionHistoryEntry[], color: string): RevisionHistoryEntry[] {
  if (history.some((h) => h.color === color)) return history;
  return [...history, { color, date: new Date().toISOString() }];
}

export interface SpellingSettings {
  /** When true, capitalized unknown words (likely proper nouns) are flagged. */
  flagProperNouns?: boolean;
}

const DEFAULT_SPELLING_SETTINGS: Required<SpellingSettings> = {
  flagProperNouns: false,
};
function loadViewState(): ViewState {
  try {
    const raw = localStorage.getItem(VIEW_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}
function saveViewState(patch: Partial<ViewState>) {
  try {
    const current = loadViewState();
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch { /* localStorage unavailable */ }
}
const _vs = loadViewState();

/** A toolbar layout saved by 2.x, whose default preset is now called Classic. */
const savedByTwo = (layout: unknown) => !!layout && ((layout as { version?: number }).version ?? 1) < 3;

/** A deep copy of plain saved data, so a stored layout never shares arrays with the live one. */
function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * How tight the chrome is before the writer says otherwise.
 *
 * Compact suits a mouse, which lands wherever it is pointed. A finger does not:
 * the compact toolbar's controls are 22px tall, well under the ~44px both Apple
 * and Google put the floor at, and on an iPad that is the difference between
 * tapping the font picker and tapping the element menu beside it. Touch gets
 * comfortable to start with; the View menu still moves it either way, and the
 * choice is remembered once made.
 */
function defaultToolbarMode(): 'compact' | 'comfortable' | 'hidden' {
  try {
    if (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) {
      return 'comfortable';
    }
  } catch {
    // matchMedia unavailable (a test runner) — a mouse is the safer assumption.
  }
  return 'compact';
}

/**
 * How the script is laid out on screen.
 *
 * `page` draws real 8.5" sheets — what prints. `phone` reflows the same script
 * to the width of a phone at full-size text, with the page breaks drawn as
 * dividers. `speed` is the page's sheet without page breaks: one continuous
 * scroll for drafting. Pagination, page count and every export are the same in
 * all three; only the drawing differs. Phones start in the phone view, because
 * a whole page fitted to one is 8px text (Play Store review, Oct 2026).
 */
export type ViewLayout = 'page' | 'phone' | 'speed';

/** Whether the Story Map sizes its scenes by pages or by screen time. */
export type StoryMapUnits = 'pages' | 'time';

/** How the split screen arranges its two panes. */
export type SplitScreenMode = 'side-by-side' | 'stacked';

/** What the split screen shows beside the script. */
export type SplitScreenPane = 'page-view' | 'index-cards' | 'outline' | 'beat-board' | 'research';

function defaultViewLayout(): ViewLayout {
  return isPhoneDevice() ? 'phone' : 'page';
}
const initialViewLayout: ViewLayout = _vs.viewLayout ?? defaultViewLayout();

// ── Custom dictionary library (named global word lists) ──
const DICTS_KEY = 'opendraft:dictionaries';
const LEGACY_DICT_KEY = 'opendraft:customDictionary';

function loadCustomDictionaries(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(DICTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const out: Record<string, string[]> = {};
        for (const [name, words] of Object.entries(parsed)) {
          if (Array.isArray(words)) out[name] = words.filter((w): w is string => typeof w === 'string');
        }
        return out;
      }
    }
    // Migrate the legacy single-global dictionary into a "Personal" entry.
    const legacy = localStorage.getItem(LEGACY_DICT_KEY);
    if (legacy) {
      try {
        const arr = JSON.parse(legacy);
        if (Array.isArray(arr)) {
          const migrated = { Personal: arr.filter((w): w is string => typeof w === 'string') };
          localStorage.setItem(DICTS_KEY, JSON.stringify(migrated));
          return migrated;
        }
      } catch { /* fall through */ }
    }
  } catch { /* localStorage unavailable */ }
  return {};
}

function saveCustomDictionaries(dicts: Record<string, string[]>) {
  try {
    localStorage.setItem(DICTS_KEY, JSON.stringify(dicts));
  } catch { /* localStorage unavailable */ }
}

const _initialDicts = loadCustomDictionaries();
// Push the loaded library to the spell checker immediately so it's in effect
// before any document is opened.
spellChecker.setGlobalDictionaries(_initialDicts);

// ── Add-to-Dictionary targets (global setting) ──
// Tracks which dictionaries the "Add to Dictionary" action writes to. Members
// are either PROJECT_DICT_TARGET or a global-dictionary name.
const ADD_TARGETS_KEY = 'opendraft:addTargets';
function loadAddTargets(): string[] {
  try {
    const raw = localStorage.getItem(ADD_TARGETS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.every((s) => typeof s === 'string') && arr.length > 0) {
        return arr;
      }
    }
  } catch { /* fall through */ }
  return [PROJECT_DICT_TARGET];
}
function saveAddTargets(targets: string[]) {
  try { localStorage.setItem(ADD_TARGETS_KEY, JSON.stringify(targets)); } catch { /* noop */ }
}
const _initialAddTargets = loadAddTargets();
spellChecker.setAddTargets(_initialAddTargets);

// ── Installed-language tracking (persisted set of language codes the user
//    has downloaded; the actual .aff/.dic blobs live in IndexedDB). ──
const INSTALLED_LANGS_KEY = 'opendraft:installedLanguages';
function loadInstalledLanguages(): string[] {
  try {
    const raw = localStorage.getItem(INSTALLED_LANGS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter((s): s is string => typeof s === 'string');
    }
  } catch { /* noop */ }
  return [];
}
function saveInstalledLanguages(codes: string[]) {
  try { localStorage.setItem(INSTALLED_LANGS_KEY, JSON.stringify(codes)); } catch { /* noop */ }
}

/** Built-in screenplay element types — fixed set, hardcoded as Tiptap extensions. */
export type BuiltInElementType =
  | 'sceneHeading'
  | 'action'
  | 'character'
  | 'dialogue'
  | 'parenthetical'
  | 'transition'
  | 'general'
  | 'shot'
  | 'newAct'
  | 'endOfAct'
  | 'lyrics'
  | 'showEpisode'
  | 'castList'
  // Fountain's two non-printing structural elements — see utils/nonPrinting.ts.
  | 'section'
  | 'note'
  | 'titlePage';

/** Element type id — built-in literal or any custom id declared by a template.
 *  The `(string & {})` trick keeps autocomplete on built-ins while accepting any string. */
export type ElementType = BuiltInElementType | (string & {});

/** Display labels for built-in element types. Keyed permissively as `string` so callers
 *  can index with any `ElementType` (custom ids return undefined; pair with `|| fallback`). */
export const ELEMENT_LABELS: Record<string, string> = {
  sceneHeading: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  dialogue: 'Dialogue',
  parenthetical: 'Parenthetical',
  transition: 'Transition',
  // "General" is Final Draft's own term and stays the interchange key, but on
  // its own it says nothing about what the element is for. Fade In calls the
  // same thing "Normal Text", which is why writers coming from it could not
  // find this (issue #77). The suffix is display only — the id stays `general`.
  general: 'General (Unformatted text)',
  shot: 'Shot',
  newAct: 'New Act',
  endOfAct: 'End of Act',
  lyrics: 'Lyrics',
  showEpisode: 'Show/Episode',
  castList: 'Cast List',
  section: 'Section (Outline)',
  note: 'Note (Not printed)',
  titlePage: 'Title Page',
};

/** Header/footer content for left, center, right positions.
 *  Dynamic fields: {page} = page number, {pages} = total pages,
 *  {title} = document title, {date} = current date, {revision} = revision color,
 *  {act-scene-page} = act, scene and page as a stage play numbers them (II-1-51). */
export interface HeaderFooterContent {
  left: string;
  center: string;
  right: string;
}

export const DEFAULT_HEADER_CONTENT: HeaderFooterContent = {
  left: '',
  center: '',
  right: '{page}.',
};

export const DEFAULT_FOOTER_CONTENT: HeaderFooterContent = {
  left: '',
  center: '',
  right: '',
};

/** "Mores & Continueds" config (per-document, like Final Draft). Controls the two
 *  independent kinds of dialogue continuation and their marker text. Note: the
 *  character (CONT'D) never carries across a scene heading — that is a fixed
 *  industry rule, not a setting. */
export interface MoresContds {
  /** Append (CONT'D) to a character cue that resumes speaking after action
   *  WITHIN the same scene. */
  characterContd: boolean;
  /** Show (MORE) at the bottom of a page and CHARACTER (CONT'D) at the top of the
   *  next when a single dialogue block splits across a page break. */
  dialogueBreakContd: boolean;
  /** Marker for continued dialogue, e.g. "(CONT'D)". */
  contdText: string;
  /** Marker shown when dialogue continues onto the next page, e.g. "(MORE)". */
  moreText: string;
}

export const DEFAULT_MORES_CONTDS: MoresContds = {
  characterContd: true,
  dialogueBreakContd: true,
  contdText: "(CONT'D)",
  moreText: '(MORE)',
};

/** Always returns a complete MoresContds, filling any missing/legacy fields with
 *  defaults so older documents (saved before this feature) behave sensibly. */
export function resolveMoresContds(layout: PageLayout | undefined): MoresContds {
  const m = layout?.moresContds;
  const resolved: MoresContds = { ...DEFAULT_MORES_CONTDS, ...(m ?? {}) };
  if (!resolved.contdText.trim()) resolved.contdText = DEFAULT_MORES_CONTDS.contdText;
  if (!resolved.moreText.trim()) resolved.moreText = DEFAULT_MORES_CONTDS.moreText;
  return resolved;
}

/**
 * Footnote / endnote configuration, mirroring Word's Footnote and Endnote
 * dialog.
 *
 * `enabled` is the master switch and is OFF by default, which together with a
 * note's own `printInScript` flag (also off by default) is what guarantees that
 * a document written before this feature existed paginates and exports exactly
 * as it always did.
 */
export interface FootnoteSettings {
  /** Master switch. While this is off, a note's own print flag is inert. */
  enabled: boolean;
  /** At the foot of the page carrying the reference, or at the end of the script. */
  placement: 'footnote' | 'endnote';
  numberFormat: NoteNumberFormat;
  markerStyle: FootnoteMarkerStyle;
  /** Word's "Start at". */
  startAt: number;
  /** Word's "Numbering". Endnotes have no pages, so they are always continuous. */
  numbering: 'continuous' | 'restartEachPage';
  /** Whether printed notes reach the PDF, Word and Final Draft exports. */
  includeInExports: boolean;
  /** Whether Note lines, which never print, go into .fdx files as script notes.
   *  Its own choice, whatever the printed notes do: these can be private.
   *  Only kept when on: an older version sharing the script refuses a page
   *  layout with a setting it does not know. */
  nonPrintingInFdx?: boolean;
}

export const DEFAULT_FOOTNOTES: FootnoteSettings = {
  enabled: false,
  placement: 'footnote',
  numberFormat: 'arabic',
  markerStyle: 'superscript',
  startAt: 1,
  numbering: 'continuous',
  includeInExports: true,
};

/** Always returns a complete FootnoteSettings, filling missing/legacy fields with
 *  defaults so a document saved before this existed reads back as "off" rather
 *  than as undefined. Invalid enum values fall back rather than propagating. */
export function resolveFootnotes(layout: PageLayout | undefined): FootnoteSettings {
  const f: FootnoteSettings = { ...DEFAULT_FOOTNOTES, ...(layout?.footnotes ?? {}) };
  const n = Number(f.startAt);
  f.startAt = Number.isFinite(n) ? Math.min(9999, Math.max(1, Math.round(n))) : 1;
  if (f.placement !== 'endnote') f.placement = 'footnote';
  if (f.markerStyle !== 'bracketed') f.markerStyle = 'superscript';
  if (!NOTE_NUMBER_FORMATS.some((x) => x.id === f.numberFormat)) f.numberFormat = 'arabic';
  // Endnotes are one list at the end of the script; there is no page to restart
  // on, and Word greys the control out for the same reason.
  if (f.placement === 'endnote' || f.numbering !== 'restartEachPage') f.numbering = 'continuous';
  f.enabled = f.enabled === true;
  f.includeInExports = f.includeInExports !== false;
  if (f.nonPrintingInFdx !== true) delete f.nonPrintingInFdx;
  return f;
}

export interface PageLayout {
  osfSource?: import('../utils/osfLayout').OsfSourceSettings;
  pageWidth: number;     // inches
  pageHeight: number;    // inches
  topMargin: number;     // points
  bottomMargin: number;  // points
  headerMargin: number;  // points
  footerMargin: number;  // points
  leftMargin: number;    // inches (from page edge to content start)
  rightMargin: number;   // inches (from content end to page edge)
  headerContent: HeaderFooterContent;
  footerContent: HeaderFooterContent;
  /** Start showing the header/footer on this printed page number — compared
   *  against the number the page actually carries, not its position in the file.
   *  Default 2 for the header, so the first script page is unnumbered (the
   *  industry standard); default 1 for the footer, which is empty by default. */
  headerStartPage: number;
  footerStartPage: number;
  /** The number printed on the FIRST script page (the title page is never
   *  numbered and never counted). Default 1. Raise it when the script's opening
   *  sheet should read as a later page — e.g. a synopsis occupies page 1, so the
   *  script itself starts at 2. Optional for back-compat with documents saved
   *  before this existed — read via resolveHeaderFooter(). */
  startingPageNumber?: number;
  /** Dialogue continuation ("Mores & Continueds") config. Optional for back-compat
   *  with documents saved before this existed — read via resolveMoresContds(). */
  moresContds?: MoresContds;
  /** Elements this script starts on a new page on top of its format's own breaks
   *  (utils/pageBreaks withLayoutBreaks). Given to a script that starts on a format
   *  asking for them — a new stage play breaks before every scene — so a script
   *  already in that format keeps the pages it has. */
  pageBreaksBefore?: string[];
  /** Footnote/endnote config. Optional for back-compat with documents saved
   *  before this existed — read via resolveFootnotes(). */
  footnotes?: FootnoteSettings;
  /** The size the whole script is set at, in points. Absent means the standard
   *  12pt. The editor's pages and the PDF lay out on the 12pt grid scaled by
   *  this over 12 — see utils/fontScale. */
  fontSize?: number;
}

export const DEFAULT_PAGE_LAYOUT: PageLayout = {
  pageWidth: 8.5,
  pageHeight: 11,
  topMargin: 72,
  bottomMargin: 72,
  headerMargin: 36,
  footerMargin: 36,
  leftMargin: 1.50,       // Final Draft default LeftIndent for Action
  rightMargin: 1.0,       // US Letter screenplay standard
  headerContent: { ...DEFAULT_HEADER_CONTENT },
  footerContent: { ...DEFAULT_FOOTER_CONTENT },
  headerStartPage: 2,
  footerStartPage: 1,
  startingPageNumber: 1,
  moresContds: { ...DEFAULT_MORES_CONTDS },
  footnotes: { ...DEFAULT_FOOTNOTES },
};

/** Header/footer settings with every legacy gap filled in. Documents saved
 *  before a given field existed read back as the default rather than NaN or
 *  undefined, which is what every consumer (editor, PDF, DOCX) relies on. */
export interface HeaderFooterSettings {
  headerContent: HeaderFooterContent;
  footerContent: HeaderFooterContent;
  headerStartPage: number;
  footerStartPage: number;
  startingPageNumber: number;
}

export function resolveHeaderFooter(layout: PageLayout | undefined): HeaderFooterSettings {
  const clampPage = (v: unknown, fallback: number): number => {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(9999, Math.max(1, Math.round(n)));
  };
  return {
    headerContent: { ...DEFAULT_HEADER_CONTENT, ...(layout?.headerContent ?? {}) },
    footerContent: { ...DEFAULT_FOOTER_CONTENT, ...(layout?.footerContent ?? {}) },
    headerStartPage: clampPage(layout?.headerStartPage, 2),
    footerStartPage: clampPage(layout?.footerStartPage, 1),
    startingPageNumber: clampPage(layout?.startingPageNumber, 1),
  };
}

/** The number printed on a script page. `index` is 1-based within the script,
 *  ignoring the title page; the offset shifts it so the first sheet can read as
 *  a later page. */
export function printedPageNumber(index: number, startingPageNumber: number): number {
  return index + startingPageNumber - 1;
}

/** Resolve the dynamic field placeholders in one header/footer slot. Shared by
 *  the editor, the PDF exporter and the settings preview so all three agree on
 *  what a template renders to. `pageNum`/`totalPages` are PRINTED numbers —
 *  already shifted by the starting-number offset. */
export function resolveHFFields(
  text: string,
  /** A number, or a locked page's label such as "12A". */
  pageNum: number | string,
  totalPages: number,
  title: string,
  revisionColor: string,
  /** The act and scene at the top of the page, for `{act-scene-page}`. */
  actScene?: ActScene | null,
): string {
  if (!text) return '';
  return text
    .replace(/\{act-scene-page\}/gi, () => formatActScenePage(actScene, pageNum))
    .replace(/\{page\}/gi, String(pageNum))
    .replace(/\{pages\}/gi, String(totalPages))
    .replace(/\{title\}/gi, title)
    .replace(/\{date\}/gi, () => new Date().toLocaleDateString())
    .replace(/\{revision\}/gi, revisionColor);
}

/** True when a band with this content should be drawn on the given printed page. */
export function showsHeaderFooter(
  content: HeaderFooterContent,
  printedPage: number,
  startPage: number,
): boolean {
  if (!content.left && !content.center && !content.right) return false;
  return printedPage >= startPage;
}

export interface SceneInfo {
  id: string;
  heading: string;
  /** "12", or "12A" for a scene added while numbers are locked. */
  sceneNumber: string | null;
  color: string;
  synopsis: string;
  /** The plotlines the scene carries (utils/plotlines). */
  plotlineIds?: string[];
  /** The scene's status id and field values (utils/sceneStatus). */
  status?: string;
  fields?: Record<string, string>;
}

/** Lists the editor rebuilds from the document on every edit, which mostly leaves them as they were. */
function sameItems<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean = Object.is): boolean {
  return a.length === b.length && a.every((x, i) => eq(x, b[i]));
}

const sameScene = (x: SceneInfo, y: SceneInfo) =>
  x.id === y.id && x.heading === y.heading && x.sceneNumber === y.sceneNumber
  && x.color === y.color && x.synopsis === y.synopsis
  && sameItems(x.plotlineIds ?? [], y.plotlineIds ?? [])
  && (x.status ?? '') === (y.status ?? '')
  && JSON.stringify(x.fields ?? {}) === JSON.stringify(y.fields ?? {});

export const NOTE_COLORS = [
  { name: 'Yellow', hex: '#f4d35e' },
  { name: 'Red', hex: '#e06060' },
  { name: 'Blue', hex: '#6fa8dc' },
  { name: 'Green', hex: '#6abf69' },
  { name: 'Orange', hex: '#e89b4f' },
  { name: 'Purple', hex: '#b58ee0' },
] as const;

export type NoteColor = typeof NOTE_COLORS[number]['name'];

export function noteColorHex(name: NoteColor): string {
  return (NOTE_COLORS.find((color) => color.name === name) ?? NOTE_COLORS[0]).hex;
}

export interface NoteInfo extends NoteThread {
  id: string;
  content: string;
  /** Anchored text snippet the note is attached to */
  anchorText: string;
  /** Element type where the note is anchored */
  elementType: string;
  /** Contextual label — e.g. character name, scene heading text */
  contextLabel: string;
  /** Note color for categorization */
  color: NoteColor;
  createdAt: string;
  /** Optional scene context */
  sceneId: string | null;
  /** Print this note in the screenplay, as a footnote or an endnote.
   *  Optional on purpose: a document saved before this existed reads back
   *  undefined, which is off, so there is nothing to migrate. */
  printInScript?: boolean;
  /** Where this note prints, overriding the document's own Location setting.
   *  Absent — the usual case — means it follows the document, so changing the
   *  Location moves every note that has not been given one of its own. */
  printPlacement?: NotePlacement;
  /** Height in 12pt lines of this note's images, measured once after they load
   *  and then persisted, so the space reserved on the page stops guessing. */
  printImageLines?: number;
  /** Marks the text as a setup, or as the payoff of the setup note `setupId`
   *  (utils/setupPayoff). Optional, so older documents read back as neither. */
  storyRole?: StoryRole;
  setupId?: string;
  /** Set when that setup is in another script of the project. */
  setupScriptId?: string;
  setupScript?: string;
  /** What readers may want to be warned about in the text, or a portrayal to
   *  check (utils/contentNotes). Read through `readContentMarks`. */
  contentMarks?: ContentMark[];
}

/** Where a printing note goes. */
export type NotePlacement = 'footnote' | 'endnote';

/** Whether a note actually reaches the page.
 *
 *  Nothing should test `printInScript` directly: an empty note is never worth a
 *  number, and the placeholder records that orphan reconciliation synthesises
 *  for a mark with no note have empty content by construction. */
export function noteWillPrint(note: NoteInfo | undefined | null): boolean {
  return !!note && note.printInScript === true && note.content.trim().length > 0;
}

/** Where this note actually goes: its own choice, or the document's. */
export function effectiveNotePlacement(
  note: NoteInfo | undefined | null,
  settings: FootnoteSettings,
): NotePlacement {
  return note?.printPlacement ?? settings.placement;
}

/**
 * The name notes and replies written here are signed with: the name this
 * window joined the collaboration session under, else the signed-in account's
 * display name, else nothing — a writer who never signs in is not asked for a
 * name, and their notes simply carry none.
 */
export function currentNoteAuthor(): string {
  const self = useEditorStore.getState().collabSelfName?.trim();
  if (self) return self;
  return useSettingsStore.getState().collabAuth.user?.displayName?.trim() ?? '';
}

/** Filter state that can be set externally (e.g. from context menu) */
export interface NoteFilter {
  elementType: string | null;
  contextLabel: string | null;
  color: NoteColor | null;
  /** If set, show only this specific note */
  noteId: string | null;
}

/** A general note attached to the screenplay file (not anchored to any text) */
export interface GeneralNote extends NoteThread {
  id: string;
  title: string;
  content: string;
  color: NoteColor;
  createdAt: string;
  /** The scene it is about, by its heading's `sceneUid`. Absent for the whole script. */
  sceneUid?: string;
  /** Print this note in the screenplay. A general note is anchored to nothing,
   *  so there is no place in the script to put a reference marker and no page
   *  it belongs to — it can only ever be an endnote, whatever the document's
   *  placement setting says. Optional, so older documents read back as off. */
  printInScript?: boolean;
  /** Measured image height, cached the way an anchored note's is. */
  printImageLines?: number;
}

/** Whether a general note reaches the page. Same rule as an anchored one:
 *  an empty note is never worth a number. */
export function generalNoteWillPrint(note: GeneralNote | undefined | null): boolean {
  return !!note && note.printInScript === true && note.content.trim().length > 0;
}

// ── Production Tagging (Final Draft TagData) ──

export interface TagCategory {
  id: string;
  name: string;
  color: string;
  isBuiltIn: boolean;
}

export interface TagItem {
  id: string;
  categoryId: string;
  /** Entity name — the reusable label for this tag (e.g. "Protagonist Residence"). */
  name: string;
  /** Original highlighted text (kept for backward compat). */
  text: string;
  /** Detailed notes/information about this tagged entity. */
  notes: string;
  sceneId: string | null;
  elementType: string;
  createdAt: string;
  /** What an Intimacy tag requires (utils/intimacy). Absent reads as nothing marked. */
  intimacy?: IntimacyRequirement[];
}

export interface TagPanelTarget {
  id: string;
  edit: boolean;
}

export const DEFAULT_TAG_CATEGORIES: TagCategory[] = [
  { id: 'cast', name: 'Cast', color: '#e06060', isBuiltIn: true },
  { id: 'extras', name: 'Extras', color: '#c0392b', isBuiltIn: true },
  { id: 'stunts', name: 'Stunts', color: '#e74c3c', isBuiltIn: true },
  { id: 'intimacy', name: 'Intimacy', color: '#b56576', isBuiltIn: true },
  { id: 'vehicles', name: 'Vehicles', color: '#e06c9f', isBuiltIn: true },
  { id: 'props', name: 'Props', color: '#9370DB', isBuiltIn: true },
  { id: 'special-effects', name: 'Special Effects', color: '#5dade2', isBuiltIn: true },
  { id: 'costumes', name: 'Costumes', color: '#1abc9c', isBuiltIn: true },
  { id: 'makeup', name: 'Makeup/Hair', color: '#45b39d', isBuiltIn: true },
  { id: 'animals', name: 'Animals', color: '#6abf69', isBuiltIn: true },
  { id: 'animal-handler', name: 'Animal Handler', color: '#27ae60', isBuiltIn: true },
  { id: 'music', name: 'Music', color: '#f4d35e', isBuiltIn: true },
  { id: 'sound', name: 'Sound', color: '#f0b429', isBuiltIn: true },
  { id: 'set-dressing', name: 'Set Dressing', color: '#d4a373', isBuiltIn: true },
  { id: 'greenery', name: 'Greenery', color: '#2ecc71', isBuiltIn: true },
  { id: 'special-equipment', name: 'Special Equipment', color: '#8e44ad', isBuiltIn: true },
  { id: 'security', name: 'Security', color: '#7f8c8d', isBuiltIn: true },
  { id: 'additional-labor', name: 'Additional Labor', color: '#95a5a6', isBuiltIn: true },
  { id: 'vfx', name: 'Visual Effects', color: '#3498db', isBuiltIn: true },
  { id: 'optical-fx', name: 'Optical FX', color: '#ADD8E6', isBuiltIn: true },
  { id: 'mechanical-fx', name: 'Mechanical FX', color: '#4169E1', isBuiltIn: true },
];

/**
 * A script saves its whole category list, so one from before a built-in
 * category existed opens without it. Each missing one goes in after the
 * built-in it follows by default; the rest keep their order. An empty list
 * stays empty.
 */
export function withBuiltInTagCategories(cats: TagCategory[]): TagCategory[] {
  if (cats.length === 0) return cats;
  const out = [...cats];
  DEFAULT_TAG_CATEGORIES.forEach((category, i) => {
    if (out.some((c) => c.id === category.id)) return;
    const previous = i > 0 ? out.findIndex((c) => c.id === DEFAULT_TAG_CATEGORIES[i - 1].id) : -1;
    out.splice(previous + 1, 0, category);
  });
  return out.length === cats.length ? cats : out;
}

export interface CharacterProfile {
  /** Uppercase canonical character name */
  name: string;
  /** Rich text description / bio (HTML string; maps to FDX CastMember Description as plain text) */
  description: string;
  /** Highlight color hex (Final Draft CharacterHighlighting) */
  color: string;
  /** Whether highlighting is enabled for this character */
  highlighted: boolean;
  /** Structured metadata (Final Draft Character Navigator fields) */
  gender: string;
  age: string;
  /** Role in the story: Lead, Supporting, Featured, Background, Day Player */
  role: string;
  /** Rich text backstory / character history (HTML string; OpenDraft-only, not in FDX) */
  backstory: string;
  /** Character arc — how the character changes through the story (HTML string; OpenDraft-only) */
  arc: string;
  /**
   * What the character is after, what they are missing, and why they cannot
   * have both (plain text; OpenDraft-only). Scenes mark which of them they
   * test (utils/sceneDetails). Optional, and absent when not filled in.
   */
  want?: string;
  need?: string;
  contradiction?: string;
  /** Questions put to the character and their answers (HTML string; OpenDraft-only), see utils/characterInterview. */
  interview?: string;
  /** Dialogue voice profile (OpenDraft-only) */
  speechPattern: string;
  vocabulary: string;
  verbalTics: string;
  sampleDialogue: string;
  /** Asset IDs of images associated with this character */
  images: string[];
  /** Alt text of those images, by asset id (utils/altText). Absent = none described. */
  imageAlts?: AltTextMap;
  /**
   * The named costumes the character wears (OpenDraft-only); scenes pick from
   * them. Optional, and absent on every profile written before costumes existed.
   */
  costumes?: CharacterCostume[];
  /**
   * The voice Table Read gives this character (OpenDraft-only). Optional, and
   * absent on every profile written before Table Read existed.
   */
  voice?: CharacterVoice;
  /**
   * The writer's own fields, by name — ethnicity, disability, age range,
   * whatever the script needs to track (utils/characterTraits). Optional,
   * and absent on every profile written before they existed.
   */
  traits?: Record<string, string>;
  /**
   * How to say the name, for Table Read and the audiobook script ("shiv-AWN"
   * for SIOBHAN). Optional; absent means the voice reads the name as written.
   */
  pronunciation?: string;
  /**
   * When the character was born ("1994", "1994-06-12"), from which their age
   * in each scene is worked out (utils/characterAges). Optional.
   */
  birthDate?: string;
  /** Who to picture in the part ("Columbo with a law degree"), for a pitch. Optional. */
  castingLine?: string;
  /** Voice type and the lowest and highest notes they sing ("Mezzo, G3 to E5"), for a musical's front pages. Optional. */
  vocalRange?: string;
}

/**
 * A character's Table Read voice, one slot per kind of engine.
 *
 * Kept apart because the two never share ids: a system voice is whatever the
 * machine reading the script has installed — a script opened on another
 * computer may not find it, and then falls back to an automatic pick — while
 * an AI voice belongs to a provider and travels with the script intact.
 */
export interface CharacterVoice {
  /** Voice id of an installed system voice. */
  system?: string;
  /** `<provider>:<voice id>` of an AI provider's voice. */
  ai?: string;
  /**
   * The `ai` voice, when "Keep these voices" saved it rather than the writer
   * choosing it.
   */
  keptAi?: string;
}

/** The voices of a CharacterVoice a picker can set. */
export type VoiceSlot = 'system' | 'ai';

/**
 * A character profile read back from a saved script, as the fields
 * upsertCharacterProfile takes.
 *
 * Every field is carried, including ones added after a script was written
 * (the Table Read voice, issue #131). The two loaders in ScreenplayEditor
 * used to copy the fields one by one, and a field missing from their list was
 * silently dropped on open — then gone for good at the next save.
 */
export function savedProfileFields(prof: Record<string, unknown>): Partial<Omit<CharacterProfile, 'name'>> {
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const fields: Partial<Omit<CharacterProfile, 'name'>> = {
    description: str(prof.description),
    color: str(prof.color),
    highlighted: prof.highlighted === true,
    gender: str(prof.gender),
    age: str(prof.age),
    role: str(prof.role),
    backstory: str(prof.backstory),
    arc: str(prof.arc),
    speechPattern: str(prof.speechPattern),
    vocabulary: str(prof.vocabulary),
    verbalTics: str(prof.verbalTics),
    sampleDialogue: str(prof.sampleDialogue),
    images: Array.isArray(prof.images) ? (prof.images as string[]) : [],
    costumes: cleanCostumes(prof.costumes),
  };
  if (typeof prof.interview === 'string' && prof.interview) fields.interview = prof.interview;
  for (const kind of DESIRE_KINDS) {
    const value = str(prof[kind]);
    if (value.trim()) fields[kind] = value;
  }
  const traits = cleanTraits(prof.traits);
  if (Object.keys(traits).length) fields.traits = traits;
  const imageAlts = cleanAltMap(prof.imageAlts);
  if (Object.keys(imageAlts).length) fields.imageAlts = imageAlts;
  if (typeof prof.pronunciation === 'string' && prof.pronunciation.trim()) fields.pronunciation = prof.pronunciation.trim();
  const birthDate = cleanStoryDate(prof.birthDate);
  if (birthDate) fields.birthDate = birthDate;
  if (typeof prof.castingLine === 'string' && prof.castingLine.trim()) fields.castingLine = prof.castingLine.trim();
  if (typeof prof.vocalRange === 'string' && prof.vocalRange.trim()) fields.vocalRange = prof.vocalRange.trim();
  const v = prof.voice;
  if (v && typeof v === 'object') {
    const voice: CharacterVoice = {};
    const rec = v as Record<string, unknown>;
    if (typeof rec.system === 'string' && rec.system) voice.system = rec.system;
    if (typeof rec.ai === 'string' && rec.ai) voice.ai = rec.ai;
    if (voice.ai && rec.keptAi === voice.ai) voice.keptAi = voice.ai;
    if (voice.system || voice.ai) fields.voice = voice;
  }
  return fields;
}

export interface CharacterRelationship {
  id: string;
  characterA: string;
  characterB: string;
  type: string;
  description: string;
  dynamic: string;
}

export interface BeatColumn {
  id: string;
  title: string;
  position: number;
  width: number; // pixels, 0 = auto/fill
}

export interface BeatLinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

export interface BeatInfo {
  id: string;
  title: string;
  description: string;
  columnId: string;
  position: number;
  color: string;
  /** A photo still inside the script, as a data: URL ('' for none). In a project it
   *  becomes one of the project's files (imageAssetId) once uploaded (utils/beatPictures). */
  imageUrl: string;
  /** The photo as a project file. Absent for none, or while it is still in imageUrl. */
  imageAssetId?: string;
  imageFilename?: string;
  cardWidth: number;   // pixels, 0 = fill column
  cardHeight: number;  // pixels, 0 = auto
  x: number;           // custom-arrange: absolute X position on canvas
  y: number;           // custom-arrange: absolute Y position on canvas
  imageHeight: number; // pixels, 0 = default (140px)
  /** The image's alt text (utils/altText). Absent = not described. */
  imageAlt?: string;
  /** The image is marked decorative: no description needed. */
  imageDecorative?: boolean;
  linkPreviews?: BeatLinkPreview[]; // cached link preview metadata
  /** The plotlines this beat belongs to (utils/plotlines). Absent = none. */
  plotlineIds?: string[];
  /** The scenes this beat is linked to, by scene heading `sceneUid`
   *  (utils/beatScenes). Absent = none. */
  sceneIds?: string[];
}

export type BeatArrangeMode = 'auto' | 'custom';

interface EditorState {
  // Current element type
  activeElement: ElementType;
  setActiveElement: (el: ElementType) => void;

  // Document info
  documentTitle: string;
  setDocumentTitle: (title: string) => void;
  pageCount: number;
  setPageCount: (count: number) => void;
  /** Pages of the script itself, without the endnote sheets at the end (the length check). */
  scriptPageCount: number;
  setScriptPageCount: (count: number) => void;
  currentPage: number;
  setCurrentPage: (page: number) => void;

  /**
   * Whether print, PDF and DOCX draw the title page. On unless turned off.
   *
   * Kept here rather than on `PageLayout` because it is the writer's habit, not
   * the script's: it belongs to the person printing, follows them from one
   * document to the next, and must not travel inside a .odraft file or a collab
   * session. Persisted per device in the view state (issue #98).
   *
   * Only rendered output honours it. FDX, Fountain, Fade In/OSF and .odraft
   * always carry the title-page data — sending a script somewhere is not the
   * same as editing it.
   */
  includeTitlePageInOutput: boolean;
  toggleIncludeTitlePageInOutput: () => void;

  // Scene navigator
  scenes: SceneInfo[];
  setScenes: (scenes: SceneInfo[]) => void;
  navigatorOpen: boolean;
  navigatorHeadingFont: NavigatorHeadingFont;
  setNavigatorHeadingFont: (font: NavigatorHeadingFont) => void;
  toggleNavigator: () => void;
  /** Navigator panels closed one by one while the rest stay open, where the
   * layout places them apart. Empty whenever the Navigator itself is closed. */
  navigatorClosed: NavigatorPanelId[];
  /** Close these; closing the last one showing closes the Navigator. */
  closeNavigatorPanels: (panels: NavigatorPanelId[]) => void;
  /** Bring back panels closed one by one. */
  reopenNavigatorPanels: (panels: NavigatorPanelId[]) => void;
  /** Whether the panels are in docks on this screen (ScreenplayEditor sets it).
   * Elsewhere the Navigator is one overlay with all its tabs. */
  panelDocksShown: boolean;
  setPanelDocksShown: (shown: boolean) => void;

  // Panels
  indexCardsOpen: boolean;
  toggleIndexCards: () => void;
  beatBoardOpen: boolean;
  toggleBeatBoard: () => void;
  /** The scenes as one strip under the editor, sized by page or screen time. */
  storyMapOpen: boolean;
  toggleStoryMap: () => void;
  storyMapUnits: StoryMapUnits;
  setStoryMapUnits: (units: StoryMapUnits) => void;
  /** The outline as cards level with the script they cover, scrolling with it. */
  parallelOutlineOpen: boolean;
  toggleParallelOutline: () => void;
  /** The editor and a second pane beside or below it. */
  splitScreenOpen: boolean;
  /** Explicit requests can activate the existing companion tab again. */
  splitScreenActivation: number;
  toggleSplitScreen: () => void;
  splitScreenMode: SplitScreenMode;
  setSplitScreenMode: (mode: SplitScreenMode) => void;
  splitScreenPane: SplitScreenPane;
  setSplitScreenPane: (pane: SplitScreenPane) => void;
  /** The project asset the Research pane shows. */
  researchAssetId: string | null;
  /** Show a project asset in the Research pane beside the script. */
  openResearch: (assetId: string | null) => void;
  /** Dedicated outline editor (acts, sequences, sections, scenes). */
  outlineOpen: boolean;
  toggleOutline: () => void;
  statisticsOpen: boolean;
  setStatisticsOpen: (open: boolean) => void;
  statisticsScrollTo: string | null;
  setStatisticsScrollTo: (id: string | null) => void;
  scriptNotesOpen: boolean;
  toggleScriptNotes: () => void;
  notesActiveTab: 'script' | 'general';
  setNotesActiveTab: (tab: 'script' | 'general') => void;
  notesVisible: boolean;
  setNotesVisible: (v: boolean) => void;
  /** Whether the Notes panel lists resolved notes too. */
  notesShowResolved: boolean;
  setNotesShowResolved: (v: boolean) => void;

  /** Who this window is in the running collaboration session, and who else is
   *  connected — for note authors, assignees and @mentions. Null and empty
   *  outside a session. Set by ScreenplayEditor, which owns the session. */
  collabSelfName: string | null;
  collabPeerNames: string[];
  setCollabIdentity: (self: string | null, peers: string[]) => void;

  // Scene synopsis & color
  updateSceneSynopsis: (id: string, synopsis: string) => void;
  updateSceneColor: (id: string, color: string) => void;

  // Notes
  notes: NoteInfo[];
  setNotes: (notes: NoteInfo[]) => void;
  addNote: (note: Omit<NoteInfo, 'id' | 'createdAt'>) => string;
  updateNote: (id: string, updates: Partial<Omit<NoteInfo, 'id' | 'createdAt'>>) => void;
  deleteNote: (id: string) => void;
  noteFilter: NoteFilter;
  setNoteFilter: (filter: NoteFilter) => void;

  // General notes (file-level, not anchored to text)
  generalNotes: GeneralNote[];
  setGeneralNotes: (notes: GeneralNote[]) => void;
  addGeneralNote: (note: Omit<GeneralNote, 'id' | 'createdAt'>) => string;
  updateGeneralNote: (id: string, updates: Partial<Omit<GeneralNote, 'id' | 'createdAt'>>) => void;
  deleteGeneralNote: (id: string) => void;

  // Plotlines (utils/plotlines). Which scenes carry each is on the scene
  // headings; these are the plotlines themselves.
  plotlines: Plotline[];
  setPlotlines: (plotlines: Plotline[]) => void;
  /** Shoot days in order, each with its scenes (utils/shootingSchedule). */
  shootingSchedule: ShootDay[];
  setShootingSchedule: (days: unknown) => void;
  /** The scenes as they read when they were scheduled (utils/scheduleBaseline); null until one is. */
  scheduleBaseline: ScheduleBaseline | null;
  setScheduleBaseline: (baseline: unknown) => void;
  /** The production budget (utils/budget); null until the writer starts one. */
  budget: Budget | null;
  setBudget: (budget: unknown) => void;
  /** The script supervisor's setups, takes and days (utils/shootLog); null until something is logged. */
  shootLog: ShootLog | null;
  setShootLog: (log: unknown) => void;
  /** The music in the finished film or episode (utils/musicCueSheet); null until something is added. */
  musicCueSheet: MusicCueSheet | null;
  setMusicCueSheet: (sheet: unknown) => void;
  /** The stage manager's cues and blocking (utils/promptBook); null until something is added. */
  promptBook: PromptBook | null;
  setPromptBook: (book: unknown) => void;
  /** Mind maps and mood boards (utils/visualBoards). */
  visualBoards: VisualBoard[];
  setVisualBoards: (boards: unknown) => void;
  /** Who was sent which draft (utils/distribution); null until the writer starts a list. */
  distribution: Distribution | null;
  setDistribution: (distribution: unknown) => void;
  /** What the script is based on and which rights are sold (utils/rightsRecord); null while there is nothing in it. */
  rights: RightsRecord | null;
  setRights: (rights: unknown) => void;
  /** What actors got wrong in rehearsal (utils/lineNotes); null until a line note is taken. */
  lineNotes: LineNotes | null;
  setLineNotes: (notes: unknown) => void;
  /** The writer's answers to the self-check, a set per draft (utils/selfCheck). */
  selfCheck: SelfCheckDraft[];
  setSelfCheck: (drafts: unknown) => void;
  /** Cast and crew for call sheets (utils/productionContacts). */
  productionContacts: ProductionContact[];
  setProductionContacts: (contacts: unknown) => void;
  /** The script's scene statuses and fields (utils/sceneStatus); null for the defaults. */
  sceneFieldSetup: SceneFieldSetup | null;
  setSceneFieldSetup: (setup: unknown) => void;
  /** The navigator's named scene filters (utils/sceneFilters). */
  savedSceneFilters: SavedSceneFilter[];
  setSavedSceneFilters: (filters: unknown) => void;
  /** Suggested tags the writer turned down, by suggestion key (utils/tagSuggestions). */
  dismissedTagSuggestions: string[];
  setDismissedTagSuggestions: (keys: unknown) => void;
  /** The script's house style (utils/houseStyle); null until the writer picks one. */
  houseStyle: HouseStyle | null;
  setHouseStyle: (style: unknown) => void;
  /** The script's other drafts and passes (utils/draftTree); null until it has any. */
  draftTree: DraftTree | null;
  setDraftTree: (tree: DraftTree | null) => void;
  addPlotline: () => string;
  updatePlotline: (id: string, updates: Partial<Omit<Plotline, 'id'>>) => void;
  /** Removes the plotline and takes it off every beat. Scenes are the
   *  editor's to change — see removePlotlineFromScenesTransaction. */
  deletePlotline: (id: string) => void;
  storyTimelineOpen: boolean;
  visualBoardsOpen: boolean;
  setVisualBoardsOpen: (open: boolean) => void;
  setStoryTimelineOpen: (open: boolean) => void;

  // Beats
  beatArrangeMode: BeatArrangeMode;
  setBeatArrangeMode: (mode: BeatArrangeMode) => void;
  beatColumns: BeatColumn[];
  setBeatColumns: (columns: BeatColumn[]) => void;
  addBeatColumn: (title: string) => string;
  updateBeatColumn: (id: string, updates: Partial<{ title: string; position: number; width: number }>) => void;
  deleteBeatColumn: (id: string) => void;
  beats: BeatInfo[];
  setBeats: (beats: BeatInfo[]) => void;
  /** Replace columns and beats together, as one undoable step. */
  setBeatBoard: (board: { beatColumns: BeatColumn[]; beats: BeatInfo[] }) => void;
  addBeat: (title: string, columnId: string) => void;
  updateBeat: (id: string, updates: Partial<{ title: string; description: string; columnId: string; position: number; color: string; imageUrl: string; imageAssetId: string; imageFilename: string; imageAlt: string; imageDecorative: boolean; cardWidth: number; cardHeight: number; x: number; y: number; imageHeight: number; plotlineIds: string[]; sceneIds: string[] }>) => void;
  deleteBeat: (id: string) => void;
  // Beat undo/redo
  beatUndo: () => void;
  beatRedo: () => void;
  canBeatUndo: boolean;
  canBeatRedo: boolean;
  _beatUndoStack: { beats: BeatInfo[]; beatColumns: BeatColumn[] }[];
  _beatRedoStack: { beats: BeatInfo[]; beatColumns: BeatColumn[] }[];
  _beatSnapshotTime: number;
  _beatIsUndoing: boolean;

  // Scene numbering
  sceneNumbersVisible: boolean;
  setSceneNumbersVisible: (v: boolean) => void;
  sceneNumbersLocked: boolean;
  setSceneNumbersLocked: (v: boolean) => void;
  /**
   * Letter this script's scenes A, B, C instead of 1, 2, 3 (utils/sceneNumbers).
   * The script's own setting, saved with it as `_sceneLetters`: a new script
   * takes it from a format that letters scenes (Multi-Cam Sitcom), and an
   * existing one only changes when the writer turns it on.
   */
  sceneLetters: boolean;
  setSceneLetters: (v: boolean) => void;
  /**
   * Show the numbers a format puts on elements other than scene headings
   * (utils/elementNumbers). Which elements are numbered is the format's;
   * this only hides them, for a reading draft. Inert when the format numbers
   * nothing.
   */
  elementNumbersVisible: boolean;
  setElementNumbersVisible: (v: boolean) => void;

  /**
   * Per-document override for the space before a scene heading, in points.
   * `null` — the normal case — means "follow the formatting template".
   *
   * Exists so that raising the industry-standard default from one blank line to
   * two does not silently repaginate scripts written under the old default. A
   * document saved before the change is loaded with this pinned to 12 and the
   * writer is asked once whether to adopt the standard; choosing to keep the old
   * spacing records 12 here for good.
   */
  sceneHeadingSpaceBefore: number | null;
  setSceneHeadingSpaceBefore: (v: number | null) => void;

  // Revision — saved with the script (see utils/revisionState.ts)
  revisionMode: boolean;
  revisionColor: string;
  /** Each colour this script has been revised in, first use first. */
  revisionHistory: RevisionHistoryEntry[];
  /** Colour revised text in its revision colour (screen only). */
  showRevisionColors: boolean;
  setRevisionMode: (on: boolean) => void;
  setRevisionColor: (color: string) => void;
  /** Move on to the next colour in the production sequence and turn the mode on. */
  advanceRevisionColor: () => void;
  setRevisionHistory: (h: RevisionHistoryEntry[]) => void;
  setShowRevisionColors: (on: boolean) => void;
  /** Mark characters and coloured-page output — saved with the script. */
  revisionSettings: RevisionSettings;
  setRevisionSettings: (patch: Partial<RevisionSettings>) => void;
  /**
   * The writer's pacing and genres — saved with the script (`_scriptProfile`).
   * Pacing scales the runtime estimate; genres are descriptive only.
   */
  scriptProfile: ScriptProfile;
  /** Replace the whole profile: what the given one leaves out is not set. For opening a script, or a co-writer's change. */
  setScriptProfile: (profile: ScriptProfile) => void;
  /** Change some of the profile and keep the rest. */
  updateScriptProfile: (patch: Partial<ScriptProfile>) => void;
  /** Format ▸ Genre & Pacing… */
  scriptProfileOpen: boolean;
  setScriptProfileOpen: (open: boolean) => void;
  /**
   * Printed page labels while pages are locked ("12", "12A", "13-14"), index
   * 0 being the script's first page; null when they are not. Derived from the
   * document by the pagination plugin — see utils/lockedPages.ts.
   */
  pageLabels: string[] | null;
  setPageLabels: (labels: string[] | null) => void;
  /** Back to defaults — a new or freshly loaded document. */
  resetRevisionState: () => void;

  // Character profiles (Final Draft CastList + CharacterHighlighting)
  characters: string[];
  setCharacters: (names: string[]) => void;
  addCharacter: (name: string) => void;
  characterProfiles: CharacterProfile[];
  setCharacterProfiles: (profiles: CharacterProfile[]) => void;
  upsertCharacterProfile: (name: string, updates: Partial<Omit<CharacterProfile, 'name'>>) => void;
  deleteCharacterProfile: (name: string) => void;
  /**
   * Moves everything kept about a character to a new name: profile,
   * relationships, Cast tags and the selection. Renaming onto a character that
   * already has a profile merges the two, the existing profile winning. The
   * script text itself is changed by `editor/characterRename`.
   */
  renameCharacter: (oldName: string, newName: string) => void;
  characterRelationships: CharacterRelationship[];
  setCharacterRelationships: (rels: CharacterRelationship[]) => void;
  upsertCharacterRelationship: (rel: CharacterRelationship) => void;
  deleteCharacterRelationship: (id: string) => void;
  characterProfilesOpen: boolean;
  toggleCharacterProfiles: () => void;
  selectedCharacter: string | null;
  setSelectedCharacter: (name: string | null) => void;
  /** Character whose Rename dialog is open, or null. */
  renamingCharacter: string | null;
  setRenamingCharacter: (name: string | null) => void;
  /** The bookmark being added or renamed: the element's position and the name shown. */
  bookmarkEditing: { pos: number; name: string; isNew: boolean } | null;
  setBookmarkEditing: (v: { pos: number; name: string; isNew: boolean } | null) => void;

  // Production tags
  tagCategories: TagCategory[];
  setTagCategories: (cats: TagCategory[]) => void;
  addTagCategory: (name: string, color: string) => string;
  deleteTagCategory: (id: string) => void;
  tags: TagItem[];
  setTags: (tags: TagItem[]) => void;
  addTag: (tag: Omit<TagItem, 'id' | 'createdAt' | 'name'> & { name?: string }) => string;
  updateTag: (id: string, updates: Partial<Pick<TagItem, 'notes' | 'categoryId' | 'name' | 'intimacy'>>) => void;
  deleteTag: (id: string) => void;
  tagsVisible: boolean;
  setTagsVisible: (v: boolean) => void;
  /** View → Highlights → Who Wrote What (editor/authorship). */
  authorsVisible: boolean;
  setAuthorsVisible: (v: boolean) => void;
  /** View → Highlights → Act and Sequence Colours (utils/structureBands). */
  structureBandsVisible: boolean;
  setStructureBandsVisible: (v: boolean) => void;
  /** View → Highlights → Story Links (components/StoryLinks). */
  storyLinksVisible: boolean;
  setStoryLinksVisible: (v: boolean) => void;
  /** View → Highlights → Character Name Colors (editor/extensions/CharacterNameColors). */
  characterNameColorsVisible: boolean;
  setCharacterNameColorsVisible: (v: boolean) => void;
  tagsPanelOpen: boolean;
  toggleTagsPanel: () => void;
  locationDatabaseOpen: boolean;
  toggleLocationDatabase: () => void;
  /** View → Panels → Scene Details: the scene the cursor is in, and everything in it. */
  sceneDetailsOpen: boolean;
  toggleSceneDetails: () => void;
  /**
   * A request for Character Profiles, Location Profiles or the Story Bible to
   * show one record, on one tab — from a name clicked in another panel or in
   * the script. The panel takes it and clears it. `name` is a character key, a
   * location name or a Story Bible entry's id.
   */
  profileFocus: { panel: 'characters' | 'locations' | 'story-bible'; name: string; tab?: string } | null;
  setProfileFocus: (focus: { panel: 'characters' | 'locations' | 'story-bible'; name: string; tab?: string } | null) => void;
  /** View → Panels → Dialogue Tuner: one character's lines, editable in one place. */
  dialogueTunerOpen: boolean;
  /** Open the tuner, on `character` when one is given. */
  openDialogueTuner: (character?: string) => void;
  closeDialogueTuner: () => void;
  /** The character the tuner shows; null lets it pick the one at the cursor. */
  dialogueTunerCharacter: string | null;
  setDialogueTunerCharacter: (name: string | null) => void;
  /** When set, the Tags panel shows a "select category" prompt for this selection */
  pendingTagSelection: { from: number; to: number; text: string; elementType: string; sceneId: string | null } | null;
  setPendingTagSelection: (sel: { from: number; to: number; text: string; elementType: string; sceneId: string | null } | null) => void;
  tagPanelTarget: TagPanelTarget | null;
  setTagPanelTarget: (target: TagPanelTarget | null) => void;

  // The effective zoom bucket can differ from viewLayout in book posture.
  zoomLayout: ViewLayout;
  zoomLevel: number;
  setZoomLevel: (level: number) => void;
  viewLayout: ViewLayout;
  setViewLayout: (layout: ViewLayout) => void;
  /** The device stopped or started being a phone (utils/phoneDevice). Moves
   *  the layout with it unless the writer has picked one in View ▸ Layout. */
  followDevice: (isPhone: boolean) => void;
  followFoldPosture: () => void;
  zoomPanelOpen: boolean;
  setZoomPanelOpen: (open: boolean) => void;

  // Font
  fontFamily: string;
  setFontFamily: (font: string) => void;
  fontSize: number;
  setFontSize: (size: number) => void;

  // Page layout
  pageLayout: PageLayout;
  setPageLayout: (layout: PageLayout) => void;

  // Theme — `appearance` is the user's choice (remembered); `theme` is the
  // light/dark half of it, for code that only cares about the interface.
  appearance: Appearance;
  setAppearance: (a: Appearance) => void;
  theme: 'dark' | 'light';
  setTheme: (t: 'dark' | 'light') => void;
  /** Colour themes (issue #478), laid over the appearance — see utils/colorThemes.ts. */
  colorThemes: ColorThemeState;
  /** Switch to a colour theme by id; null goes back to the plain appearance. */
  setColorTheme: (id: string | null) => void;
  /** Whether the script pages take the colour theme's paper and ink. */
  setThemePages: (pages: ThemePages) => void;
  /** Add the writer's theme, or replace the one with the same id. */
  saveCustomTheme: (theme: ColorTheme) => void;
  deleteCustomTheme: (id: string) => void;

  // Toolbar display mode
  /** The highlighter's colour: the one used last, kept on this device. */
  highlightColor: string;
  setHighlightColor: (color: string) => void;
  toolbarMode: 'compact' | 'comfortable' | 'hidden';
  setToolbarMode: (mode: 'compact' | 'comfortable' | 'hidden') => void;
  /** The toolbar's and footer's controls. Saved on this device, like the mode. */
  toolbarLayout: ToolbarLayoutState;
  /** Any edit to the bars: the preset becomes 'custom'. */
  setToolbarLayout: (layout: ToolbarLayoutState) => void;
  /** Lay the bars out as a built-in preset, keeping each control's settings. */
  applyToolbarPreset: (preset: string) => void;
  toolbarPreset: string;
  savedToolbarLayouts: SavedToolbarLayout[];
  /** Save the current bars under a name; returns its id, or null for a blank name. */
  saveToolbarLayout: (label: string) => string | null;
  applySavedToolbarLayout: (id: string) => void;
  deleteSavedToolbarLayout: (id: string) => void;
  /** Where every panel goes: docks, groups and the panels left out. */
  workspaceLayout: WorkspaceLayout;
  setWorkspaceLayout: (layout: WorkspaceLayout) => void;
  /** 'classic', another built-in preset, a saved layout's id, or 'custom'. */
  workspacePreset: string;
  /** Switch to a built-in preset or a saved layout. */
  applyWorkspacePreset: (id: string) => void;
  savedWorkspaceLayouts: SavedWorkspaceLayout[];
  saveWorkspaceLayout: (label: string) => string | null;
  deleteSavedWorkspaceLayout: (id: string) => void;
  /** The tab each dock group shows. Not saved: groups open on their first tab. */
  dockActive: Record<string, string>;
  setDockActive: (groupId: string, panel: string) => void;
  /** View → Layout…: which tab of the Layout dialog is open, if it is. */
  /** The side bar while the writer types on a touch screen: out of the way, or brought back. Null when not typing. */
  typingSideBar: null | 'away' | 'shown';
  setTypingSideBar: (state: null | 'away' | 'shown') => void;
  layoutDialog: null | 'panels' | 'toolbar' | 'status' | 'phone';
  setLayoutDialog: (tab: null | 'panels' | 'toolbar' | 'status' | 'phone') => void;
  /**
   * View → Focus Mode: full screen, menus and panels out of the way. Not
   * saved — every launch starts with the normal window. Its two options are.
   */
  focusMode: boolean;
  setFocusMode: (on: boolean) => void;
  /** In Focus Mode, hold the line being written at a fixed height. */
  focusTypewriter: boolean;
  setFocusTypewriter: (on: boolean) => void;
  /** In Focus Mode, fade everything but the current element or scene. */
  focusDim: 'off' | 'element' | 'scene';
  setFocusDim: (dim: 'off' | 'element' | 'scene') => void;
  /** Underline or frame the element typewriter scrolling holds in place. */
  focusTypewriterMark: 'off' | 'underline' | 'frame';
  /** Formatting beside words selected with the mouse. */
  selectionBubble: boolean;
  setSelectionBubble: (on: boolean) => void;
  setFocusTypewriterMark: (mark: 'off' | 'underline' | 'frame') => void;
  /** In Focus Mode, show the word count, goal and page along the bottom. */
  focusStrip: boolean;
  setFocusStrip: (on: boolean) => void;
  /** In Focus Mode, write on one plain sheet with no page edges or breaks. */
  focusPlain: boolean;
  setFocusPlain: (on: boolean) => void;
  /** In Focus Mode, play a soft key click while typing. */
  focusSound: boolean;
  setFocusSound: (on: boolean) => void;

  // Character sort preference
  characterSortBy: 'name' | 'importance' | 'scenes' | 'dialogues' | 'appearance';
  setCharacterSortBy: (sort: 'name' | 'importance' | 'scenes' | 'dialogues' | 'appearance') => void;

  // Navigator panel width (for floating menu positioning)
  navPanelWidth: number;
  setNavPanelWidth: (w: number) => void;

  // Spell check
  spellCheckEnabled: boolean;
  toggleSpellCheck: () => void;
  setSpellCheckEnabled: (v: boolean) => void;
  spellModalOpen: boolean;
  setSpellModalOpen: (open: boolean) => void;

  // Grammar / writing suggestions
  grammarCheckEnabled: boolean;
  toggleGrammarCheck: () => void;
  setGrammarCheckEnabled: (v: boolean) => void;
  grammarModalOpen: boolean;
  setGrammarModalOpen: (open: boolean) => void;
  grammarRulesPanelOpen: boolean;
  setGrammarRulesPanelOpen: (open: boolean) => void;
  /** Per-rule on/off switch. Missing key = enabled by default. */
  grammarRulesEnabled: Record<string, boolean>;
  setGrammarRuleEnabled: (ruleId: string, enabled: boolean) => void;
  /** Spell-checker preferences (proper-noun handling, etc.). */
  spellingSettings: Required<SpellingSettings>;
  setSpellingSetting: <K extends keyof SpellingSettings>(key: K, value: Required<SpellingSettings>[K]) => void;
  /** Global custom-dictionary library, keyed by user-chosen name. */
  customDictionaries: Record<string, string[]>;
  createGlobalDictionary: (name: string) => void;
  renameGlobalDictionary: (oldName: string, newName: string) => void;
  deleteGlobalDictionary: (name: string) => void;
  setGlobalDictionaryWords: (name: string, words: string[]) => void;
  dictionaryLibraryOpen: boolean;
  setDictionaryLibraryOpen: (open: boolean) => void;
  /** Dictionaries that "Add to Dictionary" writes to. Members are either
   *  PROJECT_DICT_TARGET (the per-project private dict) or a global-dict name. */
  addTargets: string[];
  setAddTargets: (targets: string[]) => void;
  /** Append a word to a global dictionary (used by add-to-dictionary submenu). */
  appendWordToGlobalDictionary: (name: string, word: string) => void;
  /** Codes of languages the user has downloaded (.aff/.dic cached in IndexedDB).
   *  Persisted so we can show their status before the cache is queried. */
  installedLanguages: string[];
  /** Trigger a Hunspell language install from the catalog. */
  installLanguage: (code: string) => Promise<{ ok: boolean; error?: string }>;
  /** Install a language from arbitrary `.aff`/`.dic` URLs (or a single base
   *  URL that points to both, e.g. a jsdelivr package root). */
  installLanguageFromUrls: (params: {
    code: string;
    label: string;
    affUrl: string;
    dicUrl: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  /** Remove a previously-downloaded language. */
  uninstallLanguage: (code: string) => Promise<void>;

  // Track changes
  trackChangesEnabled: boolean;
  trackChangesLabel: string;
  setTrackChangesEnabled: (v: boolean) => void;
  setTrackChangesLabel: (v: string) => void;
  compareVersionOpen: boolean;
  setCompareVersionOpen: (v: boolean) => void;

  // Save status
  saveStatus: 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';
  saveError: string | null;
  setSaveStatus: (status: 'idle' | 'unsaved' | 'saving' | 'saved' | 'error', error?: string | null) => void;

  // Dialogs
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  goToPageOpen: boolean;
  setGoToPageOpen: (open: boolean) => void;
  titlePageEditorOpen: boolean;
  setTitlePageEditorOpen: (open: boolean) => void;
  moresContdsOpen: boolean;
  setMoresContdsOpen: (open: boolean) => void;
  footnoteDialogOpen: boolean;
  setFootnoteDialogOpen: (open: boolean) => void;
  /** Notes Rounds: closed, on the checklist, or on adding a letter. */
  notesRoundsView: 'checklist' | 'letter' | null;
  setNotesRoundsView: (view: 'checklist' | 'letter' | null) => void;
  removeFormattingOpen: boolean;
  setRemoveFormattingOpen: (open: boolean) => void;
  fontsDialogOpen: boolean;
  setFontsDialogOpen: (open: boolean) => void;
  headerFooterOpen: boolean;
  setHeaderFooterOpen: (open: boolean) => void;
  // Registered by ScreenplayEditor; the menu/toolbar calls it to start image insertion.
  imageInsertHandler: (() => void) | null;
  setImageInsertHandler: (fn: (() => void) | null) => void;
  openFileOpen: boolean;
  setOpenFileOpen: (open: boolean) => void;
  saveAsOpen: boolean;
  setSaveAsOpen: (open: boolean) => void;
  /** Set by ProjectView before navigating away to the editor for a new
   *  in-project script. MenuBar's mount effect consumes the flag and prompts
   *  the user for a script format (without wiping the project context that
   *  ProjectView just established). */
  pendingFormatPromptInProject: boolean;
  /** A File command chosen on a project screen, for the editor's menu bar to run once it opens. */
  pendingAppCommand: AppCommand | null;
  setPendingAppCommand: (command: AppCommand | null) => void;
  /**
   * A file in another application's format was just opened in place, and the
   * writer has not yet been told what saving back to it can carry. Lives here
   * rather than in MenuBar because a file can be opened from the menu *or* by
   * the operating system handing one over, and both deserve the explanation.
   */
  foreignFormatNotice: { name: string; extension: string } | null;
  setForeignFormatNotice: (v: { name: string; extension: string } | null) => void;
  setPendingFormatPromptInProject: (v: boolean) => void;
  /** Optional callback to run after save-as completes (e.g. deferred import). */
  postSaveAction: (() => void) | null;
  setPostSaveAction: (action: (() => void) | null) => void;
  /** If the current unsaved document was imported from an external file
   *  (.fdx, .fountain, .docx, etc.), tracks the source filename. Used by
   *  SaveAsDialog to clarify that saves go to OpenDraft's library rather than
   *  writing back to the source file. Cleared on successful save. */
  sourceFidelity: { format: string; warnings: string[]; uncertain: boolean } | null;
  importedSource: { name: string; format: string } | null;
  setImportedSource: (src: { name: string; format: string } | null) => void;
  /**
   * The external file this document was opened from *in place* — currently
   * iOS only, via the Files/Dropbox document picker (issue #62).
   *
   * Distinct from {@link importedSource}, which records where an imported
   * *copy* came from and never gets written back to. When this is set, Save
   * writes over the original file rather than exporting a new one.
   *
   * `bookmark` is an opaque security-scoped bookmark, not a path.
   */
  documentOrigin: DocumentOrigin | null;
  setDocumentOrigin: (origin: DocumentOrigin | null) => void;
}

export interface DocumentOrigin {
  warnings?: string[];
  /** Opaque security-scoped bookmark identifying the file. */
  bookmark: string;
  /** File name, shown in the status bar and used to pick the exporter. */
  name: string;
  /** Lowercase extension: the format to write back in. */
  format: string;
}

const BEAT_UNDO_MAX = 50;
const BEAT_SNAPSHOT_DEBOUNCE = 300; // ms — group rapid changes into one undo step

/** Push current beat state onto the undo stack (debounced unless forced). */
function _pushBeatSnapshot(get: () => EditorState, force = false) {
  const s = get() as EditorState & { _beatIsUndoing: boolean; _beatUndoStack: unknown[]; _beatSnapshotTime: number };
  if (s._beatIsUndoing) {
    useEditorStore.setState({ _beatIsUndoing: false } as any);
    return;
  }
  const now = Date.now();
  if (!force && now - s._beatSnapshotTime < BEAT_SNAPSHOT_DEBOUNCE) return;
  const stack = [...(s._beatUndoStack as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[]), { beats: s.beats, beatColumns: s.beatColumns }];
  if (stack.length > BEAT_UNDO_MAX) stack.shift();
  useEditorStore.setState({ _beatUndoStack: stack, _beatRedoStack: [], _beatSnapshotTime: now, canBeatUndo: true, canBeatRedo: false } as any);
}

/** A script's character data — profiles, relationships, cast tags — as saved with it and held by the store. */
export interface CharacterData {
  characterProfiles: CharacterProfile[];
  characterRelationships: CharacterRelationship[];
  tags: TagItem[];
}

/**
 * The character data after `from` is renamed `to` (both canonical names).
 * Renaming onto a character who already has a profile merges the two: the
 * existing profile wins, empty fields are filled from the old one. Used by
 * the editor's rename and by a project's rename of saved scripts.
 */
export function renameCharacterData(data: CharacterData, from: string, to: string): CharacterData {
  const rn = (n: string) => (characterKey(n) === from ? to : n);
  const source = data.characterProfiles.find((p) => p.name === from);
  const target = data.characterProfiles.find((p) => p.name === to);
  let characterProfiles = data.characterProfiles;
  if (source && target) {
    const merged: CharacterProfile = { ...target };
    for (const [k, v] of Object.entries(source) as [keyof CharacterProfile, unknown][]) {
      if (k === 'name' || k === 'images' || k === 'imageAlts' || k === 'voice' || k === 'costumes' || k === 'traits') continue;
      if (typeof v === 'string' && v && !merged[k]) (merged as unknown as Record<string, unknown>)[k] = v;
    }
    merged.images = [...target.images, ...source.images.filter((i) => !target.images.includes(i))];
    if (target.imageAlts || source.imageAlts) merged.imageAlts = { ...source.imageAlts, ...target.imageAlts };
    if (!target.voice && source.voice) merged.voice = source.voice;
    merged.costumes = mergeCostumes(target.costumes ?? [], source.costumes ?? []);
    const traits = mergeTraits(target.traits, source.traits);
    if (traits) merged.traits = traits;
    characterProfiles = data.characterProfiles
      .filter((p) => p.name !== from)
      .map((p) => (p.name === to ? merged : p));
  } else if (source) {
    characterProfiles = data.characterProfiles.map((p) => (p.name === from ? { ...p, name: to } : p));
  }
  return {
    characterProfiles,
    characterRelationships: data.characterRelationships
      .map((r) => ({ ...r, characterA: rn(r.characterA), characterB: rn(r.characterB) }))
      .filter((r) => r.characterA !== r.characterB),
    tags: data.tags.map((t) => (t.categoryId === 'cast' && characterKey(t.name) === from ? { ...t, name: to } : t)),
  };
}

export const useEditorStore = create<EditorState>()(skipUnchanged((set, get) => ({
  activeElement: 'action',
  setActiveElement: (el) => set({ activeElement: el }),

  documentTitle: 'Untitled Screenplay',
  setDocumentTitle: (title) => {
    set({ documentTitle: title });
    // Update native window title on desktop so macOS Window menu shows file names
    import('../services/platform').then(({ isDesktopTauri }) => {
      if (!isDesktopTauri()) return;
      import('@tauri-apps/api/core').then(({ invoke }) => {
        invoke('set_window_title', { title: title || '' }).catch(() => {});
      }).catch(() => {});
    });
  },
  pageCount: 1,
  setPageCount: (count) => set({ pageCount: count }),
  scriptPageCount: 1,
  setScriptPageCount: (count) => set({ scriptPageCount: count }),
  currentPage: 1,
  setCurrentPage: (page) => set({ currentPage: page }),

  includeTitlePageInOutput: _vs.includeTitlePageInOutput !== false,
  toggleIncludeTitlePageInOutput: () => set((s) => {
    const v = !s.includeTitlePageInOutput;
    saveViewState({ includeTitlePageInOutput: v });
    return { includeTitlePageInOutput: v };
  }),

  scenes: [],
  setScenes: (scenes) => { if (!sameItems(get().scenes, scenes, sameScene)) set({ scenes }); },
  navigatorHeadingFont: _vs.navigatorHeadingFont === 'script' ? 'script' : 'interface',
  setNavigatorHeadingFont: (font) => {
    saveViewState({ navigatorHeadingFont: font });
    set({ navigatorHeadingFont: font });
  },
  navigatorOpen: _vs.navigatorOpen ?? (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 ? false : true),
  toggleNavigator: () => set((s) => {
    const v = !s.navigatorOpen;
    saveViewState({ navigatorOpen: v, navigatorClosed: [] });
    return { navigatorOpen: v, navigatorClosed: [] };
  }),
  navigatorClosed: Array.isArray(_vs.navigatorClosed) ? NAVIGATOR_PANELS.filter((p) => _vs.navigatorClosed!.includes(p)) : [],
  closeNavigatorPanels: (panels) => set((s) => {
    const closed = NAVIGATOR_PANELS.filter((p) => s.navigatorClosed.includes(p) || panels.includes(p));
    const left = NAVIGATOR_PANELS.some((p) => !closed.includes(p) && placeOfPanel(s.workspaceLayout, p) !== 'hidden');
    const next = left ? { navigatorClosed: closed } : { navigatorOpen: false, navigatorClosed: [] };
    saveViewState(next);
    return next;
  }),
  reopenNavigatorPanels: (panels) => set((s) => {
    const navigatorClosed = s.navigatorClosed.filter((p) => !panels.includes(p));
    saveViewState({ navigatorClosed });
    return { navigatorClosed };
  }),
  panelDocksShown: true,
  setPanelDocksShown: (panelDocksShown) => set({ panelDocksShown }),

  indexCardsOpen: _vs.indexCardsOpen ?? false,
  toggleIndexCards: () => set((s) => {
    const v = !s.indexCardsOpen;
    saveViewState(v ? { indexCardsOpen: true, beatBoardOpen: false } : { indexCardsOpen: false });
    return v
      ? { indexCardsOpen: true, outlineOpen: false, beatBoardOpen: false, statisticsOpen: false, splitScreenOpen: false }
      : { indexCardsOpen: false };
  }),
  beatBoardOpen: _vs.beatBoardOpen ?? false,
  toggleBeatBoard: () => set((s) => {
    const v = !s.beatBoardOpen;
    saveViewState({ beatBoardOpen: v });
    // The full-width planning views replace one another; opening this one
    // closes the Outline and Statistics instead of hiding them.
    return v
      ? { beatBoardOpen: true, outlineOpen: false, statisticsOpen: false, splitScreenOpen: false }
      : { beatBoardOpen: false };
  }),
  storyMapOpen: _vs.storyMapOpen ?? false,
  toggleStoryMap: () => set((s) => {
    const v = !s.storyMapOpen;
    saveViewState({ storyMapOpen: v });
    return { storyMapOpen: v };
  }),
  storyMapUnits: _vs.storyMapUnits ?? 'pages',
  setStoryMapUnits: (units) => {
    saveViewState({ storyMapUnits: units });
    set({ storyMapUnits: units });
  },
  parallelOutlineOpen: _vs.parallelOutlineOpen ?? false,
  toggleParallelOutline: () => set((s) => {
    const v = !s.parallelOutlineOpen;
    saveViewState(v ? { parallelOutlineOpen: true, beatBoardOpen: false, indexCardsOpen: false } : { parallelOutlineOpen: false });
    // It stands beside the script, so the script has to be on screen.
    return v
      ? { parallelOutlineOpen: true, outlineOpen: false, beatBoardOpen: false, indexCardsOpen: false, statisticsOpen: false }
      : { parallelOutlineOpen: false };
  }),
  splitScreenOpen: false,
  splitScreenActivation: 0,
  toggleSplitScreen: () => set((s) => {
    const open = !s.splitScreenOpen;
    // The full-width views leave no editor to split.
    return open
      ? { splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1, statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false }
      : { splitScreenOpen: false };
  }),
  splitScreenMode: 'side-by-side',
  setSplitScreenMode: (mode) => set((s) => (s.splitScreenOpen && s.splitScreenMode === mode
    ? { splitScreenActivation: s.splitScreenActivation + 1 }
    : {
      splitScreenMode: mode, splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1,
      statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false,
    })),
  splitScreenPane: 'index-cards',
  setSplitScreenPane: (pane) => set((s) => (s.splitScreenOpen && s.splitScreenPane === pane
    ? { splitScreenActivation: s.splitScreenActivation + 1 }
    : {
      splitScreenPane: pane, splitScreenOpen: true, splitScreenActivation: s.splitScreenActivation + 1,
      statisticsOpen: false, beatBoardOpen: false, outlineOpen: false, indexCardsOpen: false,
    })),
  researchAssetId: null,
  openResearch: (assetId) => {
    set({ researchAssetId: assetId });
    get().setSplitScreenPane('research');
  },
  outlineOpen: false,
  toggleOutline: () => set((s) => {
    const open = !s.outlineOpen;
    if (!open) return { outlineOpen: false };
    // Keep the saved Beat Board choice in step: the Outline takes the screen.
    saveViewState({ beatBoardOpen: false });
    return { outlineOpen: true, statisticsOpen: false, beatBoardOpen: false, storyTimelineOpen: false, splitScreenOpen: false };
  }),
  statisticsOpen: false,
  setStatisticsOpen: (open) => set((s) => {
    if (!open) return { statisticsOpen: false };
    // Statistics takes the screen like the Outline does, so the Beat Board
    // choice is saved as closed instead of opening again on the next reload.
    if (s.beatBoardOpen) saveViewState({ beatBoardOpen: false });
    return { statisticsOpen: true, outlineOpen: false, beatBoardOpen: false, splitScreenOpen: false };
  }),
  statisticsScrollTo: null,
  setStatisticsScrollTo: (id) => set({ statisticsScrollTo: id }),
  scriptNotesOpen: _vs.scriptNotesOpen ?? false,
  toggleScriptNotes: () => set((s) => {
    const v = !s.scriptNotesOpen;
    saveViewState({ scriptNotesOpen: v });
    return { scriptNotesOpen: v };
  }),
  notesActiveTab: _vs.notesActiveTab ?? 'general',
  setNotesActiveTab: (tab) => {
    saveViewState({ notesActiveTab: tab });
    set({ notesActiveTab: tab });
  },
  notesVisible: _vs.notesVisible ?? false,
  setNotesVisible: (v) => {
    saveViewState({ notesVisible: v });
    set({ notesVisible: v });
  },
  notesShowResolved: _vs.notesShowResolved ?? false,
  setNotesShowResolved: (v) => {
    saveViewState({ notesShowResolved: v });
    set({ notesShowResolved: v });
  },
  collabSelfName: null,
  collabPeerNames: [],
  // Awareness hands over a fresh list on every cursor move. Only a change of
  // who is here is worth a store update: every update re-snapshots the shared
  // metadata for collaboration sync.
  setCollabIdentity: (collabSelfName, collabPeerNames) => {
    const s = get();
    if (s.collabSelfName === collabSelfName
      && s.collabPeerNames.length === collabPeerNames.length
      && s.collabPeerNames.every((n, i) => n === collabPeerNames[i])) return;
    set({ collabSelfName, collabPeerNames });
  },

  updateSceneSynopsis: (id, synopsis) =>
    set((s) => ({
      scenes: s.scenes.map((sc) => (sc.id === id ? { ...sc, synopsis } : sc)),
    })),

  updateSceneColor: (id, color) =>
    set((s) => ({
      scenes: s.scenes.map((sc) => (sc.id === id ? { ...sc, color } : sc)),
    })),

  // Notes
  notes: [],
  // Every load path — a script, an import, a backup, a collaborator — comes
  // through here, so this is where thread data from outside is made safe.
  setNotes: (notes) => set({ notes: Array.isArray(notes) ? notes.map(normalizeNoteThread) : [] }),
  addNote: (note) => {
    const id = uuid();
    const author = note.author ?? currentNoteAuthor();
    set((s) => ({
      notes: [
        ...s.notes,
        {
          ...note,
          ...(author ? { author } : {}),
          id,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    return id;
  },
  updateNote: (id, updates) =>
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
    })),
  deleteNote: (id) =>
    set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
  noteFilter: { elementType: null, contextLabel: null, color: null, noteId: null },
  setNoteFilter: (filter) => set((state) => {
    const focusScript = filter.noteId || filter.elementType || filter.contextLabel || filter.color;
    if (focusScript && state.notesActiveTab !== 'script') {
      saveViewState({ notesActiveTab: 'script' });
      return { noteFilter: filter, notesActiveTab: 'script' };
    }
    return { noteFilter: filter };
  }),

  // General notes
  generalNotes: [],
  setGeneralNotes: (generalNotes) => set({
    generalNotes: Array.isArray(generalNotes) ? generalNotes.map(normalizeNoteThread) : [],
  }),
  addGeneralNote: (note) => {
    const id = uuid();
    const author = note.author ?? currentNoteAuthor();
    set((s) => ({
      generalNotes: [
        ...s.generalNotes,
        { ...note, ...(author ? { author } : {}), id, createdAt: new Date().toISOString() },
      ],
    }));
    return id;
  },
  updateGeneralNote: (id, updates) =>
    set((s) => ({
      generalNotes: s.generalNotes.map((n) => (n.id === id ? { ...n, ...updates } : n)),
    })),
  deleteGeneralNote: (id) =>
    set((s) => ({ generalNotes: s.generalNotes.filter((n) => n.id !== id) })),

  // Beats — undo/redo internals (not serialized)
  _beatUndoStack: [] as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[],
  _beatRedoStack: [] as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[],
  _beatSnapshotTime: 0,
  _beatIsUndoing: false,
  canBeatUndo: false,
  canBeatRedo: false,
  beatUndo: () =>
    set((s) => {
      const stack = s._beatUndoStack as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[];
      if (stack.length === 0) return {};
      const prev = stack[stack.length - 1];
      const redo = [...(s._beatRedoStack as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[]), { beats: s.beats, beatColumns: s.beatColumns }];
      return {
        beats: prev.beats,
        beatColumns: prev.beatColumns,
        _beatUndoStack: stack.slice(0, -1),
        _beatRedoStack: redo,
        _beatIsUndoing: true,
        canBeatUndo: stack.length > 1,
        canBeatRedo: true,
      };
    }),
  beatRedo: () =>
    set((s) => {
      const stack = s._beatRedoStack as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[];
      if (stack.length === 0) return {};
      const next = stack[stack.length - 1];
      const undo = [...(s._beatUndoStack as { beats: BeatInfo[]; beatColumns: BeatColumn[] }[]), { beats: s.beats, beatColumns: s.beatColumns }];
      return {
        beats: next.beats,
        beatColumns: next.beatColumns,
        _beatUndoStack: undo,
        _beatRedoStack: stack.slice(0, -1),
        _beatIsUndoing: true,
        canBeatUndo: true,
        canBeatRedo: stack.length > 1,
      };
    }),

  // Beats
  plotlines: [],
  setPlotlines: (plotlines) => set({ plotlines: normalizePlotlines(plotlines) }),
  shootingSchedule: [],
  setShootingSchedule: (days) => set({ shootingSchedule: normalizeSchedule(days) }),
  scheduleBaseline: null,
  setScheduleBaseline: (baseline) => set({ scheduleBaseline: normalizeScheduleBaseline(baseline) }),
  budget: null,
  setBudget: (budget) => set({ budget: normalizeBudget(budget) }),
  shootLog: null,
  setShootLog: (log) => set({ shootLog: normalizeShootLog(log) }),
  musicCueSheet: null,
  setMusicCueSheet: (sheet) => set({ musicCueSheet: normalizeMusicCueSheet(sheet) }),
  promptBook: null,
  setPromptBook: (book) => set({ promptBook: normalizePromptBook(book) }),
  visualBoards: [],
  setVisualBoards: (boards) => set({ visualBoards: normalizeBoards(boards) }),
  distribution: null,
  setDistribution: (distribution) => set({ distribution: normalizeDistribution(distribution) }),
  rights: null,
  setRights: (rights) => set({ rights: storedRights(rights) }),
  lineNotes: null,
  setLineNotes: (notes) => set({ lineNotes: normalizeLineNotes(notes) }),
  selfCheck: [],
  setSelfCheck: (drafts) => set({ selfCheck: readSelfChecks(drafts) }),
  productionContacts: [],
  setProductionContacts: (contacts) => set({ productionContacts: normalizeContacts(contacts) }),
  sceneFieldSetup: null,
  setSceneFieldSetup: (setup) => set({ sceneFieldSetup: normalizeSceneFieldSetup(setup) }),
  savedSceneFilters: [],
  setSavedSceneFilters: (filters) => set({ savedSceneFilters: normalizeSavedSceneFilters(filters) }),
  dismissedTagSuggestions: [],
  setDismissedTagSuggestions: (keys) => set({
    dismissedTagSuggestions: Array.isArray(keys) ? [...new Set(keys.filter((k): k is string => typeof k === 'string'))] : [],
  }),
  houseStyle: null,
  setHouseStyle: (style) => set({ houseStyle: normalizeHouseStyle(style) }),
  draftTree: null,
  setDraftTree: (draftTree) => set({ draftTree }),
  addPlotline: () => {
    const p = newPlotline(get().plotlines);
    set((s) => ({ plotlines: [...s.plotlines, p] }));
    return p.id;
  },
  updatePlotline: (id, updates) =>
    set((s) => ({ plotlines: s.plotlines.map((p) => (p.id === id ? { ...p, ...updates } : p)) })),
  deletePlotline: (id) =>
    set((s) => ({
      plotlines: s.plotlines.filter((p) => p.id !== id),
      beats: s.beats.some((b) => b.plotlineIds?.includes(id))
        ? s.beats.map((b) => (b.plotlineIds?.includes(id) ? { ...b, plotlineIds: b.plotlineIds.filter((x) => x !== id) } : b))
        : s.beats,
    })),
  visualBoardsOpen: false,
  setVisualBoardsOpen: (visualBoardsOpen) => set({ visualBoardsOpen }),
  storyTimelineOpen: false,
  setStoryTimelineOpen: (open) => set(open
    ? { storyTimelineOpen: true, outlineOpen: false }
    : { storyTimelineOpen: false }),

  beatArrangeMode: 'auto',
  setBeatArrangeMode: (mode) => set({ beatArrangeMode: mode }),
  beatColumns: [],
  setBeatColumns: (columns) => set({ beatColumns: columns }),
  addBeatColumn: (title) => {
    const id = uuid();
    _pushBeatSnapshot(get);
    set((s) => {
      const maxPos = s.beatColumns.length > 0 ? Math.max(...s.beatColumns.map((c) => c.position)) : -1;
      return { beatColumns: [...s.beatColumns, { id, title, position: maxPos + 1, width: 0 }] };
    });
    return id;
  },
  updateBeatColumn: (id, updates) => {
    _pushBeatSnapshot(get);
    set((s) => ({
      beatColumns: s.beatColumns.map((c) => (c.id === id ? { ...c, ...updates } : c)),
    }));
  },
  deleteBeatColumn: (id) => {
    _pushBeatSnapshot(get, true);
    set((s) => ({
      beatColumns: s.beatColumns.filter((c) => c.id !== id),
      beats: s.beats.filter((b) => b.columnId !== id),
    }));
  },
  beats: [],
  setBeats: (beats) => {
    _pushBeatSnapshot(get);
    set({ beats });
  },
  setBeatBoard: ({ beatColumns, beats }) => {
    // A whole-board change is always its own undo step, even straight after an undo.
    useEditorStore.setState({ _beatIsUndoing: false } as Partial<EditorState>);
    _pushBeatSnapshot(get, true);
    set({ beatColumns, beats });
  },
  addBeat: (title, columnId) => {
    _pushBeatSnapshot(get, true);
    set((s) => {
      const colBeats = s.beats.filter((b) => b.columnId === columnId);
      const maxPos = colBeats.length > 0 ? Math.max(...colBeats.map((b) => b.position)) : -1;
      return {
        beats: [
          ...s.beats,
          {
            id: uuid(),
            title,
            description: '',
            columnId,
            position: maxPos + 1,
            color: '',
            imageUrl: '',
            cardWidth: 0,
            cardHeight: 0,
            x: 0,
            y: 0,
            imageHeight: 0,
          },
        ],
      };
    });
  },
  updateBeat: (id, updates) => {
    _pushBeatSnapshot(get);
    set((s) => ({
      beats: s.beats.map((b) => (b.id === id ? { ...b, ...updates } : b)),
    }));
  },
  deleteBeat: (id) => {
    _pushBeatSnapshot(get, true);
    set((s) => ({ beats: s.beats.filter((b) => b.id !== id) }));
  },

  // Scene numbering
  sceneNumbersVisible: false,
  setSceneNumbersVisible: (v) => set({ sceneNumbersVisible: v }),
  sceneNumbersLocked: false,
  setSceneNumbersLocked: (v) => set({ sceneNumbersLocked: v }),
  sceneLetters: false,
  setSceneLetters: (v) => set({ sceneLetters: v }),
  elementNumbersVisible: true,
  setElementNumbersVisible: (v) => set({ elementNumbersVisible: v }),

  sceneHeadingSpaceBefore: null,
  setSceneHeadingSpaceBefore: (v) => set({ sceneHeadingSpaceBefore: v }),

  revisionMode: false,
  revisionColor: DEFAULT_REVISION_COLOR,
  revisionHistory: [],
  showRevisionColors: false,
  setRevisionMode: (on) => set((st) => ({
    revisionMode: on,
    revisionHistory: on ? withRevisionColor(st.revisionHistory, st.revisionColor) : st.revisionHistory,
  })),
  setRevisionColor: (color) => set((st) => ({
    revisionColor: color,
    revisionHistory: st.revisionMode ? withRevisionColor(st.revisionHistory, color) : st.revisionHistory,
  })),
  advanceRevisionColor: () => set((st) => {
    const color = nextRevisionColor(st.revisionColor, revisionSequenceFor(st.revisionSettings, st.revisionColor, st.revisionHistory));
    return { revisionMode: true, revisionColor: color, revisionHistory: withRevisionColor(st.revisionHistory, color) };
  }),
  setRevisionHistory: (h) => set({ revisionHistory: h }),
  setShowRevisionColors: (on) => set({ showRevisionColors: on }),
  revisionSettings: DEFAULT_REVISION_SETTINGS,
  setRevisionSettings: (patch) => set((st) => ({ revisionSettings: { ...st.revisionSettings, ...patch } })),
  scriptProfile: DEFAULT_SCRIPT_PROFILE,
  // Normalized on the way in, so a hand-edited or peer-written value can never
  // put a pacing this build does not know, or a duplicate genre, in the store.
  setScriptProfile: (profile) => set({ scriptProfile: normalizeScriptProfile(profile) }),
  updateScriptProfile: (patch) => set((st) => ({
    scriptProfile: normalizeScriptProfile({ ...st.scriptProfile, ...patch }),
  })),
  scriptProfileOpen: false,
  setScriptProfileOpen: (open) => set({ scriptProfileOpen: open }),
  pageLabels: null,
  setPageLabels: (labels) => set((st) => (
    st.pageLabels === labels || (st.pageLabels && labels && st.pageLabels.join('\u0000') === labels.join('\u0000'))
      ? st
      : { pageLabels: labels }
  )),
  resetRevisionState: () => set({
    revisionMode: false,
    revisionColor: DEFAULT_REVISION_COLOR,
    revisionHistory: [],
    showRevisionColors: false,
    revisionSettings: DEFAULT_REVISION_SETTINGS,
  }),

  characters: [],
  setCharacters: (names) => { if (!sameItems(get().characters, names)) set({ characters: names }); },
  addCharacter: (name) =>
    set((s) => ({
      characters: s.characters.includes(name.toUpperCase())
        ? s.characters
        : [...s.characters, name.toUpperCase()],
    })),
  characterProfiles: [],
  setCharacterProfiles: (profiles) => set({ characterProfiles: profiles }),
  upsertCharacterProfile: (name, updates) =>
    set((s) => {
      const upper = name.toUpperCase();
      const idx = s.characterProfiles.findIndex((p) => p.name === upper);
      if (idx >= 0) {
        const copy = [...s.characterProfiles];
        copy[idx] = { ...copy[idx], ...updates };
        return { characterProfiles: copy };
      }
      return {
        characterProfiles: [
          ...s.characterProfiles,
          {
            name: upper,
            description: '',
            color: '',
            highlighted: false,
            gender: '',
            age: '',
            role: '',
            backstory: '',
            arc: '',
            speechPattern: '',
            vocabulary: '',
            verbalTics: '',
            sampleDialogue: '',
            images: [],
            costumes: [],
            ...updates,
          },
        ],
      };
    }),
  deleteCharacterProfile: (name) =>
    set((s) => ({
      characterProfiles: s.characterProfiles.filter((p) => p.name !== name.toUpperCase()),
    })),
  renameCharacter: (oldName, newName) =>
    set((s) => {
      const from = characterKey(oldName);
      const to = characterKey(newName);
      if (!from || !to || from === to) return {};
      const rn = (n: string) => (characterKey(n) === from ? to : n);
      return {
        ...renameCharacterData(s, from, to),
        characters: Array.from(new Set(s.characters.map(rn))),
        selectedCharacter: s.selectedCharacter && characterKey(s.selectedCharacter) === from ? to : s.selectedCharacter,
      };
    }),
  characterRelationships: [],
  setCharacterRelationships: (rels) => set({ characterRelationships: rels }),
  upsertCharacterRelationship: (rel) =>
    set((s) => {
      const idx = s.characterRelationships.findIndex((r) => r.id === rel.id);
      if (idx >= 0) {
        const copy = [...s.characterRelationships];
        copy[idx] = { ...copy[idx], ...rel };
        return { characterRelationships: copy };
      }
      return { characterRelationships: [...s.characterRelationships, rel] };
    }),
  deleteCharacterRelationship: (id) =>
    set((s) => ({
      characterRelationships: s.characterRelationships.filter((r) => r.id !== id),
    })),
  characterProfilesOpen: _vs.characterProfilesOpen ?? false,
  toggleCharacterProfiles: () => set((s) => {
    const v = !s.characterProfilesOpen;
    saveViewState({ characterProfilesOpen: v });
    return { characterProfilesOpen: v };
  }),
  selectedCharacter: null,
  setSelectedCharacter: (name) => set({ selectedCharacter: name }),
  renamingCharacter: null,
  setRenamingCharacter: (name) => set({ renamingCharacter: name ? characterKey(name) || null : null }),
  bookmarkEditing: null,
  setBookmarkEditing: (v) => set({ bookmarkEditing: v }),

  // Production tags
  tagCategories: [...DEFAULT_TAG_CATEGORIES],
  setTagCategories: (cats) => set({ tagCategories: withBuiltInTagCategories(cats) }),
  addTagCategory: (name, color) => {
    const id = uuid();
    set((s) => ({
      tagCategories: [...s.tagCategories, { id, name, color, isBuiltIn: false }],
    }));
    return id;
  },
  deleteTagCategory: (id) =>
    set((s) => ({
      tagCategories: s.tagCategories.filter((c) => c.id !== id),
      tags: s.tags.filter((t) => t.categoryId !== id),
    })),
  tags: [],
  setTags: (tags) => set({ tags }),
  addTag: (tag) => {
    const id = uuid();
    set((s) => ({
      tags: [...s.tags, { ...tag, name: tag.name || tag.text, id, createdAt: new Date().toISOString() }],
    }));
    return id;
  },
  updateTag: (id, updates) =>
    set((s) => ({
      tags: s.tags.map((t) => (t.id === id ? { ...t, ...updates } : t)),
    })),
  deleteTag: (id) =>
    set((s) => ({ tags: s.tags.filter((t) => t.id !== id) })),
  tagsVisible: _vs.tagsVisible ?? false,
  setTagsVisible: (v) => {
    saveViewState({ tagsVisible: v });
    set({ tagsVisible: v });
  },
  authorsVisible: _vs.authorsVisible ?? false,
  setAuthorsVisible: (v) => {
    saveViewState({ authorsVisible: v });
    set({ authorsVisible: v });
  },
  storyLinksVisible: _vs.storyLinksVisible ?? false,
  setStoryLinksVisible: (v) => {
    saveViewState({ storyLinksVisible: v });
    set({ storyLinksVisible: v });
  },
  characterNameColorsVisible: _vs.characterNameColorsVisible ?? false,
  setCharacterNameColorsVisible: (v) => {
    saveViewState({ characterNameColorsVisible: v });
    set({ characterNameColorsVisible: v });
  },
  structureBandsVisible: _vs.structureBandsVisible ?? false,
  setStructureBandsVisible: (v) => {
    saveViewState({ structureBandsVisible: v });
    set({ structureBandsVisible: v });
  },
  tagsPanelOpen: _vs.tagsPanelOpen ?? false,
  toggleTagsPanel: () => set((s) => {
    const v = !s.tagsPanelOpen;
    saveViewState({ tagsPanelOpen: v });
    return { tagsPanelOpen: v };
  }),
  locationDatabaseOpen: _vs.locationDatabaseOpen ?? false,
  dialogueTunerOpen: _vs.dialogueTunerOpen ?? false,
  openDialogueTuner: (character) => {
    saveViewState({ dialogueTunerOpen: true });
    set(character ? { dialogueTunerOpen: true, dialogueTunerCharacter: character } : { dialogueTunerOpen: true });
  },
  closeDialogueTuner: () => { saveViewState({ dialogueTunerOpen: false }); set({ dialogueTunerOpen: false }); },
  dialogueTunerCharacter: null,
  setDialogueTunerCharacter: (name) => set({ dialogueTunerCharacter: name }),
  toggleLocationDatabase: () => set((s) => {
    const v = !s.locationDatabaseOpen;
    saveViewState({ locationDatabaseOpen: v });
    return { locationDatabaseOpen: v };
  }),
  sceneDetailsOpen: _vs.sceneDetailsOpen ?? false,
  toggleSceneDetails: () => set((s) => {
    const v = !s.sceneDetailsOpen;
    saveViewState({ sceneDetailsOpen: v });
    return { sceneDetailsOpen: v };
  }),
  profileFocus: null,
  setProfileFocus: (focus) => set({ profileFocus: focus }),
  pendingTagSelection: null,
  setPendingTagSelection: (sel) => set({ pendingTagSelection: sel }),
  tagPanelTarget: null,
  setTagPanelTarget: (target) => set({ tagPanelTarget: target }),

  zoomLayout: currentZoomLayout(initialViewLayout),
  zoomLevel: savedZoom(_vs, currentZoomLayout(initialViewLayout)),
  setZoomLevel: (level) => {
    const clamped = Math.min(300, Math.max(50, level));
    const zoomLayout = currentZoomLayout(get().viewLayout);
    set({ zoomLevel: clamped, zoomLayout });
    saveViewState(zoomLayout === 'phone' ? { phoneZoomLevel: clamped } : zoomLayout === 'speed' ? { speedZoomLevel: clamped } : { zoomLevel: clamped });
  },
  viewLayout: initialViewLayout,
  setViewLayout: (layout) => {
    const key = currentPostureKey();
    if (key) saveViewState({ byPosture: savePostureChoice(loadViewState(), key, { viewLayout: layout }) });
    if (layout === get().viewLayout) return;
    // Each layout comes back at its own zoom: 100% in the phone view is
    // full-size text, while the same number in the page view is a whole
    // sheet the phone has to scroll sideways across.
    const saved = loadViewState();
    const zoomLayout = currentZoomLayout(layout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ viewLayout: layout, zoomLevel: zoom, zoomLayout });
    if (!key) saveViewState({ viewLayout: layout });
  },
  followDevice: (isPhone) => {
    if (currentPostureKey()) return;
    const saved = loadViewState();
    if (saved.viewLayout) return; // the writer's own choice outranks the device
    const layout: ViewLayout = isPhone ? 'phone' : 'page';
    if (layout === get().viewLayout) return;
    // Not saved: it is still the device's default, and should keep following it.
    const zoomLayout = currentZoomLayout(layout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ viewLayout: layout, zoomLevel: zoom, zoomLayout });
  },
  followFoldPosture: () => {
    const key = currentPostureKey();
    if (!key) return;
    const saved = loadViewState();
    if (!saved.byPosture) saveViewState({ byPosture: migratePosturePreferences(saved) });
    const choices = postureChoices(saved, key, get().toolbarLayout.phoneBar ? 'comfortable' : 'hidden');
    const zoomLayout = currentZoomLayout(choices.viewLayout);
    const zoom = savedZoom(saved, zoomLayout);
    set({ ...choices, zoomLayout, ...(zoomLayout !== get().zoomLayout ? { zoomLevel: zoom } : {}) });
  },
  zoomPanelOpen: false,
  setZoomPanelOpen: (open) => set({ zoomPanelOpen: open }),

  fontFamily: 'Courier Prime',
  setFontFamily: (font) => set({ fontFamily: font }),
  fontSize: 12,
  setFontSize: (size) => set({ fontSize: Math.min(24, Math.max(8, size)) }),

  pageLayout: DEFAULT_PAGE_LAYOUT,
  setPageLayout: (layout) => set({ pageLayout: layout }),

  appearance: readAppearance(),
  setAppearance: (a) => {
    // Picking Light, Dark or Dark Pages leaves any colour theme.
    const ct = get().colorThemes;
    if (ct.active) {
      const next = { ...ct, active: null };
      saveColorThemeState(next);
      applyColorTheme(null, next.pages);
      set({ colorThemes: next });
    }
    saveAppearance(a);
    applyAppearance(a);
    void applyNativeTheme(a);
    set({ appearance: a, theme: themeOf(a) });
  },
  theme: themeOf(readAppearance()),
  setTheme: (t) => get().setAppearance(t),
  colorThemes: readColorThemeState(),
  setColorTheme: (id) => {
    const ct = get().colorThemes;
    const theme = findTheme(id, ct.custom);
    if (!theme) {
      get().setAppearance(get().appearance);
      return;
    }
    const next = { ...ct, active: theme.id };
    // The appearance underneath first, then the colours on top of it.
    const a = appearanceFor(theme, next.pages);
    saveAppearance(a);
    applyAppearance(a);
    void applyNativeTheme(a);
    saveColorThemeState(next);
    applyColorTheme(theme, next.pages);
    set({ appearance: a, theme: themeOf(a), colorThemes: next });
  },
  setThemePages: (pages) => {
    const next = { ...get().colorThemes, pages };
    saveColorThemeState(next);
    set({ colorThemes: next });
    if (next.active) get().setColorTheme(next.active);
  },
  saveCustomTheme: (theme) => {
    const ct = get().colorThemes;
    const exists = ct.custom.some((c) => c.id === theme.id);
    if (!exists && ct.custom.length >= MAX_CUSTOM_THEMES) return;
    const own: ColorTheme = { id: theme.id, name: theme.name, base: theme.base, colors: theme.colors };
    const custom = exists ? ct.custom.map((c) => (c.id === theme.id ? own : c)) : [...ct.custom, own];
    const next = { ...ct, custom };
    saveColorThemeState(next);
    set({ colorThemes: next });
    // Editing the theme in use shows the change straight away.
    if (next.active === theme.id) get().setColorTheme(theme.id);
  },
  deleteCustomTheme: (id) => {
    const ct = get().colorThemes;
    const next = { ...ct, custom: ct.custom.filter((c) => c.id !== id) };
    saveColorThemeState(next);
    set({ colorThemes: next });
    if (ct.active === id) get().setAppearance(get().appearance);
  },

  highlightColor: /^#[0-9a-f]{6}$/i.test(String(_vs.highlightColor)) ? _vs.highlightColor! : '#ffff00',
  setHighlightColor: (color) => { set({ highlightColor: color }); saveViewState({ highlightColor: color }); },
  toolbarMode: (_vs.toolbarMode as 'compact' | 'comfortable' | 'hidden') ?? defaultToolbarMode(),
  setToolbarMode: (mode) => {
    set({ toolbarMode: mode });
    const key = currentPostureKey();
    saveViewState(key
      ? { byPosture: savePostureChoice(loadViewState(), key, { toolbarMode: mode }) }
      : { toolbarMode: mode });
  },
  toolbarLayout: normaliseToolbarLayout(_vs.toolbarLayout, _vs.toolbarItems),
  setToolbarLayout: (layout) => {
    set({ toolbarLayout: layout, toolbarPreset: 'custom' });
    saveViewState({ toolbarLayout: layout, toolbarPreset: 'custom' });
  },
  applyToolbarPreset: (preset) => {
    const found = findToolbarPreset(preset);
    if (!found) return;
    // Default and Classic are the app's own bars exactly, labels and sides
    // included. What the writer took off the title bar stays off.
    const current = get().toolbarLayout;
    const bars = { top: [...found.bars.top], bottom: [...found.bars.bottom] };
    const own = found.id === 'default' ? defaultToolbarLayout() : found.id === 'classic' ? classicToolbarLayout() : null;
    const layout: ToolbarLayoutState = own
      ? { ...own, ...(current.titleHidden ? { titleHidden: current.titleHidden } : {}) }
      : { ...current, bars };
    set({ toolbarLayout: layout, toolbarPreset: found.id });
    saveViewState({ toolbarLayout: layout, toolbarPreset: found.id });
    get().followFoldPosture(); // a folded screen's bars come with the layout
  },
  // An unset preset means the writer has never arranged the bars. A layout
  // saved as 2.x's default keeps its bars, under the name they have now.
  toolbarPreset: _vs.toolbarPreset === 'default' && savedByTwo(_vs.toolbarLayout) ? 'classic' : _vs.toolbarPreset ?? 'default',
  savedToolbarLayouts: normaliseSavedToolbarLayouts(_vs.toolbarLayouts),
  saveToolbarLayout: (label) => {
    const clean = label.trim().slice(0, 40);
    if (!clean) return null;
    const id = `toolbar-${uuid()}`;
    const current = get().toolbarLayout;
    const layouts = [...get().savedToolbarLayouts, { id, label: clean, ...structuredCloneSafe(current) }];
    set({ savedToolbarLayouts: layouts, toolbarPreset: id });
    saveViewState({ toolbarLayouts: layouts, toolbarPreset: id });
    return id;
  },
  applySavedToolbarLayout: (id) => {
    const saved = get().savedToolbarLayouts.find((entry) => entry.id === id);
    if (!saved) return;
    const layout: ToolbarLayoutState = structuredCloneSafe({ version: saved.version, bars: saved.bars, options: saved.options, labels: saved.labels, ...(saved.titleHidden ? { titleHidden: saved.titleHidden } : {}), ...(saved.statusRest ? { statusRest: true } : {}) });
    set({ toolbarLayout: layout, toolbarPreset: id });
    saveViewState({ toolbarLayout: layout, toolbarPreset: id });
  },
  deleteSavedToolbarLayout: (id) => {
    const layouts = get().savedToolbarLayouts.filter((entry) => entry.id !== id);
    const preset = get().toolbarPreset === id ? 'custom' : get().toolbarPreset;
    set({ savedToolbarLayouts: layouts, toolbarPreset: preset });
    saveViewState({ toolbarLayouts: layouts, toolbarPreset: preset });
  },
  workspaceLayout: normaliseWorkspaceLayout(_vs.workspaceLayout),
  setWorkspaceLayout: (layout) => {
    // A change that is undone gives the layout its name back.
    const workspacePreset = namedLayout(layout, get().savedWorkspaceLayouts) ?? 'custom';
    set({ workspaceLayout: layout, workspacePreset, navigatorClosed: [] });
    saveViewState({ workspaceLayout: layout, workspacePreset, navigatorClosed: [] });
  },
  workspacePreset: _vs.workspacePreset ?? DEFAULT_WORKSPACE_PRESET,
  applyWorkspacePreset: (id) => {
    const saved = get().savedWorkspaceLayouts.find((entry) => entry.id === id);
    const layout = isWorkspacePreset(id) ? workspacePreset(id) : saved ? structuredCloneSafe(saved.layout) : null;
    if (!layout) return;
    set({ workspaceLayout: layout, workspacePreset: id, dockActive: {}, navigatorClosed: [] });
    saveViewState({ workspaceLayout: layout, workspacePreset: id, navigatorClosed: [] });
  },
  savedWorkspaceLayouts: normaliseSavedWorkspaceLayouts(_vs.workspaceLayouts),
  saveWorkspaceLayout: (label) => {
    const clean = label.trim().slice(0, 40);
    if (!clean) return null;
    const id = `layout-${uuid()}`;
    const layouts = [...get().savedWorkspaceLayouts, { id, label: clean, layout: structuredCloneSafe(get().workspaceLayout) }];
    set({ savedWorkspaceLayouts: layouts, workspacePreset: id });
    saveViewState({ workspaceLayouts: layouts, workspacePreset: id });
    return id;
  },
  deleteSavedWorkspaceLayout: (id) => {
    const layouts = get().savedWorkspaceLayouts.filter((entry) => entry.id !== id);
    const preset = get().workspacePreset === id ? 'custom' : get().workspacePreset;
    set({ savedWorkspaceLayouts: layouts, workspacePreset: preset });
    saveViewState({ workspaceLayouts: layouts, workspacePreset: preset });
  },
  dockActive: {},
  setDockActive: (groupId, panel) => set((s) => (s.dockActive[groupId] === panel ? {} : { dockActive: { ...s.dockActive, [groupId]: panel } })),
  typingSideBar: null,
  setTypingSideBar: (typingSideBar) => set({ typingSideBar }),
  layoutDialog: null,
  setLayoutDialog: (tab) => set({ layoutDialog: tab }),
  focusMode: false,
  setFocusMode: (on) => set({ focusMode: on }),
  focusTypewriter: _vs.focusTypewriter ?? true,
  setFocusTypewriter: (on) => { set({ focusTypewriter: on }); saveViewState({ focusTypewriter: on }); },
  focusDim: _vs.focusDim === 'element' || _vs.focusDim === 'scene' ? _vs.focusDim : 'off',
  setFocusDim: (dim) => { set({ focusDim: dim }); saveViewState({ focusDim: dim }); },
  focusTypewriterMark: _vs.focusTypewriterMark === 'underline' || _vs.focusTypewriterMark === 'frame' ? _vs.focusTypewriterMark : 'off',
  selectionBubble: _vs.selectionBubble ?? true,
  setSelectionBubble: (on) => { set({ selectionBubble: on }); saveViewState({ selectionBubble: on }); },
  setFocusTypewriterMark: (mark) => { set({ focusTypewriterMark: mark }); saveViewState({ focusTypewriterMark: mark }); },
  focusStrip: _vs.focusStrip ?? false,
  setFocusStrip: (on) => { set({ focusStrip: on }); saveViewState({ focusStrip: on }); },
  focusPlain: _vs.focusPlain ?? false,
  setFocusPlain: (on) => { set({ focusPlain: on }); saveViewState({ focusPlain: on }); },
  focusSound: _vs.focusSound ?? false,
  setFocusSound: (on) => { set({ focusSound: on }); saveViewState({ focusSound: on }); },

  characterSortBy: (_vs.characterSortBy as 'name' | 'importance' | 'scenes' | 'dialogues' | 'appearance') ?? 'importance',
  setCharacterSortBy: (sort) => { set({ characterSortBy: sort }); saveViewState({ characterSortBy: sort }); },

  navPanelWidth: 0,
  setNavPanelWidth: (w) => set({ navPanelWidth: w }),

  // Spell & grammar check are per-document, not global. Default off; when the
  // user enables them for a doc, the preference is saved alongside the
  // script content (_spellCheckEnabled / _grammarCheckEnabled) and restored
  // on next open.
  spellCheckEnabled: false,
  toggleSpellCheck: () => set((s) => ({ spellCheckEnabled: !s.spellCheckEnabled })),
  setSpellCheckEnabled: (v) => set({ spellCheckEnabled: v }),
  spellModalOpen: false,
  setSpellModalOpen: (open) => set({ spellModalOpen: open }),

  grammarCheckEnabled: false,
  toggleGrammarCheck: () => set((s) => ({ grammarCheckEnabled: !s.grammarCheckEnabled })),
  setGrammarCheckEnabled: (v) => set({ grammarCheckEnabled: v }),
  grammarModalOpen: false,
  setGrammarModalOpen: (open) => set({ grammarModalOpen: open }),
  grammarRulesPanelOpen: false,
  setGrammarRulesPanelOpen: (open) => set({ grammarRulesPanelOpen: open }),
  grammarRulesEnabled: (_vs.grammarRulesEnabled as Record<string, boolean> | undefined) ?? {},
  setGrammarRuleEnabled: (ruleId, enabled) => set((s) => {
    const next = { ...s.grammarRulesEnabled, [ruleId]: enabled };
    saveViewState({ grammarRulesEnabled: next });
    return { grammarRulesEnabled: next };
  }),
  spellingSettings: { ...DEFAULT_SPELLING_SETTINGS, ...(_vs.spellingSettings ?? {}) },
  setSpellingSetting: (key, value) => set((s) => {
    const next = { ...s.spellingSettings, [key]: value };
    saveViewState({ spellingSettings: next });
    return { spellingSettings: next };
  }),
  customDictionaries: _initialDicts,
  createGlobalDictionary: (name) => set((s) => {
    const trimmed = name.trim();
    if (!trimmed || s.customDictionaries[trimmed]) return s;
    const next = { ...s.customDictionaries, [trimmed]: [] };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),
  renameGlobalDictionary: (oldName, newName) => set((s) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return s;
    if (!(oldName in s.customDictionaries)) return s;
    if (trimmed in s.customDictionaries) return s;
    const next: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(s.customDictionaries)) {
      next[k === oldName ? trimmed : k] = v;
    }
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    // If the renamed dict was enabled for the current project, swap the name.
    const enabled = spellChecker.getEnabledGlobalDicts();
    if (enabled.includes(oldName)) {
      spellChecker.setEnabledGlobalDicts(enabled.map((n) => (n === oldName ? trimmed : n)));
    }
    return { customDictionaries: next };
  }),
  deleteGlobalDictionary: (name) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const next = { ...s.customDictionaries };
    delete next[name];
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    const enabled = spellChecker.getEnabledGlobalDicts();
    if (enabled.includes(name)) {
      spellChecker.setEnabledGlobalDicts(enabled.filter((n) => n !== name));
    }
    return { customDictionaries: next };
  }),
  setGlobalDictionaryWords: (name, words) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const cleaned = Array.from(new Set(words.map((w) => w.trim()).filter(Boolean))).sort();
    const next = { ...s.customDictionaries, [name]: cleaned };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),
  dictionaryLibraryOpen: false,
  setDictionaryLibraryOpen: (open) => set({ dictionaryLibraryOpen: open }),

  addTargets: _initialAddTargets,
  setAddTargets: (targets) => set(() => {
    // Always keep at least one target so "Add to Dictionary" has a destination.
    const next = targets.length > 0 ? [...new Set(targets)] : [PROJECT_DICT_TARGET];
    saveAddTargets(next);
    spellChecker.setAddTargets(next);
    return { addTargets: next };
  }),
  appendWordToGlobalDictionary: (name, word) => set((s) => {
    if (!(name in s.customDictionaries)) return s;
    const trimmed = word.trim();
    if (!trimmed) return s;
    const current = s.customDictionaries[name];
    if (current.some((w) => w.toLowerCase() === trimmed.toLowerCase())) return s;
    const updated = Array.from(new Set([...current, trimmed])).sort();
    const next = { ...s.customDictionaries, [name]: updated };
    saveCustomDictionaries(next);
    spellChecker.setGlobalDictionaries(next);
    return { customDictionaries: next };
  }),

  installedLanguages: loadInstalledLanguages(),
  installLanguage: async (code) => {
    const lang = findLanguage(code);
    if (!lang) return { ok: false, error: t('messages:dictionary.unknownLanguage', { code }) };
    const urls = urlsFor(lang);
    const ok = await spellChecker.loadLanguage(code, {
      affUrl: urls.aff,
      dicUrl: urls.dic,
      label: lang.label,
    });
    if (!ok) {
      return { ok: false, error: t('messages:dictionary.downloadFailed', { label: lang.label }) };
    }
    set((s) => {
      if (s.installedLanguages.includes(code)) return s;
      const next = [...s.installedLanguages, code];
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
    return { ok: true };
  },
  installLanguageFromUrls: async ({ code, label, affUrl, dicUrl }) => {
    const trimmedCode = code.trim();
    if (!trimmedCode) return { ok: false, error: t('messages:dictionary.codeRequired') };
    if (!affUrl.trim() || !dicUrl.trim()) {
      return { ok: false, error: t('messages:dictionary.urlsRequired') };
    }
    const ok = await spellChecker.loadLanguage(trimmedCode, {
      affUrl: affUrl.trim(),
      dicUrl: dicUrl.trim(),
      label: label.trim() || trimmedCode,
    });
    if (!ok) {
      return { ok: false, error: t('messages:dictionary.parseFailed') };
    }
    set((s) => {
      if (s.installedLanguages.includes(trimmedCode)) return s;
      const next = [...s.installedLanguages, trimmedCode];
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
    return { ok: true };
  },

  uninstallLanguage: async (code) => {
    await spellChecker.unloadLanguage(code);
    set((s) => {
      const next = s.installedLanguages.filter((c) => c !== code);
      saveInstalledLanguages(next);
      return { installedLanguages: next };
    });
  },

  trackChangesEnabled: false,
  trackChangesLabel: '',
  setTrackChangesEnabled: (v) => set({ trackChangesEnabled: v }),
  setTrackChangesLabel: (v) => set({ trackChangesLabel: v }),
  compareVersionOpen: false,
  setCompareVersionOpen: (v) => set({ compareVersionOpen: v }),

  saveStatus: 'idle',
  saveError: null,
  setSaveStatus: (status, error = null) => set({ saveStatus: status, saveError: error }),

  searchOpen: false,
  setSearchOpen: (open) => set({ searchOpen: open }),
  goToPageOpen: false,
  setGoToPageOpen: (open) => set({ goToPageOpen: open }),
  titlePageEditorOpen: false,
  setTitlePageEditorOpen: (open) => set({ titlePageEditorOpen: open }),
  moresContdsOpen: false,
  setMoresContdsOpen: (open) => set({ moresContdsOpen: open }),
  footnoteDialogOpen: false,
  setFootnoteDialogOpen: (open) => set({ footnoteDialogOpen: open }),
  notesRoundsView: null,
  setNotesRoundsView: (notesRoundsView) => set({ notesRoundsView }),
  removeFormattingOpen: false,
  setRemoveFormattingOpen: (open) => set({ removeFormattingOpen: open }),
  fontsDialogOpen: false,
  setFontsDialogOpen: (open) => set({ fontsDialogOpen: open }),
  headerFooterOpen: false,
  setHeaderFooterOpen: (open) => set({ headerFooterOpen: open }),
  imageInsertHandler: null,
  setImageInsertHandler: (fn) => set({ imageInsertHandler: fn }),
  openFileOpen: false,
  setOpenFileOpen: (open) => set({ openFileOpen: open }),
  saveAsOpen: false,
  setSaveAsOpen: (open) => set({ saveAsOpen: open }),
  pendingFormatPromptInProject: false,
  setPendingFormatPromptInProject: (v) => set({ pendingFormatPromptInProject: v }),
  pendingAppCommand: null,
  setPendingAppCommand: (command) => set({ pendingAppCommand: command }),
  foreignFormatNotice: null,
  setForeignFormatNotice: (v) => set({ foreignFormatNotice: v }),
  postSaveAction: null,
  setPostSaveAction: (action) => set({ postSaveAction: action }),
  sourceFidelity: null,
  importedSource: null,
  // Also drops documentOrigin. The two are mutually exclusive answers to
  // "where did this document come from" — an in-place file, an imported copy,
  // or a library script — and every path that swaps the open document already
  // goes through here. Without this an origin could outlive its document and
  // Save would write the *new* screenplay over the user's original file.
  setImportedSource: (src) => set({ importedSource: src, documentOrigin: null }),

  // Deliberately NOT persisted across launches, unlike most view state. A
  // restored origin without the document that belongs to it would point Save
  // at the user's real file while the editor held a blank "Untitled
  // Screenplay" — one keystroke away from overwriting their screenplay in
  // Dropbox with nothing. Re-opening the file from Files re-establishes it.
  documentOrigin: null,
  // A file just opened in place matches its file exactly, so it starts out
  // clean. Without the reset it inherited the previous document's status, and
  // an "unsaved" left over from that one would prompt about — or auto-save — a
  // file nobody had touched.
  setDocumentOrigin: (origin) =>
    set(origin ? { documentOrigin: origin, saveStatus: 'idle', saveError: null } : { documentOrigin: null }),
})));

/**
 * The named fields of the editor store, re-rendering the caller only when one
 * of them changes. Reading the store whole (`useEditorStore()`) re-renders on
 * any change at all — the save status on every autosave, the current page as
 * the caret crosses a break — which is what kept the menu bar and toolbar
 * rendering while the writer typed (#229).
 */
export function useEditorFields<K extends keyof EditorState>(...keys: K[]): Pick<EditorState, K> {
  return useEditorStore(useShallow((s: EditorState) => {
    const picked = {} as Pick<EditorState, K>;
    for (const key of keys) picked[key] = s[key];
    return picked;
  }));
}
