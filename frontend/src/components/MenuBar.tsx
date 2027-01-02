import { restoreSceneNumbering } from '../utils/sceneNumbering';
import ElementNumberDialog from './ElementNumberDialog';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { mapElementNumberTarget, type ElementNumberTarget } from '../editor/elementNumberTarget';
import { collectNumberedElements, elementNumberAt, elementNumbersPluginKey } from '../editor/extensions/ElementNumbers';
import SourceBackupRecovery from './SourceBackupRecovery';
import ScriptDiffView from './ScriptDiffView';
import DraftsDialog from './DraftsDialog';
import { compareWithFile, type FileComparison } from '../utils/compareWithFile';
import NotOnApple from './NotOnApple';
import DesktopDownloadsOnly from './DesktopDownloadsOnly';
import { isTauri as isNativeApp, getOS as nativeOS } from '../services/platform';
import { ExternalSaveCancelled, externalScreenplay } from '../services/externalSave';
import React, { lazy, Suspense, useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useId, useEffectEvent } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useMenuKeyboard } from '../hooks/useMenuKeyboard';
import { menuKeyShortcuts } from '../utils/menuKeyboard';
import { createPortal, flushSync } from 'react-dom';
import { Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { useEditorStore, DEFAULT_PAGE_LAYOUT, printedPageNumber, resolveHeaderFooter, useEditorFields } from '../stores/editorStore';
import { activeTemplateHints, computeBreaks } from '../editor/pagination';
import type { DocumentOrigin } from '../stores/editorStore';
import { useProjectFindStore } from '../stores/projectFindStore';
import { useProjectStore } from '../stores/projectStore';
import { useAssetStore } from '../stores/assetStore';
import { api } from '../services/api';
import { requestHandwriting } from '../utils/handwriting';
import { requestElementMenu } from '../utils/elementMenu';
import { isInAvRow, isInAvCell, avCellSideAt, avRowContext, readColumnConfig, avColumnDataCount, avBlockAtSelection, AV_DEFAULT_COLUMNS, AV_ASPECT_RATIOS, AV_BLANK_FRAME } from '../editor/extensions/AvBlock';
import { avCellElementRules, scriptBodyElementRules } from '../utils/avCellElements';
import { chooseAvFrameImage } from '../utils/avFrame';
import { formatShortcut, shortcutFromEvent } from '../utils/shortcuts';
import { commandForSpec, elementShortcutSpec, resolvedShortcuts, type ShortcutCommandId } from '../utils/keyboardShortcuts';
import { collectCommands, findMenuItem, withFormerPaths, type PaletteCommand } from '../utils/commandPalette';
import { modalPortalContainer } from '../utils/modalAccessibility';
import { isForwardedShortcut } from '../utils/panelPopoutDom';
import CommandPalette from './CommandPalette';
import { PRESET_THEMES } from '../utils/colorThemes';
import { macroLabel } from '../utils/macros';
import { insertMacro } from './macroActions';
import { addScriptNoteAtSelection } from '../utils/addScriptNote';
import { showToast } from './Toast';
import { APP_COMMAND_EVENT, type AppCommand } from '../utils/appCommands';
import { WORKSPACE_PRESET_IDS } from '../utils/workspaceLayout';
import { useFoldState } from '../hooks/useFoldState';
import { useWritingViewport } from '../utils/writingViewport';
import { companionView, foldCompanionPlacement } from '../utils/foldCompanion';
import { useWorkspaceDocksAvailable } from '../hooks/useWorkspaceDocks';
import { statusColumnX, useFoldedMenuPosition } from '../hooks/useFoldedMenuPosition';
import { formatFileFailure } from '../services/fileDiagnostics';
import { useTranslation, Trans } from 'react-i18next';
import { BUILTIN } from '../editor/languageCatalog';
import { spellChecker } from '../editor/spellchecker';
import { useSpellcheckLanguages } from '../hooks/useSpellcheckLanguages';
import { t } from '../i18n';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { hasSuggestions } from '../editor/suggestions';
import { branchLineAt, docHasBranches, isInteractiveFormat } from '../utils/branches';
import { useBranchesStore } from '../stores/branchesStore';
import BranchesDialog from './BranchesDialog';
import ChoiceDialog from './ChoiceDialog';
import { exportJSON, openTextExportOptions, scriptJSON } from '../utils/exportDoc';
import { downloadFDX, notesLeftOutOfFdx } from '../utils/fdxExporter';
import { downloadFountain } from '../utils/fountainExporter';
import { exportFadeIn } from '../utils/osfExporter';
import {
  serializeContentForFormat, extensionOfPath, isLinkableExtension, normalizeLinkedFormat, linkedFileName,
} from '../utils/linkedFileFormat';
import { useLinkedFileStore, autoSaveAppliesToOpenDocument } from '../stores/linkedFileStore';
import { exportPDF, renderPDF, type PDFExportOptions, type PdfPageSelection } from '../utils/pdfExporter';
import { printedPages } from '../utils/printedPages';
import { withLargePrint } from '../utils/largePrint';
import { buildExportFootnotePlan } from '../utils/exportFootnotes';
import { downloadDocx } from '../utils/docxExporter';
import { exportOdt } from '../utils/odtExporter';
import { parseDocx } from '../utils/docxImporter';
import { downloadOdraft } from '../utils/odraftFormat';
import { exportedContent } from '../utils/exportPrivacy';
import { packScratchAssets } from '../services/snapshotAssets';
import { pasteAsFountain } from '../utils/pasteFountain';
import { copySelection, cutSelection, pasteIntoEditor, pasteWithoutFormatting } from '../utils/clipboardCommands';
import {
  parseScreenplayImport,
  isImportCancelled,
  resetStoresForImport,
  importFilters,
  binaryImportExtensions,
} from '../utils/importScreenplay';
import { trackChangesPluginKey } from '../editor/trackChanges';
import PageSetupDialog from './PageSetupDialog';
import PluginExportDialog from './PluginExportDialog';
import TemplateSelectDialog from './TemplateSelectDialog';
import LineSpacingDialog from './LineSpacingDialog';
import DraftStyleDialog from './DraftStyleDialog';
import { formattingPresent } from '../editor/removeFormatting';
import { HIGHLIGHT_SHORTCUT, toggleHighlight } from '../editor/highlightToggle';
import RemoveFormattingDialog from './RemoveFormattingDialog';
import SceneVersionsDialog from './SceneVersionsDialog';
import { draftStyleApplies } from '../utils/draftStyle';
import PdfNotesImportDialog from './PdfNotesImportDialog';
import ScriptFormatPreferencesDialog from './ScriptFormatPreferencesDialog';
import ScriptFormatPickerDialog from './ScriptFormatPickerDialog';
import { useFormattingTemplateStore, ensureTemplatesLoaded, isAudioOnlyTemplate } from '../stores/formattingTemplateStore';
import { hasNumbering, numberingRulesOf, assignElementNumbers } from '../utils/elementNumbers';
import { applyScriptFormat } from '../utils/applyScriptFormat';
import { isTitlePageRuleId } from '../stores/formattingTypes';
import { INDUSTRY_STANDARD_ID } from '../stores/formattingTypes';
import { getCurrentElementRule, getLockedFormatting } from '../utils/effectiveFormatting';
import { selectionStartsNewPage } from '../editor/extensions';
import { exporterNeedsDialog, pluginRegistry, resolvePluginText } from '../plugins/registry';
import { setMainView, toggleWholeNavigator, useNavigatorShown } from '../utils/panelActions';
import { arrangeMenus, type PlanLabel } from '../utils/menuPlan';
import { useTableReadStore } from '../stores/tableReadStore';
import { isAiProviderConfigured, useVoiceSettingsStore } from '../stores/voiceSettingsStore';
import { activeEngineKind } from '../services/tts/engines';
import AuthIndicator from './AuthIndicator';
import { PhoneShareSheet, TitleControls, TitleDocument } from './TitleBar';
import { usePhoneBars } from '../hooks/usePhoneBars';
import { PhoneTopBar } from './PhoneBars';
import { usePhoneScreen } from '../hooks/usePhoneScreen';
import { useMediaQuery } from '../hooks/useWorkspaceDocks';
import { showsTitleItem } from '../utils/toolbarLayout';
import { takeScriptSetting } from '../services/scriptSettings';
import logoUrl from '../assets/opendraft-icon.svg';
import { useNavigate } from 'react-router-dom';
import { flushPendingSave, setLeaveGuard, leaveEditor as leaveEditorScreen } from '../services/pendingSave';
import { scriptApi } from '../services/scriptApi';
import { useSettingsStore } from '../stores/settingsStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { clearEditorHistory } from '../editor/clearHistory';
import { applyCaseToSelection, type CaseTransform } from '../editor/caseTransform';
import { clearSessionDoc } from '../utils/sessionDoc';
import { buildSaveContent as buildSaveContentShared } from '../utils/saveContent';
import { clearRecoverySnapshot } from '../services/recoveryService';
import {
  releaseOpenDocument,
  findWindowWithDocument,
  documentKey,
  focusWindow,
  type OpenElsewhere,
} from '../services/openDocuments';
import DocumentOpenElsewhereDialog from './DocumentOpenElsewhereDialog';

/**
 * Formats that can be *edited* in place, as against merely opened.
 *
 * Narrower than the import list on purpose: promising "Save writes back to
 * this file" for a format with no writer would strand the user's edits. Fade
 * In's .fadein is an OSF archive and OpenDraft has no OSF writer, so it stays
 * an import-only format until one exists.
 */
/**
 * What Save can write back, and so what may be opened in place.
 *
 * .fadein and .osf joined the list once OpenDraft gained a writer for them
 * (utils/osfExporter); before that, opening one would have promised a Save it
 * could not honour.
 */
const HouseStyleDialog = lazy(() => import('./HouseStyleDialog'));
const MusicCueSheetDialog = lazy(() => import('./MusicCueSheetDialog'));
const LineNotesDialog = lazy(() => import('./LineNotesDialog'));
const SelfCheckDialog = lazy(() => import('./SelfCheckDialog'));
const PromptBookDialog = lazy(() => import('./PromptBookDialog'));
const DistributionDialog = lazy(() => import('./DistributionDialog'));

const IN_PLACE_EDITABLE_EXTENSIONS = ['odraft', 'fdx', 'fountain', 'fadein', 'osf', 'txt'];

/** Of those, the ones that are containers rather than text. */
const IN_PLACE_BINARY_EXTENSIONS = ['fadein'];
import {
  backupsAvailable, backupsSupported, supportsRevealBackup, writeSnapshot, revealSnapshot,
} from '../services/backupService';
import { useBackupStatusStore, describeBackupError } from '../stores/backupStatusStore';
import RecoverBackupDialog from './RecoverBackupDialog';
import BackupFolderPrompt from './BackupFolderPrompt';
import UserManualDialog from './UserManualDialog';
import TextLanguageDialog from './TextLanguageDialog';
import { WHERE_AM_I_EVENT, WHERE_AM_I_SHORTCUT } from '../hooks/useCaretAnnouncements';
import {
  openBinaryFile,
  openTextOrBinaryFile,
  openDocumentInPlace,
  saveDocumentInPlace,
  supportsOpenInPlace,
  type InPlaceDocument,
} from '../utils/fileOps';
import { isDesktopTauri, isWeb, openExternal, printRoute, supportsApplePencil, supportsMultipleWindows } from '../services/platform';
import { DOWNLOAD_APPS_URL, WEBSITE_URL } from '../services/siteLinks';
import {
  checkForUpdate,
  betaUpdatesAvailableHere,
  getBetaUpdatesEnabled,
  setBetaUpdatesEnabled,
} from '../services/updateCheck';
import { canRequestReview, openStoreReviewPage } from '../services/storeReview';
import { getCompatEntries } from '../services/compat';
import { reportSaveError } from '../stores/saveErrorStore';
import type { PluginMenuChildEntry, MenuSection as PluginMenuSection } from '../plugins/registry';
import {
  FaFile,
  FaPlus,
  FaTimes,
  FaPencilAlt,
  FaPalette,
  FaEye,
  FaQuestionCircle,
  FaFileImport,
  FaFolderOpen,
  FaArchive,
  FaSave,
  FaFileExport,
  FaFileExcel,
  FaFileCsv,
  FaFileCode,
  FaFilePdf,
  FaFileWord,
  FaCodeBranch,
  FaCog,
  FaPrint,
  FaUndo,
  FaRedo,
  FaCut,
  FaCopy,
  FaPaste,
  FaMousePointer,
  FaSearch,
  FaHashtag,
  FaBookmark,
  FaKeyboard,
  FaBullseye,
  FaGraduationCap, FaInbox, FaPenFancy, FaUserTag,
  FaImages,
  FaFilter,
  FaCompressAlt,
  FaCheckDouble,
  FaComments,
  FaSpellCheck,
  FaListOl,
  FaBold,
  FaItalic,
  FaUnderline,
  FaStrikethrough,
  FaSubscript,
  FaTerminal,
  FaSuperscript,
  FaAlignLeft,
  FaAlignCenter,
  FaAlignRight,
  FaAlignJustify,
  FaColumns,
  FaFileAlt,
  FaCommentDots,
  FaHeading,
  FaImage,
  FaClock,
  FaCompass,
  FaClipboardList,
  FaTh,
  FaStream,
  FaStickyNote,
  FaUsers,
  FaTags,
  FaHighlighter,
  FaAdjust,
  FaToolbox,
  FaUserFriends,
  FaMicrophoneAlt,
  FaTheaterMasks,
  FaTv,
  FaSignInAlt,
  FaProjectDiagram,
  FaFilm,
  FaBoxes,
  FaBars,
  FaInfoCircle,
  FaBook,
  FaBarcode,
  FaCopyright,
  FaRss,
  FaPodcast,
  FaBookOpen,
  FaGlobe,
  FaDownload,
  FaStar,
  FaStethoscope,
  FaClipboardCheck, FaMicrophone,
  FaCloudDownloadAlt,
  FaSearchPlus,
  FaSearchMinus,
  FaUpload,
  FaHistory,
  FaCalendarAlt,
  FaCoins,
  FaShareAlt,
  FaExchangeAlt,
  FaCompressArrowsAlt,
  FaExpandArrowsAlt,
  FaEyeSlash,
  FaListUl,
  FaIndent,
  FaMap,
  FaClone,
  FaToggleOn,
  FaLock,
  FaGlasses,
  FaFileSignature,
  FaFont,
  FaSun,
  FaMoon,
  FaRegFileAlt,
  FaCloudMoon,
  FaStepForward,
  FaBolt,
  FaEraser,
  FaUnlock,
  FaSlidersH,
  FaBan,
  FaMobileAlt,
  FaTable,
  FaUserShield,
  FaFileContract,
  FaBullhorn,
  FaPuzzlePiece,
  FaLayerGroup,
  FaUserEdit,
  FaTrashAlt,
  FaTextHeight,
  FaThLarge,
  FaChartLine,
  FaPaperclip,
  FaClosedCaptioning,
  FaAudioDescription,
  FaLanguage,
  FaMapMarkerAlt,
  FaMusic,
} from 'react-icons/fa';
import { nextRevisionColor, pickerColors, revisionSequenceFor } from '../editor/revisionColors';
import RevisionSettingsDialog from './RevisionSettingsDialog';
import RevisionCoverSheetDialog from './RevisionCoverSheetDialog';
import ShootingScheduleDialog from './ShootingScheduleDialog';
import { hasMusicCues } from '../utils/musicCueSheet';
import { isStageFormat } from '../utils/promptBook';
import BudgetDialog from './BudgetDialog';
import ReaderCopiesDialog from './ReaderCopiesDialog';
import ReportsDialog from './ReportsDialog';
import StoryExportDialog, { type StoryExportKind } from './StoryExportDialog';
import IdeaInboxDialog from './IdeaInboxDialog';
import RewritePracticeDialog from './RewritePracticeDialog';
import NameIdeasDialog from './NameIdeasDialog';
import CharacterArcsDialog from './CharacterArcsDialog';
import ScriptStudyDialog from './ScriptStudyDialog';
import StoryBibleDialog from './StoryBibleDialog';
import StoryboardDialog from './StoryboardDialog';
import RemoveElementsDialog from './RemoveElementsDialog';
import TeleprompterView from './TeleprompterView';
import { useThesaurusStore } from '../stores/thesaurusStore';
import SubmissionPackageDialog from './SubmissionPackageDialog';
import { pageEndBlocks } from '../utils/novelSubmission';
import PitchDocumentDialog from './PitchDocumentDialog';
import PitchScriptDialog from './PitchScriptDialog';
import ScriptCoverageDialog from './ScriptCoverageDialog';
import UploadCheckDialog from './UploadCheckDialog';
import PlayCheckDialog from './PlayCheckDialog';
import type { UploadScript } from '../utils/uploadCheck';
import DubbingPackDialog from './DubbingPackDialog';
import PostProductionDialog from './PostProductionDialog';
import ScriptHealthDialog from './ScriptHealthDialog';
import ShortenScriptDialog from './ShortenScriptDialog';
import SidesDialog, { type SidesIntent } from './SidesDialog';
import PdfSecurityDialog, { type DistributionCopies, type PdfSecurityRequest } from './PdfSecurityDialog';
import PublishBookDialog from './PublishBookDialog';
import BookDetailsDialog from './BookDetailsDialog';
import RightsDialog from './RightsDialog';
import LiveUnavailable from './LiveUnavailable';
import PrintCheckDialog from './PrintCheckDialog';
import SerialChaptersDialog from './SerialChaptersDialog';
import PodcastExportDialog from './PodcastExportDialog';
import KdpAiDialog from './KdpAiDialog';
import NarrationScriptDialog from './NarrationScriptDialog';
import { MANUSCRIPT_ID } from '../stores/templates/manuscriptTemplate';
import DeleteScriptDialog from './DeleteScriptDialog';
import { confirmTargetName } from '../utils/deleteConfirm';
import { blindDocument, blindFrontPages, blindTitle } from '../utils/blindCopy';
import { anonymousLayout } from '../utils/submissionPackage';
import PdfExportDialog, { type PdfExportChoice } from './PdfExportDialog';
import { sceneHeadings, sceneRangeDocument, sceneSelectionDocument } from '../utils/pdfSceneExport';
import { withStructureBands } from '../utils/structureBands';
import { withPromptNotes } from '../utils/promptCopyPdf';
import { buildFrontPages } from '../utils/frontPages';
import { activeTimingOptions } from '../utils/scriptTiming';
import { sceneUidOf } from '../utils/beatScenes';
import { speakingCharacters } from '../utils/pageSelection';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { zipPdfCopies } from '../utils/pdfCopies';
import type { PluginExporter } from '../plugins/registry';
import ScriptProfileDialog from './ScriptProfileDialog';
import { DEFAULT_SCRIPT_PROFILE } from '../utils/scriptProfile';
import { pagesLocked } from '../editor/extensions/LockedPages';
import { editBookmarkAtSelection } from './bookmarkActions';
import { hookTargetAt, isEpisodeFormat, listEpisodeMarkers, paywallTargetAt, toggleHook, togglePaywall } from '../utils/episodeMarkers';
import {
  addAlternateTransaction,
  alternateTargetAt,
  cycleAlternateTransaction,
  deleteShownAlternateTransaction,
  keepOnlyShownTransaction,
} from '../editor/alternates';
import {
  addSceneAlternateTransaction,
  cycleSceneAlternateTransaction,
  deleteShownSceneAlternateTransaction,
  keepOnlyShownSceneTransaction,
  sceneAlternateTargetAt,
} from '../editor/sceneAlternates';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { omitSceneTransaction, sceneOmittedAt } from '../editor/omitScene';
import { applyElement } from '../editor/applyElement';
import { elementDescription, revisionColorLabel } from '../editor/elementLabels';
import { templateElementLabel } from '../utils/templateLabels';
import { useEditorSelector, useEditorTransactions } from '../hooks/useEditorTransactions';
import { refusedByWordsLock } from '../utils/wordsLock';

/** What Fade In carries beyond the text: Revision Mode's colour and marks,
 *  and how scenes are numbered. */
function osfExtras(s: ReturnType<typeof useEditorStore.getState>) {
  return {
    pageLayout: s.pageLayout,
    elementRules: useFormattingTemplateStore.getState().getActiveTemplate().rules,
    revisions: { color: s.revisionMode ? s.revisionColor : '', settings: s.revisionSettings },
    sceneNumbers: { visible: s.sceneNumbersVisible, locked: s.sceneNumbersLocked },
  };
}

/** Checked state stays separate from the accessible name and visual mark. */
const check = (on: boolean, label: string, radio = false) => ({ label, checked: on, radio });

interface MenuBarProps {
  editor: Editor | null;
  onCollaborate?: () => void;
  onJoinCollab?: () => void;
  isCollabActive?: boolean;
  isCollabGuest?: boolean;
  /** Only editors may change the format or page settings of a shared document. */
  canEditDocumentFormat?: boolean;
  /**
   * Called with the payload that was just written, so the editor's own idea of
   * "what is on disk" keeps up. Without it a document saved from this menu
   * still looked unsaved to the crash-recovery loop, which then offered it back
   * on the next launch.
   */
  onDocumentSaved?: (savedJson: string) => void;
  /**
   * Where the bar is. On the project screens it holds only what applies with
   * no script open: the OpenDraft name, File's opening commands, Help and the
   * account. Those File commands open the editor and run there.
   */
  screen?: 'editor' | 'projects';
  /**
   * Commands the screen adds to the end of File, such as a project's own export
   * and properties. Only read on the project screens.
   */
  fileItems?: MenuItem[];
  /**
   * Imports the screen adds to File › Import, such as a project from a ZIP or
   * a script from a link. Only read on the project screens.
   */
  importItems?: MenuItem[];
  /**
   * Menus the screen adds after File, such as an open project's own Project
   * menu. Only read on the project screens.
   */
  extraMenus?: MenuSection[];
  captureWritingSave?: () => (() => void) | undefined;
}

export interface MenuItem {
  /** Stable name of a built-in command, which the 3.0 arrangement places it by (utils/menuPlan.ts). */
  id?: string;
  /** A small title above the rows that follow, up to the next separator. */
  heading?: boolean;
  label: string;
  checked?: boolean;
  radio?: boolean;
  shortcut?: string;
  action?: () => void;
  separator?: boolean;
  disabled?: boolean;
  children?: MenuItem[];
  icon?: React.ReactNode;
  /** Hover explanation, for items whose label does not say what they do. */
  title?: string;
  /** Left out of the command palette: the item that opens it. */
  hideInPalette?: boolean;
}

export interface MenuSection {
  /** Stable English id: what the bar tracks and plugins target. `label` is only what is shown. */
  id: string;
  label: string;
  items: MenuItem[];
  /** Shown before the label in the bar; the built-in menus have their own. */
  icon?: React.ReactNode;
}

const DiagRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({ label, value, mono }) => (
  <tr>
    <td style={{ padding: '4px 8px', color: 'var(--fd-text-secondary)', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
      {label}
    </td>
    <td style={{
      padding: '4px 8px',
      color: 'var(--fd-text)',
      fontFamily: mono ? 'ui-monospace, Menlo, Consolas, monospace' : undefined,
      wordBreak: 'break-word',
    }}>
      {value}
    </td>
  </tr>
);

const avBodyCache = new WeakMap<PMNode, boolean>();

/** Whether `doc` holds an AV body, walking blocks only and stopping at the first. */
function docHasAvBody(doc: PMNode): boolean {
  let found = avBodyCache.get(doc);
  if (found === undefined) {
    found = false;
    doc.descendants((node) => {
      if (found) return false;
      if (node.type.name === 'avBlock') { found = true; return false; }
      return node.isBlock;
    });
    avBodyCache.set(doc, found);
  }
  return found;
}

/** The app shortcuts the menu bar runs itself (utils/keyboardShortcuts). */
const MENU_SHORTCUT_COMMANDS = [
  'new-script', 'add-note', 'save', 'save-as', 'print', 'find', 'go-to-page', 'zoom-in', 'zoom-out',
] as const satisfies readonly ShortcutCommandId[];

/** The palette comes last, so a command the writer moved to its default keys keeps them. */
const PALETTE_SHORTCUT_COMMANDS = [...MENU_SHORTCUT_COMMANDS, 'command-palette'] as const;

const MenuBar: React.FC<MenuBarProps> = ({
  editor,
  onCollaborate,
  onJoinCollab,
  isCollabActive,
  isCollabGuest,
  canEditDocumentFormat = true,
  onDocumentSaved,
  screen = 'editor',
  fileItems,
  importItems,
  extraMenus,
  captureWritingSave,
}) => {
  const inEditor = screen === 'editor';
  // Re-renders the bar when the language changes; the strings come from the module-level t,
  // which also serves the handlers below at the moment they run.
  const { i18n: menuI18n } = useTranslation('menu');
  const spellcheckLanguages = useSpellcheckLanguages(editor);
  const navigate = useNavigate();
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Whether the script had the keyboard when the palette opened, and gets it back for the command.
  const paletteFromScript = useRef(false);
  // Menu items read the selection and document as they render (#229).
  useEditorTransactions(editor, activeMenu !== null || paletteOpen);
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Platform-aware modifier key symbol for shortcut labels
  const mod = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';
  // Written the way this platform writes it, from whatever the writer set.
  const elementMenuShortcut = useSettingsStore((s) => s.elementMenuShortcut);
  const printViaPdf = useSettingsStore((s) => s.printViaPdf);
  const macros = useSettingsStore((s) => s.macros);
  const shortcutOverrides = useSettingsStore((s) => s.shortcutOverrides);
  const commandKeys = useMemo(() => resolvedShortcuts(shortcutOverrides), [shortcutOverrides]);
  const keyFor = (id: ShortcutCommandId): string | undefined => formatShortcut(commandKeys[id]) || undefined;
  const tableReadOpen = useTableReadStore((s) => s.open);
  const lineNotesOpen = useTableReadStore((s) => s.lineNotesOpen);
  const closeLineNotes = () => useTableReadStore.getState().patch({ lineNotesOpen: false });
  const navigatorShown = useNavigatorShown();
  const {
    indexCardsOpen,
    toggleIndexCards,
    beatBoardOpen,
    toggleBeatBoard,
    storyMapOpen,
    toggleStoryMap,
    parallelOutlineOpen,
    toggleParallelOutline,
    splitScreenOpen,
    toggleSplitScreen,
    splitScreenMode,
    setSplitScreenMode,
    splitScreenPane,
    setSplitScreenPane,
    outlineOpen,
    toggleOutline,
    scriptNotesOpen,
    toggleScriptNotes,
    characterProfilesOpen,
    toggleCharacterProfiles,
    tagsPanelOpen,
    toggleTagsPanel,
    locationDatabaseOpen,
    toggleLocationDatabase,
    sceneDetailsOpen,
    toggleSceneDetails,
    dialogueTunerOpen,
    openDialogueTuner,
    closeDialogueTuner,
    notesVisible,
    setNotesVisible,
    tagsVisible,
    setTagsVisible,
    authorsVisible,
    setAuthorsVisible,
    structureBandsVisible,
    setStructureBandsVisible,
    storyLinksVisible,
    setStoryLinksVisible,
    characterNameColorsVisible,
    setCharacterNameColorsVisible,
    revisionMode,
    setRevisionMode,
    revisionColor,
    setRevisionColor,
    advanceRevisionColor,
    showRevisionColors,
    setShowRevisionColors,
    documentTitle,
    pageLayout,
    setSearchOpen,
    setGoToPageOpen,
    spellCheckEnabled,
    toggleSpellCheck,
    setSpellModalOpen,
    grammarCheckEnabled,
    toggleGrammarCheck,
    setGrammarModalOpen,
    setGrammarRulesPanelOpen,
    setOpenFileOpen,
    setPostSaveAction,
    setSaveAsOpen,
    appearance,
    setAppearance,
    colorThemes,
    setColorTheme,
    toolbarMode: savedToolbarMode,
    setToolbarMode,
    focusMode,
    setFocusMode,
    focusTypewriter,
    setFocusTypewriter,
    focusDim,
    setFocusDim,
    focusTypewriterMark,
    setFocusTypewriterMark,
    focusStrip,
    setFocusStrip,
    focusPlain,
    setFocusPlain,
    focusSound,
    setFocusSound,
    viewLayout,
    setViewLayout,
    zoomLevel,
    setZoomLevel,
    navPanelWidth,
    trackChangesEnabled,
    setTrackChangesEnabled,
    setTrackChangesLabel,
    setCompareVersionOpen,
    sceneNumbersVisible,
    setSceneNumbersVisible,
    sceneNumbersLocked,
    setSceneNumbersLocked,
    sceneLetters,
    setSceneLetters,
    elementNumbersVisible,
    setElementNumbersVisible,
    pageLabels,
  } = useEditorFields(
    'indexCardsOpen',
    'toggleIndexCards',
    'beatBoardOpen',
    'toggleBeatBoard',
    'storyMapOpen',
    'toggleStoryMap',
    'parallelOutlineOpen',
    'toggleParallelOutline',
    'splitScreenOpen',
    'toggleSplitScreen',
    'splitScreenMode',
    'setSplitScreenMode',
    'splitScreenPane',
    'setSplitScreenPane',
    'outlineOpen',
    'toggleOutline',
    'scriptNotesOpen',
    'toggleScriptNotes',
    'characterProfilesOpen',
    'toggleCharacterProfiles',
    'tagsPanelOpen',
    'toggleTagsPanel',
    'locationDatabaseOpen',
    'toggleLocationDatabase',
    'sceneDetailsOpen',
    'toggleSceneDetails',
    'dialogueTunerOpen',
    'openDialogueTuner',
    'closeDialogueTuner',
    'notesVisible',
    'setNotesVisible',
    'tagsVisible',
    'setTagsVisible',
    'authorsVisible',
    'setAuthorsVisible',
    'structureBandsVisible',
    'setStructureBandsVisible',
    'storyLinksVisible',
    'setStoryLinksVisible',
    'characterNameColorsVisible',
    'setCharacterNameColorsVisible',
    'revisionMode',
    'setRevisionMode',
    'revisionColor',
    'setRevisionColor',
    'advanceRevisionColor',
    'showRevisionColors',
    'setShowRevisionColors',
    'documentTitle',
    'pageLayout',
    'setSearchOpen',
    'setGoToPageOpen',
    'spellCheckEnabled',
    'toggleSpellCheck',
    'setSpellModalOpen',
    'grammarCheckEnabled',
    'toggleGrammarCheck',
    'setGrammarModalOpen',
    'setGrammarRulesPanelOpen',
    'setOpenFileOpen',
    'setPostSaveAction',
    'setSaveAsOpen',
    'appearance',
    'setAppearance',
    'colorThemes',
    'setColorTheme',
    'toolbarMode',
    'setToolbarMode',
    'focusMode',
    'setFocusMode',
    'focusTypewriter',
    'setFocusTypewriter',
    'focusDim',
    'setFocusDim',
    'focusTypewriterMark',
    'setFocusTypewriterMark',
    'focusStrip',
    'setFocusStrip',
    'focusPlain',
    'setFocusPlain',
    'focusSound',
    'setFocusSound',
    'viewLayout',
    'setViewLayout',
    'zoomLevel',
    'setZoomLevel',
    'navPanelWidth',
    'trackChangesEnabled',
    'setTrackChangesEnabled',
    'setTrackChangesLabel',
    'setCompareVersionOpen',
    'sceneNumbersVisible',
    'setSceneNumbersVisible',
    'sceneNumbersLocked',
    'setSceneNumbersLocked',
    'sceneLetters',
    'setSceneLetters',
    'elementNumbersVisible',
    'setElementNumbersVisible',
    'pageLabels',
  );
  // A phone's top bar has one menu button at its end: Hidden's, kept in place.
  const phoneBars = usePhoneBars() && inEditor;
  // Focus Mode puts the menus away the way Hidden does, without changing the saved choice.
  // Hidden is a way of writing; the project screens keep a bar, at touch size.
  const toolbarMode = !inEditor
    ? (savedToolbarMode === 'hidden' ? 'comfortable' : savedToolbarMode)
    : focusMode || phoneBars ? 'hidden' : savedToolbarMode;

  const {
    currentProject,
    currentScriptId,
    setCurrentProject,
    setCurrentScriptId,
    setScripts,
    setVersionHistoryOpen,
  } = useProjectStore();

  // Build a saveable content object: editor JSON + store metadata at top level.
  // This used to be a hand-maintained copy of ScreenplayEditor's version and had
  // drifted, omitting the spelling/grammar keys — so a manual Cmd+S silently
  // reset those settings on the next load. Both now share utils/saveContent.
  const buildSaveContent = useCallback(
    (): Record<string, unknown> | undefined => buildSaveContentShared(editor),
    [editor],
  );

  /**
   * Serialize the open document in the format its origin file uses.
   *
   * Bytes for the archive formats, text for the rest; the caller passes
   * whichever comes back straight to the platform's writer.
   *
   * Declared above handleSave because that hook lists it as a dependency —
   * a later `const` would be in its temporal dead zone at render time.
   */
  const serializeForOrigin = useCallback(
    async (format: string): Promise<string | Uint8Array> => {
      if (!editor) throw new Error(t('menu:errors.noDocument'));
      const s = useEditorStore.getState();
      // Fade In's archive is the one binary format; it stays here because
      // only a file opened in place is ever written in it.
      if (format === 'fadein') {
        // The writer's own file, which is opened again: it gets the script as typed.
        return exportFadeIn(scriptJSON(editor), { font: { family: s.fontFamily, size: String(s.fontSize) }, ...osfExtras(s) });
      }
      // Everything else goes through the same serializer as files linked to
      // library scripts (issue #135), so the two can never write a format
      // differently. It works from the saved payload, which carries the
      // notes, beats and profiles .odraft keeps and .fdx partly does.
      const content = buildSaveContent();
      if (!content) throw new Error(t('menu:errors.noDocument'));
      return serializeContentForFormat(format, content, s.documentTitle, {
        font: { family: s.fontFamily, size: s.fontSize },
        meta: { page_count: s.pageCount },
      });
    },
    [editor, buildSaveContent],
  );

  /** Files this window has already said it leaves Note lines out of: a save is too frequent to say it each time. */
  const toldNotesLeftOut = useRef(new Set<string>());
  const tellNotesLeftOut = useCallback((path: string, content: Record<string, unknown> | null | undefined) => {
    if (!content || toldNotesLeftOut.current.has(path)) return;
    const leftOut = notesLeftOutOfFdx(content, useEditorStore.getState().pageLayout);
    if (!leftOut) return;
    toldNotesLeftOut.current.add(path);
    showToast(leftOut, 'info');
  }, []);

  /**
   * Write the open document back over the file it was opened from.
   *
   * Shared by Save and the file auto-save. Returns whether the file now holds
   * the document. An auto-save that keeps failing — a network drive that has
   * gone away — reports it once, when it starts failing, rather than on every
   * tick; the status bar carries the error in between.
   */
  const saveInPlace = useCallback(async (origin: DocumentOrigin, auto: boolean): Promise<boolean> => {
    const { setSaveStatus, saveStatus: before } = useEditorStore.getState();
    // ProseMirror documents are immutable, so a different object afterwards
    // means the writer kept typing while the file was written — and those
    // edits are not in it. Edits made during 'saving' do not mark the document
    // unsaved on their own, so this is the only thing that would notice.
    const docBefore = editor?.state.doc;
    setSaveStatus('saving');
    try {
      // An automatic save never asks: until the writer has agreed to overwrite
      // another application's file once, it is skipped and the document stays
      // unsaved (ExternalSaveCancelled, below).
      const writingSaved = captureWritingSave?.();
      await saveDocumentInPlace(origin.bookmark, await serializeForOrigin(origin.format), { name: origin.name, warnings: origin.warnings, background: auto });
      writingSaved?.();
      // The writer may have opened something else while the write was in
      // flight; the status now belongs to that document, not this one.
      if (useEditorStore.getState().documentOrigin?.bookmark !== origin.bookmark) return true;
      if (editor && !editor.isDestroyed && editor.state.doc !== docBefore) {
        setSaveStatus('unsaved');
        return true;
      }
      setSaveStatus('saved');
      // The file now holds this document, so the editor's library bookkeeping
      // and the recovery snapshot must both stop treating it as unsaved work.
      const savedPayload = buildSaveContent();
      if (savedPayload) onDocumentSaved?.(JSON.stringify(savedPayload));
      clearRecoverySnapshot();
      if (!auto && origin.format === 'fdx') tellNotesLeftOut(origin.bookmark, savedPayload);
      return true;
    } catch (err) {
      if (err instanceof ExternalSaveCancelled) { setSaveStatus('unsaved'); return false; }
      console.error(auto ? 'Auto-save in place failed:' : 'Save in place failed:', err);
      const msg = err instanceof Error ? err.message : String(err);
      // Left in the error state on purpose: the file did NOT receive this
      // text, and showing "saved" would be telling the writer their work is
      // safe somewhere it is not.
      setSaveStatus('error', msg);
      if (!auto || before !== 'error') {
        showToast(t('menu:toasts.saveToOriginFailed', { name: origin.name, message: msg }), 'error');
      }
      return false;
    }
  }, [editor, serializeForOrigin, buildSaveContent, onDocumentSaved, captureWritingSave, tellNotesLeftOut]);

  // ── Save current editor content to backend ──
  const {
    workspacePreset, applyWorkspacePreset, savedWorkspaceLayouts, setLayoutDialog,
  } = useEditorFields('workspacePreset', 'applyWorkspacePreset', 'savedWorkspaceLayouts', 'setLayoutDialog');
  const workspaceDocksAvailable = useWorkspaceDocksAvailable();

  /** Resolves to whether what is on screen reached the file or the library. */
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!editor) return false;

    // A document opened in place belongs to the user's file, not the library —
    // Save means "update that file". Checked before the project branch so it
    // works for a Dropbox screenplay that was never added to a project, which
    // is the whole point of opening in place.
    const origin = useEditorStore.getState().documentOrigin;
    if (origin) return saveInPlace(origin, false);

    if (!currentProject || !currentScriptId) {
      // No project yet — prompt user for project & file name
      setSaveAsOpen(true);
      return false;
    }
    let saved = false;
    const { setSaveStatus } = useEditorStore.getState();
    setSaveStatus('saving');
    try {
      const content = buildSaveContent();
      const writingSaved = content ? captureWritingSave?.() : undefined;
      await scriptApi.saveScript(currentProject.id, currentScriptId, { content });
      saved = true;
      writingSaved?.();
      setSaveStatus('saved');
      // Tell the editor what is saved now. Without it the recovery snapshot
      // loop still compared against the previous save, wrote this very text
      // back as "unsaved" a second later, and the next launch offered to
      // recover changes that were already saved.
      if (content) onDocumentSaved?.(JSON.stringify(content));
      // A script linked to a file on disk is safe in the library either way,
      // but the writer pressed Save expecting their file to have it too.
      let fileStatus = useLinkedFileStore.getState().byScript[currentScriptId];
      if (fileStatus?.state === 'pending' && externalScreenplay(fileStatus.path)) {
        const { saveLinkedFileWithReview } = await import('../services/linkedFiles');
        await saveLinkedFileWithReview(currentProject.id, currentScriptId);
        fileStatus = useLinkedFileStore.getState().byScript[currentScriptId];
      }
      if (fileStatus?.state === 'pending' && fileStatus.error) {
        const name = fileStatus.path.split(/[/\\]/).pop() || fileStatus.path;
        showToast(externalScreenplay(fileStatus.path)
          ? t('menu:toasts.savedNotToFileReview', { name, error: fileStatus.error })
          : t('menu:toasts.savedNotToFileRetry', { name, error: fileStatus.error }), 'error');
      } else if (fileStatus?.state === 'synced' && extensionOfPath(fileStatus.path) === 'fdx') {
        tellNotesLeftOut(fileStatus.path, content);
      }
      // The user's real copy now holds this text, so there is nothing left to
      // recover. Cleared here too, not only by the snapshot hook, so the copy is
      // gone at once rather than on the hook's next pass.
      //
      // Only while the document still IS what was saved. A slow save leaves
      // the writer typing; the snapshot hook may already have stored those
      // newer words, and clearing now would delete the one copy of them.
      let unchangedSinceSave = false;
      try {
        const now = buildSaveContent();
        unchangedSinceSave = !!content && !!now && JSON.stringify(now) === JSON.stringify(content);
      } catch (err) {
        console.warn('[save] could not compare the document with what was saved; keeping the recovery copy:', err);
      }
      if (unchangedSinceSave) clearRecoverySnapshot();
    } catch (err) {
      console.error('Save failed:', err);
      const msg = err instanceof Error ? err.message : String(err);
      setSaveStatus('error', msg);
      // AuthGate / QuotaExceededDialog already surfaced handled errors (401,
      // 402, 403 unverified) — reportSaveError skips them.  Other failures
      // get the blocking modal so the user can't miss them.
      reportSaveError(err, 'manual-save');
    }
    return saved;
  }, [editor, currentProject, currentScriptId, buildSaveContent, setSaveAsOpen, saveInPlace, onDocumentSaved, captureWritingSave, tellNotesLeftOut]);

  /**
   * Leave the editor for another screen of the app.
   *
   * Router navigation, not `window.location`: a full page load tore the whole
   * app down and rebuilt it, and it reset the history stack, so the Projects
   * screen's back arrow had nothing to return to and fell back to reloading
   * the editor from scratch instead of returning to the script the user left
   * (issues #65, #66).
   *
   * The catch is that a router navigation fires neither `beforeunload` nor
   * Tauri's close handler, which are what used to flush unsaved text on the
   * way out, and the editor's auto-save tick is 30 seconds wide. So flush
   * first — awaited, which is more than the unload handler could promise in a
   * WebView. flushPendingSave is a no-op when there is nothing outstanding, or
   * no document with somewhere to save to.
   */
  const leaveEditor = useCallback(async (go: () => void) => {
    // Through the shared guard registered below, so the account menu leaves
    // the editor the same way this menu does.
    await leaveEditorScreen(go);
  }, []);

  const goToProjects = useCallback(
    () => { void leaveEditor(() => navigate('/projects')); },
    [leaveEditor, navigate],
  );
  const goToSettings = useCallback(
    () => { void leaveEditor(() => navigate('/settings', { state: { fromScript: inEditor } })); },
    [leaveEditor, navigate, inEditor],
  );
  const goToLanguageSettings = useCallback(
    () => { void leaveEditor(() => navigate('/settings#language', { state: { fromScript: inEditor } })); },
    [leaveEditor, navigate, inEditor],
  );
  const goToBackupSettings = useCallback(
    () => { void leaveEditor(() => navigate('/settings#saving', { state: { fromScript: inEditor } })); },
    [leaveEditor, navigate, inEditor],
  );
  const goToMacroSettings = useCallback(
    () => { void leaveEditor(() => navigate('/settings#macros', { state: { fromScript: inEditor } })); },
    [leaveEditor, navigate, inEditor],
  );
  const goToThemeSettings = useCallback(
    () => { void leaveEditor(() => navigate('/settings#themes', { state: { fromScript: inEditor } })); },
    [leaveEditor, navigate, inEditor],
  );

  /** Save As: always opens the destination/project/filename picker, even when
   *  the current document is already saved. Use this to fork a local script
   *  to cloud (or vice versa) or to write a copy under a different name. */
  const handleSaveAs = useCallback(() => {
    if (!editor) return;
    setSaveAsOpen(true);
  }, [editor, setSaveAsOpen]);

  /**
   * Save to File As… (desktop, issue #135).
   *
   * For a library script: write it to a file the writer picks and keep it
   * linked, so every later save updates that file too. For a file opened from
   * disk or a document not in the library: write it there and carry on
   * editing that file, as Open File from Disk would.
   */
  const handleSaveToFileAs = useCallback(async () => {
    if (!editor) return;
    const s = useEditorStore.getState();
    try {
      const lf = await import('../services/linkedFiles');
      const { save } = await import('@tauri-apps/plugin-dialog');
      const origin = s.documentOrigin;
      const ps = useProjectStore.getState();
      if (!origin && currentProject && currentScriptId && ps.isCloudScript(currentProject.id, currentScriptId)) {
        showToast(t('menu:toasts.cloudScriptNoLink'), 'error');
        return;
      }
      const library = !origin && currentProject && currentScriptId
        ? { projectId: currentProject.id, scriptId: currentScriptId }
        : null;

      let defaultDir: string | null = origin ? lf.dirnameOf(origin.bookmark) : null;
      if (!defaultDir && library) {
        const link = await lf.getLink(library.scriptId);
        defaultDir = link ? lf.dirnameOf(link.path) : lf.projectFolder(currentProject);
      }
      if (!defaultDir) {
        const { documentDir } = await import('@tauri-apps/api/path');
        defaultDir = await documentDir();
      }
      const preferred = origin && isLinkableExtension(origin.format)
        ? origin.format
        : normalizeLinkedFormat(useSettingsStore.getState().defaultFileFormat);

      const picked = await save({
        title: t('menu:dialogs.saveToFileTitle'),
        defaultPath: lf.joinPath(defaultDir, linkedFileName(s.documentTitle || 'Untitled', preferred)),
        filters: [
          { name: 'OpenDraft', extensions: ['odraft'] },
          { name: 'Fountain', extensions: ['fountain'] },
          { name: 'Final Draft', extensions: ['fdx'] },
        ],
      });
      if (!picked) return;
      let path = picked;
      let ext = extensionOfPath(path);
      if (!isLinkableExtension(ext)) {
        path = `${path}.${preferred}`;
        ext = preferred;
      }
      const name = lf.basenameOf(path);

      // One file, one script: two scripts saving to one file would overwrite
      // each other on every save.
      const taken = await lf.findLinkByPath(path);
      if (taken && taken.scriptId !== library?.scriptId) {
        showToast(t('menu:toasts.fileAlreadyLinked', { name }), 'error');
        return;
      }

      if (library) {
        const content = buildSaveContent();
        if (!content) throw new Error(t('menu:errors.noDocument'));
        s.setSaveStatus('saving');
        // The library first, so the file gets exactly what is on screen.
        await scriptApi.saveScript(library.projectId, library.scriptId, { content });
        const outcome = await lf.linkScriptToFile(library.projectId, library.scriptId, path);
        useLinkedFileStore.getState().setOpenScriptFile({ scriptId: library.scriptId, path });
        s.setSaveStatus('saved');
        onDocumentSaved?.(JSON.stringify(content));
        clearRecoverySnapshot();
        if (outcome === 'written') {
          showToast(t('menu:toasts.savedToFileLinked', { name }), 'success');
        } else {
          const err = useLinkedFileStore.getState().byScript[library.scriptId]?.error;
          showToast(err
            ? t('menu:toasts.linkedNotWrittenWithError', { name, error: err })
            : t('menu:toasts.linkedNotWritten', { name }), 'error');
        }
        return;
      }

      s.setSaveStatus('saving');
      await saveDocumentInPlace(path, await serializeForOrigin(ext));
      // The document is that file now: Save writes back to it from here on.
      s.setDocumentOrigin({ bookmark: path, name, format: ext });
      // A draft still called "Untitled …" takes the file's name, as it would
      // if the file were opened; a title the writer chose is kept.
      const fileTitle = name.replace(/\.\w+$/, '');
      if (fileTitle && (!s.documentTitle.trim() || /^untitled\b/i.test(s.documentTitle.trim()))) {
        s.setDocumentTitle(fileTitle);
      }
      s.setSaveStatus('saved');
      const saved = buildSaveContent();
      if (saved) onDocumentSaved?.(JSON.stringify(saved));
      clearRecoverySnapshot();
      showToast(t('menu:toasts.savedToFile', { name }), 'success');
    } catch (err) {
      console.error('Save to File As failed:', err);
      const msg = err instanceof Error ? err.message : String(err);
      s.setSaveStatus('error', msg);
      showToast(t('menu:toasts.saveToFileFailed', { message: msg }), 'error');
    }
  }, [editor, currentProject, currentScriptId, buildSaveContent, serializeForOrigin, onDocumentSaved]);

  /**
   * Open Folder as Project… (desktop, issue #135): the folder becomes a
   * project, its screenplay files become its scripts, and the project keeps
   * saving to them.
   */
  const handleOpenFolderAsProject = useCallback(async () => {
    try {
      const lf = await import('../services/linkedFiles');
      const folder = await lf.pickFolder(t('menu:dialogs.openFolderAsProjectTitle'));
      if (!folder) return;

      const existing = (await api.listProjects()).find((p) => {
        const f = lf.projectFolder(p);
        return f !== null && lf.samePath(f, folder);
      });
      if (existing) {
        showToast(t('menu:toasts.folderAlreadyProject', { name: existing.name }), 'info');
        void leaveEditor(() => navigate(`/project/${existing.id}`, { state: { from: '/projects' } }));
        return;
      }

      const { project, scan } = await lf.createProjectInFolder(
        lf.projectNameForFolder(folder),
        folder,
        normalizeLinkedFormat(useSettingsStore.getState().defaultFileFormat),
      );
      if (scan.failed.length > 0) {
        showToast(t('menu:toasts.folderOpenedWithFailures', { name: project.name, count: scan.added, failed: scan.failed.join(', ') }), 'info');
      } else {
        showToast(t('menu:toasts.folderOpened', { name: project.name, count: scan.added }), 'success');
      }
      void leaveEditor(() => navigate(`/project/${project.id}`, { state: { from: '/projects' } }));
    } catch (err) {
      console.error('Open folder as project failed:', err);
      showToast(t('menu:toasts.openFolderFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [leaveEditor, navigate]);

  // ── Unsaved-changes confirmation before New / Import ──
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // ── Word import: best-effort warning shown before opening the file picker ──
  const [docxImportWarningOpen, setDocxImportWarningOpen] = useState(false);
  /** Pending "you are about to hide N rows' worth of work" confirmation, for
   *  the AV column toggles. Null when nothing is being asked. */
  const [avColumnWarning, setAvColumnWarning] = useState<{ which: 'cue' | 'image'; rows: number } | null>(null);

  /**
   * Set when a file in someone else's format has been opened in place, so the
   * writer is told what saving back to it can and cannot carry. In the store,
   * so a file handed over by the operating system raises the same notice.
   */
  /**
   * True when the open document came from a file the user picked, rather than
   * from the library. Save writes back to that file, so the File menu says so
   * — see the Save items below. Read reactively, not through `getState()`, so
   * the labels change the moment a file is opened or closed.
   */
  const hasFileOrigin = useEditorStore((s) => s.documentOrigin !== null);

  const foreignFormatNotice = useEditorStore((s) => s.foreignFormatNotice);
  const setForeignFormatNotice = useEditorStore((s) => s.setForeignFormatNotice);

  /**
   * Set when the file just picked is already open in another window: the
   * document is held here, unopened, until the writer says what to do with it.
   */
  const [inPlaceElsewhere, setInPlaceElsewhere] =
    useState<{ other: OpenElsewhere; document: InPlaceDocument } | null>(null);

  /**
   * Applies an opened-in-place document. Held in a ref because the callback
   * that uses it is declared first — the alternative is reordering two hundred
   * lines of hooks around a two-line dependency.
   */
  const applyInPlaceRef = useRef<(doc: InPlaceDocument) => void>(() => {});
  const applyInPlaceDocument = useCallback((doc: InPlaceDocument) => {
    applyInPlaceRef.current(doc);
  }, []);

  /** Returns true if the editor has unsaved changes worth prompting about.
   *  - If never saved to a project: true when editor has any meaningful text.
   *  - If saved to a project: true when auto-save hasn't caught up yet
   *    (saveStatus is 'unsaved', 'saving', or 'error'). The 30s auto-save
   *    interval leaves a window where edits exist only in memory; resetting
   *    the editor in that window would silently discard them. */
  const editorHasUnsavedChanges = useCallback((): boolean => {
    if (!editor) return false;
    // A document opened in place has somewhere to be saved just as much as a
    // project script does, and Save keeps its status up to date. Without this
    // it fell through to the never-saved branch below, where any content at
    // all counts as unsaved — so a file that had *just* been written back
    // still claimed to have unsaved changes, and offering to save it aimed at
    // the library instead of the writer's own file.
    if (useEditorStore.getState().documentOrigin) {
      const status = useEditorStore.getState().saveStatus;
      return status === 'unsaved' || status === 'saving' || status === 'error';
    }
    if (currentProject && currentScriptId) {
      const status = useEditorStore.getState().saveStatus;
      return status === 'unsaved' || status === 'saving' || status === 'error';
    }
    // Never-saved document — prompt only if there's real content
    const text = editor.state.doc.textContent.trim();
    return text.length > 0;
  }, [editor, currentProject, currentScriptId]);

  const confirmOrRun = useCallback((action: () => void) => {
    if (editorHasUnsavedChanges()) {
      setPendingAction(() => action);
      setDiscardConfirmOpen(true);
    } else {
      action();
    }
  }, [editorHasUnsavedChanges]);

  const handleDiscardConfirmSave = useCallback(async () => {
    setDiscardConfirmOpen(false);
    // An in-place document is saved by writing its own file, which is exactly
    // what handleSave does when an origin is set. Sending it to Save As would
    // offer to file the writer's Dropbox screenplay into the library instead.
    if (useEditorStore.getState().documentOrigin) {
      await handleSave();
      pendingAction?.();
      setPendingAction(null);
      return;
    }
    if (!currentProject || !currentScriptId) {
      // No project yet — open save-as dialog; the pending action will run
      // after save-as completes (via postSaveAction in the store).
      if (pendingAction) setPostSaveAction(pendingAction);
      setPendingAction(null);
      setSaveAsOpen(true);
      return;
    }
    // Existing project — save inline, then run pending action
    await handleSave();
    pendingAction?.();
    setPendingAction(null);
  }, [handleSave, pendingAction, currentProject, currentScriptId, setSaveAsOpen, setPostSaveAction]);

  const handleDiscardConfirmDiscard = useCallback(() => {
    setDiscardConfirmOpen(false);
    // The crash-recovery copy holds exactly the edits just thrown away. Left
    // behind — leaving the editor for another screen unmounts it before the
    // snapshot hook can notice — the next launch offers to "recover" them.
    clearRecoverySnapshot();
    pendingAction?.();
    setPendingAction(null);
  }, [pendingAction]);

  const handleDiscardConfirmCancel = useCallback(() => {
    setDiscardConfirmOpen(false);
    setPendingAction(null);
  }, []);

  // ── Leaving the editor for another screen ──
  // With library auto-save on, outstanding work is flushed and the writer goes.
  // With it off nothing may be written unasked (issue #135), and a library
  // script is reloaded from the database on the way back, so they are asked —
  // the same Save / Discard / Cancel as File → Open. Anything else open (a
  // file from disk, an unsaved draft) is held in memory across the move by the
  // editor's session stash, so it needs no question.
  useEffect(() => {
    if (!inEditor) return;
    return setLeaveGuard((go) => {
      const libraryScript =
        Boolean(currentProject && currentScriptId) && !useEditorStore.getState().documentOrigin;
      if (libraryScript && !autoSaveAppliesToOpenDocument(useSettingsStore.getState(), false) && editorHasUnsavedChanges()) {
        confirmOrRun(go);
        return;
      }
      void flushPendingSave().then(go);
    });
  }, [inEditor, currentProject, currentScriptId, editorHasUnsavedChanges, confirmOrRun]);

  // ── Auto-save for a file opened from disk ──
  // Opt-in (Settings → Saving): it rewrites the writer's own file unasked, and
  // in another application's format that rewrite can drop what the format
  // cannot hold. Retries while the last attempt failed, so a network drive that
  // drops out and comes back catches up on its own.
  const autoSaveFiles = useSettingsStore((s) => s.autoSaveFiles);
  const autoSaveIntervalSeconds = useSettingsStore((s) => s.autoSaveIntervalSeconds);
  useEffect(() => {
    if (!inEditor || !hasFileOrigin || !autoSaveFiles || isCollabGuest) return;
    let running = false;
    const timer = setInterval(() => {
      if (running) return;
      const { documentOrigin, saveStatus } = useEditorStore.getState();
      if (!documentOrigin || (saveStatus !== 'unsaved' && saveStatus !== 'error')) return;
      running = true;
      saveInPlace(documentOrigin, true)
        .catch((err) => console.error('Auto-save in place threw:', err))
        .finally(() => { running = false; });
    }, autoSaveIntervalSeconds * 1000);
    return () => clearInterval(timer);
  }, [inEditor, hasFileOrigin, autoSaveFiles, autoSaveIntervalSeconds, isCollabGuest, saveInPlace]);

  // ── Page Setup ──
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [pluginExportDialog, setPluginExportDialog] = useState<PluginExporter | null>(null);
  const [templateSelectOpen, setTemplateSelectOpen] = useState(false);
  const [lineSpacingOpen, setLineSpacingOpen] = useState(false);
  const [draftStyleOpen, setDraftStyleOpen] = useState(false);
  const [sceneVersionsOpen, setSceneVersionsOpen] = useState(false);
  const [pdfNotesOpen, setPdfNotesOpen] = useState(false);

  // ── Script-format preferences (multi-select) and per-script picker ──
  // `formatPrefsOpen` controls the multi-select preferences dialog. When `firstRun`
  // is true the dialog is non-cancellable and triggers `pendingFormatApply` after save.
  // `formatPickerOpen` is the single-select dialog shown when 2+ formats are enabled.
  const [formatPrefsOpen, setFormatPrefsOpen] = useState<{ firstRun: boolean; afterSave: 'apply-new-screenplay' | null } | null>(null);
  const [formatPickerOpen, setFormatPickerOpen] = useState(false);

  // ── Per-attribute locking from active template ──
  const activeTemplate = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const numberingRules = useMemo(
    () => numberingRulesOf(activeTemplate.rules),
    [activeTemplate.rules],
  );
  const formatHasNumbering = hasNumbering(numberingRules);
  const numberingDoc = editor?.state.doc ?? null;
  const selectionPosition = editor?.state.selection.from ?? 0;
  const formatNumbersElements =
    formatHasNumbering ||
    !!(editor && elementNumbersPluginKey.getState(editor.state)?.find().length);
  const numberTargets = useMemo(
    () => (numberingDoc && formatNumbersElements ? collectNumberedElements(numberingDoc) : []),
    [numberingDoc, formatNumbersElements],
  );
  const elementReferencesLocked = useMemo(
    () => numberTargets.some((f) => f.item.numberLocked && (!formatHasNumbering || numberingRules[f.item.elementId])),
    [numberTargets, numberingRules, formatHasNumbering],
  );
  const selectedNumberTarget = useMemo(
    () => numberingDoc && formatNumbersElements ? elementNumberAt(numberingDoc, selectionPosition) : null,
    [numberingDoc, selectionPosition, formatNumbersElements],
  );
  const [numberDialog, setNumberDialog] = useState<(ElementNumberTarget & { value: string }) | null>(null);
  const numberDialogOpen = numberDialog !== null;
  useEffect(() => {
    if (!editor || !numberDialogOpen) return;
    const followTarget = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      setNumberDialog((current) => {
        if (!current) return null;
        const next = mapElementNumberTarget(current, transaction);
        return next ? { ...current, ...next } : { ...current, position: -1 };
      });
    };
    editor.on('transaction', followTarget);
    return () => { editor.off('transaction', followTarget); };
  }, [editor, numberDialogOpen]);
  const editElementNumber = () => {
    if (!editor) return;
    const target = selectedNumberTarget;
    if (!target) return;
    const labels = assignElementNumbers(
      numberTargets.map((f) => f.item),
      numberingRules,
      { sceneNumbersVisible },
    );
    setNumberDialog({
      position: target.from,
      node: target.node,
      value: labels[numberTargets.findIndex((f) => f.from === target.from)] ?? '',
    });
  };
  const isEnforceMode = activeTemplate.mode === 'enforce';
  const editorRule = editor ? getCurrentElementRule(editor, activeTemplate) : null;
  const locked = getLockedFormatting(editorRule, isEnforceMode);
  const caseDisabled = !editor || editor.state.selection.empty || locked.textTransform || !editor.isEditable;
  const handleCase = (mode: CaseTransform | 'toggle') => {
    if (!editor || !editor.isEditable) return;
    const { from, to } = editor.state.selection;
    if (from >= to) return;
    editor
      .chain()
      .focus(undefined, { scrollIntoView: false })
      .command(({ tr }) => applyCaseToSelection(tr, from, to, mode))
      .run();
  };
  // Manual "start on a new page" flag for the element(s) under the cursor.
  const selectionOnNewPage = selectionStartsNewPage(editor);
  // AV row actions only mean something inside a two-column AV body. The gate is
  // the ROW, not the cell: clicking a storyboard frame selects the frame itself,
  // which has no cell in its ancestry, and gating on the cell greyed out every
  // AV control the moment the writer clicked the frame they wanted to fill.
  const inAvRow = editor ? isInAvRow(editor.state) : false;
  const avRowHint = inAvRow
    ? undefined
    : t('menu:format.avRowHint');

  /**
   * The AV body and row under the cursor, for the column and storyboard menus.
   *
   * Read off the editor state rather than mirrored into React state: the menus
   * only open on demand, and a stale checkmark is worse than the cost of two
   * walks up the node tree.
   *
   * Memoised on the state itself. ProseMirror builds a new EditorState for
   * every transaction and reuses it across plain re-renders, so its identity is
   * exactly the right key — the walk runs when the document or the selection
   * moved, not on every hover — and the callbacks below that depend on the
   * result get a stable identity with it.
   */
  const editorState = editor?.state ?? null;
  const avContext = useMemo(() => {
    if (!editorState || !inAvRow) return null;
    try {
      const ctx = avRowContext(editorState);
      if (!ctx) return null;
      const { $from } = editorState.selection;
      const block = $from.node(ctx.blockDepth);
      const row = $from.node(ctx.rowDepth);
      const frame = row.childCount > 2 ? row.child(row.childCount - 1) : null;
      return {
        blockAttrs: block.attrs as Record<string, unknown>,
        frame: frame && frame.type.name === 'avImage' ? (frame.attrs as Record<string, unknown>) : null,
      };
    } catch {
      return null;
    }
  }, [editorState, inAvRow]);
  const avColumns = readColumnConfig(avContext?.blockAttrs);
  const avRepeatHeaders = (avContext?.blockAttrs as { repeatHeaders?: boolean } | undefined)?.repeatHeaders !== false;
  // Only the ratio is read off the frame now — the checkmark in the Frame
  // Aspect Ratio submenu. The picture itself is the command's business.
  const avFrameAspect = (avContext?.frame as { aspect?: string } | null)?.aspect || '16:9';

  /** Nudge one AV column's relative width; clamped by the command. */
  const nudgeAvWidth = useCallback((which: 'cue' | 'video' | 'audio' | 'image', delta: number) => {
    if (!editor) return;
    const current = readColumnConfig(avContext?.blockAttrs).widths[which];
    editor.chain().focus().setAvColumnWidth(which, current + delta).run();
  }, [editor, avContext]);

  /** Put one AV column back to the default width. */
  const resetAvWidth = useCallback((which: 'cue' | 'video' | 'audio' | 'image') => {
    if (!editor) return;
    editor.chain().focus().setAvColumnWidth(which, AV_DEFAULT_COLUMNS.widths[which]).run();
  }, [editor]);

  /**
   * Turn an AV column on or off, asking first when switching one off would take
   * work out of sight.
   *
   * Off is not a delete — durations stay on their rows, frames stay in theirs,
   * and turning the column back on brings them back exactly as they were. But
   * the flag also decides what `readAvBlock` writes, so a writer who has timed
   * their shots loses the gutter, the PDF column and the spreadsheet column in
   * one click, and from where they sit that is indistinguishable from losing
   * the timings. Turning a column ON never asks.
   */
  const toggleAvColumnChecked = useCallback((which: 'cue' | 'image') => {
    if (!editor) return;
    try {
      const block = avBlockAtSelection(editor.state);
      const turningOff = block ? readColumnConfig(block.attrs)[which] : false;
      const rows = block && turningOff ? avColumnDataCount(block, which) : 0;
      if (rows > 0) {
        setAvColumnWarning({ which, rows });
        return;
      }
    } catch (err) {
      // A count we could not take is not a reason to refuse the toggle; the
      // worst case is the writer is not asked about something reversible.
      console.warn('[av] could not check the column for data', err);
    }
    editor.chain().focus().toggleAvColumn(which).run();
  }, [editor]);

  /** The writer said yes to hiding the column. */
  const confirmAvColumnToggle = useCallback(() => {
    const pending = avColumnWarning;
    setAvColumnWarning(null);
    if (!editor || !pending) return;
    editor.chain().focus().toggleAvColumn(pending.which, false).run();
  }, [editor, avColumnWarning]);

  /** Flip whether this AV body repeats its header row on each printed page.
   *  Defaults to on, so only an explicit `false` counts as off. */
  const toggleAvRepeatHeaders = useCallback(() => {
    if (!editor) return;
    try {
      const ctx = avRowContext(editor.state);
      if (!ctx) return;
      const pos = editor.state.selection.$from.before(ctx.blockDepth);
      const block = editor.state.doc.nodeAt(pos);
      if (!block) return;
      const currentlyOn = (block.attrs as { repeatHeaders?: boolean }).repeatHeaders !== false;
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(pos, undefined, { ...block.attrs, repeatHeaders: !currentlyOn }),
      );
    } catch (err) {
      console.warn('[av] could not toggle repeating headers', err);
    }
  }, [editor]);

  /**
   * Choose an image for the cursor's storyboard frame.
   *
   * Shared with the frame's own double-click handler (utils/avFrame), so both
   * routes upload to the project's asset store rather than embedding bytes in
   * the document, and both leave the frame's aspect ratio alone.
   */
  const pickAvFrame = useCallback(() => {
    void chooseAvFrameImage(editor);
  }, [editor]);

  // ── About / What's New ──
  const [recoverBackupOpen, setRecoverBackupOpen] = useState(false);
  const [sourceBackupOpen, setSourceBackupOpen] = useState(false);
  // Backups asked for before a folder was chosen: ask for one here, then go on.
  const [backupFolderPrompt, setBackupFolderPrompt] = useState<'backup' | 'open' | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const suggesting = useSuggestModeStore((st) => st.suggesting);
  const suggestLocked = useSuggestModeStore((st) => st.locked);
  const suggestionsPanelOpen = useSuggestModeStore((st) => st.panelOpen);
  // Asked of the platform rather than assumed: iPad can tile a second window
  // but iPhone cannot, and Android needs API 32+ (issue #63). Desktop answers
  // true immediately, so the item never flickers in there.
  const [canOpenWindow, setCanOpenWindow] = useState(isDesktopTauri());

  useEffect(() => {
    if (canOpenWindow) return;
    let cancelled = false;
    supportsMultipleWindows()
      .then((supported) => {
        if (!cancelled) setCanOpenWindow(supported);
      })
      .catch((err) => {
        // supportsMultipleWindows swallows its own failures; this is only here
        // so a rejected promise can never surface as an unhandled rejection.
        console.warn('[menu] multi-window check failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [canOpenWindow]);

  // ── Diagnostics (Help menu) ──
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [textLanguageOpen, setTextLanguageOpen] = useState(false);
  // Compatibility detail in About starts collapsed (issue #94).
  const [compatOpen, setCompatOpen] = useState(false);
  const [diagnosticsReport, setDiagnosticsReport] = useState<import('../services/diagnostics').DiagnosticsReport | null>(null);
  const [diagnosticsCopied, setDiagnosticsCopied] = useState(false);

  const handleOpenDiagnostics = useCallback(async () => {
    const { collectDiagnostics } = await import('../services/diagnostics');
    setDiagnosticsReport(await collectDiagnostics());
    setDiagnosticsCopied(false);
    setFloatingMenuOpen(false);
    setDiagnosticsOpen(true);
  }, []);

  const handleCopyDiagnostics = useCallback(async () => {
    if (!diagnosticsReport) return;
    try {
      const { formatReport } = await import('../services/diagnostics');
      await navigator.clipboard.writeText(formatReport(diagnosticsReport));
      setDiagnosticsCopied(true);
      setTimeout(() => setDiagnosticsCopied(false), 2000);
    } catch (err) {
      showToast(`${t('menu:toasts.copyFailed')}. ${t('a11y:errors.copyNext')}`, 'error');
    }
  }, [diagnosticsReport]);

  // ── Check in (git commit) ──
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [clearRevisionsOpen, setClearRevisionsOpen] = useState(false);
  const [revisionSettingsOpen, setRevisionSettingsOpen] = useState(false);
  const revisionHistory = useEditorStore((s) => s.revisionHistory);
  const revisionSequence = useEditorStore((s) => revisionSequenceFor(s.revisionSettings, s.revisionColor, s.revisionHistory));
  const [coverSheetOpen, setCoverSheetOpen] = useState(false);
  const [reportsOpen, setReportsOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [readerCopiesOpen, setReaderCopiesOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [storyExport, setStoryExport] = useState<StoryExportKind | null>(null);
  const [ideaInboxOpen, setIdeaInboxOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [nameIdeasOpen, setNameIdeasOpen] = useState(false);
  const [arcsOpen, setArcsOpen] = useState(false);
  const [studyOpen, setStudyOpen] = useState(false);
  const [bibleOpen, setBibleOpen] = useState(false);
  // An entry asked for by name, from its card in the script (components/StoryLinks).
  const bibleEntryAsked = useEditorStore((s) => (s.profileFocus?.panel === 'story-bible' ? s.profileFocus.name : null));
  // Left open when the editor closes, the request would open the next script's Story Bible.
  useEffect(() => () => {
    const { profileFocus, setProfileFocus } = useEditorStore.getState();
    if (profileFocus?.panel === 'story-bible') setProfileFocus(null);
  }, []);
  const [storyboardOpen, setStoryboardOpen] = useState(false);
  const [removeElementsOpen, setRemoveElementsOpen] = useState(false);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [shortenOpen, setShortenOpen] = useState(false);
  const [houseStyleOpen, setHouseStyleOpen] = useState(false);
  const [selfCheckOpen, setSelfCheckOpen] = useState(false);
  const [submission, setSubmission] = useState<{ doc: JSONContent; pages: number; pageEnds: number[] } | null>(null);
  const [pitch, setPitch] = useState<{ doc: JSONContent; pages: number; canKeep: boolean } | null>(null);
  const [pitchScript, setPitchScript] = useState<{ doc: JSONContent; pages: number; canKeep: boolean } | null>(null);
  const [coverage, setCoverage] = useState<{ doc: JSONContent; pages: number; canKeep: boolean } | null>(null);
  const [uploadScript, setUploadScript] = useState<UploadScript | null>(null);
  /** A play is checked against a theatre's call; any other script against the sites' rules. */
  const BeforeUploadDialog = uploadScript?.template.scriptTypeGroup === 'Stage' ? PlayCheckDialog : UploadCheckDialog;
  const [dubbing, setDubbing] = useState<JSONContent | null>(null);
  const [postScript, setPostScript] = useState<JSONContent | null>(null);
  const [scriptHealthOpen, setScriptHealthOpen] = useState(false);
  const branchMapOpen = useBranchesStore((s) => s.mapOpen);
  const editingBranch = useBranchesStore((s) => s.editing);
  const [promptBookOpen, setPromptBookOpen] = useState(false);
  const hasPromptBook = useEditorStore((s) => s.promptBook !== null);
  const [pdfSecurityOpen, setPdfSecurityOpen] = useState(false);
  const [distributionOpen, setDistributionOpen] = useState(false);
  /** The people on the distribution list that copies are being made for, and what is being sent. */
  const [distributionCopies, setDistributionCopies] = useState<DistributionCopies | null>(null);
  /** File → Export → Book: the script it was opened on. */
  const [bookDoc, setBookDoc] = useState<JSONContent | null>(null);
  const [bookDetailsDoc, setBookDetailsDoc] = useState<JSONContent | null>(null);
  const [musicCuesDoc, setMusicCuesDoc] = useState<JSONContent | null>(null);
  const hasMusicCueSheet = useEditorStore((s) => s.musicCueSheet !== null);
  const [rightsDoc, setRightsDoc] = useState<JSONContent | null>(null);
  const [printCheckOpen, setPrintCheckOpen] = useState(false);
  const [serialDoc, setSerialDoc] = useState<JSONContent | null>(null);
  const [kdpAiOpen, setKdpAiOpen] = useState(false);
  const [podcastDoc, setPodcastDoc] = useState<JSONContent | null>(null);
  const [narrationDoc, setNarrationDoc] = useState<JSONContent | null>(null);
  const [pdfExportOpen, setPdfExportOpen] = useState(false);
  /**
   * The headings of the document about to be exported, captured when the dialog
   * opens. The dialog must number the same scenes the exporter will see (the
   * live store still holds a pending suggested heading, `exportJSON` does not).
   */
  const [pdfExportScenes, setPdfExportScenes] = useState<string[]>([]);
  const [pdfExportCharacters, setPdfExportCharacters] = useState<string[]>([]);
  const [pdfExportDoc, setPdfExportDoc] = useState<JSONContent>({ type: 'doc', content: [] });
  // File › Delete Script…: what the dialog shows, captured when it opens so a
  // later change to the editor cannot retarget the delete.
  const [deleteScriptInfo, setDeleteScriptInfo] = useState<{
    projectId: string;
    projectName: string;
    scriptId: string;
    title: string;
    source: 'local' | 'cloud';
    pageCount: number | null;
    updatedAt: string | null;
    linkedFilePath: string | null;
  } | null>(null);
  /** The document Sides was opened on. Its scene indices are what the dialog
   *  selects by, so the export has to lay out this same document. */
  const [sidesDoc, setSidesDoc] = useState<JSONContent | null>(null);
  /** Whether Sides was opened from Export or from Print — its main button. */
  const [sidesIntent, setSidesIntent] = useState<SidesIntent>('export');
  // Plugins register at startup, but one that registers later still has to
  // reach the menus — its exporters and menu items are read on render.
  const [, setPluginRevision] = useState(0);
  useEffect(() => pluginRegistry.subscribe(() => setPluginRevision((n) => n + 1)), []);
  const scriptProfileOpen = useEditorStore((s) => s.scriptProfileOpen);
  // Stable, so the dialog measures its runtime previews once per opening.
  const getEditorDoc = useCallback(() => (editor && !editor.isDestroyed ? editor.getJSON() : null), [editor]);
  const [checkinMessage, setCheckinMessage] = useState('');
  const [checkinSaving, setCheckinSaving] = useState(false);
  const checkinInputRef = useRef<HTMLInputElement>(null);

  const handleCheckinOpen = useCallback(() => {
    if (!currentProject) {
      showToast(t('menu:toasts.noProject'), 'error');
      return;
    }
    setCheckinMessage('');
    setCheckinOpen(true);
    setTimeout(() => checkinInputRef.current?.focus(), 100);
  }, [currentProject]);

  const handleCheckinSubmit = useCallback(async () => {
    if (!currentProject || !checkinMessage.trim()) return;
    setCheckinSaving(true);
    // Save first so the latest content is on disk
    if (editor && currentScriptId) {
      try {
        const content = buildSaveContent();
        await api.saveScript(currentProject.id, currentScriptId, { content });
      } catch (err) {
        console.error('Auto-save before checkin failed:', err);
        reportSaveError(err, 'manual-save');
        // Don't proceed with the check-in if we couldn't persist the latest
        // content — committing stale data would be worse than the failure.
        setCheckinSaving(false);
        return;
      }
    }
    try {
      const result = await api.checkin(currentProject.id, checkinMessage.trim());
      if (result.hash) {
        showToast(t('menu:toasts.versionSaved', { hash: result.short_hash }), 'success');
      } else {
        showToast(result.message || t('menu:toasts.noChangesToCommit'), 'success');
      }
    } catch (err) {
      showToast(t('menu:toasts.checkInFailed', { message: err instanceof Error ? err.message : t('menu:toasts.unknownError') }), 'error');
    } finally {
      setCheckinSaving(false);
      setCheckinOpen(false);
    }
  }, [editor, currentProject, currentScriptId, checkinMessage, buildSaveContent]);

  // ── Track Changes ──
  const clearTrackChanges = useCallback(() => {
    if (!trackChangesEnabled) return;
    setTrackChangesEnabled(false);
    setTrackChangesLabel('');
    if (editor) {
      const { tr } = editor.state;
      tr.setMeta(trackChangesPluginKey, { enabled: false, baseline: null });
      editor.view.dispatch(tr);
    }
  }, [editor, trackChangesEnabled, setTrackChangesEnabled, setTrackChangesLabel]);

  const handleTrackChangesToggle = useCallback(async () => {
    if (trackChangesEnabled) {
      clearTrackChanges();
      return;
    }

    if (!currentProject || !currentScriptId) {
      showToast(t('menu:toasts.saveToProjectFirst'), 'error');
      return;
    }

    try {
      const versions = await api.getVersions(currentProject.id);
      if (versions.length === 0) {
        showToast(t('menu:toasts.noVersions'), 'info');
        return;
      }

      const latest = versions[0];
      let scriptResp;
      try {
        scriptResp = await api.getScriptAtVersion(
          currentProject.id,
          latest.hash,
          currentScriptId,
        );
      } catch (innerErr) {
        // Script didn't exist at the last check-in (created after the last commit)
        const msg = innerErr instanceof Error ? innerErr.message : '';
        if (msg.includes('404')) {
          showToast(t('menu:toasts.noCheckedInVersion'), 'info');
        } else {
          showToast(t('menu:toasts.loadCheckedInFailed'), 'error');
        }
        return;
      }

      setTrackChangesEnabled(true);
      setTrackChangesLabel(latest.short_hash);

      if (editor) {
        const { tr } = editor.state;
        tr.setMeta(trackChangesPluginKey, {
          enabled: true,
          baseline: scriptResp.content,
        });
        editor.view.dispatch(tr);
      }
    } catch (err) {
      showToast(t('menu:toasts.loadHistoryFailed'), 'error');
    }
  }, [
    editor,
    currentProject,
    currentScriptId,
    trackChangesEnabled,
    setTrackChangesEnabled,
    setTrackChangesLabel,
  ]);

  const dropdownRef = useRef<HTMLDivElement | null>(null);
  /**
   * Where open submenus are drawn: the dropdown's frame, beside its scrolling
   * list rather than inside it.
   *
   * A menu taller than the window scrolls (see `dropdownPos.maxHeight`), and
   * WebKit — the Mac, iPad and iPhone apps, and Safari — does not paint a
   * `position: fixed` element that sits inside a scrolling box, whatever its
   * containing block. Chromium does, so on the desktop apps' WebKit a long
   * menu's submenus opened (the arrow turned) and nothing showed: File and
   * Format in comfortable density, on a laptop-height window. Portalled into
   * the frame, a flyout is still inside the dropdown for outside clicks, focus
   * and styling, but no longer inside the scroller.
   */
  const [flyoutHost, setFlyoutHost] = useState<HTMLDivElement | null>(null);
  const attachDropdown = useCallback((el: HTMLDivElement | null) => {
    dropdownRef.current = el;
    setFlyoutHost(el);
  }, []);
  /** Below this width submenus open inline, stacked in the list (the CSS
   *  breakpoint for `.menu-submenu`), so they stay where they are. */
  const [inlineSubmenus, setInlineSubmenus] = useState(() => {
    try { return window.matchMedia('(max-width: 768px)').matches; } catch { return false; }
  });
  useEffect(() => {
    let query: MediaQueryList;
    try { query = window.matchMedia('(max-width: 768px)'); } catch { return; }
    const update = () => setInlineSubmenus(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (!activeMenu) return;
    // Only listen for outside clicks when a menu is open.
    // Delay registration so the opening click/touch doesn't immediately close it.
    let active = true;
    const timerId = setTimeout(() => {
      if (!active) return;
      const handleClose = (e: MouseEvent | TouchEvent) => {
        const target = e.target as Node;
        const inMenu = menuRef.current?.contains(target);
        const inDropdown = dropdownRef.current?.contains(target);
        if (!inMenu && !inDropdown) {
          setActiveMenu(null);
          setOpenSubmenu(null);
        }
      };
      // A menu opened by pointer leaves focus where it was, so the menu's own
      // keys never see Escape; close it here. Focus inside the menu means the
      // keyboard opened it, and its handlers return focus to the trigger.
      const handleEscape = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        const focused = document.activeElement;
        if (menuRef.current?.contains(focused) || dropdownRef.current?.contains(focused)) return;
        e.preventDefault();
        e.stopPropagation();
        setActiveMenu(null);
        setOpenSubmenu(null);
      };
      document.addEventListener('mousedown', handleClose);
      document.addEventListener('touchstart', handleClose);
      window.addEventListener('keydown', handleEscape, true);
      cleanup = () => {
        document.removeEventListener('mousedown', handleClose);
        document.removeEventListener('touchstart', handleClose);
        window.removeEventListener('keydown', handleEscape, true);
      };
    }, 10);
    let cleanup: (() => void) | null = null;
    return () => {
      active = false;
      clearTimeout(timerId);
      cleanup?.();
    };
  }, [activeMenu]);

  const setElement = (type: string) => {
    if (editor) applyElement(editor, type, activeTemplate.rules);
  };

  /**
   * The elements Format ▸ Element offers, for wherever the cursor is.
   *
   * Inside an AV cell that is the template's list for THAT column, resolved the
   * same way the toolbar and the element menu resolve it. Outside one, the four
   * AV paragraph types are dropped: they exist only inside a cell, and
   * `setNode('avShot')` on a line of Action asks the schema for a node the
   * document cannot hold there. They were listed here before `avCell` rules
   * existed — the AV template marks them enabled, and this list only filtered
   * out the title page.
   */
  const elementMenuRules = React.useMemo(() => {
    const inCell = editorState ? isInAvCell(editorState) : false;
    if (inCell) {
      const side = avCellSideAt(editorState!) || 'video';
      // The caret's own element, so it can always be converted back.
      const current = editorState!.selection.$from.parent;
      const currentId = current.type.name === 'customElement'
        ? String(current.attrs?.customTypeId || 'customElement')
        : current.type.name;
      return avCellElementRules(activeTemplate, side, currentId);
    }
    return scriptBodyElementRules(activeTemplate, isTitlePageRuleId);
  }, [editorState, activeTemplate]);

  /**
   * Cut, Copy and Paste run off ProseMirror's selection rather than the DOM's.
   * Opening this menu takes focus out of the editor, and on iOS that collapses
   * the DOM selection — which is why the old `document.execCommand` calls did
   * nothing there while the long-press callout worked fine.
   */
  const handleCut = useCallback(async () => {
    const result = await cutSelection(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
  }, [editor]);

  const handleCopy = useCallback(async () => {
    const result = await copySelection(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
  }, [editor]);

  const handlePaste = useCallback(async () => {
    const result = await pasteIntoEditor(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
  }, [editor]);

  const handlePasteWithoutFormatting = useCallback(async () => {
    const result = await pasteWithoutFormatting(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
  }, [editor]);

  const handlePasteAsFountain = useCallback(async () => {
    if (!editor) return;
    const result = await pasteAsFountain(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
  }, [editor]);

  /**
   * Open a screenplay from Files/Dropbox and keep editing *that* file, so Save
   * updates it rather than producing a fresh export the user has to file away
   * themselves (issue #62).
   */
  const handleOpenInPlace = useCallback(async () => {
    if (!editor) return;
    try {
      const outcome = await openDocumentInPlace(
        IN_PLACE_EDITABLE_EXTENSIONS,
        IN_PLACE_BINARY_EXTENSIONS,
      );
      if (outcome.status === 'cancelled') return;

      // Checked before the file is read, so an unsupported one is described as
      // what it is. Reading it first meant a .docx or a photo failed inside the
      // text decoder and surfaced as "could not open the file — it may have
      // been moved, renamed or deleted", which sends the writer looking for a
      // problem with their file rather than with the format.
      if (outcome.status === 'unsupported') {
        const ext = outcome.extension;
        showToast(
          ext
            ? t('menu:toasts.cannotEditExt', { ext })
            : t('menu:toasts.cannotEditKind'),
          'error',
        );
        return;
      }

      const opened = outcome.document;

      // A file that is linked to a script in a project folder is that script.
      // Editing it here as well would leave two copies writing one file.
      if (isDesktopTauri()) {
        const lf = await import('../services/linkedFiles');
        const link = await lf.findLinkByPath(opened.bookmark);
        if (link) {
          showToast(t('menu:toasts.belongsToProject', { name: opened.name }), 'info');
          navigate(`/project/${link.projectId}/edit/${link.scriptId}`);
          return;
        }
      }

      // Asked before the document is put on screen. The editor notices a
      // duplicate after the fact as well, but being shown a screenplay and
      // then asked whether you meant to open it reads as if opening it caused
      // the problem — see useOpenDocumentGuard.
      const other = await findWindowWithDocument(documentKey(null, null, opened.bookmark) ?? '');
      if (other) {
        setInPlaceElsewhere({ other, document: opened });
        return;
      }

      applyInPlaceDocument(opened);
    } catch (err) {
      console.error('Open in place failed:', err);
      showToast(t('menu:toasts.openFileFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, applyInPlaceDocument, navigate]);

  /** Put an opened-in-place document into the editor. */
  const applyInPlaceDocumentImpl = useCallback(async (opened: InPlaceDocument) => {
    if (!editor) return;
    try {
      const ext = opened.name.toLowerCase().match(/\.([^.]+)$/)?.[1] || '';

      const imported = await parseScreenplayImport(
        opened.name,
        opened.bytes ?? opened.text ?? '',
      );
      // Only once the file has parsed: a failure leaves the open script as it was.
      clearTrackChanges();
      const store = useEditorStore.getState();


      editor.commands.setContent(imported.doc, true);
      clearEditorHistory(editor);

      const scriptTitle = imported.title || opened.name.replace(/\.\w+$/, '') || 'Untitled';
      store.setDocumentTitle(scriptTitle);
      setCurrentProject(null);
      setCurrentScriptId(null);
      setScripts([]);
      // Not setImportedSource: this is not a copy. Save writes back here.
      store.setImportedSource(null);
      store.setDocumentOrigin({ bookmark: opened.bookmark, name: opened.name, format: ext, warnings: imported.warnings });
      useBackupStatusStore.getState().noteDocumentOpened();

      for (const w of imported.warnings) console.warn('[Open in place]', w);

      // Every format but OpenDraft's own loses something on the way back out,
      // and the writer should hear that when they open the file rather than
      // discover it later in a file that no longer has their notes.
      if (ext === 'odraft') {
        showToast(t('menu:toasts.editingInPlace', { name: opened.name }), 'success');
      } else {
        setForeignFormatNotice({ name: opened.name, extension: ext });
      }
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('Opening the document failed:', err);
      showToast(t('menu:toasts.openFileFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, clearTrackChanges, setCurrentProject, setCurrentScriptId, setScripts]);

  applyInPlaceRef.current = applyInPlaceDocumentImpl;

  /** Format → Remove Formatting (editor/removeFormatting). */
  const removeFormattingOpen = useEditorStore((s) => s.removeFormattingOpen);
  const setRemoveFormattingOpen = useEditorStore((s) => s.setRemoveFormattingOpen);
  const handleRemoveFormatting = () => {
    if (!editor) return;
    if (formattingPresent(editor.state).size > 0) {
      setRemoveFormattingOpen(true);
      return;
    }
    showToast(t('menu:toasts.noFormattingToRemove'), 'info');
    editor.commands.focus();
  };

  /** Edit → Choice Settings, on the choice at the cursor, for an interactive script. */
  const interactive = !!editor && !editor.isDestroyed && (isInteractiveFormat(activeTemplate) || docHasBranches(editor.state.doc));
  const branchItems = (): MenuItem[] => {
    if (!editor || !interactive) return [];
    return [{
      id: 'edit.choiceSettings', icon: <FaCodeBranch />, label: t('menu:edit.choiceSettings'),
      action: () => {
        // The menu is built once, not on every cursor move, so it says why it does nothing.
        const pos = branchLineAt(editor.state.doc, editor.state.selection.from);
        if (pos === null) showToast(t('story:branches.notOnChoice'), 'info');
        else useBranchesStore.getState().edit(pos);
      },
      disabled: !editor.isEditable,
    }];
  };

  /** Edit → Episode Markers, for a Vertical Series or a script that already has the markers. */
  const episodeMarkerItems = (): MenuItem[] => {
    if (!editor || !(isEpisodeFormat(activeTemplate) || listEpisodeMarkers(editor.state.doc).length > 0)) return [];
    const { doc, selection } = editor.state;
    const hook = hookTargetAt(doc, selection.from);
    const paywall = paywallTargetAt(doc, selection.from);
    const run = (build: (tr: Transaction) => Transaction) => {
      editor.view.dispatch(build(editor.state.tr));
      editor.commands.focus();
    };
    return [{
      id: 'edit.episodeMarkers', icon: <FaBolt />, label: t('story:episodeMarkers.menu'),
      children: [
        {
          label: hook?.marked ? t('story:episodeMarkers.removeHook') : t('story:episodeMarkers.markHook'),
          action: () => { if (hook) run((tr) => toggleHook(tr, hook)); },
          disabled: !hook || !editor.isEditable || suggesting,
        },
        {
          label: paywall?.marked ? t('story:episodeMarkers.removePaywall') : t('story:episodeMarkers.addPaywall'),
          action: () => { if (paywall) run((tr) => togglePaywall(tr, paywall)); },
          disabled: !paywall || !editor.isEditable || suggesting,
        },
      ],
    }];
  };

  /**
   * Run an alternates action on the line or scene at the cursor, or say why
   * it does nothing — the menu is built once, not on every cursor move, so its
   * items cannot grey themselves out. (Edit → Alternates, from #172.)
   */
  const runAlternateAtCursor = (
    build: (state: EditorState, pos: number) => Transaction | null,
    kind: 'line' | 'scene',
  ) => {
    if (!editor) return;
    const pos = editor.state.selection.from;
    const tr = build(editor.state, pos);
    if (tr) {
      editor.view.dispatch(tr);
      editor.commands.focus();
      return;
    }
    const target = kind === 'line' ? alternateTargetAt(editor.state, pos) : sceneAlternateTargetAt(editor.state, pos);
    showToast(
      target
        ? (kind === 'line' ? t('menu:toasts.noOtherVersionsLine') : t('menu:toasts.noOtherVersionsScene'))
        : kind === 'line'
          ? t('menu:toasts.cursorInLine')
          : t('menu:toasts.cursorInScene'),
      'info',
    );
  };

  // File → Export → Breakdown Sheets: every scene's needs on a page of its own (utils/breakdownSheets).
  const handleExportBreakdownSheets = useCallback(async () => {
    if (!editor) return;
    try {
      const s = useEditorStore.getState();
      const [{ breakdownSheetDocument, breakdownLayout }, { exportPDF }, { activeTimingOptions }] = await Promise.all([
        import('../utils/breakdownSheets'), import('../utils/pdfExporter'), import('../utils/scriptTiming'),
      ]);
      // i18n-ignore: the script's own name when it has none, as every export names it
      const title = s.documentTitle || 'Untitled';
      const doc = breakdownSheetDocument({
        doc: exportJSON(editor),
        characterProfiles: s.characterProfiles,
        tags: s.tags,
        tagCategories: s.tagCategories,
        timing: activeTimingOptions(s.pageLayout),
      }, title);
      if (!doc.content?.length) {
        showToast(t('messages:breakdownSheets.noScenes'), 'info');
        return;
      }
      // i18n-ignore: the file name is written to disk, in the form the other exports use
      const warning = await exportPDF(doc, `${sanitizeExportFilename(title)} - Breakdown Sheets`, breakdownLayout(s.pageLayout), {
        documentTitle: title,
        documentFont: s.fontFamily,
        includeTitlePage: false,
        showRevisionMarks: false,
        textColors: false,
      });
      if (warning) showToast(warning, 'error');
    } catch (err) {
      console.error('Breakdown sheets export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor]);

  // File → Export → Scheduling File: the breakdown for a scheduling program (utils/schedulingExport).
  const handleExportScheduling = useCallback(async () => {
    if (!editor) return;
    try {
      const s = useEditorStore.getState();
      const [{ schedulingExport }, { activeTimingOptions }, { saveFile }] = await Promise.all([
        import('../utils/schedulingExport'), import('../utils/scriptTiming'), import('../utils/fileOps'),
      ]);
      const doc = exportJSON(editor);
      const node = editor.schema.nodeFromJSON(doc);
      const pages = printedPages(node, s.pageLayout).filter((_, index) => node.child(index).type.name === 'sceneHeading');
      const file = schedulingExport({
        doc,
        characterProfiles: s.characterProfiles,
        tags: s.tags,
        tagCategories: s.tagCategories,
        timing: activeTimingOptions(s.pageLayout),
      }, pages);
      if (file.scenes === 0) {
        showToast(t('messages:breakdownSheets.noScenes'), 'info');
        return;
      }
      // Said before the save dialog, so the writer can cancel and change the names first.
      if (file.lettersChanged) showToast(t('messages:schedulingExport.lettersChanged'), 'info');
      // i18n-ignore: the file name is written to disk, in the form the other exports use
      await saveFile(file.bytes, `${sanitizeExportFilename(s.documentTitle || 'Untitled')}.sex`,
        [{ name: 'Scheduling Export', extensions: ['sex'] }]); // i18n-ignore: format name
    } catch (err) {
      console.error('Scheduling export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor]);

  const [fileComparison, setFileComparison] = useState<FileComparison | null>(null);
  const handleCompareWithFile = useCallback(async () => {
    if (!editor) return;
    try {
      const file = await openTextOrBinaryFile(importFilters(), binaryImportExtensions());
      if (!file) return;
      const comparison = await compareWithFile(file.name, file.bytes ?? file.text ?? '', editor.getJSON());
      setFileComparison(comparison);
      if (comparison.warnings.length > 0) {
        showToast(t('menu:toasts.compareFileNotes', { notes: comparison.warnings.length, first: comparison.warnings[0] }), 'info');
        for (const w of comparison.warnings) console.warn('[Compare with file]', w);
      }
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('Compare with file failed:', err);
      showToast(t('menu:toasts.compareFileFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor]);
  // Back to the script, where the writer was: the comparison never had it.
  const closeFileComparison = useCallback(() => {
    setFileComparison(null);
    editor?.commands.focus();
  }, [editor]);

  const handleImport = useCallback(async () => {
    if (!editor) return;
    try {
      const result = await openTextOrBinaryFile(importFilters(), binaryImportExtensions());
      if (!result) return;

      const { name } = result;

      const imported = await parseScreenplayImport(name, result.bytes ?? result.text ?? '');

      // Clear previous document state only once the file has parsed, so a
      // failed import leaves the open script as it was.
      clearTrackChanges();
      const store = useEditorStore.getState();


      editor.commands.setContent(imported.doc, true);
      clearEditorHistory(editor);

      // Open as unsaved document — user can save later via Cmd+S
      const scriptTitle = imported.title || name.replace(/\.\w+$/, '') || 'Untitled';
      store.setDocumentTitle(scriptTitle);
      setCurrentProject(null);
      setCurrentScriptId(null);
      setScripts([]);
      // Track that this is an imported document so Save As can warn the user
      // that the save goes to OpenDraft's library, not back to the source file.
      store.setImportedSource({ name, format: imported.formatLabel });
      // Imported files have no library copy — snapshot immediately.
      useBackupStatusStore.getState().noteDocumentOpened();

      if (imported.warnings.length > 0) {
        showToast(t('menu:toasts.importedWithNotes', { notes: imported.warnings.length }), 'info');
        for (const w of imported.warnings) console.warn('[Import]', w);
      }
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('Import failed:', err);
      showToast(t('menu:toasts.importFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, clearTrackChanges, setCurrentProject, setCurrentScriptId, setScripts]);

  /**
   * Import an AV spreadsheet as a new AV document.
   *
   * Column mapping is guessed from the header row, because a sheet from another
   * production will not use OpenDraft's names — see utils/avImport. The guess is
   * reported in a toast so the writer can see what it decided rather than having
   * to compare the result against the source by eye.
   */
  const handleImportAvSheet = useCallback(async () => {
    if (!editor) return;
    try {
      const result = await openTextOrBinaryFile(
        [{ name: 'AV Document', extensions: ['yaml', 'yml', 'xlsx', 'csv'] }],
        ['xlsx'],
      );
      if (!result) return;

      const isYaml = /\.(ya?ml)$/i.test(result.name);
      const isXlsx = /\.xlsx$/i.test(result.name);

      let blocks: JSONContent[];
      let rowCount: number;
      let summary: string;

      if (isYaml) {
        // AvYamlError carries a message written for the writer — a file from a
        // newer OpenDraft, or one that is not an AV document — so it is shown
        // as-is rather than wrapped in a generic failure.
        const { importAvYaml } = await import('../utils/avYaml');
        const parsed = importAvYaml(result.text ?? '');
        blocks = parsed.blocks;
        rowCount = parsed.rowCount;
        summary = t('menu:toasts.importedAvYaml', { rows: rowCount });
      } else {
        const { importAvCsv, importAvXlsx } = await import('../utils/avImport');
        const imported = isXlsx
          ? await importAvXlsx(result.bytes ?? new ArrayBuffer(0))
          : importAvCsv(result.text ?? '');
        // One block per body: a document exported with two AV sections comes
        // back as two, not as one with the second section's header sitting in
        // the middle of it as a shot.
        blocks = imported.blocks;
        rowCount = imported.rowCount;
        const mapped = imported.roles.filter(r => r !== 'ignore');
        summary = imported.blocks.length > 1
          ? t('menu:toasts.importedAvSheetBodies', { rows: rowCount, bodies: imported.blocks.length, columns: mapped.length, roles: mapped.join(', ') })
          : t('menu:toasts.importedAvSheet', { rows: rowCount, columns: mapped.length, roles: mapped.join(', ') });
      }

      if (rowCount === 0) {
        showToast(t('menu:toasts.noAvRows'), 'error');
        return;
      }

      clearTrackChanges();
      // Same reason the Word import does it: beats, notes, tags, character
      // profiles and scenes live outside the document, so replacing the
      // document alone leaves the previous script's panels standing beside the
      // imported shot list as though they belonged to it.
      resetStoresForImport();
      editor.commands.setContent({ type: 'doc', content: blocks }, true);
      clearEditorHistory(editor);

      const store = useEditorStore.getState();
      const scriptTitle = result.name.replace(/\.\w+$/, '') || 'Untitled';
      store.setDocumentTitle(scriptTitle);
      setCurrentProject(null);
      setCurrentScriptId(null);
      setScripts([]);
      store.setImportedSource({
        name: result.name,
        format: isYaml ? 'OpenDraft AV YAML' : isXlsx ? 'AV Spreadsheet (.xlsx)' : 'AV Spreadsheet (.csv)',
      });
      useBackupStatusStore.getState().noteDocumentOpened();
      showToast(summary, 'info');
    } catch (err) {
      console.error('AV import failed:', err);
      showToast(t('menu:toasts.importFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, clearTrackChanges, setCurrentProject, setCurrentScriptId, setScripts]);

  // Core Word import: open binary file → parse → apply.  The pre-import
  // warning dialog and the unsaved-changes guard wrap this.
  const handleImportDocxCore = useCallback(async () => {
    if (!editor) return;
    try {
      const result = await openBinaryFile([
        { name: 'Word Document', extensions: ['docx'] },
      ]);
      if (!result) return;

      const { name, content } = result;
      const parsed = await parseDocx(content);

      // Clear previous document state
      clearTrackChanges();
      resetStoresForImport();
      const store = useEditorStore.getState();


      editor.commands.setContent(parsed.doc, true);
      clearEditorHistory(editor);

      const scriptTitle = parsed.scriptTitle || name.replace(/\.\w+$/, '') || 'Untitled';
      store.setDocumentTitle(scriptTitle);
      setCurrentProject(null);
      setCurrentScriptId(null);
      setScripts([]);
      store.setImportedSource({ name, format: 'Microsoft Word (.docx)' });

      if (parsed.warnings.length > 0) {
        const summary = parsed.ambiguousCount > 0
          ? t('menu:toasts.importedAutoClassified', { paragraphs: parsed.ambiguousCount })
          : t('menu:toasts.importedWithNotes', { notes: parsed.warnings.length });
        showToast(summary, 'info');
        for (const w of parsed.warnings) console.warn('[Word Import]', w);
      } else {
        showToast(t('menu:toasts.wordImported'), 'info');
      }
    } catch (err) {
      console.error('Word import failed:', err);
      showToast(t('menu:toasts.wordImportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, clearTrackChanges, setCurrentProject, setCurrentScriptId, setScripts]);

  // Wraps handleImportDocxCore with the best-effort warning dialog.
  const handleImportDocx = useCallback(() => {
    setDocxImportWarningOpen(true);
  }, []);

  const handleConfirmDocxImport = useCallback(() => {
    setDocxImportWarningOpen(false);
    // Run through unsaved-changes guard, then through the core importer.
    confirmOrRun(() => { handleImportDocxCore(); });
  }, [confirmOrRun, handleImportDocxCore]);

  /** Resets all per-script session state for a fresh new-screenplay,
   *  but does NOT seed editor content — caller picks the format and content. */
  const resetForNewScreenplay = useCallback(() => {
    if (!editor) return;
    spellChecker.beginDocument([BUILTIN.code]);
    clearTrackChanges();
    clearEditorHistory(editor);
    // The document being replaced must not come back on the next route change:
    // a fresh screenplay has the same (null) project/script ids the stash of an
    // imported or never-saved document carries.
    clearSessionDoc();
    setCurrentProject(null);
    setCurrentScriptId(null);
    setScripts([]);
    const store = useEditorStore.getState();
    // Also drops documentOrigin, which is the point: without it, starting a new
    // screenplay while a file was open in place left Save still aimed at that
    // file — so the next ⌘S wrote a blank document over the writer's script.
    store.setImportedSource(null);
    store.setDocumentTitle('Untitled Screenplay');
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
    // General notes belong to the document too — leaving them behind carried
    // one script's notes into the next.
    store.setGeneralNotes([]);
    store.setTags([]);
    store.setTagCategories([]);
    store.setCharacterProfiles([]);
    store.setCharacterRelationships([]);
    restoreSceneNumbering(null);
    store.setScenes([]);
    store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT });
    useEditorStore.setState({ sourceFidelity: null });
    store.resetRevisionState();
    // A new screenplay starts at Standard pacing with no genres.
    store.setScriptProfile(DEFAULT_SCRIPT_PROFILE);
    usePluginDataStore.getState().setAll({});
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
  }, [editor, clearTrackChanges, setCurrentProject, setCurrentScriptId, setScripts]);

  /**
   * File ▸ Close — put the document away and go back to an empty editor.
   *
   * Wrapped in confirmOrRun, so unsaved work is offered a save first rather
   * than being dropped. Closing is also a statement that the document is
   * finished with, so the crash-recovery snapshot goes with it: there is
   * nothing left to offer back on the next launch.
   */
  const handleCloseDocument = useCallback(() => {
    confirmOrRun(() => {
      if (!editor) return;
      resetForNewScreenplay();
      // A single empty element, not clearContent(): an empty document has no
      // block to put a cursor in, so the editor came back blank *and*
      // untypeable — no placeholder, no caret, nothing to click into.
      editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] }, true);
      clearEditorHistory(editor);
      clearRecoverySnapshot();
      releaseOpenDocument();
      showToast(t('menu:toasts.documentClosed'), 'success');
    });
  }, [confirmOrRun, editor, resetForNewScreenplay]);

  // ── File › Delete Script… ──
  // Only a script in the library: a file opened in place has nothing there to
  // delete, and deleting the writer's own file from a menu is not this item.
  const canDeleteScript = Boolean(currentProject && currentScriptId) && !hasFileOrigin && !isCollabGuest;

  const handleOpenDeleteScript = useCallback(async () => {
    const project = currentProject;
    const scriptId = currentScriptId;
    const ed = useEditorStore.getState();
    if (!project || !scriptId || ed.documentOrigin) return;
    const ps = useProjectStore.getState();
    const source: 'local' | 'cloud' = ps.isCloudScript(project.id, scriptId) ? 'cloud' : 'local';
    const meta = ps.scripts.find((s) => s.id === scriptId);
    let linkedFilePath: string | null = null;
    if (isDesktopTauri() && source === 'local') {
      try {
        const lf = await import('../services/linkedFiles');
        linkedFilePath = (await lf.getLink(scriptId))?.path ?? null;
      } catch (err) {
        // Without the link the dialog just leaves out "also delete the file";
        // the file is then kept, which is the safe way to be wrong.
        console.warn('[delete-script] could not read the linked file', err);
      }
    }
    setDeleteScriptInfo({
      projectId: project.id,
      projectName: project.name,
      scriptId,
      title: meta?.title || ed.documentTitle || '',
      source,
      pageCount: ed.pageCount || meta?.page_count || null,
      updatedAt: meta?.updated_at ?? null,
      linkedFilePath,
    });
  }, [currentProject, currentScriptId]);

  /** Delete it, clear the editor, and show what is left of the project. Throws
   *  to the dialog, which shows the message and keeps the script open. */
  const handleConfirmDeleteScript = useCallback(async (deleteLinkedFile: boolean) => {
    const info = deleteScriptInfo;
    if (!info || !editor) return;
    if (deleteLinkedFile && info.linkedFilePath) {
      const lf = await import('../services/linkedFiles');
      await lf.deleteLinkedFile(info.scriptId);
    }
    await scriptApi.deleteScript(info.projectId, info.scriptId);
    // The same teardown as Close Script, minus the "save first?" question —
    // there is nothing left to save to. Clearing the project and script ids
    // is also what stops every auto-save aimed at the deleted script.
    resetForNewScreenplay();
    editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] }, true);
    clearEditorHistory(editor);
    clearRecoverySnapshot();
    releaseOpenDocument();
    setDeleteScriptInfo(null);
    if (info.source === 'cloud') useProjectStore.getState().markCloudProject(info.projectId);
    // Replace: Back must not lead into the editor route of a script that is
    // gone. The project page says what was deleted, and offers to delete the
    // project too if that was its last script.
    navigate(`/project/${info.projectId}`, {
      replace: true,
      state: { deletedScript: confirmTargetName(info.title) },
    });
  }, [deleteScriptInfo, editor, resetForNewScreenplay, navigate]);

  const handleDeleteScriptOpenProject = useCallback(() => {
    const info = deleteScriptInfo;
    if (!info) return;
    setDeleteScriptInfo(null);
    if (info.source === 'cloud') useProjectStore.getState().markCloudProject(info.projectId);
    void leaveEditor(() => navigate(`/project/${info.projectId}`));
  }, [deleteScriptInfo, leaveEditor, navigate]);

  /** Picker mode: 'reset' clears project context (top-level New Screenplay);
   *  'apply-only' just applies the template, leaving the current project intact
   *  (used by ProjectView so the new script stays in the current project). */
  const [formatPickerMode, setFormatPickerMode] = useState<'reset' | 'apply-only'>('reset');

  /** Apply the chosen format (sets active template + seeds starter content). */
  const finishNewScreenplayWithFormat = useCallback((templateId: string, mode: 'reset' | 'apply-only' = 'reset') => {
    if (mode === 'reset') resetForNewScreenplay();
    applyScriptFormat(editor, templateId);
  }, [editor, resetForNewScreenplay]);

  /** Run the format-selection flow. Mode 'reset' is the global New Screenplay
   *  action; 'apply-only' is invoked from in-project script creation, where the
   *  caller has already wired up project context. */
  const promptForNewScreenplayFormat = useCallback(async (mode: 'reset' | 'apply-only') => {
    if (!editor) return;
    setFormatPickerMode(mode);
    // The enabled ids are read back from localStorage the moment the app
    // starts, but a custom template among them lives in storage and arrives
    // over a promise. Wait for it, or a writer quick enough to beat the load
    // gets Industry Standard instead of their own format.
    await ensureTemplatesLoaded();
    const settings = useSettingsStore.getState();
    const enabled = settings.enabledScriptFormats;

    // First run — never asked the user. Show the multi-select prefs dialog.
    if (!settings.formatPreferencesInitialized) {
      setFormatPrefsOpen({ firstRun: true, afterSave: 'apply-new-screenplay' });
      return;
    }

    // No formats enabled (edge case — user deselected everything).
    if (enabled.length === 0) {
      setFormatPrefsOpen({ firstRun: false, afterSave: 'apply-new-screenplay' });
      return;
    }

    // Exactly one enabled — apply it directly, no prompt.
    if (enabled.length === 1) {
      finishNewScreenplayWithFormat(enabled[0], mode);
      return;
    }

    // 2+ enabled — show the quick single-select picker. Keeping several formats
    // enabled is the writer saying the next script could be any of them, so the
    // question still gets asked; the default is what the picker opens on.
    setFormatPickerOpen(true);
  }, [editor, finishNewScreenplayWithFormat]);

  const handleNewScreenplay = useCallback(() => {
    confirmOrRun(() => { void promptForNewScreenplayFormat('reset'); });
  }, [confirmOrRun, promptForNewScreenplayFormat]);

  // ProjectView sets pendingFormatPromptInProject=true before navigating into
  // the editor for a fresh in-project script. Consume it once on mount (or
  // when it becomes true) and prompt for a script format without touching the
  // project context ProjectView already wired up.
  const pendingFormatPromptInProject = useEditorStore((s) => s.pendingFormatPromptInProject);
  useEffect(() => {
    if (!pendingFormatPromptInProject || !editor) return;
    useEditorStore.getState().setPendingFormatPromptInProject(false);
    void promptForNewScreenplayFormat('apply-only');
  }, [pendingFormatPromptInProject, editor, promptForNewScreenplayFormat]);

  /**
   * The window's own close button.
   *
   * Closing a window is the same decision as File ▸ Close, so it asks the same
   * question — without this, the title-bar X and ⌘W threw away unsaved work
   * with no warning at all.
   *
   * Desktop only: iPadOS and Android give an app no say in the matter. What
   * covers those is the recovery snapshot, which is written on the way out.
   */
  useEffect(() => {
    if (!inEditor || !isDesktopTauri()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const appWindow = getCurrentWindow();
        const stop = await appWindow.onCloseRequested(async (event) => {
          if (!editorHasUnsavedChanges()) return;
          const origin = useEditorStore.getState().documentOrigin;
          const settings = useSettingsStore.getState();
          const autoSaveFile = settings.autoSaveFiles;
          // A library script with auto-save on is saved on the way out by the
          // editor's own close handler; asking as well only raced it.
          if (!origin && currentProject && currentScriptId && autoSaveAppliesToOpenDocument(settings, false)) return;
          // Held open until the work is saved or the writer has answered; the
          // dialog's Save and Discard both end in destroy(), and Cancel simply
          // leaves it open.
          event.preventDefault();
          // Auto-save covers closing too. If the file cannot be written, fall
          // through to the question rather than lose the edits.
          if (origin && autoSaveFile && await saveInPlace(origin, true)) {
            void appWindow.destroy();
            return;
          }
          confirmOrRun(() => {
            void appWindow.destroy();
          });
        });
        if (cancelled) stop();
        else unlisten = stop;
      } catch (err) {
        // Without the hook the window closes as it always did; losing the
        // prompt is not a reason to break the editor.
        console.warn('[window] could not watch for the close button:', err);
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [inEditor, editorHasUnsavedChanges, confirmOrRun, currentProject, currentScriptId, saveInPlace]);

  const handleExportFDX = useCallback(async () => {
    if (!editor) return;
    try {
      const s = useEditorStore.getState();
      const json = exportJSON(editor);
      const saved = await downloadFDX(json, documentTitle, s.characterProfiles, s.tagCategories, s.tags, s.beats, s.beatColumns, s.pageLayout,
        { family: s.fontFamily, size: s.fontSize },
        buildExportFootnotePlan(json, s.pageLayout, s.notes, s.generalNotes),
        { mode: s.revisionMode, color: s.revisionColor, settings: s.revisionSettings },
          { sceneNumbersVisible: s.sceneNumbersVisible, elementNumbersVisible: s.elementNumbersVisible, pluginData: usePluginDataStore.getState().data });
      const leftOut = saved ? notesLeftOutOfFdx(json, s.pageLayout) : null;
      if (leftOut) showToast(leftOut, 'info');
    } catch (err) {
      console.error('FDX export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  const handleExportFadeIn = useCallback(async () => {
    if (!editor) return;
    try {
      const s = useEditorStore.getState();
      const { downloadFadeIn } = await import('../utils/osfExporter');
      await downloadFadeIn(exportJSON(editor), documentTitle, {
        font: { family: s.fontFamily, size: String(s.fontSize) },
        ...osfExtras(s),
      });
    } catch (err) {
      console.error('Fade In export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  const handleExportFountain = useCallback(async () => {
    if (!editor) return;
    try {
      await downloadFountain(exportJSON(editor), documentTitle, {
        revisionSettings: useEditorStore.getState().revisionSettings,
        sceneNumbersVisible: useEditorStore.getState().sceneNumbersVisible,
        pluginData: usePluginDataStore.getState().data,
      });
    } catch (err) {
      console.error('Fountain export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  const handleExportText = useCallback(async (kind: 'txt' | 'html') => {
    if (!editor) return;
    try {
      const { downloadTextExport } = await import('../utils/textExport');
      await downloadTextExport(kind, exportJSON(editor), documentTitle, openTextExportOptions());
    } catch (err) {
      console.error(`${kind} export failed:`, err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  /**
   * AV-specific exports.
   *
   * These only appear when the document actually contains an AV body. A
   * spreadsheet is the interchange format for AV work because the industry has
   * no structured shot-list standard — FDX, Fountain and OSF are built around
   * screenplay elements — while production tools exchange CSV and xlsx.
   */
  /** Whether the open document contains an AV body, which gates the AV-only
   *  export formats. Selected rather than kept in state: a state update per
   *  edit re-rendered the whole menu bar on most keystrokes (#229). */
  const hasAv = useEditorSelector(editor, (ed) => docHasAvBody(ed.state.doc), false, 'whether the script has an AV body');

  const handleExportAv = useCallback(async (kind: 'xlsx' | 'csv' | 'txt' | 'yaml') => {
    if (!editor) return;
    try {
      const json = exportJSON(editor);
      if (kind === 'yaml') {
        const { downloadAvYaml } = await import('../utils/avYaml');
        await downloadAvYaml(json, documentTitle);
        return;
      }
      const mod = await import('../utils/avSpreadsheet');
      if (kind === 'xlsx') await mod.downloadAvXlsx(json, documentTitle);
      else if (kind === 'csv') await mod.downloadAvCsv(json, documentTitle);
      else await mod.downloadAvText(json, documentTitle);
    } catch (err) {
      console.error('AV export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  const handleExportSubtitles = useCallback(async (format: 'srt' | 'vtt', sdh = false) => {
    if (!editor) return;
    try {
      const { downloadSubtitles } = await import('../utils/subtitles');
      await downloadSubtitles(exportJSON(editor), documentTitle || 'Untitled', format, { sdh });
    } catch (err) {
      console.error('Subtitle export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  const handleExportAudioDescription = useCallback(async () => {
    if (!editor) return;
    try {
      const { downloadAudioDescription } = await import('../utils/audioDescription');
      const audioOnly = isAudioOnlyTemplate(useFormattingTemplateStore.getState().getActiveTemplate());
      const long = await downloadAudioDescription(exportJSON(editor), documentTitle || 'Untitled', { audioOnly });
      if (long > 0) showToast(t('menu:toasts.audioDescriptionLong', { count: long }), 'info');
    } catch (err) {
      console.error('Audio description export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  /** Everything the PDF exporter needs beyond the document itself. Shared, so
   *  what Print sends to the printer is the file Export would have written. */
  const pdfOptions = useCallback((json: JSONContent): PDFExportOptions => {
    const store = useEditorStore.getState();
    return {
      sceneNumbersVisible: store.sceneNumbersVisible,
      elementNumbersVisible: store.elementNumbersVisible,
      documentTitle: store.documentTitle,
      revisionColor: store.revisionMode ? store.revisionColor : '',
      documentFont: store.fontFamily,
      footnotes: buildExportFootnotePlan(json, pageLayout, store.notes, store.generalNotes),
      includeTitlePage: store.includeTitlePageInOutput,
      revisionSettings: store.revisionSettings,
      colorRevisedPages: store.revisionSettings.colorPages,
      pageLabels: store.pageLabels,
      // The writer's last answer in the Export PDF dialog, so print, revised
      // pages and sides — which have no dialog — follow it as well (#226).
      textColors: useSettingsStore.getState().pdfTextColors,
      structureBands: useSettingsStore.getState().pdfStructureBands ?? store.structureBandsVisible,
    };
  }, [pageLayout]);

  /** File → Export → PDF (Revised Pages Only): the pages that go out to cast
   *  and crew between full drafts. */
  const handleExportRevisedPDF = useCallback(async () => {
    if (!editor) return;
    try {
      const json = exportJSON(editor);
      const warning = await exportPDF(json, `${documentTitle || 'Untitled'} - Revised Pages`, pageLayout, {
        ...pdfOptions(json),
        revisedPagesOnly: true,
      });
      if (warning) showToast(warning, 'error');
    } catch (err) {
      console.error('Revised-pages PDF export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, pageLayout, pdfOptions]);

  /** Tools → Production → Revision Cover Sheet: which printed pages carry
   *  which revisions, from the same layout the PDF and Print use. */
  const loadRevisedPages = useCallback(async () => {
    if (!editor) return { doc: { type: 'doc', content: [] } as JSONContent, pages: [] };
    const json = exportJSON(editor);
    const { revisedPages } = await renderPDF(json, documentTitle || 'Untitled', pageLayout, {
      ...pdfOptions(json),
      showRevisionMarks: true,
    });
    return { doc: json, pages: revisedPages ?? [] };
  }, [editor, documentTitle, pageLayout, pdfOptions]);

  /** File → Export → Sides & Selected Pages…: the pages holding the selection. */
  const handleExportSelection = useCallback(async (selection: PdfPageSelection, suffix: string, highlight: string[], largePrint = false) => {
    if (!sidesDoc) return;
    const warning = await exportPDF(sidesDoc, `${documentTitle || 'Untitled'} - ${suffix}`, ...withLargePrint(largePrint, pageLayout, {
      ...pdfOptions(sidesDoc),
      // Sides are script pages; the title page never goes with them.
      includeTitlePage: false,
      pageSelection: selection,
      highlightCharacters: highlight,
    }));
    if (warning) showToast(warning, 'error');
  }, [sidesDoc, documentTitle, pageLayout, pdfOptions]);

  /**
   * File → Print Selected Pages…, and Print in the Sides dialog: the same PDF
   * the export would save, sent by File → Print's route for this platform.
   * Always the PDF, whatever "Print the PDF" says — a selection of pages is
   * something only the exporter can lay out. Throws to the dialog, which says
   * why; a font warning still reaches a toast.
   */
  const handlePrintSelection = useCallback(async (selection: PdfPageSelection, suffix: string, highlight: string[], largePrint = false) => {
    if (!sidesDoc) return;
    const route = printRoute();
    showToast(route === 'ios-share-sheet'
      ? t('menu:toasts.preparingPagesShare')
      : t('menu:toasts.preparingPages'));
    const { bytes, filename, warning } = await renderPDF(sidesDoc, `${documentTitle || 'Untitled'} - ${suffix}`, ...withLargePrint(largePrint, pageLayout, {
      ...pdfOptions(sidesDoc),
      includeTitlePage: false,
      pageSelection: selection,
      highlightCharacters: highlight,
    }));
    const { printPDFOnRoute } = await import('../utils/printPdf');
    const outcome = await printPDFOnRoute(bytes, filename, route, isDesktopTauri());
    if (warning) showToast(warning, 'error');
    else if (outcome === 'opened-externally') showToast(t('menu:toasts.openedPagesAsPdf'));
  }, [sidesDoc, documentTitle, pageLayout, pdfOptions]);

  /**
   * File → Export → PDF with Watermark or Password…: one file, or one per
   * recipient saved together as a .zip so the writer is asked where once.
   * False when the writer cancelled the save.
   */
  const handleExportSecured = useCallback(async ({ copies, security, revisedPagesOnly }: PdfSecurityRequest): Promise<boolean> => {
    if (!editor) return false;
    const json = exportJSON(editor);
    const title = `${documentTitle || 'Untitled'}${revisedPagesOnly ? ' - Revised Pages' : ''}`;
    const base = { ...pdfOptions(json), ...(revisedPagesOnly ? { revisedPagesOnly } : {}) };
    const { saveFile } = await import('../utils/fileOps');
    if (copies.length === 1) {
      const [copy] = copies;
      const name = copy.recipient ? `${title} - ${copy.recipient}` : title;
      const { bytes, filename, warning } = await renderPDF(json, name, pageLayout, { ...base, watermark: copy.watermark, security });
      const saved = await saveFile(bytes, filename, [{ name: 'PDF', extensions: ['pdf'] }]);
      if (warning) showToast(warning, 'error');
      return !!saved;
    }
    let warning: string | undefined;
    const bytes = await zipPdfCopies(copies, title, async (watermark) => {
      const rendered = await renderPDF(json, title, pageLayout, { ...base, watermark, security });
      warning = warning ?? rendered.warning;
      return rendered.bytes;
    });
    const saved = await saveFile(bytes, `${sanitizeExportFilename(`${title} - Watermarked`)}.zip`, [{ name: 'ZIP archive', extensions: ['zip'] }]);
    if (warning) showToast(warning, 'error');
    else if (saved) showToast(t('menu:toasts.watermarkedCopiesSaved', { count: copies.length }), 'success');
    return !!saved;
  }, [editor, documentTitle, pageLayout, pdfOptions]);

  /** File → Export → a format a plugin added. */
  const handlePluginExport = useCallback(async (exporter: PluginExporter) => {
    if (!editor) return;
    if (exporterNeedsDialog(exporter)) {
      setPluginExportDialog(exporter);
      return;
    }
    try {
      const json = exportJSON(editor);
      const title = documentTitle || 'Untitled';
      const data = await exporter.export({ editor, doc: json, title });
      const { saveFile } = await import('../utils/fileOps');
      await saveFile(data, `${sanitizeExportFilename(title)}.${exporter.extension}`, [
        { name: exporter.filterName ?? resolvePluginText(exporter.labelKey, exporter.label), extensions: [exporter.extension] },
      ]);
    } catch (err) {
      console.error(`[plugins] export "${exporter.id}" failed:`, err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle]);

  /** Tools → Production → Lock Pages / Unlock Pages. */
  const handleToggleLockPages = useCallback(() => {
    if (!editor) return;
    try {
      if (pagesLocked(editor.state.doc)) {
        editor.chain().focus().unlockPages().run();
        showToast(t('menu:toasts.pagesUnlocked'), 'info');
        return;
      }
      const start = resolveHeaderFooter(pageLayout).startingPageNumber;
      const ok = editor.chain().focus().lockPages((page) => String(printedPageNumber(page, start))).run();
      if (ok) showToast(t('menu:toasts.pagesLocked'), 'success');
      else showToast(t('menu:toasts.lockPagesFailed'), 'error');
    } catch (err) {
      console.error('[lockedPages] toggle failed', err);
      showToast(t('menu:toasts.pageLockingFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, pageLayout]);

  /** Tools → Production → Omit Scene: the scene at the cursor becomes an
   *  OMITTED heading that keeps its locked number. */
  const handleOmitScene = useCallback(() => {
    if (!editor || refusedByWordsLock()) return;
    try {
      const pos = editor.state.selection.from;
      if (sceneOmittedAt(editor.state, pos)) {
        showToast(t('menu:toasts.sceneAlreadyOmitted'), 'info');
        return;
      }
      const tr = omitSceneTransaction(editor.state, pos);
      if (!tr) {
        showToast(t('menu:toasts.cursorInSceneToOmit'), 'info');
        return;
      }
      editor.view.dispatch(tr);
      editor.commands.focus();
      showToast(t('menu:toasts.sceneOmitted'), 'success');
    } catch (err) {
      console.error('[omitScene] failed', err);
      showToast(t('menu:toasts.omitSceneFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor]);

  /** File → Export → PDF opens the choices; the export itself is below. */
  const handleExportPDF = useCallback(() => {
    if (!editor) return;
    // Number the scenes from the same document the export will use, so a
    // pending suggestion cannot shift the list against the file.
    const json = exportJSON(editor);
    setPdfExportScenes(sceneHeadings(json));
    setPdfExportCharacters(speakingCharacters(json));
    setPdfExportDoc(json);
    setPdfExportOpen(true);
  }, [editor]);

  // The bars' file buttons run the menu handlers (PR #217), so those actions
  // still go through the unsaved-changes guard, the file origin, the library
  // and the collaboration-guest check the menu items have.
  const runAppCommand = useCallback((command: AppCommand) => {
    try {
      switch (command) {
        case 'new-script': if (!isCollabGuest) handleNewScreenplay(); break;
        case 'import-script': if (!isCollabGuest) confirmOrRun(handleImport); break;
        case 'import-docx': if (!isCollabGuest) handleImportDocx(); break;
        case 'import-av': if (!isCollabGuest) confirmOrRun(handleImportAvSheet); break;
        case 'open-script': if (!isCollabGuest) confirmOrRun(() => setOpenFileOpen(true)); break;
        case 'open-file': if (!isCollabGuest) confirmOrRun(handleOpenInPlace); break;
        case 'save-script': if (!isCollabGuest) void handleSave(); break;
        case 'export-pdf': handleExportPDF(); break;
        case 'reports': setReportsOpen(true); break;
        case 'title-page': useEditorStore.getState().setTitlePageEditorOpen(true); break;
        case 'command-palette': break; // openPalette, below, listens for it
        default: console.warn('[MenuBar] unknown app command', command);
      }
    } catch (err) {
      console.error('[MenuBar] app command failed', command, err);
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [isCollabGuest, handleNewScreenplay, confirmOrRun, handleImport, handleImportDocx, handleImportAvSheet,
    setOpenFileOpen, handleOpenInPlace, handleSave, handleExportPDF]);

  useEffect(() => {
    if (!inEditor) return;
    const onCommand = (event: Event) => runAppCommand((event as CustomEvent<AppCommand>).detail);
    window.addEventListener(APP_COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(APP_COMMAND_EVENT, onCommand);
  }, [inEditor, runAppCommand]);

  // A command chosen on a project screen, run once the editor is ready.
  const pendingAppCommand = useEditorStore((s) => s.pendingAppCommand);
  useEffect(() => {
    if (!inEditor || !editor) return;
    // Read from the store, not this render: an effect run twice must not run the command twice.
    const command = useEditorStore.getState().pendingAppCommand;
    if (!command) return;
    useEditorStore.getState().setPendingAppCommand(null);
    runAppCommand(command);
  }, [inEditor, pendingAppCommand, editor, runAppCommand]);

  // A command left behind by a navigation that never reached the editor is stale
  // by the time a project screen shows again; it must not run at the next editor.
  useEffect(() => {
    if (!inEditor) useEditorStore.getState().setPendingAppCommand(null);
  }, [inEditor]);

  /** A file command: run here in the editor, or from a project screen, in the editor it opens. */
  const fileCommand = (command: AppCommand) => () => {
    if (inEditor) {
      runAppCommand(command);
    } else {
      useEditorStore.getState().setPendingAppCommand(command);
      navigate('/');
    }
  };

  const handleExportPDFWithChoice = useCallback(async (choice: PdfExportChoice) => {
    if (!editor) return;
    setPdfExportOpen(false);
    try {
      const exported = exportJSON(editor);
      // Bands come from the whole script, so a range that starts mid-act keeps its act's colour.
      const banded = choice.structureBands ? { ...exported, content: withStructureBands(exported.content ?? []) } : exported;
      const promptBook = choice.promptCopy ? useEditorStore.getState().promptBook : null;
      // So do the places of cues, which are found among the whole script's lines.
      const json = promptBook ? withPromptNotes(banded, promptBook) : banded;
      const chosen = choice.mode === 'pick'
        ? sceneSelectionDocument(json, {
          scenes: choice.selectedScenes,
          oneScenePerPage: choice.oneScenePerPage,
        })
        : sceneRangeDocument(json, {
          from: choice.fromIndex,
          to: choice.toIndex,
          oneScenePerPage: choice.oneScenePerPage,
        });
      const blind = choice.blindCopy;
      const doc = blind ? blindDocument(chosen, blind, pageLayout) : chosen;
      const scriptTitle = blind ? blindTitle(documentTitle, chosen, blind) : documentTitle;
      const base = pdfOptions(doc);
      const sceneCount = sceneHeadings(json).length;
      const fullRange = choice.mode === 'pick'
        ? choice.selectedScenes.length >= sceneCount
        : choice.fromIndex === 0 && choice.toIndex >= sceneCount - 1;
      // A range's pages are its own, so the labels of the full script would be
      // wrong on it; the same goes for one-scene-per-page, which re-paginates.
      const keepsPageLabels = fullRange && !choice.oneScenePerPage;
      const scenesName = keepsPageLabels
        ? scriptTitle
        : choice.mode === 'pick'
          ? `${scriptTitle || 'Untitled'} - Selected Scenes`
          : `${scriptTitle || 'Untitled'} - Scenes ${choice.fromIndex + 1}-${choice.toIndex + 1}`;
      const pagesName = choice.firstPages ? `${scenesName || 'Untitled'} - First ${choice.firstPages} Pages` : scenesName;
      const name = blind ? `${pagesName || 'Untitled'} - Blind Copy` : pagesName; // i18n-ignore: a file name, as the ones above
      const [layout, options] = withLargePrint(choice.largePrint, blind ? anonymousLayout(pageLayout, blind) : pageLayout, {
        ...base,
        // Printed notes are the writer's own working notes, which a blind read has no use for.
        ...(blind ? { documentTitle: scriptTitle, footnotes: null } : {}),
        includeTitlePage: choice.includeTitlePage,
        sceneNumbersVisible: choice.sceneNumbers,
        pageNumbers: choice.pageNumbers,
        textColors: choice.textColors,
        structureBands: choice.structureBands,
        linedSetups: choice.linedScript ? useEditorStore.getState().shootLog?.setups : null,
        promptBook,
        highlightCharacters: choice.highlightCharacters,
        pageColors: choice.pageColors,
        contentCredentials: choice.contentCredentials,
        pageLabels: keepsPageLabels ? base.pageLabels : null,
        firstPages: choice.firstPages,
        watermark: choice.watermark
          ? { text: choice.watermarkText.trim(), opacity: 0.15, style: 'diagonal' }
          : null,
      });
      const store = useEditorStore.getState();
      // Which page a song starts on, and which carry revisions, is known only once this file is laid out.
      const laidOut = choice.frontPages.songs || choice.frontPages.revisions ? await renderPDF(doc, name, layout, options) : null;
      const frontPages = buildFrontPages(choice.frontPages, {
        doc,
        contacts: store.productionContacts,
        characterProfiles: store.characterProfiles,
        tags: store.tags,
        timing: activeTimingOptions(pageLayout),
        headingWords: useSettingsStore.getState().smartTypeLists,
        revisionHistory: store.revisionHistory,
        revisedPages: laidOut?.revisedPages ?? [],
        pageLabelOf: laidOut?.pageLabelOf,
        language: menuI18n.language,
      });
      // A font that would not load leaves the script it was for blank on the
      // page — the writer has to hear that now, not from whoever they send it
      // to. See RenderedPDF.warning.
      const warning = await exportPDF(doc, name, layout, {
        ...options,
        frontPages: blind ? blindFrontPages(frontPages, blind) : frontPages,
      });
      if (warning) showToast(warning, 'error');
    } catch (err) {
      console.error('PDF export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, pageLayout, pdfOptions, menuI18n]);

  /** Tools → Shooting Schedule → a day's log: the scenes shot that day, with their setups drawn on them. */
  const handleExportLined = useCallback(async (sceneIds: string[]) => {
    if (!editor) return;
    const json = exportJSON(editor);
    const headings = (json.content ?? []).filter((node) => node.type === 'sceneHeading');
    const chosen = sceneIds.map((id) => headings.findIndex((node) => sceneUidOf(node.attrs) === id)).filter((i) => i >= 0);
    const doc = sceneSelectionDocument(json, { scenes: chosen, oneScenePerPage: false });
    const warning = await exportPDF(doc, `${documentTitle || 'Untitled'} - Lined Script`, pageLayout, {
      ...pdfOptions(doc),
      includeTitlePage: false,
      pageLabels: null,
      linedSetups: useEditorStore.getState().shootLog?.setups,
    });
    if (warning) showToast(warning, 'error');
  }, [editor, documentTitle, pageLayout, pdfOptions]);

  /** Tools → Prompt Book → Prompt copy: the script with its cues and blocking beside it. */
  const handleExportPromptCopy = useCallback(async () => {
    if (!editor) return;
    const doc = exportJSON(editor);
    const warning = await exportPDF(doc, `${documentTitle || 'Untitled'} - Prompt Copy`, pageLayout, {
      ...pdfOptions(doc),
      promptBook: useEditorStore.getState().promptBook,
    });
    if (warning) showToast(warning, 'error');
  }, [editor, documentTitle, pageLayout, pdfOptions]);

  /**
   * File → Print (and ⌘P).
   *
   * Where the web view has a print dialog this is that dialog, rendering the
   * paginated editor through the @media print rules exactly as it appears.
   * Neither mobile platform has one — see printRoute() for why — so both send
   * the PDF instead: iOS to the share sheet that carries AirPrint (issue #97),
   * Android to PrintManager, which gives the real system print dialog with
   * printer, copies and Save as PDF. Either way it is the file File → Export →
   * PDF would have written, so the printed script matches the exported one.
   */
  const handlePrint = useCallback(async () => {
    const route = printRoute();

    // Where there is a print dialog, the writer chooses what goes into it: the
    // PDF the exporter lays out, or the page as the web view paginates it.
    // Everywhere else there is no choice to make — see printRoute().
    const pendingSuggestions = !!editor && hasSuggestions(editor.state.doc);
    // DOM printing exposes pending text and styling; use the accepted copy.
    if (route === 'dialog' && (printViaPdf || pendingSuggestions) && editor) {
      try {
        showToast(pendingSuggestions
          ? t('menu:toasts.printingAccepted')
          : t('menu:toasts.preparingScript'));
        const json = exportJSON(editor);
        const { renderPDF } = await import('../utils/pdfExporter');
        const { printPDFBytes } = await import('../utils/printPdf');
        const { bytes, filename, warning } = await renderPDF(json, documentTitle, pageLayout, pdfOptions(json));
        // The desktop web view cannot print a frame, so there the file is
        // opened in whatever the machine uses for PDFs and printed from there.
        const outcome = await printPDFBytes(bytes, filename, isDesktopTauri());
        if (warning) showToast(warning, 'error');
        else if (outcome === 'opened-externally') {
          showToast(t('menu:toasts.openedScriptAsPdf'));
        }
      } catch (err) {
        console.error('[print] could not print the PDF:', err);
        // The reason is in the message, not just the console: there is no
        // console to open in a packaged desktop build, and "it did not work"
        // on its own is what made the DOM print path so slow to diagnose.
        const reason = err instanceof Error ? err.message : String(err);
        showToast(pendingSuggestions
          ? t('menu:toasts.printAcceptedFailed', { reason })
          : t('menu:toasts.printPdfFailed', { reason }));
      }
      return;
    }

    if (route === 'dialog') {
      // In a browser this opens the dialog and returns nothing. Inside a Tauri
      // web view `window.print` is a shim over `plugin:webview|print`, so it
      // returns a promise — and one that rejects if the command is not allowed
      // by the ACL, which is how Print came to be a menu item that did nothing
      // at all on the desktop app. Awaited, so a refusal is something the
      // writer is told about rather than a menu item that silently does
      // nothing.
      // Let any open menu close first. Print is reached from the File menu,
      // and `handleItemClick` runs the action before it clears the menu, so
      // the dropdown was still mounted when the dialog took its snapshot —
      // and being portalled to the body it is outside everything the print
      // stylesheet hides. What came out was a picture of the File menu.
      // Two frames: one for React to re-render without it, one for the
      // browser to lay the page out again before it is captured.
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      try {
        await (window.print() as unknown as void | Promise<void>);
      } catch (err) {
        console.error('[print] the web view refused to print:', err);
        showToast(t('menu:toasts.printDialogFailed'));
      }
      return;
    }
    if (!editor) return;
    try {
      // Laying out a feature-length script takes a moment, and nothing appears
      // until it is done — without this the tap looks like it was ignored.
      showToast(route === 'ios-share-sheet'
        ? t('menu:toasts.preparingScriptShare')
        : t('menu:toasts.preparingScript'));

      const json = exportJSON(editor);
      if (route === 'ios-share-sheet') {
        const warning = await exportPDF(json, documentTitle, pageLayout, pdfOptions(json));
        if (warning) showToast(warning, 'error');
        return;
      }
      const { bytes, filename, warning } = await renderPDF(json, documentTitle, pageLayout, pdfOptions(json));
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('android_print_pdf', { filename, contents: Array.from(bytes) });
      if (warning) showToast(warning, 'error');
    } catch (err) {
      console.error('Print failed:', err);
      showToast(t('menu:toasts.printFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, pageLayout, pdfOptions, printViaPdf]);

  // ── Global keyboard shortcuts ──
  useEffect(() => {
    if (!inEditor) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F7' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey) setGrammarModalOpen(true);
        else setSpellModalOpen(true);
        return;
      }
      const overrides = useSettingsStore.getState().shortcutOverrides;
      const command = commandForSpec(shortcutFromEvent(e), MENU_SHORTCUT_COMMANDS, overrides)
        // Cmd/Ctrl with the + key itself (Shift+= or the keypad) has always zoomed in too.
        ?? (e.key === '+' && (e.metaKey || e.ctrlKey) && !overrides['zoom-in'] ? 'zoom-in' : null);
      if (!command) return;
      e.preventDefault();
      switch (command) {
        case 'new-script': if (!isCollabGuest) handleNewScreenplay(); break;
        case 'add-note': if (editor) addScriptNoteAtSelection(editor); break;
        case 'save': if (!isCollabGuest) handleSave(); break;
        case 'save-as': if (!isCollabGuest) handleSaveAs(); break;
        case 'print': void handlePrint(); break;
        case 'find': setSearchOpen(true); break;
        case 'go-to-page': setGoToPageOpen(true); break;
        case 'zoom-in': setZoomLevel(Math.min(300, useEditorStore.getState().zoomLevel + 10)); break;
        case 'zoom-out': setZoomLevel(Math.max(50, useEditorStore.getState().zoomLevel - 10)); break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [inEditor, editor, handleSave, handleSaveAs, handleNewScreenplay, handlePrint, isCollabGuest, setSearchOpen, setGoToPageOpen, setZoomLevel, setSpellModalOpen, setGrammarModalOpen]);

  // ── Command palette (issue #634) ──
  const openPalette = useCallback(() => {
    paletteFromScript.current = !!editor?.isFocused;
    setPaletteOpen(true);
  }, [editor]);

  // The phone's Commands button, and Share and Settings in its More list.
  const [phoneShareOpen, setPhoneShareOpen] = useState(false);
  useEffect(() => {
    const onCommand = (e: Event) => {
      const command = (e as CustomEvent<AppCommand>).detail;
      if (command === 'command-palette') openPalette();
      else if (command === 'share') setPhoneShareOpen(true);
      else if (command === 'settings') goToSettings();
    };
    window.addEventListener(APP_COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(APP_COMMAND_EVENT, onCommand);
  }, [openPalette, goToSettings]);

  // On the window, so everything nearer the script has had the key first: a
  // macro, the element menu or an add-on using the same keys keeps them.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const command = commandForSpec(shortcutFromEvent(e), PALETTE_SHORTCUT_COMMANDS, useSettingsStore.getState().shortcutOverrides);
      if (command !== 'command-palette') return;
      // From a panel's own window: the search box would open here, with the keyboard still there.
      if (isForwardedShortcut(e)) return;
      e.preventDefault();
      if (paletteOpen) setPaletteOpen(false);
      // Not over another dialog, which the command would run behind.
      else if (modalPortalContainer() === document.body) openPalette();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [paletteOpen, openPalette]);

  const runPaletteCommand = ({ item }: PaletteCommand) => {
    // Gone before the command runs, and the script focused again, so the
    // command finds the selection as it would from the menu.
    flushSync(() => setPaletteOpen(false));
    if (paletteFromScript.current && editor && !editor.isDestroyed) editor.view.focus();
    item.action?.();
  };

  /** Every menu command, and the pages of Settings, which no menu lists. */
  const paletteCommands = (): PaletteCommand[] => {
    const settings = t('menu:tools.systemSettings').replace(/(…|\.\.\.)$/, '');
    const pages = ([
      ['appearance', t('settings:nav.appearance')], ['shortcuts', t('settings:shortcuts.title')],
      ['accessibility', t('a11y:settings.title')], ['saving', t('settings:nav.saving')],
    ] as const).map(([page, label]): PaletteCommand => ({
      id: `settings-${page}`, label, path: [settings],
      item: { label, icon: <FaCog />, action: () => { void leaveEditor(() => navigate(`/settings#${page}`, { state: { fromScript: inEditor } })); } },
    }));
    return [...withFormerPaths(collectCommands([...menus, helpMenu]), inEditor ? collectCommands(definedMenus) : []), ...pages];
  };

  const handleExportDocx = useCallback(async () => {
    if (!editor) return;
    try {
      const store = useEditorStore.getState();
      await downloadDocx(exportJSON(editor), documentTitle, pageLayout, {
        footnotes: buildExportFootnotePlan(exportJSON(editor), pageLayout, store.notes, store.generalNotes),
        documentTitle: store.documentTitle,
        revisionSettings: store.revisionSettings,
        revisionColor: store.revisionMode ? store.revisionColor : '',
        documentFont: store.fontFamily,
        // So `{pages}` matches what the editor and the PDF report, rather than
        // Word's NUMPAGES, which counts the title page.
        scriptPageCount: store.pageCount,
        includeTitlePage: store.includeTitlePageInOutput,
        elementNumbersVisible: store.elementNumbersVisible,
        sceneNumbersVisible: store.sceneNumbersVisible,
        // Settings → Word export: Word's own highlights unless the writer
        // asked for exact colours (#226).
        exactHighlights: useSettingsStore.getState().docxExactHighlights,
      });
    } catch (err) {
      console.error('Word export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, pageLayout]);

  const handleExportOdt = useCallback(async () => {
    if (!editor) return;
    try {
      const store = useEditorStore.getState();
      await exportOdt(exportJSON(editor), documentTitle, pageLayout, {
        documentTitle: store.documentTitle,
        revisionColor: store.revisionMode ? store.revisionColor : '',
        documentFont: store.fontFamily,
        scriptPageCount: store.pageCount,
        includeTitlePage: store.includeTitlePageInOutput,
        elementNumbersVisible: store.elementNumbersVisible,
        sceneNumbersVisible: store.sceneNumbersVisible,
      });
    } catch (err) {
      console.error('OpenDocument export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, pageLayout]);

  // ── Backups ────────────────────────────────────────────────────────────
  // "Back Up Now" writes a snapshot into the configured folder immediately,
  // with no dialog. That is what makes it different from File → Export →
  // .odraft: Export is "give me a file to send somewhere", Back Up Now is "pin
  // this moment in my safety net". Same bytes, different lifecycle — manual
  // snapshots are never pruned by the retention limit.
  const backUpNow = useCallback(async () => {
    const content = buildSaveContent();
    if (!content) return;
    try {
      const store = useEditorStore.getState();
      const result = await writeSnapshot({
        content,
        title: store.documentTitle || 'Untitled',
        projectId: currentProject?.id ?? null,
        scriptId: currentScriptId ?? null,
        projectTitle: currentProject?.name,
        kind: 'manual',
      });
      // A successful manual backup also clears a paused scheduler — the user
      // has just demonstrated the folder works.
      useBackupStatusStore.getState().resume();
      showToast(t('menu:toasts.backedUp', { filename: result.filename }), 'success');
    } catch (err) {
      const reason = describeBackupError(err instanceof Error ? err.message : String(err));
      showToast(t('menu:toasts.backupFailed', { reason }), 'error');
    }
  }, [buildSaveContent, currentProject, currentScriptId]);

  const handleBackupNow = useCallback(() => {
    if (!backupsAvailable()) {
      setBackupFolderPrompt('backup');
      return;
    }
    void backUpNow();
  }, [backUpNow]);

  const openBackupFolder = useCallback(async () => {
    const folder = useSettingsStore.getState().backupFolder;
    if (!folder) return;
    try {
      // The Documents default is only created by the first backup; make it
      // now so opening it straight after choosing it works.
      if (isDesktopTauri()) {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('ensure_dir', { path: folder });
      }
      await revealSnapshot(folder);
    } catch (err) {
      console.error('[backup] could not open the backup folder:', err);
      showToast(t('menu:toasts.openBackupFolderFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, []);

  const handleOpenBackupFolder = useCallback(() => {
    if (!useSettingsStore.getState().backupFolder) {
      setBackupFolderPrompt('open');
      return;
    }
    void openBackupFolder();
  }, [openBackupFolder]);

  const handleExportOdraft = useCallback(async () => {
    if (!editor) return;
    try {
      const store = useEditorStore.getState();
      const meta = {
        id: '', title: documentTitle, author: '', format: 'json',
        created_at: '', updated_at: '', page_count: store.pageCount,
        size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
      };
      // Must be the full save payload, not the bare editor JSON: the latter
      // drops notes, tags, beats, character profiles and every other
      // `_`-prefixed store key, so the exported file could never restore the
      // script it came from.
      const saved = buildSaveContent();
      if (!saved) return;
      const content = exportedContent(saved);
      // A document with no project keeps its images in the scratch store, so
      // they have to be packed into the file explicitly. They used to travel
      // (as base64) simply by being inside the document; without this they
      // would silently vanish from the export.
      const packed = currentProject ? null : await packScratchAssets(content);
      await downloadOdraft(meta, content, {
        projectId: currentProject?.id ?? null,
        scriptId: currentScriptId ?? null,
        projectTitle: currentProject?.name,
        ...(packed ? { assets: packed.assets, assetsOmitted: packed.truncated } : {}),
      });
    } catch (err) {
      console.error('OpenDraft export failed:', err);
      showToast(t('menu:toasts.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, documentTitle, buildSaveContent, currentProject, currentScriptId]);

  // The menu the pointer opened by moving onto its trigger while another was
  // open. The click that follows on the same trigger leaves it open, rather
  // than closing what the writer is reaching for.
  const openedByHover = useRef<string | null>(null);
  const handleMenuClick = (label: string) => {
    const keepOpen = openedByHover.current === label;
    openedByHover.current = null;
    setActiveMenu((prev) => (prev === label && !keepOpen ? null : label));
    setOpenSubmenu(null);
  };
  const handleMenuHover = (label: string) => {
    if (!activeMenu || activeMenu === label) return;
    openedByHover.current = label;
    setActiveMenu(label);
    setOpenSubmenu(null);
  };
  const handleMenuLeave = (label: string) => {
    if (openedByHover.current === label) openedByHover.current = null;
  };

  /**
   * Keep the writer's selection where it is while they reach for a menu.
   *
   * Pressing a menu moves focus out of the editor by default. On iPadOS that
   * costs the selection twice over: the highlight stops being painted, and —
   * the part this fixes — WebKit collapses the DOM selection on the way out,
   * ProseMirror's observer syncs the collapse into its own state, and the
   * caret comes back somewhere other than where the writer left it. A menu
   * that does not take focus leaves the selection exactly as it was.
   *
   * Same treatment as ElementPicker and SmartTypePopup: mousedown
   * rather than pointerdown, because preventing the pointer event suppresses
   * the click that follows it and the menu would stop responding at all.
   * Pointer interaction must not take focus; keyboard navigation opts in.
   *
   * It does not bring the highlight back — an unfocused view paints none
   * regardless, which is what SelectionHandles' bands are for.
   */
  const keepEditorSelection = (e: React.MouseEvent) => e.preventDefault();

  const handleItemClick = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.disabled && item.action) {
      item.action();
    }
    setActiveMenu(null);
    setOpenSubmenu(null);
  };

  /**
   * Which submenu is open, as a path of labels rather than a single one.
   *
   * Submenus nest more than one deep (Format ▸ AV Script ▸ Columns ▸ Column
   * Width ▸ Video), so "the open submenu" is a trail, not a label: opening the
   * innermost one has to leave every ancestor open behind it. The separator is
   * a unit separator so no menu label can ever collide with it.
   */
  const SUBMENU_SEP = '\u241F';
  const submenuPath = (parentPath: string, label: string) =>
    parentPath ? `${parentPath}${SUBMENU_SEP}${label}` : label;
  /** True when `path`'s submenu is on the open trail — itself or an ancestor
   *  of whatever is open. */
  const isSubmenuOpen = (path: string) =>
    openSubmenu === path || (openSubmenu != null && openSubmenu.startsWith(path + SUBMENU_SEP));

  /**
   * Mouse hover moves the open trail to `next`, as desktop menus do.
   *
   * Going deeper — into the open submenu, or opening one when none is open —
   * happens at once. Leaving an open submenu for another row waits a moment
   * and is called off if the pointer reaches the submenu meanwhile: the
   * straight line from a row to its flyout crosses the rows below it, and
   * without the wait that diagonal opened the next row's submenu instead (or
   * closed this one) on the way. No pointerleave, to avoid layout shift.
   */
  const SUBMENU_SWITCH_DELAY_MS = 250;
  const hoverTimer = useRef<number | undefined>(undefined);
  const openSubmenuNow = useRef<string | null>(null);
  openSubmenuNow.current = openSubmenu;
  const cancelHover = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
  };
  const hoverTo = (next: string | null) => {
    cancelHover();
    const current = openSubmenuNow.current;
    if (current == null || next === current || (next != null && next.startsWith(current + SUBMENU_SEP))) {
      setOpenSubmenu(next);
      return;
    }
    hoverTimer.current = window.setTimeout(() => {
      hoverTimer.current = undefined;
      setOpenSubmenu(next);
    }, SUBMENU_SWITCH_DELAY_MS);
  };
  // A pending switch never outlives the menu it was meant for.
  useEffect(() => cancelHover, [activeMenu]);
  const handleSubmenuPointerEnter = (path: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') hoverTo(path);
  };
  /** Hovering a plain row closes anything open *below* its own level, and
   *  leaves its ancestors alone — at depth 0 that is the old "close all". */
  const handleItemPointerEnter = (parentPath: string, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') hoverTo(parentPath || null);
  };
  // Touch: tap toggles submenu (mobile) — closing falls back to the parent
  // level so a tap on an inner submenu does not dismiss the whole trail.
  const handleSubmenuTouchEnd = (parentPath: string, path: string, e: React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOpenSubmenu((prev) => (prev === path || (prev != null && prev.startsWith(path + SUBMENU_SEP))
      ? (parentPath || null)
      : path));
  };

  /**
   * Place an open submenu, pinned to the viewport rather than to its parent.
   *
   * Fixed, not absolute, because the dropdown itself scrolls when it is taller
   * than the window (see `dropdownPos.maxHeight`): an absolutely positioned
   * flyout sitting outside its scroll container's padding box gets clipped
   * away entirely. Fixed coordinates leave the scroll container behind, which
   * also lets a deep submenu open past the bottom of a short window.
   *
   * Measured after clearing the previous placement, so a submenu that fits
   * only *because* it was flipped last render does not read as fitting and
   * flip back on the render after — easy to hit three levels deep, where every
   * level shifts another 240px right.
   *
   * Below the mobile breakpoint submenus render inline (`position: static`),
   * so there is nothing to place and inline coordinates would break the
   * stacked layout.
   */
  const positionSubmenu = useCallback((el: HTMLElement) => {
    // The row that owns it: its parent when inline, found by id when the
    // flyout is drawn in the dropdown's frame.
    const row = (el.dataset.menuOwner && document.getElementById(el.dataset.menuOwner)) || el.parentElement;
    if (!row) return;
    if (window.matchMedia('(max-width: 768px)').matches) {
      el.style.position = '';
      el.style.left = '';
      el.style.top = '';
      el.style.maxHeight = '';
      return;
    }
    el.style.position = 'fixed';
    el.style.left = '0px';
    el.style.top = '0px';
    // The on-screen keyboard is not room for it either.
    const visible = Math.min(window.innerHeight, parseFloat(document.documentElement.style.getPropertyValue('--vv-height')) || Infinity);
    el.style.maxHeight = `${Math.max(120, visible - 16)}px`;
    const anchor = row.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    // Prefer the reading direction, then flip when the flyout would leave
    // the viewport.
    const rtl = getComputedStyle(row).direction === 'rtl';
    let left = rtl ? anchor.left - box.width : anchor.right;
    if (rtl ? left < 8 : left + box.width > window.innerWidth - 8) left = rtl ? anchor.right : anchor.left - box.width;
    // Top-aligned with the row, lifted just enough to stay on screen.
    let top = anchor.top - 4;
    if (top + box.height > visible - 8) top = visible - 8 - box.height;
    el.style.left = `${Math.max(8, left)}px`;
    el.style.top = `${Math.max(8, top)}px`;
  }, []);

  // An open menu survives a resize/fold. Reapply or clear the flyout styles
  // when crossing the same breakpoint used by the inline-submenu CSS. A
  // flyout is fixed, so scrolling a long menu (or a long submenu) would leave
  // it behind its row; follow the row instead.
  useEffect(() => {
    if (!openSubmenu) return;
    const reposition = () => document.querySelectorAll<HTMLElement>('.menu-submenu.submenu-visible').forEach(positionSubmenu);
    const frame = dropdownRef.current;
    window.addEventListener('resize', reposition);
    frame?.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      frame?.removeEventListener('scroll', reposition, true);
    };
  }, [openSubmenu, positionSubmenu]);

  /**
   * One dropdown row, at any depth.
   *
   * Recursive because submenus nest: the old renderer drew exactly two levels,
   * so an item with children *inside* a submenu (Column Width, Frame Aspect
   * Ratio) rendered as a row with no arrow and no action — a dead end.
   */
  const renderMenuNode = (item: MenuItem, parentPath: string, index: number, indexPath = String(index)): React.ReactNode => {
    const id = `${menuId}-${activeMenu}-${indexPath}`;
    const label = item.label.replace(/^✓\s*/, '');
    if (item.separator) {
      return (
        <div
          key={`sep-${index}`}
          role="separator"
          className="menu-separator"
          onPointerEnter={(e) => handleItemPointerEnter(parentPath, e)}
        />
      );
    }
    if (item.heading) {
      return (
        <div key={`heading-${index}`} role="presentation" className="menu-heading"
          onPointerEnter={(e) => handleItemPointerEnter(parentPath, e)}>{item.label}</div>
      );
    }
    if (item.children && item.children.length > 0) {
      const path = submenuPath(parentPath, item.label);
      const open = isSubmenuOpen(path);
      const submenuId = `${id}-submenu`;
      const flyout = !inlineSubmenus && flyoutHost != null;
      // Flyouts are siblings in the frame, in no useful DOM order (React
      // places a nested portal before its parent's), so stack them by depth:
      // a deeper level is always drawn over the one it came from, as it was
      // when each submenu sat inside its row.
      const depth = path.split(SUBMENU_SEP).length;
      const submenu = (
        <div
          id={submenuId}
          role="menu"
          aria-labelledby={id}
          data-menu-owner={id}
          hidden={!open}
          className={`menu-submenu ${open ? 'submenu-visible' : ''}`}
          style={flyout ? { zIndex: depth } : undefined}
          ref={(el) => { if (el && open) positionSubmenu(el); }}
        >
          {renderMenuNodes(item.children, path, label, indexPath)}
        </div>
      );
      return (
        // Never marked `disabled` here: the class kills pointer events, and a
        // parent that cannot be opened hides its children instead of
        // explaining them. Leaves carry the disabled state and the hint.
        <div
          key={id}
          id={id}
          role="menuitem"
          tabIndex={-1}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={submenuId}
          // Drawn in the dropdown's frame, the submenu is no longer this
          // row's DOM child; keep it the row's child for assistive tech.
          aria-owns={flyout ? submenuId : undefined}
          data-menu-path={path}
          data-menu-parent={parentPath}
          onKeyDown={(e) => { cancelHover(); keyboard.onItemKeyDown(e); }}
          onFocus={keyboard.onItemFocus}
          className={`menu-dropdown-item has-children ${open ? 'submenu-open' : ''}`}
          title={item.title}
          onPointerEnter={(e) => handleSubmenuPointerEnter(path, e)}
          onTouchEnd={(e) => handleSubmenuTouchEnd(parentPath, path, e)}
          // A click opens the submenu, and never closes it. The usual way
          // there is a hover that has already opened it, and a click that
          // toggled shut what the writer was reaching for. Touch (above) and
          // the keyboard handle their own opening and closing.
          onClick={(e) => {
            e.stopPropagation();
            cancelHover();
            setOpenSubmenu(path);
          }}
        >
          {item.icon && <span className="menu-dropdown-icon">{item.icon}</span>}
          <span>{item.checked ? `✓ ${label}` : item.label}</span>
          <span className="menu-submenu-arrow">{open ? '\u25BE' : '\u25B8'}</span>
          {flyout ? createPortal(submenu, flyoutHost) : submenu}
        </div>
      );
    }
    return (
      <div
        key={id}
        id={id}
        role={item.checked == null ? 'menuitem' : item.radio ? 'menuitemradio' : 'menuitemcheckbox'}
        tabIndex={-1}
        aria-label={label}
        aria-keyshortcuts={menuKeyShortcuts(item.shortcut)}
        aria-disabled={item.disabled || undefined}
        aria-checked={item.checked}
        onKeyDown={keyboard.onItemKeyDown}
        onFocus={keyboard.onItemFocus}
        className={`menu-dropdown-item ${item.disabled ? 'disabled' : ''}`}
        title={item.title}
        onPointerEnter={(e) => handleItemPointerEnter(parentPath, e)}
        onTouchEnd={(e) => e.stopPropagation()}
        onClick={(e) => handleItemClick(item, e)}
      >
        {item.icon && <span className="menu-dropdown-icon">{item.icon}</span>}
        <span>{item.checked ? `✓ ${label}` : item.label}</span>
        {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
      </div>
    );
  };

  // Keep each contiguous set of exclusive choices separate from ordinary
  // commands, without changing its menu indices or pointer layout.
  const renderMenuNodes = (items: MenuItem[], parentPath: string, groupLabel: string, prefix = ''): React.ReactNode[] => {
    const result: React.ReactNode[] = [];
    for (let i = 0; i < items.length;) {
      const indexPath = (index: number) => prefix ? `${prefix}-${index}` : String(index);
      if (items[i].radio && items[i].checked != null && !items[i].children) {
        const start = i;
        const group: React.ReactNode[] = [];
        while (i < items.length && items[i].radio && items[i].checked != null && !items[i].children) {
          group.push(renderMenuNode(items[i], parentPath, i, indexPath(i)));
          i++;
        }
        result.push(<div key={`group-${indexPath(start)}`} role="group" aria-label={groupLabel}>{group}</div>);
      } else {
        result.push(renderMenuNode(items[i], parentPath, i, indexPath(i)));
        i++;
      }
    }
    return result;
  };

  const foldState = useFoldState();
  const statisticsOpen = useEditorStore(state => state.statisticsOpen);
  const automaticCompanion = foldCompanionPlacement(foldState) !== null;
  const companion = companionView({ outlineOpen, beatBoardOpen, indexCardsOpen,
    statisticsOpen, splitScreenOpen, splitScreenPane }, false);
  const splitShown = splitScreenOpen || (automaticCompanion && companion.pane !== null);
  const shownPane = automaticCompanion ? companion.pane : splitScreenPane;
  const closeSplit = () => {
    if (splitScreenOpen) toggleSplitScreen();
    else if (automaticCompanion && companion.main) {
      if (companion.pane === 'outline') toggleOutline();
      else if (companion.pane === 'beat-board') toggleBeatBoard();
      else toggleIndexCards();
    }
  };

  // File's opening commands: the whole of File on the project screens.
  const openingItems: MenuItem[] = [
    {
      icon: <FaPlus />,
      // "Script", not "Screenplay": this opens the format picker, where the
      // choice includes Stage Play, Radio Play, AV Script and two TV
      // formats. Only one of the six is a screenplay. "Script" is already
      // the app's word for the general thing — Script Notes, Script
      // Statistics, Script Format Preferences.
      id: 'file.newScript', label: t('menu:file.newScript'),
      shortcut: inEditor ? keyFor('new-script') : undefined,
      disabled: isCollabGuest,
      action: fileCommand('new-script'),
    },
    ...(canOpenWindow ? [{
      icon: <FaFile />,
      id: 'file.newWindow', label: t('menu:file.newWindow'),
      action: async () => {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          await invoke('open_new_window');
        } catch (err) {
          showToast(t('menu:toasts.newWindowFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
        }
      },
    }] : []),
    { separator: true, label: '' },
    {
      icon: <FaFileImport />, id: 'file.import', label: t('menu:file.import'),
      children: [
        // Every format the picker takes, so Highland, WriterDuet, Celtx and
        // StudioBinder are found here rather than guessed at.
        { icon: <FaFileCode />, id: 'file.scriptFile', label: t('menu:file.scriptFile'), action: fileCommand('import-script'), disabled: isCollabGuest },
        { icon: <FaFileWord />, label: 'Microsoft Word (.docx)…', action: fileCommand('import-docx'), disabled: isCollabGuest }, // i18n-ignore: format / brand name
        { separator: true, label: '' },
        { icon: <FaFileExcel />, id: 'file.avDocument', label: t('menu:file.avDocument'), action: fileCommand('import-av'), disabled: isCollabGuest },
        // Into the open script, not a new one: a reader's marks on a PDF of it.
        ...(inEditor ? [{
          icon: <FaStickyNote />,
          id: 'file.notesFromPdf', label: t('menu:file.notesFromPdf'),
          action: () => setPdfNotesOpen(true),
          disabled: !editor?.isEditable,
        }, {
          icon: <FaStickyNote />,
          id: 'file.notesFromLetter', label: t('menu:file.notesFromLetter'),
          action: () => useEditorStore.getState().setNotesRoundsView('letter'),
          disabled: !editor?.isEditable,
        }] : []),
        ...(!inEditor && importItems && importItems.length > 0 ? [{ separator: true, label: '' }, ...importItems] : []),
      ],
    },
    // Opens the library — projects and scripts held by OpenDraft, on this
    // device or in the cloud. Deliberately NOT "Open File…", which would sit
    // directly above "Open from Files…" and claim the very thing that item
    // does. Naming the object rather than the source keeps the common action
    // short and lets the qualified one below carry the explanation.
    { icon: <FaFolderOpen />, id: 'file.openScript', label: t('menu:file.openScript'), action: fileCommand('open-script'), disabled: isCollabGuest },
    // Mobile only: edit a screenplay where it lives — Files/iCloud/Dropbox
    // on iOS, the Storage Access Framework on Android — instead of
    // importing a copy and exporting it back afterwards.
    ...(supportsOpenInPlace() ? [{
      icon: <FaFolderOpen />,
      // "Files" is the app on iOS and Android; on desktop the same action
      // is just opening a file from disk.
      id: 'file.openFile',
      label: isDesktopTauri() ? t('menu:file.openFileFromDisk') : t('menu:file.openFromFiles'),
      action: fileCommand('open-file'),
      disabled: isCollabGuest,
    }] : []),
    // Desktop: a folder of screenplay files becomes a project that keeps
    // saving to them (issue #135).
    ...(isDesktopTauri() ? [{
      icon: <FaFolderOpen />,
      id: 'file.openFolderAsProject', label: t('menu:file.openFolderAsProject'),
      action: () => { void handleOpenFolderAsProject(); },
      disabled: isCollabGuest,
    }] : []),
  ];

  const fileMenu: MenuSection = {
    id: 'File',
    label: t('menu:file.file'),
    items: inEditor ? [
      ...openingItems,
      // Also under Tools, where it has always been — but File is where people
      // look for their files, and a reviewer could not find delete at all.
      { icon: <FaProjectDiagram />, id: 'file.manageProjects', label: t('menu:file.manageProjects'), action: goToProjects, disabled: isCollabGuest },
      {
        // "Close Script", not "Close": the menu bar lives inside the window on
        // touch platforms, with no window chrome around it to make plain
        // "Close" mean the document rather than the app (issue #78). Naming
        // the script removes that reading entirely. Named the same way on
        // every platform — one label set is easier to document and support
        // than one that changes per device.
        icon: <FaTimes />,
        id: 'file.closeScript', label: t('menu:file.closeScript'),
        action: handleCloseDocument,
        disabled: isCollabGuest,
      },
      // Both Save items name their destination when the two differ. A
      // document opened in place has an origin file, so ⌘S overwrites it while
      // Save As still files a copy in the library and never touches it — the
      // one moment where saying where each one goes actually matters. With no
      // origin both go to the library, so the qualifier would be noise.
      {
        icon: <FaSave />,
        id: 'file.save',
        label: hasFileOrigin ? t('menu:file.saveToFile') : t('menu:file.saveScript'),
        shortcut: keyFor('save'),
        action: handleSave,
        disabled: isCollabGuest,
      },
      {
        icon: <FaSave />,
        id: 'file.saveAs',
        label: hasFileOrigin ? t('menu:file.saveToLibraryAs') : t('menu:file.saveScriptAs'),
        shortcut: keyFor('save-as'),
        action: handleSaveAs,
        disabled: isCollabGuest,
      },
      // Desktop: keep the script in a file of the writer's choosing — on a
      // RAID, a network share, a project's own folder (issue #135).
      ...(isDesktopTauri() ? [{
        icon: <FaSave />,
        id: 'file.saveToFileAs', label: t('menu:file.saveToFileAs'),
        action: () => { void handleSaveToFileAs(); },
        disabled: isCollabGuest,
      }] : []),
      { separator: true, label: '' },
      // On its own, away from Close and Save, and confirmed by typing the
      // script's name.
      {
        icon: <FaTrashAlt />,
        id: 'file.deleteScript', label: t('menu:file.deleteScript'),
        action: () => { void handleOpenDeleteScript(); },
        disabled: !canDeleteScript,
        title: canDeleteScript ? undefined : hasFileOrigin
          ? t('menu:file.deleteScriptTipFromDisk')
          : t('menu:file.deleteScriptTipUnsaved'),
      },
      { separator: true, label: '' },
      {
        icon: <FaFileExport />, id: 'file.export', label: t('menu:file.export'),
        children: [
          {
            icon: <FaFilePdf />, label: 'PDF', // i18n-ignore: format / brand name
            children: [
              { icon: <FaFilePdf />, label: 'PDF…', action: handleExportPDF }, // i18n-ignore: format / brand name
              {
                icon: <FaFilePdf />, id: 'file.pdfRevisedPagesOnly', label: t('menu:file.pdfRevisedPagesOnly'), action: handleExportRevisedPDF,
                title: t('menu:file.pdfRevisedPagesOnlyTip'),
              },
              {
                icon: <FaUserShield />, id: 'file.pdfWithWatermarkOrPassword', label: t('menu:file.pdfWithWatermarkOrPassword'), action: () => setPdfSecurityOpen(true),
                title: t('menu:file.pdfWithWatermarkOrPasswordTip'),
                disabled: !editor,
              },
              {
                icon: <FaFileContract />, id: 'file.sidesSelectedPages', label: t('menu:file.sidesSelectedPages'),
                title: t('menu:file.sidesSelectedPagesTip'),
                action: () => { if (editor) { setSidesIntent('export'); setSidesDoc(exportJSON(editor)); } },
                disabled: !editor,
              },
            ],
          },
          {
            icon: <FaFileAlt />, id: 'file.exportScriptFile', label: t('menu:file.exportScriptFile'),
            children: [
              { icon: <FaFileCode />, label: 'Final Draft (.fdx)', action: handleExportFDX, disabled: isCollabGuest }, // i18n-ignore: format / brand name
              { icon: <FaFileAlt />, label: 'Fountain (.fountain)', action: handleExportFountain, disabled: isCollabGuest }, // i18n-ignore: format / brand name
              { icon: <FaFileCode />, label: 'Fade In (.fadein)', action: handleExportFadeIn, disabled: isCollabGuest }, // i18n-ignore: format / brand name
              { icon: <FaFileWord />, label: 'Microsoft Word (.docx)', action: handleExportDocx }, // i18n-ignore: format / brand name
              { icon: <FaFileAlt />, label: 'OpenDocument Text (.odt)', action: handleExportOdt }, // i18n-ignore: format name
              { icon: <FaFile />, label: 'OpenDraft (.odraft)', action: handleExportOdraft, disabled: isCollabGuest }, // i18n-ignore: format / brand name
              { icon: <FaFileAlt />, id: 'file.exportPlainText', label: t('menu:file.exportPlainText'), action: () => { void handleExportText('txt'); }, disabled: isCollabGuest },
              { icon: <FaFileCode />, id: 'file.exportWebPage', label: t('menu:file.exportWebPage'), action: () => { void handleExportText('html'); }, disabled: isCollabGuest },
            ],
          },
          // A novel written in the Manuscript format, published as a book.
          ...(activeTemplate.id === MANUSCRIPT_ID || activeTemplate.scriptTypeGroup === 'Prose' ? [{
            icon: <FaBook />, id: 'file.exportBookGroup', label: t('menu:file.exportBookGroup'),
            children: [
              {
                icon: <FaBook />, id: 'file.exportBook', label: t('menu:file.exportBook'), title: t('menu:file.exportBookTip'),
                action: () => { if (editor) setBookDoc(exportJSON(editor)); },
                disabled: !editor || isCollabGuest,
              },
              {
                icon: <FaRss />, id: 'file.serialChapters', label: t('menu:file.serialChapters'), title: t('menu:file.serialChaptersTip'),
                action: () => { if (editor) setSerialDoc(exportJSON(editor)); },
                disabled: !editor || isCollabGuest,
              },
              {
                icon: <FaMicrophoneAlt />, id: 'file.narrationScript', label: t('menu:file.narrationScript'), title: t('menu:file.narrationScriptTip'),
                action: () => { if (editor) setNarrationDoc(exportJSON(editor)); },
                disabled: !editor || isCollabGuest,
              },
              {
                icon: <FaBarcode />, id: 'file.bookDetails', label: t('menu:file.bookDetails'), title: t('menu:file.bookDetailsTip'),
                action: () => { if (editor) setBookDetailsDoc(exportJSON(editor)); },
                disabled: !editor || isCollabGuest,
              },
              {
                icon: <FaPrint />, id: 'file.printCheck', label: t('menu:file.printCheck'), title: t('menu:file.printCheckTip'),
                action: () => setPrintCheckOpen(true),
              },
              {
                icon: <FaClipboardList />, id: 'file.kdpAi', label: t('menu:file.kdpAi'), title: t('menu:file.kdpAiTip'),
                action: () => setKdpAiOpen(true),
                disabled: !editor || isCollabGuest,
              },
            ],
          }] : []),
          // Podcasts, radio plays and the BBC radio formats.
          ...(isAudioOnlyTemplate(activeTemplate) ? [{
            icon: <FaPodcast />, id: 'file.podcastExport', label: t('menu:file.podcastExport'), title: t('menu:file.podcastExportTip'),
            action: () => { if (editor) setPodcastDoc(exportJSON(editor)); },
            disabled: !editor || isCollabGuest,
          }] : []),
          { separator: true, label: '' },
          {
            icon: <FaListUl />, id: 'file.exportStory', label: t('menu:file.exportStory'),
            children: [
              {
                icon: <FaListUl />, id: 'file.exportOutline', label: t('menu:file.exportOutline'),
                title: t('menu:file.exportOutlineTip'),
                action: () => setStoryExport('outline'),
                disabled: !editor,
              },
              {
                icon: <FaColumns />, id: 'file.exportBeatBoard', label: t('menu:file.exportBeatBoard'),
                title: t('menu:file.exportBeatBoardTip'),
                action: () => setStoryExport('beatBoard'),
                disabled: !editor,
              },
              {
                icon: <FaThLarge />, id: 'file.exportIndexCards', label: t('menu:file.exportIndexCards'),
                title: t('menu:file.exportIndexCardsTip'),
                action: () => setStoryExport('indexCards'),
                disabled: !editor,
              },
              {
                icon: <FaClipboardList />, id: 'file.exportBreakdownSheets', label: t('menu:file.exportBreakdownSheets'),
                title: t('menu:file.exportBreakdownSheetsTip'),
                action: () => { void handleExportBreakdownSheets(); },
                disabled: !editor,
              },
              {
                icon: <FaCalendarAlt />, id: 'file.exportScheduling', label: t('menu:file.exportScheduling'),
                title: t('menu:file.exportSchedulingTip'),
                action: () => { void handleExportScheduling(); },
                disabled: !editor,
              },
              {
                icon: <FaUsers />, id: 'file.distributionList', label: t('menu:file.distributionList'),
                title: t('menu:file.distributionListTip'),
                action: () => setDistributionOpen(true),
                disabled: !editor,
              },
            ],
          },
          {
            icon: <FaBullhorn />, id: 'file.exportSubmissions', label: t('menu:file.exportSubmissions'),
            children: [
              {
                icon: <FaFileContract />, id: 'file.exportSubmission', label: t('menu:file.exportSubmission'),
                title: t('menu:file.exportSubmissionTip'),
                action: () => {
                  if (!editor) return;
                  // Paginated as it is sent: without suggestions, or the notes a reading copy leaves out.
                  const doc = exportJSON(editor);
                  const pagination = computeBreaks(editor.schema.nodeFromJSON(doc), useEditorStore.getState().pageLayout, activeTemplateHints());
                  setSubmission({ doc, pages: pagination.pageCount, pageEnds: pageEndBlocks(pagination) });
                },
                disabled: !editor,
              },
              {
                icon: <FaBullhorn />, id: 'file.exportPitch', label: t('menu:file.exportPitch'),
                title: t('menu:file.exportPitchTip'),
                action: () => {
                  if (!editor) return;
                  const pages = computeBreaks(editor.state.doc, useEditorStore.getState().pageLayout, activeTemplateHints()).pageCount;
                  setPitch({ doc: exportJSON(editor), pages, canKeep: editor.isEditable && !suggesting });
                },
                disabled: !editor,
              },
              {
                icon: <FaMicrophone />, id: 'file.exportPitchScript', label: t('menu:file.exportPitchScript'),
                title: t('menu:file.exportPitchScriptTip'),
                action: () => {
                  if (!editor) return;
                  const pages = computeBreaks(editor.state.doc, useEditorStore.getState().pageLayout, activeTemplateHints()).pageCount;
                  setPitchScript({ doc: exportJSON(editor), pages, canKeep: editor.isEditable && !suggesting });
                },
                disabled: !editor,
              },
              {
                icon: <FaClipboardCheck />, id: 'file.exportCoverage', label: t('menu:file.exportCoverage'),
                title: t('menu:file.exportCoverageTip'),
                action: () => {
                  if (!editor) return;
                  const pages = computeBreaks(editor.state.doc, useEditorStore.getState().pageLayout, activeTemplateHints()).pageCount;
                  setCoverage({ doc: exportJSON(editor), pages, canKeep: editor.isEditable && !suggesting });
                },
                disabled: !editor,
              },
              {
                icon: <FaCopyright />, id: 'file.exportRights', label: t('menu:file.exportRights'),
                title: t('menu:file.exportRightsTip'),
                action: () => { if (editor) setRightsDoc(exportJSON(editor)); },
                disabled: !editor,
              },
            ],
          },
          {
            icon: <FaClosedCaptioning />, id: 'file.captionsMenu', label: t('menu:file.captionsMenu'),
            disabled: !editor,
            children: [
              {
                icon: <FaClosedCaptioning />, id: 'file.subtitlesSrt', label: t('menu:file.subtitlesSrt'),
                title: t('menu:file.subtitlesTip'),
                action: () => { void handleExportSubtitles('srt'); },
                disabled: !editor,
              },
              {
                icon: <FaClosedCaptioning />, id: 'file.subtitlesVtt', label: t('menu:file.subtitlesVtt'),
                title: t('menu:file.subtitlesTip'),
                action: () => { void handleExportSubtitles('vtt'); },
                disabled: !editor,
              },
              { separator: true, label: '' },
              {
                icon: <FaClosedCaptioning />, id: 'file.sdhSrt', label: t('menu:file.sdhSrt'),
                title: t('menu:file.sdhTip'),
                action: () => { void handleExportSubtitles('srt', true); },
                disabled: !editor,
              },
              {
                icon: <FaClosedCaptioning />, id: 'file.sdhVtt', label: t('menu:file.sdhVtt'),
                title: t('menu:file.sdhTip'),
                action: () => { void handleExportSubtitles('vtt', true); },
                disabled: !editor,
              },
              { separator: true, label: '' },
              {
                icon: <FaAudioDescription />, id: 'file.audioDescription', label: t('menu:file.audioDescription'),
                title: t('menu:file.audioDescriptionTip'),
                action: () => { void handleExportAudioDescription(); },
                disabled: !editor || hasAv || isAudioOnlyTemplate(activeTemplate),
              },
              { separator: true, label: '' },
              {
                icon: <FaLanguage />, id: 'file.exportDubbing', label: t('menu:file.exportDubbing'),
                title: t('menu:file.exportDubbingTip'),
                action: () => { if (editor) setDubbing(exportJSON(editor)); },
                disabled: !editor,
              },
              {
                icon: <FaFileWord />, id: 'file.exportPostScript', label: t('menu:file.exportPostScript'),
                title: t('menu:file.exportPostScriptTip'),
                action: () => { if (editor) setPostScript(exportJSON(editor)); },
                disabled: !editor,
              },
            ],
          },
          // AV formats are offered only for documents that have an AV body —
          // a spreadsheet of a screenplay would be meaningless.
          ...(hasAv ? [{
            icon: <FaFileExcel />, id: 'file.exportAv', label: t('menu:format.avScript'),
            children: [
              { icon: <FaFileCode />, label: 'AV YAML (.yaml)', action: () => handleExportAv('yaml') }, // i18n-ignore: format / brand name
              { icon: <FaFileExcel />, id: 'file.avSpreadsheetXlsx', label: t('menu:file.avSpreadsheetXlsx'), action: () => handleExportAv('xlsx') },
              { icon: <FaFileCsv />, id: 'file.avSpreadsheetCsv', label: t('menu:file.avSpreadsheetCsv'), action: () => handleExportAv('csv') },
              { icon: <FaFileAlt />, id: 'file.avPlainText', label: t('menu:file.avPlainText'), action: () => handleExportAv('txt') },
            ],
          }] : []),
          // Formats plugins add, after the built-in ones.
          ...(pluginRegistry.getExporters().length > 0 ? [{
            icon: <FaPuzzlePiece />, id: 'settings.addOns.title', label: t('settings:addOns.title'),
            children: pluginRegistry.getExporters().map((exporter) => ({
              icon: <FaPuzzlePiece />,
              label: resolvePluginText(exporter.labelKey, exporter.label),
              action: () => { void handlePluginExport(exporter); },
              disabled: !editor,
            })),
          }] : []),
        ],
      },
      { separator: true, label: '' },
      {
        icon: <FaCodeBranch />, id: 'file.versions', label: t('menu:file.versions'),
        disabled: isCollabGuest,
        children: [
          { icon: <FaUpload />, id: 'file.checkIn', label: t('menu:file.checkIn'), action: handleCheckinOpen, disabled: isCollabGuest },
          { icon: <FaHistory />, id: 'file.versionHistory', label: t('menu:file.versionHistory'), action: () => setVersionHistoryOpen(true), disabled: isCollabGuest },
          { icon: <FaCodeBranch />, id: 'file.drafts', label: t('menu:file.drafts'), action: () => setDraftsOpen(true), disabled: !editor || isCollabGuest },
          { icon: <FaShareAlt />, id: 'file.readerCopies', label: t('menu:file.readerCopies'), action: () => setReaderCopiesOpen(true), disabled: !editor || isCollabGuest },
          { separator: true, label: '' },
          {
            icon: <FaExchangeAlt />,
            checked: trackChangesEnabled,
            label: trackChangesEnabled
              ? `\u2713 ${t('menu:file.trackChanges')}`
              : t('menu:file.trackChangesSinceCheckIn'),
            action: handleTrackChangesToggle,
          },
          { icon: <FaFileSignature />, id: 'file.compareWithVersion', label: t('menu:file.compareWithVersion'), action: () => setCompareVersionOpen(true) },
          { icon: <FaClone />, id: 'file.compareWithFile', label: t('menu:file.compareWithFile'), action: () => { void handleCompareWithFile(); }, disabled: !editor },
        ],
      },
      // App builds only: a browser tab has nothing that can hold on to a
      // folder across a reload. Omitted rather than disabled — a permanently
      // greyed submenu just invites bug reports.
      ...(isNativeApp() && ['macos', 'ios', 'android'].includes(nativeOS()) ? [{ icon: <FaHistory />, id: 'file.recoverOriginalFile', label: t('menu:file.recoverOriginalFile'), action: () => setSourceBackupOpen(true) }] : []),
      ...(backupsSupported() ? [
        { separator: true, label: '' },
        {
          icon: <FaArchive />, id: 'file.backups', label: t('menu:file.backups'),
          disabled: isCollabGuest,
          children: [
            { icon: <FaArchive />, id: 'file.backUpNow', label: t('menu:file.backUpNow'), action: handleBackupNow, disabled: isCollabGuest },
            { icon: <FaHistory />, id: 'file.recoverBackup', label: t('menu:file.recoverBackup'), action: () => setRecoverBackupOpen(true) },
            { separator: true, label: '' },
            // No mobile equivalent: neither platform lets an app open the
            // Files browser at a particular folder.
            ...(supportsRevealBackup() ? [
              { icon: <FaFolderOpen />, id: 'file.openBackupFolder', label: t('menu:file.openBackupFolder'), action: handleOpenBackupFolder },
            ] : []),
            { icon: <FaCog />, id: 'file.backupSettings', label: t('menu:file.backupSettings'), action: goToBackupSettings },
          ],
        },
      ] : []),
      { separator: true, label: '' },
      { icon: <FaCog />, id: 'file.pageSetup', label: t('menu:file.pageSetup'), action: () => setPageSetupOpen(true), disabled: !canEditDocumentFormat },
      // "Include Title Page" used to sit here. It moved to the Title Page
      // dialog (Format ▸ Title Page): a bare entry in a long File menu is not
      // where anyone looks for it — the writer who wants the title page kept
      // out of a PDF is the writer already looking at their title page.
      { icon: <FaPrint />, id: 'file.print', label: t('menu:file.print'), shortcut: keyFor('print'), action: () => { void handlePrint(); } },
      {
        icon: <FaPrint />, id: 'file.printSelectedPages', label: t('menu:file.printSelectedPages'),
        title: t('menu:file.printSelectedPagesTip'),
        action: () => { if (editor) { setSidesIntent('print'); setSidesDoc(exportJSON(editor)); } },
        disabled: !editor,
      },
    ] : [
      ...openingItems,
      ...(fileItems && fileItems.length > 0 ? [{ separator: true, label: '' }, ...fileItems] : []),
    ],
  };

  // Each command is defined in the menu 2.x had it in; arrangeMenus
  // (utils/menuPlan.ts) puts them in the menus the writer sees.
  const definedMenus: MenuSection[] = [
    fileMenu,
    {
      id: 'Edit',
      label: t('menu:edit.edit'),
      items: [
        { icon: <FaUndo />, id: 'edit.undo', label: t('menu:edit.undo'), shortcut: `${mod}Z`, action: () => { try { editor?.chain().focus().undo().run(); } catch {} } },
        { icon: <FaRedo />, id: 'edit.redo', label: t('menu:edit.redo'), shortcut: `⇧${mod}Z`, action: () => { try { editor?.chain().focus().redo().run(); } catch {} } },
        { separator: true, label: '' },
        { icon: <FaCut />, id: 'edit.cut', label: t('menu:edit.cut'), shortcut: `${mod}X`, action: handleCut, disabled: !editor },
        { icon: <FaCopy />, id: 'edit.copy', label: t('menu:edit.copy'), shortcut: `${mod}C`, action: handleCopy, disabled: !editor },
        { icon: <FaPaste />, id: 'edit.paste', label: t('menu:edit.paste'), shortcut: `${mod}V`, action: handlePaste, disabled: !editor },
        { icon: <FaPaste />, id: 'edit.pasteWithoutFormatting', label: t('editor:contextMenu.pasteWithoutFormatting'), action: handlePasteWithoutFormatting, disabled: !editor },
        { icon: <FaPaste />, id: 'edit.pasteAsFountain', label: t('menu:edit.pasteAsFountain'), shortcut: keyFor('paste-fountain'), action: handlePasteAsFountain, disabled: !editor },
        { icon: <FaMousePointer />, id: 'edit.selectAll', label: t('menu:edit.selectAll'), shortcut: `${mod}A`, action: () => editor?.chain().focus().selectAll().run() },
        { separator: true, label: '' },
        ...(supportsApplePencil()
          ? [{
            icon: <FaPencilAlt />,
            id: 'edit.handwriting', label: t('menu:edit.handwriting'),
            action: requestHandwriting,
            disabled: !editor,
          }]
          : []),
        { icon: <FaSearch />, id: 'edit.findReplace', label: t('menu:edit.findReplace'), shortcut: keyFor('find'), action: () => setSearchOpen(true) },
        ...(currentProject && currentScriptId && !isCollabGuest ? [{
          icon: <FaSearch />, id: 'edit.findInEveryScript', label: t('menu:edit.findInEveryScript'),
          action: () => useProjectFindStore.getState().setOpen(true), disabled: !editor,
        }] : []),
        { icon: <FaHashtag />, id: 'edit.goToPage', label: t('menu:edit.goToPage'), shortcut: keyFor('go-to-page'), action: () => setGoToPageOpen(true) },
        { icon: <FaBookmark />, id: 'edit.addBookmark', label: t('menu:edit.addBookmark'), action: () => { if (editor) editBookmarkAtSelection(editor); }, disabled: !editor },
        ...episodeMarkerItems(),
        ...branchItems(),
        {
          icon: <FaHistory />, id: 'edit.paragraphHistory', label: t('menu:edit.paragraphHistory'),
          action: () => useProjectStore.getState().setParagraphHistoryOpen(true),
          disabled: !editor || isCollabGuest,
        },
        {
          // The same actions as the right-click menu's Alternates, which a
          // touch screen only opens with a three-finger tap — so this is how a
          // phone or tablet reaches them.
          icon: <FaLayerGroup />, id: 'edit.alternates', label: t('menu:edit.alternates'),
          children: [
            { id: 'edit.addAlternate', label: t('menu:edit.addAlternate'), action: () => runAlternateAtCursor(addAlternateTransaction, 'line'), disabled: !editor },
            { id: 'edit.nextAlternate', label: t('menu:edit.nextAlternate'), action: () => runAlternateAtCursor((st, p) => cycleAlternateTransaction(st, p, 1), 'line'), disabled: !editor },
            { id: 'edit.previousAlternate', label: t('menu:edit.previousAlternate'), action: () => runAlternateAtCursor((st, p) => cycleAlternateTransaction(st, p, -1), 'line'), disabled: !editor },
            { id: 'edit.deleteThisVersion', label: t('menu:edit.deleteThisVersion'), action: () => runAlternateAtCursor(deleteShownAlternateTransaction, 'line'), disabled: !editor },
            { id: 'edit.keepOnlyThisVersion', label: t('menu:edit.keepOnlyThisVersion'), action: () => runAlternateAtCursor(keepOnlyShownTransaction, 'line'), disabled: !editor },
            { separator: true, label: '' },
            { id: 'edit.addSceneAlternate', label: t('menu:edit.addSceneAlternate'), action: () => runAlternateAtCursor(addSceneAlternateTransaction, 'scene'), disabled: !editor },
            { id: 'edit.nextSceneAlternate', label: t('menu:edit.nextSceneAlternate'), action: () => runAlternateAtCursor((st, p) => cycleSceneAlternateTransaction(st, p, 1), 'scene'), disabled: !editor },
            { id: 'edit.previousSceneAlternate', label: t('menu:edit.previousSceneAlternate'), action: () => runAlternateAtCursor((st, p) => cycleSceneAlternateTransaction(st, p, -1), 'scene'), disabled: !editor },
            { id: 'edit.deleteThisSceneVersion', label: t('menu:edit.deleteThisSceneVersion'), action: () => runAlternateAtCursor(deleteShownSceneAlternateTransaction, 'scene'), disabled: !editor },
            { id: 'edit.keepOnlyThisSceneVersion', label: t('menu:edit.keepOnlyThisSceneVersion'), action: () => runAlternateAtCursor(keepOnlyShownSceneTransaction, 'scene'), disabled: !editor },
            { separator: true, label: '' },
            { id: 'edit.sceneVersions', label: t('menu:edit.sceneVersions'), title: t('menu:edit.sceneVersionsTip'), action: () => setSceneVersionsOpen(true), disabled: !editor },
          ],
        },
        {
          icon: <FaKeyboard />, id: 'edit.insertMacro', label: t('menu:edit.insertMacro'),
          children: [
            ...macros.map((m) => ({
              label: macroLabel(m),
              shortcut: m.shortcut ? formatShortcut(m.shortcut) : undefined,
              action: () => { if (editor) insertMacro(editor, m); },
              disabled: !editor || !m.text,
            })),
            ...(macros.length ? [{ separator: true, label: '' }] : []),
            { id: 'edit.manageMacros', label: t('menu:edit.manageMacros'), action: goToMacroSettings },
          ],
        },
        {
          icon: <FaSpellCheck />, id: 'edit.spellingGrammar', label: t('menu:edit.spellingGrammar'),
          children: [
            { icon: <FaSpellCheck />, id: 'edit.autoSpellCheck', ...check(spellCheckEnabled, t('menu:edit.autoSpellCheck')), action: toggleSpellCheck },
            { icon: <FaSpellCheck />, id: 'edit.spellcheckLanguages', label: t('menu:edit.spellcheckLanguages'), children: spellcheckLanguages },
            { icon: <FaSpellCheck />, id: 'edit.spellCheck', label: t('menu:edit.spellCheck'), shortcut: 'F7', action: () => setSpellModalOpen(true) },
            { separator: true, label: '' },
            { icon: <FaSpellCheck />, id: 'edit.autoWritingSuggestions', ...check(grammarCheckEnabled, t('menu:edit.autoWritingSuggestions')), action: toggleGrammarCheck },
            { icon: <FaSpellCheck />, id: 'edit.writingSuggestions', label: t('menu:edit.writingSuggestions'), shortcut: '\u21e7F7', action: () => setGrammarModalOpen(true) },
            { icon: <FaSpellCheck />, id: 'edit.grammarSpellingSettings', label: t('menu:edit.grammarSpellingSettings'), action: () => setGrammarRulesPanelOpen(true) },
          ],
        },
      ],
    },
    {
      id: 'Format',
      label: t('menu:format.format'),
      items: [
        {
          icon: <FaListOl />, id: 'format.element', label: t('menu:format.element'),
          children: [
            {
              id: 'format.showElementMenu', label: t('menu:format.showElementMenu'),
              shortcut: formatShortcut(elementMenuShortcut),
              title: t('menu:format.showElementMenuTip'),
              action: requestElementMenu,
            },
            { separator: true, label: '' },
            // Title page fields have template rules but are not conversion
            // targets — "make this line of action a copyright notice" is not a
            // thing. They are reached through the Title Page editor.
            ...elementMenuRules.map((r) => {
              const spec = elementShortcutSpec(r.id, shortcutOverrides);
              return {
                label: templateElementLabel(activeTemplate, r.id),
                shortcut: spec ? formatShortcut(spec) : undefined,
                title: elementDescription(r.id),
                action: () => setElement(r.id as any),
              };
            }),
          ],
        },
        { separator: true, label: '' },
        {
          icon: <FaLanguage />, id: 'a11y.menu.textLanguage', label: t('a11y:menu.textLanguage'), title: t('a11y:menu.textLanguageTip'),
          action: () => setTextLanguageOpen(true), disabled: !editor || !editor.isEditable,
        },
        {
          icon: <FaBold />, id: 'format.style', label: t('menu:format.style'),
          children: [
            { icon: <FaBold />, id: 'format.bold', label: t('menu:format.bold'), shortcut: `${mod}B`, action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleBold().run(), disabled: locked.bold },
            { icon: <FaItalic />, id: 'format.italic', label: t('menu:format.italic'), shortcut: `${mod}I`, action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleItalic().run(), disabled: locked.italic },
            { icon: <FaUnderline />, id: 'format.underline', label: t('menu:format.underline'), shortcut: `${mod}U`, action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleUnderline().run(), disabled: locked.underline },
            { icon: <FaStrikethrough />, id: 'format.strikethrough', label: t('menu:format.strikethrough'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleStrike().run(), disabled: locked.strikethrough },
            { icon: <FaHighlighter />, id: 'toolbar.layout.labels.highlight', label: t('toolbar:layout.labels.highlight'), shortcut: formatShortcut(HIGHLIGHT_SHORTCUT), action: () => toggleHighlight(editor), disabled: locked.backgroundColor },
            { separator: true, label: '' },
            { icon: <FaSubscript />, id: 'format.subscript', label: t('menu:format.subscript'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleSubscript().run(), disabled: locked.subscript },
            { icon: <FaSuperscript />, id: 'format.superscript', label: t('menu:format.superscript'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).toggleSuperscript().run(), disabled: locked.superscript },
            { separator: true, label: '' },
            // i18n-ignore-start
            { icon: <span aria-hidden="true" style={{ fontSize: 10, fontWeight: 700 }}>AA</span>, id: 'format.allCaps', label: t('menu:format.allCaps'), action: () => handleCase('toggle'), disabled: caseDisabled },
            { icon: <span aria-hidden="true" style={{ fontSize: 10, fontWeight: 700 }}>aa</span>, id: 'format.lowercase', label: t('menu:format.lowercase'), action: () => handleCase('lower'), disabled: caseDisabled },
            { icon: <span aria-hidden="true" style={{ fontSize: 10, fontWeight: 700 }}>Aa</span>, id: 'format.capitalizeWords', label: t('menu:format.capitalizeWords'), action: () => handleCase('capitalize'), disabled: caseDisabled },
            // i18n-ignore-end
          ],
        },
        {
          icon: <FaEraser />, id: 'format.removeFormattingMenu', label: t('menu:format.removeFormattingMenu'), title: t('menu:format.removeFormattingTip'),
          action: handleRemoveFormatting, disabled: !editor || !editor.isEditable,
        },
        {
          icon: <FaAlignLeft />, id: 'format.alignment', label: t('menu:format.alignment'),
          children: [
            { icon: <FaAlignLeft />, id: 'format.alignLeft', label: t('menu:format.alignLeft'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).setTextAlign('left').run(), disabled: locked.textAlign },
            { icon: <FaAlignCenter />, id: 'format.alignCenter', label: t('menu:format.alignCenter'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).setTextAlign('center').run(), disabled: locked.textAlign },
            { icon: <FaAlignRight />, id: 'format.alignRight', label: t('menu:format.alignRight'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).setTextAlign('right').run(), disabled: locked.textAlign },
            { icon: <FaAlignJustify />, id: 'format.justify', label: t('menu:format.justify'), action: () => editor?.chain().focus(undefined, { scrollIntoView: false }).setTextAlign('justify').run(), disabled: locked.textAlign },
          ],
        },
        { separator: true, label: '' },
        { icon: <FaColumns />, id: 'format.dualDialogue', label: t('menu:format.dualDialogue'), shortcut: keyFor('dual-dialogue'), action: () => editor?.commands.toggleDualDialogue() },
        {
          // Every AV control under one roof. Three sibling entries (Row,
          // Columns, Storyboard) pushed the Format menu past the bottom of the
          // window on a laptop, and they are one feature, not three.
          //
          // Disabled is set on the leaves, not on a parent: the renderer
          // honours `disabled` on a leaf but opens a submenu regardless, so a
          // screenplay still shows what AV can do rather than hiding it —
          // issue #116 was in the end about discoverability.
          icon: <FaColumns />, id: 'format.avScript', label: t('menu:format.avScript'),
          children: [
            {
              // The way INTO the AV format, and the reason everything below it
              // used to sit permanently greyed out in a normal script: the
              // only route to toggleAvBlock was ⌘⇧A, which an iPad does not
              // have. Deliberately the first item, and never disabled.
              icon: <FaColumns />,
              id: 'format.avColumnsToggle',
              label: inAvRow ? t('menu:format.removeAvColumns') : t('menu:format.insertAvColumns'),
              shortcut: `${mod}\u21e7A`,
              title: inAvRow
                ? t('menu:format.removeAvColumnsTip')
                : t('menu:format.insertAvColumnsTip'),
              disabled: !editor,
              action: () => editor?.chain().focus().toggleAvBlock().run(),
            },
            { separator: true, label: '' },
            {
              // The way OUT of the table.
              //
              // Every other route is a keystroke a soft keyboard does not
              // have, and the AV Script template's starter document is a
              // single avBlock and nothing else — so on a phone the format
              // opened with a table the writer could fill and no way to write
              // a line anywhere but inside it. Tapping the page below does
              // not help either: that area is `.page`, not `.ProseMirror`.
              icon: <FaSignInAlt />,
              id: 'format.lineAfterTable', label: t('menu:format.lineAfterTable'),
              disabled: !inAvRow,
              title: inAvRow
                ? t('menu:format.lineAfterTableTip')
                : avRowHint,
              action: () => editor?.chain().focus().exitAvBlock('after').run(),
            },
            {
              icon: <FaSignInAlt />,
              id: 'format.lineBeforeTable', label: t('menu:format.lineBeforeTable'),
              disabled: !inAvRow,
              title: inAvRow
                ? t('menu:format.lineBeforeTableTip')
                : avRowHint,
              action: () => editor?.chain().focus().exitAvBlock('before').run(),
            },
            { separator: true, label: '' },
            {
              icon: <FaColumns />, id: 'format.row', label: t('menu:format.row'),
              children: [
                { icon: <FaPlus />, id: 'format.insertRowBelow', label: t('menu:format.insertRowBelow'), shortcut: `${mod}\u21b5`, disabled: !inAvRow, title: avRowHint, action: () => editor?.chain().focus().insertAvRow('below').run() },
                { icon: <FaPlus />, id: 'format.insertRowAbove', label: t('menu:format.insertRowAbove'), disabled: !inAvRow, title: avRowHint, action: () => editor?.chain().focus().insertAvRow('above').run() },
                { separator: true, label: '' },
                { icon: <FaTimes />, id: 'format.deleteRow', label: t('menu:format.deleteRow'), disabled: !inAvRow, title: avRowHint, action: () => editor?.chain().focus().deleteAvRow().run() },
              ],
            },
            {
              // Column and storyboard controls. Same reasoning as the row
              // controls: every one of these has to be reachable without a
              // hardware keyboard, so the menu is the primary route, not a
              // shortcut.
              icon: <FaColumns />, id: 'format.columns', label: t('menu:format.columns'),
              children: [
                {
                  icon: <FaClock />,
                  id: 'format.cueTimingColumn', ...check(avColumns.cue, t('menu:format.cueTimingColumn')),
                  disabled: !inAvRow, title: avRowHint,
                  action: () => toggleAvColumnChecked('cue'),
                },
                {
                  icon: <FaImage />,
                  id: 'format.storyboardColumn', ...check(avColumns.image, t('menu:format.storyboardColumn')),
                  disabled: !inAvRow, title: avRowHint,
                  action: () => toggleAvColumnChecked('image'),
                },
                { separator: true, label: '' },
                {
                  icon: <FaFileAlt />,
                  id: 'format.repeatHeadersOnEachPage', ...check(avRepeatHeaders, t('menu:format.repeatHeadersOnEachPage')),
                  disabled: !inAvRow, title: avRowHint,
                  action: () => toggleAvRepeatHeaders(),
                },
                { separator: true, label: '' },
                {
                  icon: <FaColumns />, id: 'format.columnWidth', label: t('menu:format.columnWidth'),
                  children: (['video', 'audio', 'cue', 'image'] as const).map((which) => ({
                    icon: <FaColumns />,
                    label: which === 'cue' ? t('menu:format.cue') : which === 'image' ? t('menu:format.storyboard') : which === 'video' ? t('menu:format.video') : t('menu:format.audio'),
                    children: [
                      { icon: <FaColumns />, id: 'format.narrower', label: t('menu:format.narrower'), disabled: !inAvRow, title: avRowHint, action: () => nudgeAvWidth(which, -0.25) },
                      { icon: <FaColumns />, id: 'format.wider', label: t('menu:format.wider'), disabled: !inAvRow, title: avRowHint, action: () => nudgeAvWidth(which, 0.25) },
                      { icon: <FaColumns />, id: 'format.reset', label: t('menu:format.reset'), disabled: !inAvRow, title: avRowHint, action: () => resetAvWidth(which) },
                    ],
                  })),
                },
              ],
            },
            {
              icon: <FaImage />, id: 'format.storyboard', label: t('menu:format.storyboard'),
              children: [
                { icon: <FaImage />, id: 'format.addReplaceFrame', label: t('menu:format.addReplaceFrame'), disabled: !inAvRow, title: avRowHint, action: () => pickAvFrame() },
                { icon: <FaPlus />, id: 'format.addBlankFrame', label: t('menu:format.addBlankFrame'), disabled: !inAvRow, title: avRowHint, action: () => editor?.chain().focus().setAvRowImage(AV_BLANK_FRAME).run() },
                { separator: true, label: '' },
                {
                  icon: <FaImage />, id: 'format.frameAspectRatio', label: t('menu:format.frameAspectRatio'),
                  children: AV_ASPECT_RATIOS.map((ratio) => ({
                    icon: <FaImage />,
                    ...check(avFrameAspect === ratio, ratio, true),
                    disabled: !inAvRow,
                    title: avRowHint,
                    // Only the ratio — setAvRowImage merges, so the picture
                    // in the frame (if any) stays exactly where it is.
                    action: () => editor?.chain().focus().setAvRowImage({ aspect: ratio }).run(),
                  })),
                },
                { separator: true, label: '' },
                { icon: <FaTimes />, id: 'format.removeFrame', label: t('menu:format.removeFrame'), disabled: !inAvRow, title: avRowHint, action: () => editor?.chain().focus().clearAvRowImage().run() },
              ],
            },
          ],
        },
        {
          icon: <FaFileAlt />,
          id: 'format.startOnNewPage', ...check(selectionOnNewPage, t('menu:format.startOnNewPage')),
          action: () => {
            if (!editor) return;
            editor.chain().focus(undefined, { scrollIntoView: false }).toggleStartsNewPage().run();
          },
          disabled: !editor,
        },
        { separator: true, label: '' },
        { icon: <FaFont />, id: 'format.fonts', label: t('menu:format.fonts'), action: () => useEditorStore.getState().setFontsDialogOpen(true) },
        { icon: <FaCommentDots />, id: 'format.moresContinueds', label: t('menu:format.moresContinueds'), action: () => useEditorStore.getState().setMoresContdsOpen(true) },
        { icon: <FaHeading />, id: 'format.headerFooter', label: t('menu:format.headerFooter'), action: () => useEditorStore.getState().setHeaderFooterOpen(true) },
        { icon: <FaStickyNote />, id: 'format.footnotesEndnotes', label: t('menu:format.footnotesEndnotes'), action: () => useEditorStore.getState().setFootnoteDialogOpen(true) },
        { icon: <FaImage />, id: 'format.insertImage', label: t('menu:format.insertImage'), action: () => useEditorStore.getState().imageInsertHandler?.() },
        { separator: true, label: '' },
        { icon: <FaFileAlt />, id: 'format.titlePage', label: t('menu:format.titlePage'), action: () => useEditorStore.getState().setTitlePageEditorOpen(true) },
        { icon: <FaStream />, id: 'format.genrePacing', label: t('menu:format.genrePacing'), title: t('menu:format.genresForThisScriptAndThe'), action: () => useEditorStore.getState().setScriptProfileOpen(true) },
        { icon: <FaFileAlt />, id: 'format.formattingTemplate', label: t('menu:format.formattingTemplate', { name: activeTemplate.name }), action: () => setTemplateSelectOpen(true), disabled: !canEditDocumentFormat },
        { icon: <FaTextHeight />, id: 'format.lineSpacing', label: t('menu:format.lineSpacing'), title: t('menu:format.lineSpacingTip'), action: () => setLineSpacingOpen(true), disabled: !canEditDocumentFormat },
        ...(draftStyleApplies(activeTemplate) ? [{ icon: <FaFileAlt />, id: 'format.draftStyle', label: t('menu:format.draftStyle'), title: t('menu:format.draftStyleTip'), action: () => setDraftStyleOpen(true), disabled: !canEditDocumentFormat }] : []),
        { icon: <FaFileAlt />, id: 'format.scriptFormatPreferences', label: t('menu:format.scriptFormatPreferences'), action: () => setFormatPrefsOpen({ firstRun: false, afterSave: null }) },
      ],
    },
    {
      id: 'View',
      label: t('menu:view.view'),
      items: [
        {
          icon: <FaColumns />, id: 'view.panels', label: t('menu:view.panels'),
          children: [
            { icon: <FaCompass />, id: 'view.navigator', ...check(navigatorShown, t('menu:view.navigator')), action: toggleWholeNavigator },
            // The page on its own: 2.x got here by switching the open view off again.
            { icon: <FaRegFileAlt />, id: 'view.script', ...check(!indexCardsOpen && !beatBoardOpen && !outlineOpen, t('toolbar:layout.views.script')), action: () => setMainView('script') },
            { icon: <FaTh />, id: 'view.indexCards', ...check(indexCardsOpen, t('menu:view.indexCards')), action: toggleIndexCards },
            { icon: <FaStream />, id: 'view.beatBoard', ...check(beatBoardOpen, t('menu:view.beatBoard')), action: toggleBeatBoard },
            { icon: <FaListUl />, id: 'view.outline', ...check(outlineOpen, t('menu:view.outline')), action: toggleOutline },
            ...(workspaceDocksAvailable && viewLayout !== 'phone' ? [{ icon: <FaIndent />, id: 'view.parallelOutline', ...check(parallelOutlineOpen, t('menu:view.parallelOutline')), title: t('menu:view.parallelOutlineTip'), action: toggleParallelOutline }] : []),
            { icon: <FaMap />, id: 'view.storyMap', ...check(storyMapOpen, t('menu:view.storyMap')), title: t('menu:view.storyMapTip'), action: toggleStoryMap },
            {
              icon: <FaClone />, id: 'view.splitScreen', ...check(splitShown, t('menu:view.splitScreen')), children: [
                ...(!automaticCompanion ? [
                  { id: 'view.sideBySide', ...check(splitScreenMode === 'side-by-side' && splitScreenOpen, t('menu:view.sideBySide'), true), action: () => setSplitScreenMode('side-by-side') },
                  { id: 'view.stacked', ...check(splitScreenMode === 'stacked' && splitScreenOpen, t('menu:view.stacked'), true), action: () => setSplitScreenMode('stacked') },
                  { separator: true, label: '' },
                ] : []),
                { id: 'view.onePane', ...check(!splitShown, t('menu:view.onePane'), true), action: closeSplit },
                { separator: true, label: '' },
                {
                  id: 'view.secondPane', label: t('menu:view.secondPane'), children: [
                    { icon: <FaFileAlt />, id: 'view.pageView', ...check(shownPane === 'page-view' && splitShown, t('menu:view.pageView'), true), action: () => setSplitScreenPane('page-view') },
                    { icon: <FaTh />, id: 'pane.indexCards', ...check(shownPane === 'index-cards' && splitShown, t('menu:view.indexCards'), true), action: () => setSplitScreenPane('index-cards') },
                    { icon: <FaListUl />, id: 'pane.outline', ...check(shownPane === 'outline' && splitShown, t('menu:view.outline'), true), action: () => setSplitScreenPane('outline') },
                    { icon: <FaStream />, id: 'pane.beatBoard', ...check(shownPane === 'beat-board' && splitShown, t('menu:view.beatBoard'), true), action: () => setSplitScreenPane('beat-board') },
                    { icon: <FaPaperclip />, id: 'view.research', ...check(shownPane === 'research' && splitShown, t('menu:view.research'), true), title: t('menu:view.researchTip'), action: () => setSplitScreenPane('research') },
                  ],
                },
              ],
            },
            { icon: <FaProjectDiagram />, id: 'view.storyTimeline', label: t('menu:view.storyTimeline'), title: t('menu:view.plotlinesAcrossTheScenesByScreen'), action: () => {
              // The timeline edits scene headings, so the script has to be on
              // screen under it, not the Beat Board or Statistics.
              const s = useEditorStore.getState();
              if (s.beatBoardOpen) s.toggleBeatBoard();
              if (s.statisticsOpen) s.setStatisticsOpen(false);
              s.setStoryTimelineOpen(true);
            } },
            { icon: <FaImages />, id: 'view.visualBoards', label: t('menu:view.visualBoards'), title: t('menu:view.visualBoardsTip'), action: () => useEditorStore.getState().setVisualBoardsOpen(true) },
            { icon: <FaStickyNote />, id: 'view.notesPanel', ...check(scriptNotesOpen, t('menu:view.notesPanel')), action: toggleScriptNotes },
            { icon: <FaUsers />, id: 'view.characters', ...check(characterProfilesOpen, t('menu:view.characters')), action: toggleCharacterProfiles },
            { icon: <FaTags />, id: 'view.tags', ...check(tagsPanelOpen, t('menu:view.tags')), action: toggleTagsPanel },
            { icon: <FaCompass />, id: 'view.locations', ...check(locationDatabaseOpen, t('menu:view.locations')), action: toggleLocationDatabase },
            { icon: <FaClipboardList />, id: 'view.sceneDetails', ...check(sceneDetailsOpen, t('menu:view.sceneDetails')), title: t('menu:view.sceneDetailsTip'), action: toggleSceneDetails },
            { icon: <FaComments />, id: 'view.dialogueTuner', ...check(dialogueTunerOpen, t('menu:view.dialogueTuner')), action: () => (dialogueTunerOpen ? closeDialogueTuner() : openDialogueTuner()) },
            { icon: <FaUserEdit />, id: 'view.suggestions', ...check(suggestionsPanelOpen, t('menu:view.suggestions')), action: () => useSuggestModeStore.getState().setPanelOpen(!suggestionsPanelOpen) },
          ],
        },
        {
          icon: <FaHighlighter />, id: 'view.highlights', label: t('menu:view.highlights'),
          children: [
            { icon: <FaHighlighter />, id: 'view.noteHighlights', ...check(notesVisible, t('menu:view.noteHighlights')), action: () => setNotesVisible(!notesVisible) },
            { icon: <FaHighlighter />, id: 'view.tagHighlights', ...check(tagsVisible, t('menu:view.tagHighlights')), action: () => setTagsVisible(!tagsVisible) },
            { icon: <FaHighlighter />, id: 'view.whoWroteWhat', ...check(authorsVisible, t('menu:view.whoWroteWhat')), title: t('menu:view.whoWroteWhatTip'), action: () => setAuthorsVisible(!authorsVisible) },
            { icon: <FaHighlighter />, id: 'view.structureColors', ...check(structureBandsVisible, t('menu:view.structureColors')), title: t('menu:view.structureColorsTip'), action: () => setStructureBandsVisible(!structureBandsVisible) },
            { icon: <FaHighlighter />, id: 'view.storyLinks', ...check(storyLinksVisible, t('menu:view.storyLinks')), title: t('menu:view.storyLinksTip'), action: () => setStoryLinksVisible(!storyLinksVisible) },
            { icon: <FaHighlighter />, id: 'view.characterNameColors', ...check(characterNameColorsVisible, t('menu:view.characterNameColors')), title: t('menu:view.characterNameColorsTip'), action: () => setCharacterNameColorsVisible(!characterNameColorsVisible) },
          ],
        },
        {
          icon: <FaMobileAlt />, id: 'view.layout', label: t('menu:view.layout'),
          children: [
            { icon: <FaRegFileAlt />, id: 'view.page', ...check(viewLayout === 'page', t('menu:view.page'), true), action: () => setViewLayout('page') },
            { icon: <FaMobileAlt />, id: 'view.phone', ...check(viewLayout === 'phone', t('menu:view.phone'), true), action: () => setViewLayout('phone') },
            { icon: <FaBolt />, id: 'view.speed', ...check(viewLayout === 'speed', t('menu:view.speed'), true), action: () => setViewLayout('speed') },
            // Where the panels go (Layout › Panels): the built-in layouts and the writer's own.
            // Only where the docks exist; on a phone or narrow window they change nothing.
            ...(workspaceDocksAvailable ? [
              { separator: true, label: '' },
              ...WORKSPACE_PRESET_IDS.map((id) => ({
                icon: <FaThLarge />, ...check(workspacePreset === id, t(`toolbar:layout.presets.${id}`), true),
                action: () => applyWorkspacePreset(id),
              })),
              ...savedWorkspaceLayouts.map((saved) => ({
                icon: <FaThLarge />, ...check(workspacePreset === saved.id, saved.label, true),
                action: () => applyWorkspacePreset(saved.id),
              })),
              { separator: true, label: '' },
              { icon: <FaThLarge />, id: 'toolbar.layout.editLayouts', label: t('toolbar:layout.editLayouts'), action: () => setLayoutDialog('panels') },
            ] : []),
          ],
        },
        {
          icon: <FaCompressAlt />, id: 'view.collapseScenes', label: t('menu:view.collapseScenes'),
          children: [
            { id: 'view.toggleSceneFold', label: t('menu:view.toggleSceneFold'), action: () => editor?.chain().focus().toggleSceneFold().run(), disabled: !editor },
            { separator: true, label: '' },
            { id: 'view.collapseAllScenes', label: t('menu:view.collapseAllScenes'), action: () => editor?.chain().focus().foldAllScenes(true).run(), disabled: !editor },
            { id: 'view.expandAllScenes', label: t('menu:view.expandAllScenes'), action: () => editor?.chain().focus().foldAllScenes(false).run(), disabled: !editor },
          ],
        },
        { separator: true, label: '' },
        {
          icon: <FaAdjust />, id: 'view.theme', label: t('menu:view.theme'),
          children: [
            { icon: <FaSun />, id: 'view.light', ...check(!colorThemes.active && appearance === 'light', t('menu:view.light'), true), action: () => setAppearance('light') },
            { icon: <FaMoon />, id: 'view.dark', ...check(!colorThemes.active && appearance === 'dark', t('menu:view.dark'), true), action: () => setAppearance('dark') },
            { icon: <FaRegFileAlt />, id: 'view.darkPages', ...check(!colorThemes.active && appearance === 'dark-pages', t('menu:view.darkPages'), true), action: () => setAppearance('dark-pages') },
            { icon: <FaCloudMoon />, id: 'view.midnight', ...check(!colorThemes.active && appearance === 'midnight', t('menu:view.midnight'), true), title: t('menu:view.midnightTip'), action: () => setAppearance('midnight') },
            { separator: true, label: '' },
            // Theme names are the palettes' own names, and the writer's own themes keep theirs.
            ...[...PRESET_THEMES, ...colorThemes.custom].map((th) => ({
              ...check(colorThemes.active === th.id, th.name, true), action: () => setColorTheme(th.id),
            })),
            { separator: true, label: '' },
            { icon: <FaPalette />, id: 'view.customizeThemes', label: t('menu:view.customizeThemes'), action: goToThemeSettings },
          ],
        },
        // The settings themselves are in Settings › Accessibility.
        {
          icon: <FaMapMarkerAlt />, id: 'a11y.menu.whereAmI', label: t('a11y:menu.whereAmI'), shortcut: formatShortcut(WHERE_AM_I_SHORTCUT),
          title: t('a11y:menu.whereAmITip'),
          action: () => { editor?.commands.focus(); window.dispatchEvent(new Event(WHERE_AM_I_EVENT)); },
          disabled: !editor,
        },
        { separator: true, label: '' },
        {
          icon: <FaBullseye />, id: 'view.focusMode', label: t('menu:view.focusMode'),
          children: [
            { icon: <FaBullseye />, id: 'view.focusToggle', label: focusMode ? t('menu:view.leaveFocusMode') : t('menu:view.enterFocusMode'), shortcut: keyFor('focus-mode'), action: () => setFocusMode(!focusMode) },
            { separator: true, label: '' },
            { id: 'view.typewriterScrolling', ...check(focusTypewriter, t('menu:view.typewriterScrolling')), action: () => setFocusTypewriter(!focusTypewriter) },
            { id: 'view.focusStrip', ...check(focusStrip, t('menu:view.focusStrip')), action: () => setFocusStrip(!focusStrip) },
            { id: 'view.focusPlain', ...check(focusPlain, t('menu:view.focusPlain')), action: () => setFocusPlain(!focusPlain) },
            { id: 'view.focusSound', ...check(focusSound, t('menu:view.focusSound')), action: () => setFocusSound(!focusSound) },
            { separator: true, label: '' },
            { id: 'view.noDimming', ...check(focusDim === 'off', t('menu:view.noDimming'), true), action: () => setFocusDim('off') },
            { id: 'view.dimAllButCurrentElement', ...check(focusDim === 'element', t('menu:view.dimAllButCurrentElement'), true), action: () => setFocusDim('element') },
            { id: 'view.dimAllButCurrentScene', ...check(focusDim === 'scene', t('menu:view.dimAllButCurrentScene'), true), action: () => setFocusDim('scene') },
            { separator: true, label: '' },
            { id: 'view.typewriterMarkOff', ...check(focusTypewriterMark === 'off', t('menu:view.typewriterMarkOff'), true), disabled: !focusTypewriter, action: () => setFocusTypewriterMark('off') },
            { id: 'view.typewriterMarkUnderline', ...check(focusTypewriterMark === 'underline', t('menu:view.typewriterMarkUnderline'), true), disabled: !focusTypewriter, action: () => setFocusTypewriterMark('underline') },
            { id: 'view.typewriterMarkFrame', ...check(focusTypewriterMark === 'frame', t('menu:view.typewriterMarkFrame'), true), disabled: !focusTypewriter, action: () => setFocusTypewriterMark('frame') },
          ],
        },
        {
          icon: <FaToolbox />, id: 'view.menuToolbar', label: t('menu:view.menuToolbar'),
          children: [
            { icon: <FaCompressArrowsAlt />, id: 'view.compact', ...check(savedToolbarMode === 'compact', t('menu:view.compact'), true), action: () => setToolbarMode('compact') },
            { icon: <FaExpandArrowsAlt />, id: 'view.comfortable', ...check(savedToolbarMode === 'comfortable', t('menu:view.comfortable'), true), action: () => setToolbarMode('comfortable') },
            { icon: <FaEyeSlash />, id: 'view.hidden', ...check(savedToolbarMode === 'hidden', t('menu:view.hidden'), true), action: () => {
              setToolbarMode('hidden');
              if (localStorage.getItem('opendraft:hiddenModeIntroShown') !== '1') {
                setShowHiddenModeIntro(true);
              }
            }},
            { separator: true, label: '' },
            { icon: <FaSlidersH />, id: 'toolbar.layout.customiseBars', label: t('toolbar:layout.customiseBars'), action: () => setLayoutDialog('toolbar') },
          ],
        },
        {
          icon: <FaSearchPlus />, id: 'view.zoom', label: t('menu:view.zoom', { level: zoomLevel }),
          children: [
            { icon: <FaSearchPlus />, id: 'view.zoomIn', label: t('menu:view.zoomIn'), shortcut: keyFor('zoom-in'), action: () => setZoomLevel(Math.min(300, zoomLevel + 10)) },
            { icon: <FaSearchMinus />, id: 'view.zoomOut', label: t('menu:view.zoomOut'), shortcut: keyFor('zoom-out'), action: () => setZoomLevel(Math.max(50, zoomLevel - 10)) },
            { separator: true, label: '' },
            { ...check(zoomLevel === 50, '50%', true), action: () => setZoomLevel(50) },
            { ...check(zoomLevel === 75, '75%', true), action: () => setZoomLevel(75) },
            { ...check(zoomLevel === 100, '100%', true), action: () => setZoomLevel(100) },
            { ...check(zoomLevel === 125, '125%', true), action: () => setZoomLevel(125) },
            { ...check(zoomLevel === 150, '150%', true), action: () => setZoomLevel(150) },
            { ...check(zoomLevel === 200, '200%', true), action: () => setZoomLevel(200) },
            { ...check(zoomLevel === 300, '300%', true), action: () => setZoomLevel(300) },
          ],
        },
      ],
    },
    {
      id: 'Tools',
      label: t('menu:tools.tools'),
      items: [
        {
          icon: <FaUserFriends />, id: 'tools.collaboration', label: t('menu:tools.collaboration'),
          children: [
            { icon: <FaUserFriends />, id: 'tools.collaborate', ...check(!!isCollabActive, t('menu:tools.collaborate')), action: onCollaborate, disabled: isCollabGuest },
            { icon: <FaSignInAlt />, id: 'tools.joinCollaboration', label: t('menu:tools.joinCollaboration'), action: onJoinCollab, disabled: isCollabGuest },
          ],
        },
        {
          // Edits become suggestions for the writer to accept (editor/suggestions).
          // A collaborator invited to suggest cannot turn it off.
          icon: <FaUserEdit />,
          id: 'tools.suggestChanges', ...check(suggesting, t('menu:tools.suggestChanges')),
          title: suggestLocked ? t('menu:tools.suggestChangesTip') : t('menu:tools.suggestChangesTip2'),
          action: () => {
            const st = useSuggestModeStore.getState();
            st.setSuggesting(!st.suggesting);
            if (!st.suggesting) showToast(t('menu:toasts.suggestingOn'), 'info');
          },
          disabled: suggestLocked,
        },
        { icon: <FaUserEdit />, id: 'tools.reviewSuggestions', label: t('menu:tools.reviewSuggestions'), action: () => useSuggestModeStore.getState().setPanelOpen(true) },
        { separator: true, label: '' },
        { icon: <FaProjectDiagram />, id: 'tools.manageProjects', label: t('menu:tools.manageProjects'), action: goToProjects, disabled: isCollabGuest },
        { icon: <FaBoxes />, id: 'tools.assetManager', label: t('menu:tools.assetManager'), action: () => useAssetStore.getState().toggleAssetManager() },
        { separator: true, label: '' },
        {
          icon: <FaMicrophoneAlt />,
          id: 'tools.tableRead', ...check(tableReadOpen, t('menu:tools.tableRead')),
          title: t('menu:tools.tableReadTip'),
          action: () => {
            const tr = useTableReadStore.getState();
            if (tr.open) { tr.setOpen(false); return; }
            // Table Read docks under the script; the panel closes the Outline
            // so the script it reads is actually on screen.
            tr.openTableRead();
            // A browser asks where the voices come from before the first
            // read, rather than at the first Play; so does a choice of AI
            // voices with no provider set up yet.
            const vs = useVoiceSettingsStore.getState();
            if (activeEngineKind(vs) === 'ai' && !isAiProviderConfigured(vs)) tr.setNeedsProvider(true);
          },
          disabled: !editor,
        },
        { icon: <FaTv />, id: 'tools.teleprompter', label: t('menu:tools.teleprompter'), title: t('menu:tools.teleprompterTip'), action: () => setTeleprompterOpen(true), disabled: !editor },
        {
          icon: <FaTheaterMasks />, id: 'tools.runLines', label: t('menu:tools.runLines'), title: t('menu:tools.runLinesTip'),
          action: () => {
            const tr = useTableReadStore.getState();
            if (!tr.open) tr.openTableRead();
            tr.patch({ rehearsePrompt: tr.rehearsePrompt + 1 });
            const vs = useVoiceSettingsStore.getState();
            if (activeEngineKind(vs) === 'ai' && !isAiProviderConfigured(vs)) tr.setNeedsProvider(true);
          },
          disabled: !editor,
        },
        {
          icon: <FaBullseye />, id: 'tools.writingGoalsSprints', label: t('menu:tools.writingGoalsSprints'),
          action: () => useWritingGoalsStore.getState().setDialogOpen(true),
        },
        {
          icon: <FaInbox />, id: 'tools.ideaInbox', label: t('menu:tools.ideaInbox'), title: t('menu:tools.ideaInboxTip'), action: () => setIdeaInboxOpen(true),
          // The inbox belongs to the project, and to its owner.
          disabled: !editor || !currentProject || !!currentProject.shared || isCollabGuest,
        },
        { icon: <FaUserTag />, id: 'tools.nameIdeas', label: t('menu:tools.nameIdeas'), action: () => setNameIdeasOpen(true), disabled: !editor },
        { icon: <FaChartLine />, id: 'tools.characterArcs', label: t('menu:tools.characterArcs'), title: t('menu:tools.characterArcsTip'), action: () => setArcsOpen(true), disabled: !editor },
        ...(interactive ? [{
          icon: <FaCodeBranch />, id: 'tools.branchMap', label: t('menu:tools.branchMap'), title: t('menu:tools.branchMapTip'), action: () => useBranchesStore.getState().setMapOpen(true),
        }] : []),
        {
          icon: <FaGraduationCap />, id: 'tools.studyPractice', label: t('menu:tools.studyPractice'),
          children: [
            { icon: <FaGlasses />, id: 'tools.scriptStudy', label: t('menu:tools.scriptStudy'), title: t('menu:tools.scriptStudyTip'), action: () => setStudyOpen(true), disabled: !editor },
            {
              icon: <FaPenFancy />, id: 'tools.rewritePractice', label: t('menu:tools.rewritePractice'), title: t('menu:tools.rewritePracticeTip'), action: () => setPracticeOpen(true),
              disabled: !editor?.isEditable || suggesting,
            },
          ],
        },
        { icon: <FaBook />, id: 'tools.storyBible', label: t('menu:tools.storyBible'), title: t('menu:tools.storyBibleTip'), action: () => setBibleOpen(true), disabled: !editor },
        { icon: <FaImages />, id: 'tools.storyboard', label: t('menu:tools.storyboard'), title: t('menu:tools.storyboardTip'), action: () => setStoryboardOpen(true), disabled: !editor },
        { icon: <FaFilter />, id: 'tools.removeElements', label: t('menu:tools.removeElements'), title: t('menu:tools.removeElementsTip'), action: () => setRemoveElementsOpen(true), disabled: !editor },
        { icon: <FaBookOpen />, id: 'tools.thesaurus', label: t('menu:tools.thesaurus'), action: () => useThesaurusStore.getState().setOpen(true), disabled: !editor },
        { icon: <FaCompressAlt />, id: 'tools.shortenScript', label: t('menu:tools.shortenScript'), title: t('menu:tools.shortenScriptTip'), action: () => setShortenOpen(true), disabled: !editor },
        { icon: <FaCheckDouble />, id: 'tools.houseStyle', label: t('menu:tools.houseStyle'), title: t('menu:tools.houseStyleTip'), action: () => setHouseStyleOpen(true), disabled: !editor },
        {
          icon: <FaStream />, id: 'tools.analytics', label: t('menu:tools.analytics'),
          children: [
            { icon: <FaClipboardCheck />, id: 'scriptHealth.title', label: t('tools:scriptHealth.title'), action: () => setScriptHealthOpen(true), disabled: !editor },
            {
              icon: <FaCheckDouble />, id: 'tools.uploadCheck', label: t('menu:tools.uploadCheck'),
              title: t(activeTemplate.scriptTypeGroup === 'Stage' ? 'menu:tools.playCheckTip' : 'menu:tools.uploadCheckTip'),
              action: () => {
                if (!editor) return;
                // The script as the PDF will have it: without suggestions, and with its printed notes.
                const store = useEditorStore.getState();
                const json = exportJSON(editor);
                setUploadScript({
                  doc: editor.schema.nodeFromJSON(json),
                  title: store.documentTitle,
                  layout: store.pageLayout,
                  hints: activeTemplateHints(),
                  footnotes: buildExportFootnotePlan(json, store.pageLayout, store.notes, store.generalNotes),
                  font: store.fontFamily,
                  template: activeTemplate,
                  titlePage: store.includeTitlePageInOutput,
                });
              },
              disabled: !editor,
            },
            { icon: <FaQuestionCircle />, id: 'tools.selfCheck', label: t('menu:tools.selfCheck'), title: t('menu:tools.selfCheckTip'), action: () => setSelfCheckOpen(true), disabled: !editor },
            { icon: <FaStream />, id: 'tools.scriptStatistics', label: t('menu:tools.scriptStatistics'), action: () => {
              const s = useEditorStore.getState();
              s.setStatisticsScrollTo(null);
              s.setStatisticsOpen(true);
            } },
            { icon: <FaHistory />, id: 'tools.timingReport', label: t('menu:tools.timingReport'), action: () => {
              const s = useEditorStore.getState();
              s.setStatisticsScrollTo('stats-timing-report');
              s.setStatisticsOpen(true);
            } },
            {
              icon: <FaTable />, id: 'tools.reports', label: t('menu:tools.reports'), action: () => setReportsOpen(true),
              title: t('menu:tools.reportsTip'),
              disabled: !editor,
            },
            {
              icon: <FaCalendarAlt />, id: 'tools.shootingSchedule', label: t('menu:tools.shootingSchedule'), action: () => setScheduleOpen(true),
              title: t('menu:tools.shootingScheduleTip'),
              disabled: !editor || isCollabGuest,
            },
            ...(isStageFormat(activeTemplate) || hasPromptBook ? [{
              icon: <FaTheaterMasks />, id: 'tools.promptBook', label: t('menu:tools.promptBook'), action: () => setPromptBookOpen(true),
              title: t('menu:tools.promptBookTip'),
              disabled: !editor || isCollabGuest,
            }] : []),
            {
              icon: <FaCoins />, id: 'tools.budget', label: t('menu:tools.budget'), action: () => setBudgetOpen(true),
              title: t('menu:tools.budgetTip'),
              disabled: !editor || isCollabGuest,
            },
            ...(hasMusicCues(activeTemplate) || hasMusicCueSheet ? [{
              icon: <FaMusic />, id: 'tools.musicCueSheet', label: t('menu:tools.musicCueSheet'),
              action: () => { if (editor) setMusicCuesDoc(exportJSON(editor)); },
              title: t('menu:tools.musicCueSheetTip'),
              disabled: !editor || isCollabGuest,
            }] : []),
          ],
        },
        { separator: true, label: '' },
        { icon: <FaCog />, id: 'tools.systemSettings', label: t('menu:tools.systemSettings'), action: goToSettings },
        { separator: true, label: '' },
        {
          icon: <FaFilm />, id: 'tools.production', label: t('menu:tools.production'),
          children: [
            { icon: <FaToggleOn />, id: 'tools.revisionMode', ...check(revisionMode, t('menu:tools.revisionMode')), action: () => setRevisionMode(!revisionMode) },
            {
              icon: <FaHighlighter />, id: 'tools.revisionColor', label: t('menu:tools.revisionColor', { color: revisionColorLabel(revisionColor) }),
              children: pickerColors(revisionSequence, [revisionColor, ...revisionHistory.map((h) => h.color)]).map((c) => ({
                ...check(c.name === revisionColor, revisionColorLabel(c.name), true),
                action: () => setRevisionColor(c.name),
              })),
            },
            {
              icon: <FaStepForward />, id: 'tools.nextRevisionColor', label: t('menu:tools.nextRevisionColor'),
              title: t('menu:tools.nextRevisionColorTip', { color: revisionColorLabel(nextRevisionColor(revisionColor, revisionSequence)) }),
              action: () => {
                advanceRevisionColor();
                showToast(t('menu:toasts.revisingIn', { color: revisionColorLabel(useEditorStore.getState().revisionColor) }), 'info');
              },
            },
            {
              icon: <FaEye />,
              id: 'tools.showRevisionColors', ...check(showRevisionColors, t('menu:tools.showRevisionColors')),
              action: () => setShowRevisionColors(!showRevisionColors),
            },
            { icon: <FaEraser />, id: 'tools.clearRevisionMarks', label: t('menu:tools.clearRevisionMarks'), action: () => setClearRevisionsOpen(true), disabled: !editor },
            {
              icon: <FaSlidersH />, id: 'tools.revisionSettings', label: t('menu:tools.revisionSettings'),
              title: t('menu:tools.revisionSettingsTip'),
              action: () => setRevisionSettingsOpen(true),
            },
            {
              icon: <FaFilePdf />, id: 'tools.revisionCoverSheet', label: t('menu:tools.revisionCoverSheet'),
              title: t('menu:tools.revisionCoverSheetTip'),
              action: () => setCoverSheetOpen(true),
              disabled: !editor,
            },
            { separator: true, label: '' },
            {
              icon: <FaListUl />,
              id: 'tools.showSceneNumbers', ...check(sceneNumbersVisible, t('menu:tools.showSceneNumbers')),
              action: () => setSceneNumbersVisible(!sceneNumbersVisible),
            },
            {
              icon: <FaLock />,
              id: 'tools.lockSceneNumbers', ...check(sceneNumbersLocked, t('menu:tools.lockSceneNumbers')),
              action: () => setSceneNumbersLocked(!sceneNumbersLocked),
              // Unlocking is always allowed; locking needs numbers to lock.
              disabled: !sceneNumbersVisible && !sceneNumbersLocked,
            },
            {
              icon: <FaListUl />,
              id: 'tools.letterScenes', ...check(sceneLetters, t('menu:tools.letterScenes')),
              title: t('menu:tools.letterScenesTip'),
              action: () => setSceneLetters(!sceneLetters),
            },
            {
              icon: <FaBan />, id: 'tools.omitScene', label: t('menu:tools.omitScene'),
              title: sceneNumbersLocked
                ? t('menu:tools.omitSceneTipLocked')
                : t('menu:tools.omitSceneTipUnlocked'),
              action: handleOmitScene,
              disabled: !editor || !sceneNumbersLocked,
            },
            { separator: true, label: '' },
            {
              icon: <FaListOl />,
              id: 'tools.showElementNumbers',
              ...check(elementNumbersVisible && formatNumbersElements, t('menu:tools.showElementNumbers')),
              title: formatNumbersElements
                ? t('menu:tools.showElementNumbersTip')
                : t('menu:tools.showElementNumbersTipNone', { name: activeTemplate.name }),
              action: () => setElementNumbersVisible(!elementNumbersVisible),
              disabled: !formatNumbersElements,
            },
            ...(formatNumbersElements
              ? [
                  {
                    icon: <FaLock />,
                    id: 'tools.lockElementNumbers', ...check(elementReferencesLocked, t('menu:tools.lockElementNumbers')),
                    disabled: !editor || !formatNumbersElements || isCollabGuest,
                    action: () => {
                      if (!editor) return;
                      const ok = elementReferencesLocked
                        ? editor.commands.unlockElementNumbers()
                        : editor.commands.lockElementNumbers();
                      if (ok)
                        showToast(
                          elementReferencesLocked
                            ? t('menu:toasts.elementNumbersAutomatic')
                            : t('menu:toasts.elementReferencesLocked'),
                          'success',
                        );
                    },
                  },
                  ...(!elementReferencesLocked && numberTargets.some((f) =>
                    numberingRules[f.item.elementId] && f.item.number && !f.item.numberAutomatic)
                    ? [{
                        icon: <FaUnlock />,
                        id: 'tools.useAutomaticElementNumbers', label: t('menu:tools.useAutomaticElementNumbers'),
                        disabled: !editor || isCollabGuest,
                        action: () => {
                          if (editor?.commands.unlockElementNumbers()) {
                            showToast(t('menu:toasts.elementNumbersAutomatic'), 'success');
                          }
                        },
                      }]
                    : []),
                  {
                    icon: <FaPencilAlt />,
                    id: 'tools.editElementNumber', label: t('menu:tools.editElementNumber'),
                    action: editElementNumber,
                    disabled: !editor || !selectedNumberTarget || isCollabGuest,
                  },
                ]
              : []),
            {
              icon: <FaSlidersH />, id: 'tools.elementNumbering', label: t('menu:tools.elementNumbering'),
              title: t('menu:tools.elementNumberingTip'),
              action: () => setTemplateSelectOpen(true),
              disabled: !canEditDocumentFormat,
            },
            { separator: true, label: '' },
            {
              icon: pageLabels ? <FaUnlock /> : <FaLock />,
              id: 'tools.lockPages',
              label: pageLabels ? t('menu:tools.unlockPages') : t('menu:tools.lockPages'),
              title: pageLabels
                ? t('menu:tools.unlockPagesTip')
                : t('menu:tools.lockPagesTip'),
              action: handleToggleLockPages,
              disabled: !editor,
            },
          ],
        },
      ],
    },
  ];

  const planLabel = (key: PlanLabel): string => {
    switch (key) {
      case 'sidePanel': return t('menu:view.sidePanel');
      case 'elementNumbers': return t('menu:production.elementNumbers');
      case 'checkAndReport': return t('menu:production.checkAndReport');
    }
  };
  const menus: MenuSection[] = inEditor
    ? arrangeMenus(definedMenus, {
      File: t('menu:file.file'), Edit: t('menu:edit.edit'), Format: t('menu:format.format'), View: t('menu:view.view'),
      Story: t('menu:story.story'), Production: t('menu:tools.production'),
    }, planLabel, { 'view.sidePanel': <FaColumns />, 'tools.elementNumbers': <FaListOl /> })
    : [fileMenu, ...(extraMenus ?? [])];

  // Help sits at the right-hand end of the bar, after the spacer.
  /**
   * Help → Check for Updates (issue #106).
   *
   * Unlike the silent check on launch this one always answers: it ignores the
   * throttle, the snooze and any earlier Dismiss, and says so when it cannot
   * reach the manifest rather than looking like it did nothing. When there is
   * an update the banner shows it, so there is one place the buttons live.
   */
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const handleCheckForUpdates = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const outcome = await checkForUpdate(true);
      if (outcome.status === 'up-to-date') {
        showToast(t('menu:toasts.upToDate', { version: outcome.version }), 'success');
      } else if (outcome.status === 'unreachable') {
        showToast(t('menu:toasts.updateUnreachable'), 'error');
      }
      // 'available' needs no toast — the banner is already on screen.
    } catch (err) {
      console.error('[MenuBar] update check failed:', err);
      showToast(t('menu:toasts.updateFailed'), 'error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  /**
   * Help → Experimental Updates. Off by default: only someone who asks is
   * told about beta releases. Store builds get betas from TestFlight and the
   * Play testing track instead, so the item is only offered on the builds
   * downloaded from GitHub.
   */
  const [betaUpdates, setBetaUpdates] = useState(() => getBetaUpdatesEnabled());
  const toggleBetaUpdates = () => {
    const next = !betaUpdates;
    try {
      setBetaUpdatesEnabled(next);
      setBetaUpdates(next);
      showToast(t(next ? 'menu:toasts.betaUpdatesOn' : 'menu:toasts.betaUpdatesOff'), 'success');
      if (next) void handleCheckForUpdates();
    } catch (err) {
      console.error('[MenuBar] could not change the experimental updates setting:', err);
      showToast(t('menu:toasts.updateFailed'), 'error');
    }
  };

  const openSite = async (url: string) => {
    try {
      await openExternal(url);
    } catch (err) {
      console.error('[MenuBar] could not open the website:', url, err);
      showToast(t('menu:manual.errors.openPage'), 'error');
    }
  };

  const helpMenu: MenuSection = {
    id: 'Help',
    label: t('menu:help.help'),
    items: [
      {
        icon: <FaTerminal />,
        id: 'help.commandPalette', label: t('menu:help.commandPalette'),
        shortcut: keyFor('command-palette'),
        title: t('menu:help.commandPaletteTip'),
        action: openPalette,
        hideInPalette: true,
      },
      {
        icon: <FaBook />,
        id: 'help.userManual', label: t('menu:help.userManual'),
        action: () => setManualOpen(true),
      },
      // The website shares open-draft.com with the web app, which keeps the
      // root, so this is how someone who arrived at the editor finds it.
      { icon: <FaGlobe />, id: 'help.language', label: t('menu:help.language'), action: goToLanguageSettings },
      {
        icon: <FaGlobe />,
        id: 'help.website', label: t('menu:help.website'),
        action: () => { void openSite(WEBSITE_URL); },
      },
      // Someone with an app installed already has one.
      ...(isWeb() ? [{
        icon: <FaDownload />,
        id: 'help.getApps', label: t('menu:help.getApps'),
        action: () => { void openSite(DOWNLOAD_APPS_URL); },
      }] : []),
      { separator: true, label: '' },
      // Meaningless in a browser, where a reload already serves the newest
      // build, so it is not offered there.
      ...(isWeb() ? [] : [{
        icon: <FaCloudDownloadAlt />,
        id: 'help.checkForUpdates',
        label: checkingUpdate ? t('menu:help.checking') : t('menu:help.checkForUpdates'),
        disabled: checkingUpdate,
        action: () => { void handleCheckForUpdates(); },
      }]),
      ...(!isWeb() && betaUpdatesAvailableHere() ? [{
        id: 'help.experimentalUpdates', label: t('menu:help.experimentalUpdates'),
        title: t('menu:help.experimentalUpdatesTip'),
        checked: betaUpdates,
        action: toggleBetaUpdates,
      }] : []),
      {
        icon: <FaInfoCircle />,
        id: 'help.aboutOpenDraft', label: t('menu:help.aboutOpenDraft'),
        action: () => setAboutOpen(true),
      },
      {
        icon: <FaStethoscope />,
        id: 'help.diagnostics', label: t('menu:help.diagnostics'),
        action: () => { void handleOpenDiagnostics(); },
      },
      // The phone apps' own way to leave a rating, whenever the writer likes —
      // the automatic request in services/storeReview.ts is separate and rare.
      // There is no store page to open from the browser or a desktop build.
      ...(canRequestReview() ? [{
        icon: <FaStar />,
        id: 'help.rateOpenDraft', label: t('menu:help.rateOpenDraft'),
        action: () => { void openStoreReviewPage(); },
      }] : []),
    ],
  };

  // Append plugin menu items to each section (supports nested submenus)
  const pluginCtx = { editor };
  const mapPluginChildren = (children: PluginMenuChildEntry[]): MenuItem[] =>
    children.map((c) => ({
      label: resolvePluginText(c.labelKey, c.label || ''),
      shortcut: c.shortcut,
      action: c.action ? () => c.action!(pluginCtx) : undefined,
      disabled: typeof c.disabled === 'function' ? c.disabled(pluginCtx) : c.disabled,
      checked: typeof c.checked === 'function' ? c.checked(pluginCtx) : c.checked,
      radio: c.radio,
      icon: c.icon,
      separator: c.separator,
      children: c.children ? mapPluginChildren(c.children) : undefined,
    }));
  // Plugin items are written for the editor; the project screens have none open.
  for (const menu of inEditor ? menus : []) {
    // An add-on asks for the menus it was written against: Tools is now Story.
    const pluginItems = [
      ...pluginRegistry.getMenuItems(menu.id as PluginMenuSection),
      ...(menu.id === 'Story' ? pluginRegistry.getMenuItems('Tools') : []),
    ];
    if (pluginItems.length > 0) {
      menu.items.push({ separator: true, label: '' });
      for (const p of pluginItems) {
        menu.items.push({
          label: resolvePluginText(p.labelKey, p.label),
          shortcut: p.shortcut,
          action: p.action ? () => p.action!(pluginCtx) : undefined,
          disabled: typeof p.disabled === 'function' ? p.disabled(pluginCtx) : p.disabled,
          checked: typeof p.checked === 'function' ? p.checked(pluginCtx) : p.checked,
          radio: p.radio,
          icon: p.icon,
          children: p.children ? mapPluginChildren(p.children) : undefined,
        });
      }
    }
  }

  // Track the active menu item's position for the portal dropdown
  const menuItemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // `maxHeight` keeps a long menu (Format, on a short window in comfortable
  // density) inside the viewport instead of running off the bottom where the
  // last few items cannot be reached at all. Only the list scrolls: submenus
  // are drawn beside it in the dropdown's frame, positioned fixed.
  const [dropdownPos, setDropdownPos] = useState<{ top?: number; bottom?: number; left: number; maxHeight?: number }>({ top: 0, left: 0 });

  useEffect(() => {
    if (!activeMenu) return;
    const el = menuItemRefs.current[activeMenu];
    if (el) {
      const rect = el.getBoundingClientRect();
      const dropdownWidth = 260; // min-width of .menu-dropdown
      // Clamped at both ends. Without the lower bound a viewport narrower than
      // the dropdown pushes `left` negative and the menu hangs off the leading
      // edge. Not reachable at the 320pt minimum this app supports, but the
      // expression should not be the thing standing between here and there.
      // A foldable held as a book keeps the menu bar over the script on the
      // left half; its menus stay on that side of the crease rather than
      // hanging over it onto the controls side (#231).
      let rightEdge = window.innerWidth;
      if (document.documentElement.classList.contains('fold-book')) {
        const crease = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fold-left'));
        if (Number.isFinite(crease) && crease > dropdownWidth + 16 && rect.left < crease) rightEdge = crease;
      }
      const left = Math.max(8, Math.min(rect.left, rightEdge - dropdownWidth - 8));

      // In floating mode, position relative to the panel edges (not individual items)
      // so the dropdown clears the rounded, padded floating menu panel.
      const fit = (edge: number) => Math.max(160, window.innerHeight - edge - 8);
      if (toolbarMode === 'hidden' && menuRef.current) {
        const panelRect = menuRef.current.getBoundingClientRect();
        if (panelRect.bottom > window.innerHeight * 0.55) {
          const bottom = window.innerHeight - panelRect.top + 4;
          setDropdownPos({ bottom, left, top: undefined, maxHeight: fit(bottom) });
        } else {
          const top = panelRect.bottom + 4;
          setDropdownPos({ top, left, bottom: undefined, maxHeight: fit(top) });
        }
      } else {
        setDropdownPos({ top: rect.bottom, left, bottom: undefined, maxHeight: fit(rect.bottom) });
      }
    }
  }, [activeMenu, toolbarMode]);

  // Floating menu toggle (hidden mode)
  const [floatingMenuOpen, setFloatingMenuOpen] = useState(false);
  const [showHiddenModeIntro, setShowHiddenModeIntro] = useState(false);
  const [hiddenModeDontShow, setHiddenModeDontShow] = useState(true);

  // Draggable FAB position — persisted to localStorage
  const FAB_POS_KEY = 'opendraft:fabPosition';
  const FAB_SIZE = 36;
  // How far down the window the iPadOS window control reaches, plus room for
  // the FAB itself — below this the corner is the app's own again.
  const FAB_PILL_BAND_PX = 56;
  const [savedFabPos, setFabPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const s = localStorage.getItem('opendraft:fabPosition');
      if (s) {
        const p = JSON.parse(s);
        return {
          x: Math.max(0, Math.min(p.x, window.innerWidth - 36)),
          y: Math.max(0, Math.min(p.y, window.innerHeight - 36)),
        };
      }
    } catch {}
    return null;
  });
  const fabPos = phoneBars ? null : savedFabPos;
  const fabDragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; isDrag: boolean } | null>(null);
  const fabWasDragRef = useRef(false);
  const [laptopScriptBottom, setLaptopScriptBottom] = useState<number | null>(null);
  useEffect(() => {
    if (!foldState.foldable) {
      setLaptopScriptBottom(null);
      return;
    }
    const root = document.documentElement;
    const read = () => {
      const bottom = parseFloat(root.style.getPropertyValue('--fold-laptop-script-bottom'));
      setLaptopScriptBottom(Number.isFinite(bottom) ? bottom : null);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [foldState.foldable]);
  const menuViewport = useWritingViewport(foldState.foldable && laptopScriptBottom !== null);
  const foldedFab = useFoldedMenuPosition(foldState.foldable && foldState.size === 'phone' && laptopScriptBottom === null, navPanelWidth);
  // At the end of the phone's top bar, unless a cover screen keeps a column for it.
  const defaultFab = phoneBars && !foldedFab.inStatusBar
    ? { ...foldedFab, x: document.documentElement.dir === 'rtl' ? 8 : window.innerWidth - FAB_SIZE - 8, y: 0 } : foldedFab;
  const defaultFabRef = useRef(defaultFab);
  defaultFabRef.current = defaultFab;
  // A drag that ends over the folded cover's status column drops the button
  // back into it, centred, so it can be put back after being moved out.
  const settleFabPos = useCallback((pos: { x: number; y: number }) => {
    const x = statusColumnX(pos.x, defaultFabRef.current.statusColumn);
    return x === null ? pos : { ...pos, x };
  }, []);
  const fabX = Math.max(0, Math.min(fabPos?.x ?? defaultFab.x, window.innerWidth - FAB_SIZE));
  // A tabletop toolbar has left the top strip. Keep the menu in that strip,
  // including a saved drag position, while preserving the saved cover choice.
  const fabBottom = menuViewport && laptopScriptBottom !== null
    ? Math.min(menuViewport.top + menuViewport.height, laptopScriptBottom) - 8
    : window.innerHeight;
  const fabY = Math.max(0, Math.min(fabPos?.y ?? defaultFab.y, fabBottom - FAB_SIZE));
  // On Android the WebView extends behind the (transparent) status bar, so a
  // FAB rendered at top: 10px sits in the system-bar touch region and never
  // receives taps. Clamp the rendered top below the status bar (28dp fallback
  // when env() reports 0, otherwise the real inset).
  const isAndroidWebView = typeof document !== 'undefined'
    && document.documentElement.classList.contains('android');
  const fabTopStyle = isAndroidWebView
    ? `max(${fabY}px, calc(max(env(safe-area-inset-top), 28px) + 8px))`
    : `max(${fabY}px, calc(env(safe-area-inset-top, 0px) + 8px))`;
  // Same problem on the other axis: iPadOS draws its window-management pill
  // over the top-leading corner of a windowed app, and the FAB's default spot
  // is right underneath it. This FAB *is* the menu while the toolbar is
  // hidden, so a buried one leaves no way to reach anything (issue #66).
  // --ios-window-gutter is 0 unless the app is in a window, and the clamp only
  // applies in the band the pill occupies — lower down, the leading edge is
  // the user's to park on.
  const fabLeftFloor = fabY < FAB_PILL_BAND_PX
    ? 'calc(env(safe-area-inset-left, 0px) + var(--ios-window-gutter, 0px))'
    : 'env(safe-area-inset-left, 0px)';
  // ...and never under system UI on the trailing side either. The iPhone Duo's
  // cover screen keeps its clock and status in a column down the right edge,
  // which is exactly where a folded foldable parks this button by default
  // (useFoldedMenuPosition), so it sat behind the camera and the clock.
  // Except where it is in that status column on purpose — a folded foldable's
  // default (useFoldedMenuPosition), or the writer dragging it back there:
  // that is the one place it covers nothing. Anywhere else a dragged position
  // is clamped as usual.
  // A saved position over the column is drawn centred in it, so one dragged
  // there before drops landed centred still lines up with the clock.
  const fabColumnX = fabPos ? statusColumnX(fabX, defaultFab.statusColumn) : null;
  const fabInStatusBar = fabPos ? fabColumnX !== null : defaultFab.inStatusBar;
  const fabLeftStyle = fabInStatusBar
    ? `${fabColumnX ?? fabX}px`
    : `clamp(${fabLeftFloor}, ${fabX}px, calc(100vw - ${FAB_SIZE}px - env(safe-area-inset-right, 0px)))`;

  // Desktop: pointer events with capture for mouse drag
  const handleFabPointerDown = useCallback((e: React.PointerEvent) => {
    if (phoneBars || e.pointerType === 'touch') return; // Touch handled separately below
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    fabDragRef.current = {
      startX: e.clientX, startY: e.clientY,
      originX: fabX,
      originY: fabY,
      isDrag: false,
    };
  }, [fabX, fabY, phoneBars]);

  const handleFabPointerMove = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const d = fabDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.isDrag && Math.abs(dx) + Math.abs(dy) > 5) {
      d.isDrag = true;
      setFloatingMenuOpen(false);
      setActiveMenu(null);
      setOpenSubmenu(null);
    }
    if (d.isDrag) {
      setFabPos({
        x: Math.max(0, Math.min(window.innerWidth - FAB_SIZE, d.originX + dx)),
        y: Math.max(0, Math.min(window.innerHeight - FAB_SIZE, d.originY + dy)),
      });
    }
  }, [FAB_SIZE]);

  const handleFabPointerUp = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const d = fabDragRef.current;
    fabDragRef.current = null;
    if (!d) return;
    fabWasDragRef.current = true;
    if (d.isDrag) {
      const pos = settleFabPos({
        x: Math.max(0, Math.min(window.innerWidth - FAB_SIZE, d.originX + (e.clientX - d.startX))),
        y: Math.max(0, Math.min(window.innerHeight - FAB_SIZE, d.originY + (e.clientY - d.startY))),
      });
      setFabPos(pos);
      localStorage.setItem(FAB_POS_KEY, JSON.stringify(pos));
    } else {
      setFloatingMenuOpen(prev => !prev);
      setActiveMenu(null);
      setOpenSubmenu(null);
    }
  }, [FAB_POS_KEY, FAB_SIZE, settleFabPos]);

  // Touch: native listeners on the FAB element via ref (WKWebView + Android WebView)
  const fabElRef = useRef<HTMLDivElement>(null);
  const fabPosRef = useRef(fabPos);
  fabPosRef.current = fabPos;

  useEffect(() => {
    const el = fabElRef.current;
    if (!el || phoneBars) return;

    const onTouchStart = (e: TouchEvent) => {
      e.stopPropagation(); // Prevent swipe handlers on parent elements
      const t = e.touches[0];
      const pos = fabPosRef.current;
      fabDragRef.current = {
        startX: t.clientX, startY: t.clientY,
        originX: Math.max(0, Math.min(pos?.x ?? defaultFabRef.current.x, window.innerWidth - FAB_SIZE)),
        originY: Math.max(0, Math.min(pos?.y ?? defaultFabRef.current.y, window.innerHeight - FAB_SIZE)),
        isDrag: false,
      };
    };
    const onTouchMove = (e: TouchEvent) => {
      const d = fabDragRef.current;
      if (!d) return;
      const t = e.touches[0];
      const dx = t.clientX - d.startX;
      const dy = t.clientY - d.startY;
      if (!d.isDrag && Math.abs(dx) + Math.abs(dy) > 5) {
        d.isDrag = true;
        setFloatingMenuOpen(false);
        setActiveMenu(null);
        setOpenSubmenu(null);
      }
      if (d.isDrag) {
        e.preventDefault();
        e.stopPropagation();
        setFabPos({
          x: Math.max(0, Math.min(window.innerWidth - FAB_SIZE, d.originX + dx)),
          y: Math.max(0, Math.min(window.innerHeight - FAB_SIZE, d.originY + dy)),
        });
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      const d = fabDragRef.current;
      fabDragRef.current = null;
      if (!d) return;
      if (d.isDrag) {
        fabWasDragRef.current = true;
        // Reset after a short delay so the flag doesn't block future taps
        // (onClick may not fire on mobile after a drag to reset it)
        setTimeout(() => { fabWasDragRef.current = false; }, 400);
        const t = e.changedTouches[0];
        const pos = settleFabPos({
          x: Math.max(0, Math.min(window.innerWidth - FAB_SIZE, d.originX + (t.clientX - d.startX))),
          y: Math.max(0, Math.min(window.innerHeight - FAB_SIZE, d.originY + (t.clientY - d.startY))),
        });
        setFabPos(pos);
        localStorage.setItem(FAB_POS_KEY, JSON.stringify(pos));
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [FAB_POS_KEY, FAB_SIZE, toolbarMode, settleFabPos, phoneBars]);

  // Click: fallback for tap (works everywhere)
  const handleFabClick = useCallback(() => {
    if (fabWasDragRef.current) {
      fabWasDragRef.current = false;
      return;
    }
    setFloatingMenuOpen(prev => !prev);
    setActiveMenu(null);
    setOpenSubmenu(null);
  }, []);

  // Icon map for menu labels
  const menuIcons: Record<string, React.ReactNode> = {
    File: <FaFile />,
    Edit: <FaPencilAlt />,
    Format: <FaPalette />,
    View: <FaEye />,
    Story: <FaBook />,
    Production: <FaFilm />,
  };

  // Find the active menu's items (search both main menus and help)
  const activeMenuData = activeMenu
    ? menus.find(m => m.id === activeMenu) || (activeMenu === 'Help' ? helpMenu : null)
    : null;

  // Close floating menu when clicking outside (but not on the dropdown portal or FAB)
  useEffect(() => {
    if (!floatingMenuOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menuRef.current && !menuRef.current.contains(target)) {
        // Don't close if clicking inside the dropdown portal or a submenu,
        // or on the add-on tab strip, which shows only while this menu is
        // open — closing on mousedown would hide the tab before its click.
        if (target.closest('.menu-dropdown') || target.closest('.menu-fab')
          || target.closest('.plugin-panel-tabs')) return;
        setFloatingMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [floatingMenuOpen]);

  // Hidden mode puts the add-on tab strip away with the menus, and the
  // floating menu button brings it back with them (PluginPanelTabs.css).
  // Flagged on <html> because the strip is drawn by the editor, not here.
  // A layout effect, so the strip is showing before the one below measures it.
  useLayoutEffect(() => {
    const root = document.documentElement;
    try {
      root.classList.toggle('menu-hidden', toolbarMode === 'hidden');
      root.classList.toggle('menu-floating-open', toolbarMode === 'hidden' && floatingMenuOpen);
    } catch (err) {
      console.warn('[menu] could not flag hidden mode for the add-on strip', err);
    }
    return () => { root.classList.remove('menu-hidden', 'menu-floating-open'); };
  }, [toolbarMode, floatingMenuOpen]);

  // The floating menu stops short of the add-on strip that opened with it.
  // On a phone the menu runs the width of the screen, and it sat on top of
  // the strip's tabs. Measured, not assumed to be 36px on the right: the
  // add-ons can be docked on either side, and the sides swap in RTL.
  const [addOnStripInset, setAddOnStripInset] = useState({ left: 0, right: 0 });
  useLayoutEffect(() => {
    if (toolbarMode !== 'hidden' || !floatingMenuOpen) {
      setAddOnStripInset(prev => (prev.left || prev.right ? { left: 0, right: 0 } : prev));
      return;
    }
    const measure = () => {
      try {
        let left = 0;
        let right = 0;
        const viewport = window.innerWidth;
        document.querySelectorAll('.plugin-panel-tabs__strip').forEach(strip => {
          const rect = strip.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return;
          if (rect.left + rect.width / 2 > viewport / 2) right = Math.max(right, viewport - rect.left);
          else left = Math.max(left, rect.right);
        });
        left = Math.round(left);
        right = Math.round(right);
        setAddOnStripInset(prev => (prev.left === left && prev.right === right ? prev : { left, right }));
      } catch (err) {
        console.warn('[menu] could not measure the add-on strip', err);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [toolbarMode, floatingMenuOpen]);

  // A bar with Share, Settings and Find a command beside the menus keeps them
  // at every width. As room runs out the small icons beside the menus' names
  // go and the buttons lose their words ('tight'), then the menus scroll
  // sideways with the buttons staying put ('scroll'). Book posture keeps the
  // icons rather than the names, as below.
  //
  // A bar of menus alone drops its menu labels, keeping the icons, when they do
  // not fit — the left half of a foldable held like a book is about 420px, which
  // the labelled menus overrun, so Help and the sign-in badge ended up under
  // the controls on the other half. Measured rather than set at a breakpoint:
  // the room depends on the device, and the labels' width on the language.
  // The width the labels needed is kept, so they come back once it is there.
  // On phones and narrow windows the stylesheet already makes the bar scroll
  // sideways with its labels showing; overflow there is by design, so the
  // labels stay. Only book posture, where scrolling is a last resort beside
  // the hinge, drops them.
  const phoneScreen = usePhoneScreen();
  const narrowBar = useMediaQuery('(max-width: 768px)');
  const toolbarLayout = useEditorStore((s) => s.toolbarLayout);
  // The title bar gains a button while the side bar is away.
  const typingSideBar = useEditorStore((s) => s.typingSideBar);
  // Bars with none of these buttons, such as Classic, keep 2.x's narrow bar.
  const titleButtons = showsTitleItem(toolbarLayout, 'command') || showsTitleItem(toolbarLayout, 'share') || showsTitleItem(toolbarLayout, 'settings');
  const titleExtras = toolbarMode !== 'hidden' && !phoneScreen && (titleButtons || (!narrowBar && foldState.fold !== 'book'));
  const [titleFit, setTitleFit] = useState<'full' | 'tight' | 'scroll'>('full');
  const [menuIconsOnly, setMenuIconsOnly] = useState(false);
  const labelledMenuWidth = useRef(0);
  useLayoutEffect(() => {
    if (toolbarMode === 'hidden') { setMenuIconsOnly(false); return; }
    const bar = menuRef.current;
    if (!bar) return;
    // The class is set here as well as through state: React leaves the DOM
    // alone when the state does not change, and the first measurement below
    // takes the class off to see the labels' width.
    const fitTitle = () => {
      const over = () => bar.scrollWidth > bar.clientWidth + 1;
      bar.classList.remove('menu-bar--icons', 'menu-bar--tight', 'menu-bar--scroll');
      // Reduced motion gives every property a tiny transition, and a width read during one is the old width.
      bar.classList.add('menu-bar--measuring');
      let next: typeof titleFit = 'full';
      // Half a foldable held like a book fits every menu only as icons.
      const book = over() && document.documentElement.classList.contains('fold-book');
      if (over()) { next = 'tight'; bar.classList.add('menu-bar--tight'); }
      if (book) bar.classList.add('menu-bar--icons');
      if (next === 'tight' && over()) { next = 'scroll'; bar.classList.add('menu-bar--scroll'); }
      bar.classList.remove('menu-bar--measuring');
      setTitleFit(next);
      setMenuIconsOnly(book);
    };
    const apply = (iconsOnly: boolean) => {
      bar.classList.toggle('menu-bar--icons', iconsOnly);
      setMenuIconsOnly(iconsOnly);
    };
    const fit = () => {
      try {
        if (titleExtras) { fitTitle(); return; }
        const overflowX = getComputedStyle(bar).overflowX;
        const scrollsByDesign = (overflowX === 'auto' || overflowX === 'scroll')
          && !document.documentElement.classList.contains('fold-book');
        if (scrollsByDesign) {
          apply(false);
        } else if (!bar.classList.contains('menu-bar--icons')) {
          labelledMenuWidth.current = bar.scrollWidth;
          apply(bar.scrollWidth > bar.clientWidth + 1);
        } else {
          apply(labelledMenuWidth.current > bar.clientWidth + 1);
        }
      } catch (error) {
        console.error('[menu] could not fit the menu bar to its width:', error);
      }
    };
    // Measure with the labels back in, so a language or mode change is judged
    // on the new labels rather than on the old width.
    bar.classList.remove('menu-bar--icons');
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [toolbarMode, menuI18n.language, menus.length, foldState.fold, titleExtras, toolbarLayout, typingSideBar]);

  const menuBarClass = `${toolbarMode === 'comfortable' ? 'menu-bar chrome-comfortable' : 'menu-bar'}${titleExtras ? ' menu-bar--title' : ''}${titleExtras && titleFit !== 'full' ? ' menu-bar--tight' : ''}${titleExtras && titleFit === 'scroll' ? ' menu-bar--scroll' : ''}${menuIconsOnly ? ' menu-bar--icons' : ''}`;

  // A script setting chosen on the Settings page opens here, back in the script.
  const openScriptSetting = useEffectEvent((command: string) => {
    const item = findMenuItem([...menus, helpMenu], command);
    if (item && !item.disabled) item.action?.();
  });
  useEffect(() => {
    if (!inEditor || !editor) return;
    const command = takeScriptSetting();
    if (!command) return;
    // Once the script has been put back on screen.
    const timer = window.setTimeout(() => openScriptSetting(command), 300);
    return () => window.clearTimeout(timer);
  }, [inEditor, editor]);

  const menuId = useId();
  const keyboard = useMenuKeyboard({ activeMenu, hidden: toolbarMode === 'hidden', menuRef, dropdownRef,
    triggers: menuItemRefs, fabRef: fabElRef, setActiveMenu, setOpenSubmenu, setFloatingMenuOpen });
  const triggerProps = (id: string) => ({
    id: `${menuId}-top-${id}`,
    role: 'menuitem',
    tabIndex: keyboard.tabStop === id ? 0 : -1,
    'data-menu-top': id,
    'data-menu-popup': `${menuId}-popup`,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': activeMenu === id,
    'aria-controls': activeMenu === id ? `${menuId}-popup` : undefined,
    onKeyDown: keyboard.onTopKeyDown,
    onFocus: (event: React.FocusEvent<HTMLDivElement>) => keyboard.onTopFocus(id, event),
  });

  const renderMenuItems = () => (
    <>
      {!inEditor && (
        <div className="menu-bar-brand">
          <img src={logoUrl} alt="" />
          <span className="menu-label">{/* i18n-ignore: product name */}OpenDraft</span>
        </div>
      )}
      <div className="menu-triggers" role="menubar" id={`${menuId}-bar`} aria-label={t('menu:applicationMenu')}>
        {menus.map((menu) => (
          <div
            key={menu.id}
            {...triggerProps(menu.id)}
            ref={(el) => { menuItemRefs.current[menu.id] = el; }}
            className={`menu-item ${activeMenu === menu.id ? 'active' : ''}`}
            title={menuIconsOnly ? menu.label : undefined}
            onMouseDown={keepEditorSelection}
            onClick={() => handleMenuClick(menu.id)}
            onMouseEnter={() => handleMenuHover(menu.id)}
            onMouseLeave={() => handleMenuLeave(menu.id)}
          >
            {(menuIcons[menu.id] ?? menu.icon) && <span className="menu-icon">{menuIcons[menu.id] ?? menu.icon}</span>}
            <span className="menu-label">{menu.label}</span>
          </div>
        ))}
        <div
          {...triggerProps('Help')}
          ref={(el) => { menuItemRefs.current['Help'] = el; }}
          className={`menu-item ${activeMenu === 'Help' ? 'active' : ''}`}
          onMouseDown={keepEditorSelection}
          onClick={() => handleMenuClick('Help')}
          onMouseEnter={() => handleMenuHover('Help')}
          onMouseLeave={() => handleMenuLeave('Help')}
          title={t('menu:help.menuTip')}
        >
          <span className="menu-icon"><FaQuestionCircle /></span>
          <span className="menu-label">{t('menu:help.help')}</span>
        </div>
      </div>
      {titleExtras && inEditor ? <TitleDocument /> : <div className="menu-spacer" />}
      {titleExtras && (
        <TitleControls menus={[...menus, helpMenu]} inEditor={inEditor} commandKeys={keyFor('command-palette')} onCommand={openPalette}
          onSettings={goToSettings} />
      )}
      {(!titleExtras || showsTitleItem(toolbarLayout, 'account')) && <AuthIndicator />}
    </>
  );

  return (
    <>
    {phoneBars && <PhoneTopBar editor={editor} />}
    {phoneShareOpen && <PhoneShareSheet menus={[...menus, helpMenu]} onClose={() => setPhoneShareOpen(false)} />}
    {toolbarMode === 'hidden' ? (
      createPortal(
        <>
          <div
            ref={fabElRef}
            role="button"
            tabIndex={0}
            aria-label={t('menu:applicationMenu')}
            aria-expanded={floatingMenuOpen}
            aria-controls={floatingMenuOpen ? `${menuId}-bar` : undefined}
            onKeyDown={keyboard.onFabKeyDown}
            className={`menu-fab ${floatingMenuOpen ? 'menu-fab--open' : ''}${phoneBars ? ' menu-fab--phone' : ''}`}
            style={phoneBars && !fabInStatusBar ? { top: fabTopStyle } : { left: fabLeftStyle, top: fabTopStyle }}
            onPointerDown={handleFabPointerDown}
            onPointerMove={handleFabPointerMove}
            onPointerUp={handleFabPointerUp}
            onClick={handleFabClick}
            onMouseDown={(e) => {
              keepEditorSelection(e);
              e.nativeEvent.stopImmediatePropagation();
            }}
            title={phoneBars ? t('menu:applicationMenu') : t('menu:fab.title')}
          >
            <FaBars />
          </div>
          {floatingMenuOpen && (() => {
            const fabInBottom = fabY > window.innerHeight * 0.55;
            const fabInRight = fabX > window.innerWidth * 0.5;
            // Read by the stylesheet's viewport-wide sizing (screenplay.css).
            const mStyle: React.CSSProperties & Record<'--addon-inset-left' | '--addon-inset-right', string> = {
              '--addon-inset-left': `${addOnStripInset.left}px`,
              '--addon-inset-right': `${addOnStripInset.right}px`,
            };
            if (fabInBottom) {
              mStyle.bottom = window.innerHeight - fabY + 8;
            } else {
              mStyle.top = fabY + FAB_SIZE + 8;
            }
            // Kept inside the side safe-area insets, as the button is.
            // Kept off the add-on strip, too.
            if (fabInRight) {
              mStyle.right = `max(${window.innerWidth - fabX - FAB_SIZE}px, env(safe-area-inset-right, 0px), ${addOnStripInset.right + 8}px)`;
            } else {
              mStyle.left = `max(${fabX}px, env(safe-area-inset-left, 0px), ${addOnStripInset.left + 8}px)`;
            }
            return (
              <div className="menu-bar chrome-comfortable menu-bar--floating" style={mStyle} ref={menuRef}>
                {renderMenuItems()}
              </div>
            );
          })()}
        </>,
        document.body,
      )
    ) : (
      <div className={menuBarClass} ref={menuRef}>
        {renderMenuItems()}
      </div>
    )}
    {activeMenuData && createPortal(
      // The frame is positioned; the list inside it scrolls; open submenus are
      // drawn in the frame beside the list (see `flyoutHost`).
      <div
        ref={attachDropdown}
        className={`menu-dropdown${toolbarMode === 'comfortable' ? ' menu-dropdown--comfortable' : ''}${dropdownPos.bottom != null ? ' menu-dropdown--above' : ''}`}
        onMouseDown={keepEditorSelection}
        style={{ top: dropdownPos.top, bottom: dropdownPos.bottom, left: dropdownPos.left }}
      >
        <div
          id={`${menuId}-popup`}
          role="menu"
          aria-labelledby={`${menuId}-top-${activeMenu}`}
          className="menu-dropdown-list"
          // Less the frame's 1px border top and bottom. A menu hanging down
          // ends at the on-screen keyboard too, which `--vv-height` follows:
          // behind it the last items could not be scrolled to.
          style={{ maxHeight: dropdownPos.maxHeight == null ? undefined
            : dropdownPos.top == null ? dropdownPos.maxHeight - 2
              : `min(${dropdownPos.maxHeight - 2}px, max(160px, calc(var(--vv-height, 100dvh) - ${dropdownPos.top + 10}px)))` }}
        >
          {renderMenuNodes(activeMenuData.items, '', activeMenuData.label)}
        </div>
      </div>,
      document.body,
    )}
    {paletteOpen && (
      <CommandPalette
        commands={paletteCommands()}
        onRun={runPaletteCommand}
        onClose={() => setPaletteOpen(false)}
        onFindInScript={inEditor && editor ? () => { setPaletteOpen(false); setSearchOpen(true); } : undefined}
      />
    )}
    {showHiddenModeIntro && createPortal(
      <ModalOverlay className="dialog-overlay" onClick={() => setShowHiddenModeIntro(false)}>
        <div className="hidden-mode-intro" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:hiddenModeIntro.title')}</div>
          <div className="hidden-mode-intro-body">
            <div className="hidden-mode-intro-icon">
              <svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="var(--fd-accent)" strokeWidth="1.5">
                <circle cx="20" cy="20" r="18" fill="var(--fd-overlay-subtle)" />
                <line x1="14" y1="14" x2="14" y2="26" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="20" y1="14" x2="20" y2="26" strokeWidth="2.5" strokeLinecap="round" />
                <line x1="26" y1="14" x2="26" y2="26" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </div>
            <p><Trans ns="menu" i18nKey="hiddenModeIntro.p1" components={{ strong: <strong /> }} /></p>
            <p><Trans ns="menu" i18nKey="hiddenModeIntro.p2" components={{ strong: <strong /> }} /></p>
            <p><Trans ns="menu" i18nKey="hiddenModeIntro.p3" components={{ strong: <strong /> }} /></p>
          </div>
          <div className="dialog-footer" style={{ flexDirection: 'column', gap: '12px', alignItems: 'stretch' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--fd-text-secondary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={hiddenModeDontShow} onChange={(e) => setHiddenModeDontShow(e.target.checked)} />
              {t('menu:hiddenModeIntro.dontShowAgain')}
            </label>
            <button className="dialog-btn dialog-btn-primary" onClick={() => {
              if (hiddenModeDontShow) localStorage.setItem('opendraft:hiddenModeIntroShown', '1');
              setShowHiddenModeIntro(false);
            }}>{t('menu:hiddenModeIntro.gotIt')}</button>
          </div>
        </div>
      </ModalOverlay>,
      document.body,
    )}
    {checkinOpen && (
      <ModalOverlay className="dialog-overlay" onClick={() => setCheckinOpen(false)}>
        <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:checkIn.title')}</div>
          <div className="dialog-body">
            <div className="dialog-row">
              <label>{t('menu:checkIn.description')}</label>
              <input
                ref={checkinInputRef}
                value={checkinMessage}
                onChange={(e) => setCheckinMessage(e.target.value)}
                placeholder={t('menu:checkIn.placeholder')}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && checkinMessage.trim()) handleCheckinSubmit();
                  if (e.key === 'Escape') setCheckinOpen(false);
                }}
              />
            </div>
          </div>
          <div className="dialog-actions">
            <button onClick={() => setCheckinOpen(false)}>{t('common:cancel')}</button>
            <button
              className="dialog-primary"
              onClick={handleCheckinSubmit}
              disabled={checkinSaving || !checkinMessage.trim()}
            >
              {checkinSaving ? t('menu:checkIn.saving') : t('menu:checkIn.submit')}
            </button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {pluginExportDialog && editor && (
      <PluginExportDialog
        exporter={pluginExportDialog}
        editor={editor}
        title={documentTitle || 'Untitled'}
        snapshot={() => exportJSON(editor)}
        onClose={() => setPluginExportDialog(null)}
      />
    )}
    {pageSetupOpen && canEditDocumentFormat && (
      <PageSetupDialog onClose={() => setPageSetupOpen(false)} />
    )}
    {templateSelectOpen && canEditDocumentFormat && (
      <TemplateSelectDialog editor={editor} onClose={() => setTemplateSelectOpen(false)} />
    )}
    {pdfNotesOpen && (
      <PdfNotesImportDialog editor={editor} onClose={() => setPdfNotesOpen(false)} />
    )}
    {lineSpacingOpen && canEditDocumentFormat && (
      <LineSpacingDialog editor={editor} onClose={() => setLineSpacingOpen(false)} />
    )}
    {draftStyleOpen && canEditDocumentFormat && (
      <DraftStyleDialog onClose={() => setDraftStyleOpen(false)} />
    )}
    {sceneVersionsOpen && editor && (
      <SceneVersionsDialog editor={editor} onClose={() => setSceneVersionsOpen(false)} />
    )}
    {formatPrefsOpen && (
      <ScriptFormatPreferencesDialog
        firstRun={formatPrefsOpen.firstRun}
        onConfirm={(ids) => {
          const next = formatPrefsOpen;
          setFormatPrefsOpen(null);
          if (next?.afterSave === 'apply-new-screenplay') {
            // After saving prefs, immediately route the new-screenplay action through
            // the same logic again (1 enabled = apply directly, 2+ = show picker
            // with the default selected).
            if (ids.length === 1) finishNewScreenplayWithFormat(ids[0], formatPickerMode);
            else if (ids.length > 1) setFormatPickerOpen(true);
            else finishNewScreenplayWithFormat(INDUSTRY_STANDARD_ID, formatPickerMode);
          }
        }}
        onCancel={() => setFormatPrefsOpen(null)}
      />
    )}
    {formatPickerOpen && (
      <ScriptFormatPickerDialog
        enabledIds={useSettingsStore.getState().enabledScriptFormats}
        defaultId={useSettingsStore.getState().defaultScriptFormat}
        onPick={(id) => {
          setFormatPickerOpen(false);
          finishNewScreenplayWithFormat(id, formatPickerMode);
        }}
        onCancel={() => setFormatPickerOpen(false)}
      />
    )}
    {backupFolderPrompt && (
      <BackupFolderPrompt
        then={backupFolderPrompt}
        onClose={() => setBackupFolderPrompt(null)}
        onFolderChosen={() => {
          if (backupFolderPrompt === 'backup') void backUpNow();
          else void openBackupFolder();
        }}
      />
    )}
    {numberDialog && <ElementNumberDialog
      initialValue={numberDialog.value}
      onClose={() => setNumberDialog(null)}
      onSave={value => !!editor && numberDialog.position >= 0
        && editor.state.doc.nodeAt(numberDialog.position) === numberDialog.node
        && editor.commands.setElementNumber(value, numberDialog.position)}
    />}
    {sourceBackupOpen && <SourceBackupRecovery onClose={() => setSourceBackupOpen(false)} />}
    {/* A modal over the script: focus moves into it and stays there, so nothing
        typed reaches a script the writer cannot see; Escape closes it. */}
    {fileComparison && (
      <ModalOverlay
        className="script-diff-overlay"
        dialogLabel={t('menu:file.compareWithFile')}
        onClick={(e) => { if (e.target === e.currentTarget) closeFileComparison(); }}
      >
        <ScriptDiffView
          docA={fileComparison.mine}
          docB={fileComparison.theirs}
          labelA={documentTitle}
          labelB={fileComparison.name}
          onClose={closeFileComparison}
        />
      </ModalOverlay>
    )}
    <RecoverBackupDialog
      open={recoverBackupOpen}
      onClose={() => setRecoverBackupOpen(false)}
      // Lets the dialog save a safety copy of what's on screen before a
      // destructive "Replace Current Script".
      onBeforeReplace={() => {
        const content = buildSaveContent();
        if (!content) return undefined;
        return { content, title: useEditorStore.getState().documentTitle || 'Untitled' };
      }}
    />

    {aboutOpen && (
      <ModalOverlay className="dialog-overlay" onClick={() => setAboutOpen(false)}>
        <div className="dialog-box about-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:help.aboutOpenDraft')}</div>
          <div className="dialog-body about-body">
            <div className="about-title">Open Draft</div>{/* i18n-ignore: product name */}
            {/* i18n-ignore: release.sh rewrites these two literals each release */}
            <div className="about-version">Version 2.22.0</div>
            <div className="about-tagline">{t('menu:about.tagline')}</div>

            <div className="about-whats-new">
              {/* i18n-ignore: release.sh rewrites this literal each release */}
              <div className="about-section-title">What's New in 2.22.0</div>
              <div className="about-changelog">
              {/* i18n-ignore-start: release notes stay English in phase 1 */}
              <div className="about-subsection-title">v3.0.0</div>
              <ul className="about-list">
                <li><strong>A Simpler Layout</strong> &mdash; The bars show what most writers press, and everything else is one click away. Nothing has been taken out. The <em>Tools</em> menu is now two: <em>Story</em>, for planning and working on the script, and <em>Production</em>, for revisions, numbering, schedules and reports. Collaboration is under <em>File</em>, and <em>Suggest Changes</em> under <em>Edit</em>. If you had arranged your toolbar or panels, they stay as you left them.</li>
                <li><strong>Side Bar</strong> &mdash; A strip of icons at the edge of the window opens your panels and add-ons beside the script, one at a time so the script keeps its room. The button at its foot chooses which icons it shows and in what order, and the pin above it keeps several panels open together.</li>
                <li><strong>The Top Bar</strong> &mdash; Your script&rsquo;s name, whether it is saved, <em>Find a command</em>, <em>Share</em> and <em>Settings</em> now sit beside the menus.</li>
                <li><strong>Customise Every Bar</strong> &mdash; <em>View &rarr; Menu &amp; Toolbar &rarr; Customise toolbar&hellip;</em> sets what the top bar, the toolbar, the side panels and the footer show. Prefer the old look? Choose <em>Classic</em> there and under <em>View &rarr; Layout</em>.</li>
                <li><strong>Everything About a Scene</strong> &mdash; Point at a scene in the Navigator and click its clipboard icon, or open the scene and choose <em>Scene Details</em>. Scene Details now has a wide view that fills the window, as Character Profiles does.</li>
                <li><strong>Room to Type on a Tablet</strong> &mdash; While you type with the on-screen keyboard, the elements sit above it and the side bar steps aside. A button in the top bar brings the side bar back.</li>
                <li><strong>Made for Phones</strong> &mdash; One bar above the script and one below it, which holds the four buttons you choose; press and hold it to change them. <em>More</em> has every other panel and control, and the round button every menu. While you write, the elements sit above the keyboard, one tap each. Scenes fill the screen, and choosing one takes you to it.</li>
                <li><strong>One Settings Page</strong> &mdash; Settings opened from a script lists that script&rsquo;s own settings first, such as its template, fonts and revisions, and then the app&rsquo;s. Language, Appearance and Keyboard Shortcuts have pages of their own.</li>
                <li><strong>Continue Writing</strong> &mdash; The Projects screen starts with the script you worked on last, and shows the first page of each project&rsquo;s newest script.</li>
                <li><strong>Formatting Beside Your Selection</strong> &mdash; Select words with the mouse and bold, italic, underline and <em>Add note</em> appear beside them. Turn it off in <em>Settings &rarr; Appearance</em>.</li>
                <li><strong>Click Outside to Close</strong> &mdash; In a narrow window, where a panel lies over the script, a click on the dimmed page now closes the panel.</li>
                <li><strong>Nothing Behind the Keyboard</strong> &mdash; On a phone or tablet, windows, menus and the lists that open as you type now stop at the on-screen keyboard, and windows use the whole height of a phone. With a phone on its side, the top bar makes room for the script while you write.</li>
              </ul>

              <div className="about-subsection-title">v2.22.0</div>
              <ul className="about-list">
                <li><strong>Find in Every Script</strong> &mdash; Search the words of every script in a project at once. <em>Edit &rarr; Find in Every Script&hellip;</em> lists each match with its episode, scene and speaker; click one and its script opens there. It is in the <em>Project</em> menu inside a project too. <em>Whole Word</em> in Find &amp; Replace now also works in languages with accents or their own alphabet.</li>
                <li><strong>Branching Scripts for Games</strong> &mdash; Write games and interactive film with the new <em>Interactive Script</em> format. Link each choice to the scene it leads to, and say what the story should remember, such as <em>has the key</em>. <em>Story &rarr; Branch Map&hellip;</em> draws the whole story, finds choices that lead nowhere and scenes nobody can reach, and lets you play it through as a player would.</li>
                <li><strong>Line Notes for Actors</strong> &mdash; When actors are off book, open <em>Story &rarr; Run Lines</em> and choose <em>Line notes</em>. Follow the script as they speak and mark each line they call for, drop, add to, change or jump ahead from, down to the word. Then give each actor only their own notes, as a PDF, as text to paste into a message, or as one PDF for each actor in a .zip. A line noted at an earlier rehearsal says so.</li>
                <li><strong>Table Read Keeps Up With Your Script</strong> &mdash; Lines you write while <em>Table Read</em> or <em>Run Lines</em> is open now appear there when you stop typing, with a voice for each new character. Before, you had to close the panel and open it again. It also keeps its place when somebody else edits the script in a live session.</li>
                <li><strong>Study a Finished Script</strong> &mdash; Learn from a finished script. Open it, choose <em>Story &rarr; Study &amp; Practice &rarr; Script Study&hellip;</em> and lock its words so nothing changes by accident. Then go scene by scene: what happens, which sequence and plotline it belongs to, where the story turns, how the characters change and what it says about the theme. Save the study as PDF or Word.</li>
                <li><strong>Network Standards</strong> &mdash; Say where your TV script is meant to air, on <em>Broadcast</em>, <em>Basic cable</em> or <em>Premium cable and streaming</em>, and <em>Script Health</em> points out the language, nudity and graphic violence that such a network usually cuts. Choose it under <em>Network standards</em> in <em>Production &rarr; Script Health</em>. It is for scripts in English and runs on your device.</li>
                <li><strong>Setups That Pay Off in Another Episode</strong> &mdash; Plant something in one episode and pay it off in another. When a note is a payoff, its menu now also lists the setups in the project&rsquo;s other scripts. Script Health and the Story Timeline count the link from both sides, and <em>Setups and Payoffs</em> in <em>Series Reports</em> lists every setup in the series, where it pays off, and the ones that never do.</li>
                <li><strong>Close One Panel, Keep the Rest</strong> &mdash; When the Navigator&rsquo;s panels are spread out, side by side or on both sides, the close button closes only the panel it is on. Turning <em>View &rarr; Navigator</em> off and on brings them all back.</li>
                <li><strong>Visual Boards in Their Own Window</strong> &mdash; On a computer, the button at the top of <em>Visual Boards</em> opens them in a window you can put on another screen and leave open while you write.</li>
                <li><strong>Panels Are Easier to Resize</strong> &mdash; The edge of Notes and the other side panels has a grip and is easier to take hold of, and it stays under the pointer when two panels are side by side. Panels keep the size you gave them the next time you open OpenDraft. A panel in its own window reopens at the size you left it instead of a little taller each time.</li>
                <li><strong>See Which Scene You Are In</strong> &mdash; The Navigator highlights the scene the cursor is in, in the Scenes and Structure tabs, and scrolls to keep it in view as you move through the script.</li>
                <li><strong>AI Assistant Connects to LM Studio</strong> &mdash; In the app, the AI Assistant no longer fails with <em>Failed to fetch</em> when LM Studio or Ollama has its default settings, and it can use a server on another computer on your network. If it cannot connect, <em>Test connection</em> says why.</li>
                <li><strong>Check Your Action Lines</strong> &mdash; <em>Script Health</em> can point out action that slows a reader down: &ldquo;begins to&rdquo;, &ldquo;we see&rdquo;, a <em>(beat)</em> with nothing in it, paragraphs that show many things at once, and action in the past tense. Tick <em>Check how action lines are written</em> in <em>Production &rarr; Script Health</em> to turn it on. It is for scripts in English and runs on your device.</li>
                <li><strong>Long Speeches and Talking Scenes</strong> &mdash; <em>Script Health</em> can list speeches that run long, and pages of dialogue with no action in between. Tick <em>Check for long speeches and long stretches of dialogue with no action</em> in <em>Production &rarr; Script Health</em>, and set how long is too long for you. It is for film and TV formats, in any language, and runs on your device.</li>
                <li><strong>Clearance List</strong> &mdash; Before a script is shot, somebody has to check its names. The new <em>Clearance List</em> in <em>Production &rarr; Reports&hellip;</em> gathers what a clearance researcher looks at: the characters, the people, businesses, brands and phone numbers in the dialogue and the description, the locations and the music, each with its scenes, its pages and the line it comes from. It is a list of what to check, made on your device; it never says that a name is clear.</li>
                <li><strong>Plotline Balance</strong> &mdash; In <em>Production &rarr; Reports&hellip;</em>, see how many scenes and pages each A, B and C story has, where it starts and ends, and the longest stretch it disappears for.</li>
                <li><strong>Costly Scenes</strong> &mdash; See which scenes make a script look expensive to shoot. <em>Costly Scenes</em> in <em>Production &rarr; Reports&hellip;</em> lists them by page with the reasons: crowds, stunts, effects, vehicles, night exteriors and locations used only once. It goes by your tags, and also marks what is in the description but not tagged yet.</li>
                <li><strong>Environmental Impact</strong> &mdash; Find the scenes likely to weigh most on the environment while there is still time to rewrite them. <em>Environmental Impact</em> in <em>Production &rarr; Reports&hellip;</em> lists them by page with the reasons: travel, night exteriors, rain and snow, fire, crowds and locations used only once, each with a way to cut its impact. It follows Ecoprod&rsquo;s guide for screenwriters and is there for scripts that are filmed.</li>
                <li><strong>Your First Ten Pages</strong> &mdash; Readers judge a script by its opening. The new <em>First Ten Pages</em> report in <em>Production &rarr; Reports&hellip;</em> lists who those pages introduce and the words that do it, anyone who speaks before being described, the first sign of conflict, and how much is dialogue.</li>
                <li><strong>Song List and Vocal Ranges for Musicals</strong> &mdash; Open a musical&rsquo;s script the way theatres expect. Tick <em>Musical numbers</em> in <em>File &rarr; Export &rarr; PDF</em> for a front page of songs by act, with who sings each one and the page it starts on. <em>Vocal ranges</em> adds a page with each singer&rsquo;s range, which you fill in on their character profile.</li>
                <li><strong>Actor and Scene Chart</strong> &mdash; For stage plays and musicals, the new <em>Actor and Scene Chart</em> in <em>Production &rarr; Reports&hellip;</em> shows who is on stage on each page, which parts one actor can double, how many actors the play needs, and where there is too little time to change.</li>
                <li><strong>Tell Readers What Notes You Want</strong> &mdash; A reader copy can open with how far along the draft is and your own questions, such as &ldquo;big picture only, please&rdquo;. Fill them in under <em>File &rarr; Versions &rarr; Share a Reader Copy&hellip;</em> before you make the link, or change them later with <em>Stage and questions&hellip;</em>.</li>
                <li><strong>What a Character Wants and Needs</strong> &mdash; The Story tab of a character&rsquo;s profile has room for a <em>Want</em>, a <em>Need</em> and the <em>Contradiction</em> between them. Mark the scenes that test each one in <em>Story &rarr; Character Arcs&hellip;</em>, in Scene Details or on the character&rsquo;s Scenes tab, and the profile and the new <em>Want and Need</em> report show which are never tested.</li>
                <li><strong>Track Your Story&rsquo;s Questions</strong> &mdash; <em>Story Questions</em> are a new kind of entry in <em>Story &rarr; Story Bible&hellip;</em>, for what the audience is left wondering. Give each one a working answer, lock the answer when it is settled, and list the scenes that raise it, give a clue or answer it, in one script or across a series. Reports and Series Reports have a new <em>Story Questions</em> report.</li>
                <li><strong>Pitch a Whole Series</strong> &mdash; <em>File &rarr; Export &rarr; Submissions and Pitch &rarr; Pitch Document&hellip;</em> can now add pages for the world, the tone, season one and later seasons. Every script in the project shares them. <em>Think of them as</em> on a character&rsquo;s profile adds a line on who to picture in the part.</li>
                <li><strong>A Pitch to Read Aloud</strong> &mdash; <em>File &rarr; Export &rarr; Submissions and Pitch &rarr; Pitch to Read Aloud&hellip;</em> sets out what to say over the pitch&rsquo;s slides, starting from the pitch&rsquo;s own text: who says what, when the slide changes and how long it takes. Two or more people can share it. Save it in large type as PDF or Word.</li>
                <li><strong>Season Board</strong> &mdash; Plan a season before you write it. A project&rsquo;s new <em>Season</em> tab lays out its episodes against its storylines, with a box for what happens to each storyline in each episode, and shows whether an episode is at story, outline, script, prep, shooting or editing, or finished. Link each episode to its script when there is one, and export the board as PDF or CSV from <em>Series Reports</em>.</li>
                <li><strong>Contest Deadlines and Fees</strong> &mdash; A project&rsquo;s <em>Submissions</em> tab can now hold the contests you plan to enter. Click <em>+ Add Contest</em>, then type in each closing date and what it costs to enter by then. The next one to close is at the top with its fee, and it is marked when the date is near.</li>
                <li><strong>Writers&rsquo; Guide</strong> &mdash; Give a writer new to the show what they need to know. <em>Writers&rsquo; Guide&hellip;</em> in the <em>Project</em> menu of a project with a TV script puts the premise, format, world, tone, episode formula, dos and don&rsquo;ts, the characters and their voices, the Series Bible and a story listing from the Season Board in one PDF or Word document.</li>
                <li><strong>Reps, Buyers and Deals on Submissions</strong> &mdash; A project&rsquo;s <em>Submissions</em> tab can now record the agency and management company behind each submission, the buyer, and whether it led to an option or a purchase. Click the arrow at the end of a row to fill them in.</li>
                <li><strong>Watermarked Budgets</strong> &mdash; <em>Production &rarr; Budget Top Sheet&hellip;</em> can now put a watermark on the PDF: CONFIDENTIAL, or the name of the person it is for, with one copy per recipient saved together in a <code>.zip</code>. It can also need a password to open.</li>
                <li><strong>Budget Caps and Spending Limits</strong> &mdash; Cap what a line can cost, such as a kit rental at 50 a day but never more than 500. Give an account or the whole budget a spending limit, and it says how much is left or how far over you are. Both are in <em>Production &rarr; Budget Top Sheet&hellip;</em></li>
                <li><strong>Template from a Sample Script</strong> &mdash; Writing a spec episode? In <em>Format &rarr; Formatting Template&hellip;</em>, choose <em>Template from a Sample Script&hellip;</em> and open a script of the show. OpenDraft reads its teaser, acts and tag, page breaks, scene numbering, header and footer into a template of your own, for you to check first. Your own templates also keep their starting outline and page settings after a restart now.</li>
                <li><strong>Character Name Colors</strong> &mdash; <em>View &rarr; Highlights &rarr; Character Name Colors</em> gives each character&rsquo;s name its own color on the page, so you can see at a glance who is speaking. To choose a character&rsquo;s color yourself, pick it on their profile and turn <em>Highlight</em> on. Only the screen changes: printed pages and exports stay as they were.</li>
                <li><strong>Alternates: Arrows That Are Easier to Click</strong> &mdash; The arrows for switching between versions of a line or a scene are larger, and the page no longer jumps to the cursor when you click them. The line stays where it is on screen, so you can keep clicking.</li>
                <li><strong>Tab Leaves No Empty Line</strong> &mdash; Pressing <kbd>Tab</kbd> on an empty line now changes that line to the next element, instead of leaving it empty and starting another below (#633).</li>
                <li><strong>Directions Start in Lower Case</strong> &mdash; <NotOnApple apple="On iPhone and iPad,">On some phones and tablets,</NotOnApple> the keyboard no longer puts a capital at the start of a direction such as <em>(on his phone)</em>. To start one with a capital, delete the small letter and type it again. The <kbd>Tab</kbd> key on <NotOnApple apple="the iPad&rsquo;s on-screen keyboard">some on-screen keyboards</NotOnApple> now works at the start of a line.</li>
                <li><strong>Turn an Outline Into a Script</strong> &mdash; Outline in a treatment, then click the film button beside <em>Save</em>. The acts and scenes become a new script in the format you choose, with what you wrote under each scene as its synopsis, so it is there in the Navigator and on the index cards while you write. The treatment stays as it is.</li>
                <li><strong>Find a command</strong> &mdash; Press <kbd>&#8984;K</kbd> (<kbd>Ctrl+K</kbd> on Windows and Linux) and type part of a name to run anything in the menus, from <em>Dual Dialogue</em> to <em>Export</em>, without reaching for the mouse. It works in <em>Focus Mode</em> too, and is also under <em>Help &rarr; Find a command&hellip;</em> (#634).</li>
                <li><strong>Cast List and Set List Pages</strong> &mdash; Tick <em>Cast list</em>, <em>Set list</em> or <em>Revision history</em> in <em>File &rarr; Export &rarr; PDF</em> to add the front pages of a production draft: each part with its actor, the sets split into interiors and exteriors, and every revision with its date and pages. OpenDraft fills them in from the script and <em>Cast &amp; Crew</em>. They go before page 1, so the script&rsquo;s page numbers stay the same.</li>
                <li><strong>Blind Copies for Contests</strong> &mdash; For contests and fellowships that read without names. Tick <em>Blind copy</em> in <em>File &rarr; Export &rarr; PDF</em> to leave your name and contact details out of the title page, header, footer, file name and file properties. If the script itself still names you, the dialog shows you where.</li>
                <li><strong>Script Supervisor Tools</strong> &mdash; Log a shoot day as you shoot it. The new camera button on each day of <em>Production &rarr; Shooting Schedule&hellip;</em> keeps every setup and take, with circled takes, times, rolls and notes, and lines the scene with each setup: straight on camera, wavy off camera. Save the lined script and a daily report of scenes, pages and setups as PDF. The take log is also in <em>Reports</em>.</li>
                <li><strong>Action Sequences on a Floor Plan</strong> &mdash; Work out a fight, a chase or an escape on the map of the place it happens in. In <em>View &rarr; Side Panel &rarr; Location Profiles</em>, open a location&rsquo;s <em>Map</em> tab and choose <em>New action sequence&hellip;</em> Each event is numbered in the order it happens and tied to its scene.</li>
                <li><strong>Room Notes</strong> &mdash; Keep notes of each writers&rsquo; room session in the project&rsquo;s new <em>Room Notes</em> tab: the date, who was there, the episodes it was about, what was said, and who does what next. Whatever is still to do from any session is listed at the top, person by person. <em>Story &rarr; Idea Inbox&hellip;</em> opens the notes over the script, and <em>Project &rarr; Series Reports&hellip;</em> exports one session&rsquo;s notes, or one person&rsquo;s next steps, to send round.</li>
                <li><strong>Distribution List</strong> &mdash; Keep track of who was sent which draft, and who is missing one. <em>File &rarr; Export &rarr; Story and Production &rarr; Distribution List&hellip;</em> can also make a watermarked PDF for each person you choose. The list is left out of the files you export unless you say otherwise.</li>
                <li><strong>Split a Script Between Writers</strong> &mdash; When several of you write one script, say who has which scenes. In Scene Details, choose <em>Split between writers</em>, add the writers, then tick scenes, or a whole act at once, and give them to one of them. A scene counts as finished once its status is <em>First Draft</em>, or the status you choose. <em>Split Between Writers</em> in <em>Production &rarr; Reports&hellip;</em> shows how far each writer is and what is still to finish.</li>
                <li><strong>Notes for the Tone Meeting</strong> &mdash; In <em>Scene Details</em>, write what matters in a scene, its tone and what not to lose. The <em>Tone Meeting</em> report in <em>Production &rarr; Reports&hellip;</em> puts every scene&rsquo;s notes in one PDF to go through with the director.</li>
                <DesktopDownloadsOnly><li><strong>Pictures Show on Linux</strong> &mdash; Pictures in a script no longer show as a broken icon in the Linux app.</li></DesktopDownloadsOnly>
                <li><strong>More Accurate Offline Dictation</strong> &mdash; Dictation that runs on your own device can now use a better speech model. In <em>Settings &rarr; Add-ons</em>, open <em>Dictation</em> and choose a <em>Speech model</em>: <em>Balanced</em> mishears far less than before, and <em>Most accurate</em> less still, but it is slower. Each one downloads once and then works offline.</li>
                <li><strong>Voice Presets for Your Own Speech Server</strong> &mdash; Tune a voice on your own speech server and save it under a name, with its address, model, speed and any settings the server takes. Then give it to a character in the Table Read cast. Each preset can be on a different server, and Kokoro, ElevenLabs or another provider can read everyone else. They are in <em>Settings &rarr; Table Read Voices</em>, under <em>Voice presets</em>.</li>
                <li><strong>Check Before You Upload</strong> &mdash; <em>Production &rarr; Check Before Upload&hellip;</em> compares your script with the rules of The Black List, the Nicholl Fellowship, the PAGE Awards or the Austin Film Festival. It checks the page limits, Courier 12, margins and page numbers, and looks for your name where a contest judges scripts without it. It lists what to fix and what to check yourself.</li>
                <li><strong>Notes on Budget Lines</strong> &mdash; Click the note icon at the end of any line of the <em>Budget Top Sheet</em> to say whose quote it is, what the rate includes or what is still to be agreed. Notes stay out of what you export until you tick <em>Include the notes</em>, beside <em>Every line</em>.</li>
                <li><strong>Rights and Source Material</strong> &mdash; Keep a record of what your script is based on and who gave permission, whether it is about real people, and the editions, translations and adaptations you have sold, with their territories and dates. <em>File &rarr; Export &rarr; Submissions and Pitch &rarr; Rights and Source Material&hellip;</em> points out an agreement that has ended or is about to, and saves the record as a PDF.</li>
                <li><strong>What a New Draft Changes for the Shoot</strong> &mdash; When the script is revised after you scheduled it, <em>Production &rarr; Shooting Schedule&hellip;</em> says so, and <em>What Changed&hellip;</em> lists the scenes, cast, tagged items and shoot days affected. You can also open a new draft as a file and see what it would change before you use it.</li>
                <li><strong>Music Cue Sheet</strong> &mdash; When the film or episode is finished, list its music for the broadcaster and the collecting societies, so that composers get paid. <em>Production &rarr; Music Cue Sheet&hellip;</em> starts from the songs your script names. Add the writers, publishers, use and length of each piece; it points out what is still missing, and saves the sheet as a PDF or CSV.</li>
                <li><strong>Hide Budget Amounts</strong> &mdash; <em>Hide amounts</em> in the Budget Top Sheet covers every rate, total and line note on your screen, for when someone is beside you or you are sharing it. You can still work on accounts, lines and days. It covers the budget reports too, and lasts until you choose <em>Show amounts</em>. Exported files still have the amounts.</li>
                <li><strong>Reports for Novels</strong> &mdash; With a manuscript open, <em>Production &rarr; Reports&hellip;</em> has three new reports. <em>Chapter Lengths</em> sets your chapters side by side, <em>Same-Length Sentences</em> finds stretches where the sentences are all about as long as each other, and <em>Dialogue Tags</em> counts every <em>said</em>, <em>whispered</em> and <em>hissed</em>, with the adverbs used beside them, in manuscripts written in English.</li>
                <li><strong>Compare Two Characters&rsquo; Voices</strong> &mdash; Do your characters sound alike? The <em>Character Voices</em> report in <em>Production &rarr; Reports&hellip;</em> puts any two side by side: how long their sentences are, the words only one of them uses, and all their lines scene by scene.</li>
                <li><strong>Plan the Inner and Outer Journey</strong> &mdash; In the Beat Board&rsquo;s <em>Templates&hellip;</em>, <em>Inner and Outer Journey</em> lays out eight sequences, with the hook and the lock, and puts how your hero changes inside at the top of each act. A last column asks what each character is for.</li>
                <li><strong>Page Limits for Self-Tape Sides</strong> &mdash; When you make sides for a self-taped audition, <em>Sides &amp; Selected Pages</em> can now tell you if they run over SAG-AFTRA&rsquo;s page limit. Choose the first self-tape, a low budget one or a later one under <em>Self-tape page limit</em>.</li>
                <li><strong>Check a Play Against a Call for Plays</strong> &mdash; With a play open, <em>Production &rarr; Check Before Upload&hellip;</em> compares it with what a theatre or contest asks for. Type in the limits its call gives for running time, pages, actors and the length of the synopsis, and say whether it wants a character page or a script without your name.</li>
                <li><strong>Scriptment: a Prose Outline With Dialogue</strong> &mdash; Tell the story in prose under scene headings and put in the dialogue you already have, on a line such as <em>MAYA: Where were you?</em> or under a character name. When you are ready for pages, choose a script format in <em>Format &rarr; Formatting Template&hellip;</em>: those lines become dialogue, and the prose becomes action or notes that do not print. Turn the format on in <em>Format &rarr; Script Format Preferences&hellip;</em>.</li>
                <li><strong>Notes That Do Not Print, in Final Draft Files</strong> &mdash; Lines in the <em>Note</em> element never print, and a Final Draft file leaves them out. It can now carry them as script notes: tick <em>Include notes that do not print in Final Draft files</em> in <em>Format &rarr; Footnotes &amp; Endnotes&hellip;</em></li>
                <li><strong>Rewrite Practice</strong> &mdash; Learn how a scene works by rebuilding it. <em>Story &rarr; Study &amp; Practice &rarr; Rewrite Practice&hellip;</em> shows you a scene while you note a short hint for each thing that happens, hides it while you rewrite it from the hints, then compares the two. Shuffle the hints to practice structure. You work on a copy, so the scene in your script never changes.</li>
                <li><strong>Check Your Script Before You Send It</strong> &mdash; Before you send a script out, answer the questions a reader is likely to ask about its concept, plot, characters, voice and craft. <em>Production &rarr; Self-Check&hellip;</em> asks 25 of them. Answer <em>Yes</em>, <em>Not yet</em> or <em>Doesn&rsquo;t apply</em>, add a note, link the scenes that show it, and compare your answers with the last draft&rsquo;s. There is no score, and only you see your answers.</li>
                <li><strong>Fuller Script Coverage</strong> &mdash; <em>File &rarr; Export &rarr; Submissions and Pitch &rarr; Script Coverage&hellip;</em> now has Weak Consider and Strong Consider, a score from 1 to 10, the budget level and comparable titles. Choose <em>Edit Areas</em> to rename, add or remove what you rate, and keep your own set for every new report. Reports you already wrote open as they were.</li>
                <li><strong>Writing Group</strong> &mdash; In a writing group? The new <em>Writing Group</em> tab in <em>File &rarr; Versions &rarr; Share a Reader Copy&hellip;</em> plans the meetings, and shows whose pages are due, who is over the page cap and who still owes notes. Members who leave notes on your reader copy are ticked off for you.</li>
                <li><strong>Prompt Book</strong> &mdash; Run the show from your script. In a stage play or musical, <em>Production &rarr; Prompt Book&hellip;</em> puts numbered light, sound and scenery cues on the words they are called on, with their standbys and the actors&rsquo; moves. They follow the words when the script is revised. Print a cue sheet for the whole show, or a prompt copy with everything in the margin.</li>
                <li><strong>Import From StudioBinder</strong> &mdash; Open a script exported from StudioBinder as a <code>.sbx</code> file, with its elements, scene numbers and dual dialogue. Choose it in <em>File &rarr; Import &rarr; Script File</em>.</li>
                <li><strong>Post-Production Script</strong> &mdash; Broadcasters ask for one with a finished episode. <em>File &rarr; Export &rarr; Subtitles, Captions and Dubbing &rarr; Post-Production Script&hellip;</em> puts every line in a Word grid with its time and speaker, the sounds in brackets and the text on screen, with the production ID on every page. Type the finished running time, and where scenes really start, and the times are fitted to them.</li>
                <li><strong>For Self-Hosted Collaboration Servers</strong> &mdash; Behind a proxy, each writer&rsquo;s address now has its own connection limit, instead of everybody sharing one. <code>WS_MAX_CONNECTIONS_TOTAL</code> sets a limit for the whole server, 500 by default. The charts at <code>/admin</code> reach back 60 hours instead of one.</li>
                <li><strong>Also Fixed</strong> &mdash; Reference pictures of characters and locations show in the web version when you are signed in. A short burst of writing counts from your first keystroke, not as 0 minutes. The fingerprint in the <em>Authorship Record</em> matches the script&rsquo;s Plain Text export, so somebody else can check it. Long names far down a report are no longer squeezed in its PDF. When a live session&rsquo;s host opens another script, the first one&rsquo;s notes, beats and budget no longer go with it. Comparing two versions of a shared project no longer shows its owner&rsquo;s ideas. Clicking in and out of a field on a character, a location or a scene no longer undoes a change made to it on another device. A format with a starting outline lists its scenes in the Navigator as soon as you choose it for an empty script. Text after an emoji is no longer lost when you import a Celtx file. Words you select the moment a reader copy opens can be commented on.</li>
              </ul>
              <div className="about-subsection-title">v2.21.0</div>
              <ul className="about-list">
                <li><strong>More Script Formats</strong> &mdash; New formats for <em>Half-Hour Single-Cam</em>, <em>Vertical Series</em>, <em>Animation</em>, <em>Musical</em>, <em>Stage Play (UK)</em>, <em>BBC Radio Drama</em> and <em>BBC Radio Sitcom</em>. In <em>Format &rarr; Script Format Preferences&hellip;</em>, tick the ones you want. A new Multi-Cam Sitcom script letters its scenes A, B, C, page lengths for TV formats are up to date, stage plays can print act, scene and page at the top of each page, and musicals get a <em>Musical Numbers</em> report.</li>
                <li><strong>Write Together With an Invite Code</strong> &mdash; Let someone write with you without an account, for you or for them. Choose <em>Use an invite code instead</em> in <em>Tools &rarr; Collaborate&hellip;</em> and send them the code. The script is end-to-end encrypted, so the server cannot read it. You can have up to 5 codes in use at a time. The collaboration server you use has to offer invite codes.</li>
                <li><strong>Drafts and Passes in One Script</strong> &mdash; <em>File &rarr; Versions &rarr; Drafts&hellip;</em> keeps every draft and pass inside the script, as a tree. Go back to any of them and keep writing, or open up to three side by side.</li>
                <li><strong>Story Timeline: Cause and Effect</strong> &mdash; <em>View &rarr; Panels &rarr; Story Timeline</em> can now show which scenes lead to which, and lay the scenes out in the order the story happens instead of the order it is told. On a computer it can have a window of its own.</li>
                <li><strong>Outline Beside the Script</strong> &mdash; <em>View &rarr; Panels &rarr; Outline Beside Script</em> puts a card next to each scene, level with its pages, with the synopsis and colour on it. The script and the cards scroll together.</li>
                <li><strong>Text Messages on Screen</strong> &mdash; Pick <em>Text Message</em> from the element list for a text or chat the audience reads. Write one message a line, starting with the sender&rsquo;s name.</li>
                <li><strong>Table Read Acts on Parentheticals</strong> &mdash; A line marked <em>(whispering)</em> or <em>(angry)</em> is said that way by more AI voices: ElevenLabs&rsquo; v3 and v4 models, which can now be chosen, and Azure voices that have speaking styles. For voices that cannot act, such as the ones on your device, tick <em>Vary speed and pitch by parentheticals</em> in the Table Read options.</li>
                <li><strong>New OpenAI Voices for Table Read</strong> &mdash; OpenAI shuts down the models behind its Table Read voices on January 6, 2027, so OpenDraft now uses the ones that replace them, with your existing API key and settings. <strong>They cost more:</strong> by OpenAI&rsquo;s prices, a minute of reading is roughly twice what <em>tts-1</em> cost. They follow parentheticals and each character&rsquo;s <em>Speech Pattern</em>, and there are two new voices, Marin and Cedar. The new models do not have Fable, Nova and Onyx, so a character with one of those is given another voice until you pick one. In <em>Settings &rarr; Table Read Voices</em>, <em>gpt-realtime-2.1</em> is a larger model that costs more.</li>
                <li><strong>Voices That Suit the Character</strong> &mdash; Automatic Table Read voices now follow the <em>Age</em> on a character&rsquo;s profile, and an accent or tone in <em>Speech Pattern</em>, as well as the gender. If your voices say their age or accent, as ElevenLabs voices do, some characters may sound different after this update. Voices you chose yourself stay as they are. When you like the cast, choose <em>Keep these voices</em> under <em>Cast</em> in the Table Read options, and it stays the same every time.</li>
                <li><strong>Scheduling File for Movie Magic and Gorilla</strong> &mdash; <em>File &rarr; Export &rarr; Story and Production &rarr; Scheduling File (.sex)&hellip;</em> saves the breakdown of every scene as a Scheduling Export file: its number, page, heading and length in eighths, its cast, and everything tagged in it by category. The file follows the format Movie Magic Scheduling and Gorilla Scheduling read as breakdown sheets, so the tags need not be entered again; it has not yet been tried in either program.</li>
                <li><strong>Budget Top Sheet</strong> &mdash; <em>Tools &rarr; Analytics &rarr; Budget Top Sheet&hellip;</em> costs the production account by account, with fringes, contingency and a running total. Add the script&rsquo;s cast, locations and tagged items in one click and fill in the rates; their days come from the Shooting Schedule and change with it. Export the top sheet on one page, or every line, as CSV or PDF.</li>
                <li><strong>Budget cash flow, comparison and fringes</strong> &mdash; the budget now shows what it spends each week, from the dates in the Shooting Schedule, and can be compared account by account with a checkpoint, another script in the project or a file. Payroll taxes, benefits and sales taxes can be named, given a cutoff and ticked line by line. The budget can be left out of the OpenDraft files and project ZIPs you export, or removed from the script.</li>
                <li><strong>Budget incentives, currencies and rates</strong> &mdash; add a tax credit or rebate, tick the lines that qualify, and the budget shows what it might pay and the net cost. Lines can be in other currencies, at an exchange rate you type. Import your own rate list from a CSV file and fill in lines from it; the list stays on your device and works in every script.</li>
                <li><strong>Episode Budgets and a Series Total</strong> &mdash; Give each episode of a series its own budget, starting from another episode&rsquo;s if you like. Inside the project, <em>Project &rarr; Series Reports&hellip;</em> adds them up, account by account and episode by episode. A day shot for several episodes is shared between them, so the series pays for it once.</li>
                <li><strong>Audiobook Narration Script</strong> &mdash; <em>File &rarr; Export &rarr; Book &rarr; Audiobook Narration Script&hellip;</em> sets a manuscript out for whoever records it, as Word or PDF: opening and closing credits, one numbered recording for each chapter with its estimated length, and a pronunciation guide and character notes in front. Say whether a person, an AI voice or an authorized copy of a real voice reads it, and ONIX and JSON-LD label the audiobook that way for shops. <em>Book Details</em> also has an audiobook ISBN.</li>
                <li><strong>Podcast Chapters and Transcript</strong> &mdash; In a podcast or radio format, <em>File &rarr; Export &rarr; Podcast Chapters and Transcript&hellip;</em> makes what a podcast host asks for beside the audio: chapters to paste into the episode&rsquo;s description or save as a file, and a transcript with the speakers&rsquo; names. Once the episode is recorded, type the times you know and the rest are fitted to them.</li>
                <li><strong>Table Read Audio and Talking Books</strong> &mdash; A new add-on saves a Table Read as an audio file, or as a talking-book EPUB that shows the script and highlights each line as it is read. Turn on <em>Table Read Audio and Talking Books</em> in <em>System Settings &rarr; Add-ons</em>, then find both under <em>File &rarr; Export &rarr; Add-ons</em>.</li>
                <li><strong>Content and Sensitivity Notes</strong> &mdash; Mark a passage in Script Notes with the content warnings it needs, or as a portrayal for a sensitivity reader to check. The new report in <em>Tools &rarr; Analytics &rarr; Reports</em> lists them scene by scene or chapter by chapter, and <em>Book Details</em> offers the warnings for the whole book.</li>
                <li><strong>Idea Inbox</strong> &mdash; Write an idea down before you know where it goes. Each project has an <em>Ideas</em> tab, and <em>Tools &rarr; Idea Inbox&hellip;</em> opens it over the script. File an idea under a script or a scene later, and Scene Details shows it when you get to that scene. With the Dictation add-on on, press <em>Speak</em> and say it instead.</li>
                <li><strong>Voice Notes on Scenes</strong> &mdash; Say what you think about a scene instead of typing it. <em>Record</em> in Scene Details keeps the recording with the scene, wherever the scene moves, or add an audio file you already have. Play it back later and write down what it says; with the Dictation add-on on, <em>Write It Out</em> does that for you on your own device.</li>
                <li><strong>Notes Rounds</strong> &mdash; <em>File &rarr; Import &rarr; Notes from a Letter&hellip;</em> turns a notes letter into a checklist, with each note on the scene it is about. <em>Notes Rounds&hellip;</em> in the Notes panel shows what different people said about the same scene side by side. Mark each note done, partly done or not taken, say what changed, and save the answers as a PDF or Word memo.</li>
                <li><strong>Choose Which Formatting to Remove</strong> &mdash; <em>Format &rarr; Remove Formatting&hellip;</em> takes off all formatting, or only the styles you tick: highlight, text colour, font, font size, bold, italic, underline, strikethrough, subscript or superscript. Select the text first, or leave the cursor in a line to clean up the whole line. It is also in the right-click menu under <em>Style</em>.</li>
                <li><strong>One Click to Highlight, One to Remove It</strong> &mdash; The toolbar&rsquo;s <em>Highlight</em> button now works like Bold: click it to highlight the selected text, and again to take the highlight off. With nothing selected, it removes the highlight the cursor is in. The arrow beside it opens the colours, and the last one you chose is remembered. It is also in <em>Format &rarr; Style</em>, with <kbd>&#8984;&#8679;H</kbd> (<kbd>Ctrl+Shift+H</kbd> on Windows and Linux).</li>
                <li><strong>Content Credentials</strong> &mdash; Tick <em>Add Content Credentials (C2PA)</em> in <em>File &rarr; Export &rarr; PDF</em>, or when you publish a book as an EPUB, to sign the file. A C2PA checker then shows changes made without signing the file again, and what you chose to say about AI in the text. Anyone can sign a changed copy with a certificate of their own, so give your readers yours (<em>Save Certificate&hellip;</em>) if they need to know a file came from you. It is all done on your device.</li>
                <li><strong>Reader Feedback in Your Script</strong> &mdash; Notes readers leave on a <em>Reader Copy</em> can now be added to your script as Script Notes, on the same words and under the reader&rsquo;s name. Readers can also select just the words they mean, or leave a note on the whole script, still without an account.</li>
                <li><strong>Story Links</strong> &mdash; <em>View &rarr; Highlights &rarr; Story Links</em> underlines the characters, locations and Story Bible entries named in the script. Rest the pointer on a name to see its description and every scene that names it, and click a scene to go there. <em>About&hellip;</em> in the right-click menu shows the same, and <em>Settings &rarr; Writing Tools &rarr; Keyboard Shortcuts</em> can give it a key.</li>
                <li><strong>Answer KDP&rsquo;s AI Questions</strong> &mdash; Amazon KDP asks about AI at every upload. <em>File &rarr; Export &rarr; Book &rarr; KDP AI Questions&hellip;</em>, in a Manuscript, shows what was logged for the script, including any words the AI Assistant inserted, and keeps your answers for the next edition.</li>
                <li><strong>Hooks and Paywall for Vertical Series</strong> &mdash; Mark the lines that hook the viewer and the episode the paywall comes before: right-click in a Vertical Series script, or use <em>Edit &rarr; Episode Markers</em>. A badge in the margin shows each one, and it never prints. The new <em>Episodes</em> report in <em>Tools &rarr; Analytics &rarr; Reports</em> lists every episode with its running time, its hooks and when they land, and whether it is free or paid, and points out episodes with no hook.</li>
                <li><strong>Suggested Tags</strong> &mdash; <em>View &rarr; Panels &rarr; Tags</em> has a new <em>Suggestions</em> tab. It lists the props, vehicles, costumes, animals, stunts, effects and sounds it finds in an English script, with the scenes they are in, and any untagged mentions of what you have already tagged. Tag them one by one or a category at a time, or turn them down. It runs on your device.</li>
                <li><strong>Schedules for Bigger Shoots</strong> &mdash; In <em>Tools &rarr; Analytics &rarr; Shooting Schedule&hellip;</em> a shoot day can belong to a second unit, with its own day numbers, call sheets and crew, and one schedule can hold scenes from the project&rsquo;s other episodes.</li>
                <li><strong>Department Breakdown</strong> &mdash; A new report under <em>Tools &rarr; Analytics &rarr; Reports&hellip;</em> lists what each department brings to each scene, in shooting order. Choose a department to export its own list. Series Reports has it for all the episodes together.</li>
                <li><strong>Who Wrote How Much</strong> &mdash; Taking over a script, or working out credit? The new <em>Writer Contributions</em> report in <em>Tools &rarr; Analytics &rarr; Reports</em> compares the script with its earlier drafts and shows how much of it comes from each writer: overall, in the dialogue, scene by scene and character by character. It follows lines that were edited, moved, split or joined, and says what it cannot tell.</li>
                <li><strong>One Story Bible for the Whole Series</strong> &mdash; In <em>Tools &rarr; Story Bible&hellip;</em>, keep an entry in <em>Every script in the project</em> and each episode or book shows the same one. <em>Who knows this</em> records which characters know an entry and the scene they learn it in, and warns you when one speaks of it too soon. Inside a project, <em>Project &rarr; Series Bible&hellip;</em> opens the shared entries, and Reports and Series Reports have a new <em>Who Knows What</em>.</li>
                <li><strong>Character Ages</strong> &mdash; Give a character a date of birth in their profile and a scene a date in the story, and <em>Scene Details</em>, the Scenes tab and the breakdown sheets show how old they are in it.</li>
                <li><strong>Names That Are Easy to Mix Up</strong> &mdash; <em>Script Health</em> now points out character names that sound alike, are spelled almost the same or start the same way, such as SARAH and SARA. It is on by default; untick it in Script Health&rsquo;s checks if you do not want it.</li>
                <li><strong>Cast Availability and Schedule Conflicts</strong> &mdash; Give cast and crew the dates they can or cannot work, with the calendar button in <em>Cast &amp; Crew</em>. <em>Tools &rarr; Analytics &rarr; Shooting Schedule&hellip;</em> then warns you when a shoot day falls on a date someone cannot work, or when a person works two days with the same date, and the new <em>Schedule Conflicts</em> report lists every one.</li>
                <DesktopDownloadsOnly><li><strong>Read a Script Without Opening It</strong> &mdash; On a Mac, select a script in Finder and press <kbd>Space</kbd>. On Windows, turn on Explorer&rsquo;s preview pane with <kbd>Alt+P</kbd> and click a script. Either way you see the whole script laid out as a screenplay, title page included. It works for OpenDraft, Final Draft, Fountain, Fade In, Highland, Open Screenplay Format, WriterDuet and Celtx files. The Mac App Store version does not have it yet.</li></DesktopDownloadsOnly>
                <li><strong>Dictate Without the &ldquo;Um&rdquo;s</strong> &mdash; The <em>Dictation</em> add-on can leave out sounds such as &ldquo;um&rdquo; and &ldquo;uh&rdquo;. Turn on <em>Leave out filler sounds</em> in its settings, under <em>System Settings &rarr; Add-ons</em>. Real words always stay, the panel lists what was left out, and <em>Use what was heard</em> puts it back.</li>
                <li><strong>Location Maps</strong> &mdash; In <em>View &rarr; Panels &rarr; Location Profiles</em>, a location&rsquo;s new <em>Map</em> tab holds a picture of the area, such as a town plan or a map of your story&rsquo;s world, with your other locations pinned on it. Each pin shows how many scenes are set there and lists them, and can lead to a map of its own. <em>Show on a map</em> beside an address opens it on OpenStreetMap.</li>
                <li><strong>Hands-Free Dictation</strong> &mdash; Click <em>Start hands-free</em> in <em>Tools &rarr; Dictation&hellip;</em> and just talk: each phrase is written at the cursor when you pause, and typing or rain in the background is ignored. It waits while you are in another window or a dialog. Your voice stays on this device. It needs the <em>Local Whisper</em> engine.</li>
                <li><strong>Scene Versions and Omitted Scenes</strong> &mdash; <em>Edit &rarr; Alternates &rarr; Scene Versions&hellip;</em> lists every scene that has other versions, and switches between them. The new <em>Omitted Scenes</em> report lists the scenes you omitted, by number.</li>
                <li><strong>Find Lines You Cut</strong> &mdash; <em>Edit &rarr; Paragraph History&hellip;</em> now follows a line after it moves, and its <em>Cut lines</em> tab lists what has left the script. <em>Put back</em> returns a line to where it was.</li>
                <li><strong>House Style</strong> &mdash; <em>Tools &rarr; House Style&hellip;</em> keeps the choices a publisher or editor settles, such as the comma before &ldquo;and&rdquo; or &ldquo;email&rdquo; without a hyphen, and lists the places that differ. Start with <em>Chicago 18</em> or your own list. It runs on your device.</li>
                <li><strong>Script Coverage</strong> &mdash; <em>File &rarr; Export &rarr; Submissions and Pitch &rarr; Script Coverage&hellip;</em> is a reader&rsquo;s report on a script, the way studios, agencies and contests write it. What the script already says is filled in for you.</li>
                <li><strong>Submission Packages for Plays and Books</strong> &mdash; The <em>Submission Package</em> now suits what you are sending: a cover letter and production resume for a play, or a query letter, synopsis and opening chapters for a book.</li>
                <li><strong>More for Books</strong> &mdash; <em>File &rarr; Export &rarr; Book</em> has more trim sizes and a large print edition. <em>Book Details</em> holds the ISBNs and what shops and libraries list the book by, and exports it as ONIX or JSON-LD. <em>Check a Print PDF&hellip;</em> looks for what print services most often send back, and <em>Serial Chapters</em> helps you publish one chapter at a time.</li>
                <li><strong>Captions, Dubbing and Audio Description</strong> &mdash; <em>File &rarr; Export &rarr; Subtitles, Captions and Dubbing</em> adds captions for deaf and hard-of-hearing viewers, a <em>Dialogue List and Dubbing Pack</em> in Excel, and a first draft of an audio description script.</li>
                <li><strong>Files Everyone Can Read</strong> &mdash; Give pictures <em>Alt text</em>, and turn on <em>Tag exported PDFs for screen readers</em> in <em>Settings &rarr; Accessibility</em>. Word, OpenDocument and web page exports carry real headings, PDFs and sides can be made in large print, and <em>Script Health</em> lists what would get in a reader&rsquo;s way.</li>
                <li><strong>Easier to See</strong> &mdash; In <em>Settings &rarr; Accessibility</em>, show the script in Atkinson Hyperlegible Mono or OpenDyslexic Mono, give the text cursor a colour of its own, or make the toolbar icons larger. Exports and printing keep the script&rsquo;s own font.</li>
                <li><strong>Midnight Theme and Dark PDFs</strong> &mdash; <em>Midnight</em> is a softer version of <em>Dark Pages</em>. A PDF can use either one&rsquo;s page colours for reading on a screen, and <em>Focus Mode</em> can underline or frame the line you are writing.</li>
                <li><strong>Say Names the Right Way</strong> &mdash; Fill in <em>Pronunciation</em> on a character or location profile, and Table Read says the name that way everywhere.</li>
                <li><strong>Dictation: Push-to-Talk and Script Names</strong> &mdash; Set a <em>Push-to-talk</em> shortcut in the <em>Dictation</em> add-on&rsquo;s settings, then hold it, speak and let go. Dictation also spells the script&rsquo;s characters and places the way you do.</li>
                <li><strong>Revision Colours and Cover Sheet</strong> &mdash; New revisions follow the standard colour order, up to Triple Tan; scripts already in revision keep the order they had. <em>Tools &rarr; Production &rarr; Revision Cover Sheet&hellip;</em> makes the memo that goes on top of revised pages, and <em>PDF (Revised Pages Only)</em> exports just those pages.</li>
                <li><strong>Writing Sprints, Stats and Authorship</strong> &mdash; In <em>Tools &rarr; Writing Goals &amp; Sprints&hellip;</em>, run several sprints with breaks between them, set your own length, or write until a set time. <em>Words Written</em> covers any period you choose, and <em>Authorship record&hellip;</em> saves a dated PDF of how the script was written.</li>
                <li><strong>Planning Your Story</strong> &mdash; The Story Bible has new kinds of entry for building a world, such as cultures, religions, languages and governments. The Beat Board has a <em>Snowflake Method</em> template, and <em>Interview</em> on a character&rsquo;s Story tab offers ready-made questions.</li>
                <li><strong>Intimacy and Stunt Scenes</strong> &mdash; A new <em>Intimacy</em> tag category records what a scene requires, such as a closed set or an intimacy coordinator. The <em>Intimacy and Stunt Scenes</em> report lists those scenes for the people planning them.</li>
                <li><strong>Element and Text Reports</strong> &mdash; Two new reports in <em>Tools &rarr; Analytics &rarr; Reports</em>: every element in order, and each scene&rsquo;s text ready to paste into a translation or subtitling sheet.</li>
                <li><strong>Colour Several Index Cards at Once</strong> &mdash; Click <em>Select</em> in the cards header, tick the cards, then click a colour.</li>
                <li><strong>A Tidier Export Menu</strong> &mdash; <em>File &rarr; Export</em> is now sorted into submenus, such as <em>Book</em>, <em>Story and Production</em>, and <em>Submissions and Pitch</em>.</li>
                <li><strong>Fixes and Improvements</strong> &mdash; A script no longer takes on the scene numbering, character relationships or saved scene filters of the one you had open before it; if one of your scripts shows scene numbers you did not turn on, turn them off under <em>Tools &rarr; Production</em>. Long scripts no longer stall at page breaks while you scroll. Cloud treatments open and save in the desktop and mobile apps, and cloud sync carries on once your email address is verified. Long lines in capitals stay inside their column in Arial and large print. Scripts linked to a Final Draft or Fountain file keep their revision colours, pacing and genres. The Linux app takes up about half the space it did, and a self-hosted web app opens faster on a first visit. <NotOnApple apple="On iPhones and iPads with iOS 15.0 to 15.3, and in Safari older than 15.4 on a Mac,">In Safari older than 15.4,</NotOnApple> Script Health, Shorten Script, Storyboard and Remove Elements open instead of leaving a blank screen.<NotOnApple> On Android 8 to 10, the script stays above the keyboard while you type.</NotOnApple></li>
              </ul>
              <div className="about-subsection-title">v2.20.0</div>
              <ul className="about-list">
                <li><strong>Manuscripts and Books</strong> &mdash; Write a novel or a short story: the format picker has a new <em>Prose</em> group with <em>Manuscript</em> and <em>Short Story</em>, both in standard manuscript format. Chapters start a new page and appear in the Navigator, Index Cards and Outline, paragraphs are double-spaced with an indented first line, and the title page can show a word count that keeps itself up to date. <em>File &rarr; Export &rarr; Book (EPUB or Print PDF)&hellip;</em> publishes a manuscript as an e-book or a print-ready PDF in a trade size, with a title page, copyright page, contents and running heads.</li>
                <li><strong>Every Format Prints Its Own Styling</strong> &mdash; PDF, Word and print now take each element&rsquo;s capitals, bold, italic, underline, alignment and font from the script&rsquo;s format. Multi-Cam Sitcom, Stage Play, Radio Play, Podcast, Comic Book and AV scripts print the way they look on screen; before, they printed with screenplay styling.</li>
                <li><strong>Dialogue Beside the Character Name</strong> &mdash; A format can start the speech on the same line as the name, in its own column, the way many Indian-language scripts are laid out. Edit the format&rsquo;s Character element and turn on <em>Speech starts beside the name</em>; the screen, page breaks, PDF and Word export all follow. Formats without the option are unchanged (#481).</li>
                <li><strong>Collapse Scenes</strong> &mdash; Fold a scene down to its heading with the arrow in the left margin, or use <em>View &rarr; Collapse Scenes</em> to collapse or expand one scene or all of them. Folding only changes what you see: saving, printing, exports and page numbers always use the whole script (#419).</li>
                <li><strong>Colour Themes</strong> &mdash; <em>View &rarr; Theme</em> now lists eight ready-made colour themes below Light, Dark and Dark Pages: Catppuccin Mocha and Latte, Dracula, Gruvbox Dark and Light, Nord, and Solarized Dark and Light. <em>Customize Themes&hellip;</em> opens <em>System Settings &rarr; General &rarr; Themes</em>, where you can make your own, keep the script pages white, and import or export themes as files. A theme colours the screen only: printing and PDF stay black on white (#478).</li>
                <li><strong>Your Own Keyboard Shortcuts</strong> &mdash; <em>System Settings &rarr; Writing Tools &rarr; Keyboard Shortcuts</em> lets you change, turn off or reset the shortcut of the File, Edit, Format and View commands. When the keys you choose are already taken it offers to swap the two, and <em>Import&hellip;</em> and <em>Export&hellip;</em> carry your shortcuts to another device (#479).</li>
                <li><strong>Saved Scene Filters</strong> &mdash; In the Navigator&rsquo;s filters, <em>Save Filter&hellip;</em> keeps a set of filters under a name, such as one character&rsquo;s night scenes. Saved filters sit at the top of the Scenes tab, keep up as you write, and travel with the script.</li>
                <li><strong>Research Beside the Script</strong> &mdash; <em>View &rarr; Panels &rarr; Split Screen &rarr; Second Pane &rarr; Research</em> keeps one of the project&rsquo;s files open while you write: a PDF, an image, a saved web page, text, audio or video. <em>Open beside the script</em> in the Asset Manager does the same.</li>
                <li><strong>Story Planning</strong> &mdash; <em>Tools &rarr; Character Arcs&hellip;</em> is a grid of scenes and characters for noting where each character stands in each scene. <em>Tools &rarr; Story Bible&hellip;</em> keeps linked entries for props, places, rules and lore, and lists the scenes that name them. <em>View &rarr; Panels &rarr; Visual Boards&hellip;</em> adds mind maps and mood boards. Mark a Script Note as a setup or as its payoff: Script Health points out setups that never pay off, and the Story Timeline draws the link. In the Outline, give a scene a page target and see how it measures up.</li>
                <li><strong>Scene Status and Your Own Fields</strong> &mdash; In Scene Details, choose <em>Edit statuses and fields</em> to give each scene a status (Outline, First Draft, Revised or Locked, or your own) and fields such as POV. They then appear in Scene Details, on Index Cards and in the Navigator, where you can filter by them. Character Profiles gain <em>Your fields</em> for anything else you want to record about a character.</li>
                <li><strong>New Reports</strong> &mdash; <em>Tools &rarr; Analytics &rarr; Reports</em> adds Scene Status, Character Arcs, Representation, First Appearances and the Bechdel Test, each with CSV and PDF export.</li>
                <li><strong>Act and Sequence Colours</strong> &mdash; Choose a colour for each act and sequence in the Navigator&rsquo;s Structure tab. <em>View &rarr; Highlights &rarr; Act and Sequence Colors</em> shows them as bands in the script&rsquo;s margin and in the Scenes tab, and the PDF export dialog can print them.</li>
                <li><strong>Rehearsing and Reading Aloud</strong> &mdash; <em>Tools &rarr; Run Lines</em> rehearses one part while Table Read reads the others: it waits at your lines, and can show them as first letters only or hide them. <em>Tools &rarr; Teleprompter</em> scrolls the script full screen at a steady speed, with mirroring, text size and a one-character filter. For actor copies, <em>Highlight lines of</em> in the PDF and Sides export dialogs highlights each chosen character&rsquo;s lines in a colour of their own.</li>
                <li><strong>Shot Lists With Camera Details</strong> &mdash; Each shot in Scene Details can carry its size, angle, movement, lens and setup time, and a storyboard frame. The Shot List report shows them, with the total setup time.</li>
                <li><strong>Getting a Draft Ready</strong> &mdash; <em>Format &rarr; Draft Style&hellip;</em> switches between a spec draft and a production draft in one step. Turn on <em>Check the script&rsquo;s length</em> when you edit a format, and Script Health says when the script runs short or long for it. SmartType completes <em>(PRE-LAP)</em> and common shots such as <em>BACK TO SCENE</em>. <em>Only the first pages</em> in the PDF export dialog exports an excerpt, and <em>Tools &rarr; Writing Goals &amp; Sprints&hellip;</em> has a draft target with a due date that works out how much to write each day.</li>
                <li><strong>While You Write</strong> &mdash; Pressing <kbd>Tab</kbd> after a character name starts the parenthetical with its parentheses already in place (#438). Focus Mode can show a word count strip, hide the page edges and play soft typing sounds.</li>
                <li><strong>More to Import and Export</strong> &mdash; Import Scrivener projects, and bring the highlights and comments from a marked-up PDF in as Script Notes on the same words. Export OpenDocument Text (.odt) for LibreOffice and Google Docs, subtitles as .srt or .vtt, and a pitch document with the logline, story, characters and writer.</li>
                <li><strong>Who Wrote What</strong> &mdash; <em>View &rarr; Highlights &rarr; Who Wrote What</em> shades the text each collaborator wrote during a shared session in a colour of their own. It shows on screen only and never prints.</li>
                <li><strong>Accessibility</strong> &mdash; Screen readers announce the element, scene and page as the cursor moves, and <em>Where Am I?</em> reads out everything about the cursor&rsquo;s position. Index Cards, Outline rows and Beat Board beats have a <em>Move</em> button and keyboard moves as an alternative to dragging. <em>Increase Contrast</em>, <em>Wider Text Spacing</em> and a switch for single-key shortcuts are in <em>System Settings &rarr; Accessibility</em>. <em>Format &rarr; Language of Text&hellip;</em> marks text written in another language for screen readers, Table Read and spell check.</li>
                <li><strong>Beat Board Photos</strong> &mdash; In a project, photos on beats are now stored as project files instead of inside the script, so a script with photos stays small and syncs to the cloud. Large photos can be compressed or kept as they are, and each upload shows its progress (#406).</li>
                <li><strong>Fixes and Improvements</strong> &mdash; A speech longer than a page that began near the bottom of a page lost its later paragraphs in the PDF; it now carries on across pages with (MORE) and CONT&rsquo;D. Pages no longer show blank gaps when you come back from the Beat Board, Index Cards, Outline or Statistics, and Navigator tabs you left out of the layout stay out (#419). Sign-in says what is wrong with a mistyped email address. File previews open in the web app while you are signed in. <em>Help &rarr; OpenDraft Website</em> opens the website.<NotOnApple> The Android APK on GitHub is much smaller, also comes as an arm64-only file, and contains no Google libraries (#459).</NotOnApple></li>
              </ul>
              <div className="about-subsection-title">v2.19.0</div>
              <ul className="about-list">
                <li><strong>Batch Import and Export</strong> &mdash; Bring several scripts or a whole folder into a project at once. Import from shared Dropbox and Google Drive links, or export selected scripts in several formats with saved presets and reading-copy options.</li>
                <li><strong>Project Archives</strong> &mdash; Preview a project before saving or opening its ZIP archive. Move scripts, treatments, project details and locations between device and cloud projects. Device archives can also carry assets and version history.</li>
                <li><strong>Project Menus and Series Tools</strong> &mdash; Use the Project menu, card menus and sync control to manage a project. Run Series Reports across episodes, or preview and apply a character or location rename across selected scripts. Projects that support versions save a checkpoint before the rename.</li>
                <li><strong>Submission Packages and Follow-Ups</strong> &mdash; Export a package with the script, a one-page summary and a query letter. The project&rsquo;s Submissions tab shows status and history and flags submissions due for a follow-up.</li>
                <li><strong>Editing and Rewriting</strong> &mdash; Find and replace text by element type or by speaker, remove selected element types from a script or a copy, and compare your draft with an external file. Shorten Script shows where small edits could reclaim lines.</li>
                <li><strong>Words, Names and Symbols</strong> &mdash; Look up English synonyms in the Thesaurus, browse character name ideas, and insert common symbols from the editor. Change selected text to lowercase or capitalize each word, and turn on smart quotes and dashes in Settings.</li>
                <li><strong>Formats and Story Structure</strong> &mdash; Preview format changes, choose where act breaks go, undo a format switch, or reapply an edited template. Import WriterDuet templates as new scripts, start a Beat Board from a story structure template, and export the Outline and Beat Board as Markdown or PDF.</li>
                <li><strong>Production Planning</strong> &mdash; View the shooting schedule as a stripboard, prepare call sheets, and see when cast members work in Day Out of Days. Track story days and costumes, export shot lists and breakdown sheets, and keep a Cast &amp; Crew contact list whose actors and phone numbers appear on call sheets.</li>
                <li><strong>Script and Character Analysis</strong> &mdash; See where characters appear and how much they speak, see which characters share scenes, and review word usage and repeated phrases.</li>
                <li><strong>Storyboard</strong> &mdash; Add pictures and captions to each scene and shot, put them in order, and export the storyboard as a PDF.</li>
                <li><strong>Export, Print and EPUB</strong> &mdash; Navigate exported PDFs with scene bookmarks and see the script&rsquo;s title, author and language in document properties. Export scripts as plain text or as a web page, print selected index cards, and export treatments as EPUB ebooks.</li>
                <li><strong>Reader Copies</strong> &mdash; Choose whether shared reader pages display the OpenDraft credit. OpenDraft remembers your choice.</li>
                <li><strong>Free Web Tools</strong> &mdash; Open the converter, script timer, draft comparison, PDF watermarking, sides, reports and character name tools directly in your browser. Open a sample script to try the editor.</li>
                <li><strong>Fixes and Improvements</strong> &mdash; Account Settings opens after sign-in, and Script Statistics refreshes when a script loads. Menus open and dismiss more reliably, typing works in browsers without touch events, and imports better preserve Final Draft RTF text and WriterDuet revisions. Table Read starts more reliably in the background on supported devices. The mobile app can ask for a store rating after saved edits.</li>
              </ul>
              <div className="about-subsection-title">v2.18.1</div>
              <ul className="about-list">
                <li><strong>Linux AppImage</strong> &mdash; The AppImage now opens for users without administrator privileges.</li>
              </ul>
              <div className="about-subsection-title">v2.18.0</div>
              <ul className="about-list">
                <li><strong>Scribe</strong> &mdash; Turn photos, scanned PDFs and audio recordings into screenplay text. Enable Scribe in <em>System Settings &rarr; Add-ons</em>, then choose <em>Tools &rarr; Text from Image</em> or <em>Transcribe Audio File</em>. Review and edit the result before inserting it as screenplay elements or Action paragraphs. Choose an on-device engine or a server in the add-on settings.</li>
                <li><strong>Reader Copies</strong> &mdash; Share a frozen draft or the latest saved cloud version by link. Readers can leave notes on individual paragraphs in their browser without an account. Review feedback in OpenDraft and set an expiration date or stop sharing at any time.</li>
                <li><strong>Shooting Schedule</strong> &mdash; Assign scenes to shoot days and see each day&rsquo;s page eighths and cast. Export the schedule as a CSV.</li>
                <li><strong>Paragraph History and Silent Cast</strong> &mdash; Follow a single paragraph through earlier screenplay checkpoints. The Cast Report also shows characters who appear in a scene without speaking.</li>
                <li><strong>RTF Import</strong> &mdash; Open screenplays saved in Rich Text Format, including files from other screenwriting apps and word processors.</li>
                <li><strong>Shared Projects and Sync</strong> &mdash; Find projects shared with you alongside your own. See items that need attention in Sync Issues and decide what to retry or keep. Edits that could not reach a live session stay available on your device.</li>
                <li><strong>A Menu Bar on the Project Screens</strong> &mdash; The Projects screen and each project have File, Help and your account across the top. Inside a project, <em>File &rarr; Export Project as ZIP&hellip;</em> saves the whole project as one file and <em>File &rarr; Project Properties&hellip;</em> opens its details. On the Projects screen, <em>File &rarr; Import Project from ZIP&hellip;</em> opens one as a new project, and now works for cloud projects too, images included.</li>
                <li><strong>Experimental Updates</strong> &mdash; Turn on <em>Help &rarr; Experimental Updates</em> in desktop download builds to try upcoming releases.</li>
                <li><strong>See What a Format Change Does</strong> &mdash; Choosing a new format for a script that already has pages now asks first and shows what will change, such as indents, spacing or new page breaks. If nothing on the page will move, it says so. Switching to a format written in acts, like 1-Hour TV Drama, offers to add act breaks at scene breaks, and you can choose where each act starts. Your text is never changed, and <em>Undo</em> on the message afterwards puts the old format back. With the script&rsquo;s own format selected, the button reads <em>Re-apply</em>: it fixes lines that no longer follow an edited template and offers act breaks to a script that has none.</li>
              </ul>
              <div className="about-subsection-title">v2.17.0</div>
              <ul className="about-list">
                <li><strong>Sidekick</strong> &mdash; Open <em>Tools &rarr; Sidekick &rarr; Show Sidekick</em> to keep to-dos, ideas and cut passages with the screenplay. Choose a task type to file selected text or add a standalone idea. Find the original passage, restore a cut, or export a task list. Turn it on in <em>System Settings &rarr; Add-ons</em>.</li>
                <li><strong>Custom Title Pages</strong> &mdash; In the Title Page editor, choose <em>Custom</em> to arrange your own text blocks, fields and images. The custom page travels with the screenplay and appears in PDF and Word output.</li>
                <li><strong>Whole-Project Cloud Sync</strong> &mdash; Sync device projects with their screenplays, treatments, project details, locations and assets. Edits to different lines can merge automatically. Use <em>Review and merge</em> to compare copies and choose what to keep when edits overlap.</li>
                <li><strong>Notes and Trackpad Selection</strong> &mdash; The Notes toolbar button opens or closes the panel. To attach a note to selected text, choose <em>Add Script Note</em> in the Notes panel or the screenplay context menu; the Tags panel has a matching <em>Create Tag</em> button. You can drag to select screenplay text with a mouse or trackpad in the mobile editor.</li>
                <li><strong>Saving and Sign-In</strong> &mdash; A script you just saved no longer offers crash recovery on reopening. Deleting an open script closes it cleanly. You can stay signed in for up to 90 days between visits. If the session expires, OpenDraft offers your last account.</li>
                <li><strong>Drag and Drop on Desktop</strong> &mdash; Drop a supported screenplay file into the writing window to import it.</li>
                <li><strong>Add-ons and Plugin Data</strong> &mdash; Developers can bundle plugins for desktop and mobile or deploy web add-ons on a server. Plugins can keep their data with the screenplay and contribute panels, file formats and reports.</li>
              </ul>
              <div className="about-subsection-title">v2.16.1</div>
              <ul className="about-list">
                <li><strong>Opens Again</strong> &mdash; <NotOnApple apple="On iPhone and iPad, 2.16.0 closed as soon as the editor opened.">On some devices, 2.16.0 closed as soon as the editor opened.</NotOnApple> It opens normally again, with everything 2.16.0 brought.</li>
              </ul>
              <div className="about-subsection-title">v2.16.0</div>
              <ul className="about-list">
                <li><strong>Panels in Their Own Windows</strong> &mdash; Every panel has a pop-out button beside its close button: each Navigator tab, Notes, Character Profiles, Tags, Location Profiles, Scene Details, the Dialogue Tuner, Suggestions, Table Read and add-on panels. The panel in the new window is the same live panel &mdash; edit, search and jump to the script from it, and shortcuts such as Save work there. Once one window is open, the button can add another panel to it as a tab. The first time, a window opens right where the panel was, at the same size, and after that where you last left it. In the desktop app panel windows float above the script and hide while you are in another app. The same button, or closing the window, puts the panel back. This works in the desktop app and in desktop web browsers; on phones and tablets panels stay in the app.</li>
                <li><strong>Cloud Scripts Offline</strong> &mdash; In the desktop and mobile apps, a cloud screenplay you have opened once is kept on the device and opens without a connection. Saves go to the device first and upload when you are back online; the save status shows whether the copy is synced, waiting or needs attention, with the last sync time. If another device changed the script in the meantime, nothing is overwritten: choose <em>Use cloud version</em> or <em>Upload my version</em>, after keeping a copy with <em>File &rarr; Save As</em> if you want both.</li>
                <li><strong>Sync a Device Project With the Cloud</strong> &mdash; A library project under <em>This device</em> can now <em>Sync with OpenDraft Cloud</em>, so its screenplays reach the same account on your other devices while the project stays where it is. Saves upload in the background and the project shows when it last synced. A screenplay changed in both places is listed with <em>Keep this device&rsquo;s version</em> and <em>Use the cloud version</em>, and the version you do not keep is saved as a new screenplay, so nothing is lost. <em>Stop syncing</em> leaves both copies in place.</li>
                <li><strong>Windows Open Where You Left Them</strong> &mdash; The desktop app remembers the window&rsquo;s size and display, and whether it was maximised or full screen. If that display is gone or smaller, the window is fitted onto one that is there. <em>File &rarr; New Window</em> opens on the display you are working on.</li>
                <li><strong>Toolbar for a Foldable Held Like a Laptop</strong> &mdash; Half open with the crease across the screen, your toolbar takes two rows beside the crease, below it or above it when the keyboard leaves too little room. Drop-down choices run along the second row, with the arrow keys, <kbd>Enter</kbd> and <kbd>Esc</kbd> working through them, and your toolbar keeps its choices and order when you change posture.</li>
                <li><strong>Arrow Keys No Longer Move Panels or Toolbar Controls</strong> &mdash; In <em>Edit layouts</em>, arrow keys move focus through <em>Group</em>, <em>Place on</em> and <em>Side of the bar</em> without changing anything, and the <em>Opens in</em> menus let you browse first. Press <kbd>Space</kbd> or <kbd>Enter</kbd> to apply the move.</li>
                <li><strong>Also Fixed</strong> &mdash; In the phone and tablet apps, confirmations such as deleting a location, template, title page or dictionary, or revoking a device, went ahead without asking; they ask again.<NotOnApple apple=" An iPad is listed as an iPad, not a Mac, under Active devices."> On Android, the menu bar stays on screen while the keyboard is open and you scroll.</NotOnApple> After switching accounts, the previous account&rsquo;s cloud screenplay closes plainly instead of failing to load, and leaves a clean blank page. An error that repeats is shown once, and a cloud conflict shows in red rather than the green used for <em>Saved</em>. Clicking a scene in the Navigator while you type works every time, and typing in long scripts does less work again.</li>
              </ul>
              <div className="about-subsection-title">v2.15.0</div>
              <ul className="about-list">
                <li><strong>Character Profiles, Location Profiles and Scene Details</strong> &mdash; Characters and locations open as a list with one record at a time on tabs: <em>Profile</em>, <em>Story</em>, <em>Voice</em>, <em>Relationships</em> and <em>Scenes</em> for a character, <em>Details</em>, <em>Production</em> and <em>Scenes</em> for a location. A character keeps named costumes with reference pictures, and a location a description, named looks such as Day and Night, and reference images. The first picture is the icon in the list. The new <em>View &rarr; Panels &rarr; Scene Details</em> shows the scene you are in: where it is set and how the place looks, a note on the setting, every character with the costumes they wear in order, people there who do not speak, what is tagged and its shots. It all travels with the scene, so it moves when the scene moves and is shared in a collaboration session. Profiles and pictures from earlier versions open as they were. In the desktop and mobile apps, Location Profiles now keep their locations on the device; before, they needed a cloud account.</li>
                <li><strong>Planning Views Beside the Script on Foldables</strong> &mdash; On a foldable held open, like a book or like a laptop, the Page View, Index Cards, Outline and Beat Board open in the companion area while the script stays on screen, across the fold or below it. Folding or unfolding keeps the same view, its draft and where you were typing, and asking for the same view again brings its tab forward. <em>View &rarr; Split Screen</em> follows the fold too, and <em>One Pane</em> closes whichever companion is open. Phones, desktops and a folded cover screen keep the full-screen and split views they had, with the orientation you chose (#231).</li>
                <li><strong>Planning Views Behave More Predictably</strong> &mdash; Opening Index Cards now closes the Outline, Beat Board, Statistics and split screen, and opening a split screen closes Index Cards, so only one planning view is open at a time. Clicking a scene in an Outline shown in a split pane goes to that scene instead of opening the full Outline, scene details and navigation work inside every embedded planning view, and undo in a planning view no longer undoes the script.</li>
                <li><strong>Customise the Workspace by Keyboard</strong> &mdash; In <em>View &rarr; Layout &rarr; Edit layouts&hellip;</em>, each group of choices is a single Tab stop and the arrow keys, <kbd>Home</kbd> and <kbd>End</kbd> move through it, skipping choices that are unavailable. The tabs take <kbd>Home</kbd> and <kbd>End</kbd> too. Focus stays on the control you were using when you reorder, remove or add toolbar controls, regroup panels or cancel a layout name, <kbd>Esc</kbd> cancels a keyboard drag without closing the dialog, and <em>Save current layout as</em> is readable in the dark theme.</li>
                <li><strong>Opens on Older Devices Again</strong> &mdash; <NotOnApple apple="On iPhones and iPads with iOS 15, or iOS 16 before 16.4, and on Macs with a Safari older than 16.4,">In web browsers older than Safari 16.4, such as Safari 15 on a Mac,</NotOnApple> OpenDraft stopped at &ldquo;Loading timed out&rdquo; instead of opening. It starts normally there again, and renaming a character and importing a PDF work there too.</li>
                <li><strong>Faster Typing in Long Scripts</strong> &mdash; Ordinary typing inside a paragraph no longer rebuilds every page break; the breaks are only recalculated when a page could actually change (#229).</li>
                <li><strong>Rate OpenDraft</strong> &mdash; In the phone and tablet apps, <em>Help &rarr; Rate OpenDraft&hellip;</em> opens the store&rsquo;s review page. Now and then, after an export, they may also ask for a rating with the store&rsquo;s own sheet: at most once a version, never while you are typing or have a dialog open, and only after you have used OpenDraft for a while.</li>
                <li><strong>Also Fixed</strong> &mdash; The minimise, maximise and close buttons work again in the Linux app on Wayland (#271). <kbd>Esc</kbd> restores a maximised Beat Board column from the full view again. In a narrow panel, a profile&rsquo;s name, buttons and costume names are no longer cut off.<NotOnApple> On Android phones, dialogs no longer sit under the status bar.</NotOnApple></li>
              </ul>
              <div className="about-subsection-title">v2.14.2</div>
              <ul className="about-list">
                <li><strong>A Footer That Follows Your Layout</strong> &mdash; The status bar&rsquo;s lines &mdash; the script&rsquo;s name, save state, current element, acts, running time, words, revision colour, writing goal and page &mdash; are now items you place like any control: take one off, put it back, or move it to the start, centre or end in <em>View &rarr; Menu &amp; Toolbar &rarr; Customise toolbar&hellip;</em>. At every size of window or screen the footer shows what you placed, where you placed it, in your order, for as long as it fits. What does not fit opens above the footer from the arrow at its end, wrapping onto more lines, instead of being cut off at the edge. On a phone or a narrow window the script&rsquo;s name and save state shorten to fit.</li>
                <li><strong>One Zoom Control</strong> &mdash; <em>Zoom Buttons</em> and <em>Zoom Slider</em> are now one <em>Zoom</em> control for either bar: buttons, a slider or both, with the percentage and <em>Fit width</em>. The footer&rsquo;s zoom follows that choice, which it ignored before. It sits at the end of the footer; a layout that had both keeps the footer&rsquo;s, and the toolbar has room for something else. Put it back on the toolbar from the same dialog if you prefer it there.</li>
                <li><strong>Icons on a Phone&rsquo;s Toolbar</strong> &mdash; One row on a phone has no room for names, so the toolbar shows icons there whatever labels you chose on a larger screen, and the dialog says so instead of offering the choice.</li>
                <li><strong>Also Fixed</strong> &mdash; An add-on&rsquo;s panel appears as soon as the add-on is switched on, without reopening the script. Resizing the window across the width where panels dock keeps the writing pad open with its draft.</li>
              </ul>
              <div className="about-subsection-title">v2.14.1</div>
              <ul className="about-list">
                <li><strong>Menu Names Back on Phones</strong> &mdash; 2.14.0 showed only icons in the menu bar on phones, in both Compact and Comfortable. File, Edit, Format, View, Tools and Help are named again, and the bar scrolls sideways when they do not all fit, as before. A foldable opened like a book still shows icons only on the half beside the hinge, where there is no room for the names.</li>
                <li><strong>Layout Choices Only Where They Apply</strong> &mdash; Panel layouts arrange the left, right and bottom docks, which a window only has when it is wider than 1100 pixels. On phones, narrower windows and foldables the panels open over the script instead, so a layout changed nothing there. <em>View &rarr; Layout</em>, the Views drop-down, the toolbar&rsquo;s right-click menu and the Layout dialog no longer offer them on those screens. The toolbar and footer can still be customised everywhere.</li>
              </ul>
              <div className="about-subsection-title">v2.14.0</div>
              <ul className="about-list">
                <li><strong>Arrange the Workspace Your Way</strong> &mdash; Every Navigator tab and tool panel can now sit in the left, right or bottom dock, as tabs or stacked, or be left out. The toolbar and the status bar take any control, shown as an icon, a name or both. Arrange it all by dragging in <em>View &rarr; Layout &rarr; Edit layouts&hellip;</em> (or right-click the toolbar), save the result as a named layout, and switch layouts in one click. <em>Today&rsquo;s layout</em> keeps things as they were (#273).</li>
                <li><strong>Split Screen</strong> &mdash; <em>View &rarr; Split Screen</em> puts the Page View, Index Cards, Outline or Beat Board beside the script, side by side or stacked. The Page View draws whole pages as they will print, and a card in the second pane jumps the script to its scene.</li>
                <li><strong>Speed View for Drafting</strong> &mdash; <em>View &rarr; Layout &rarr; Speed</em> keeps your page, margins and font but drops the page breaks, for one continuous scroll. Page numbers, <em>Go to Page</em> and every export are unchanged, and Speed remembers its own zoom.</li>
                <li><strong>Story Map and Index Cards</strong> &mdash; <em>View &rarr; Panels &rarr; Story Map</em> shows the scenes as a strip under the script, sized by pages or by screen time; click one to go there. Index Cards now fill the editor with the whole grid, with the same strip along the bottom, and clicking a card&rsquo;s heading takes you to that scene.</li>
                <li><strong>A Handier Navigator</strong> &mdash; Edit a synopsis right in the list (<kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels), pick a scene colour from its number, open or close each scene&rsquo;s synopsis or all of them, and see the page every scene starts on. Headings follow your format&rsquo;s capitals, and the <em>Aa</em> button shows them in the script&rsquo;s font. The status bar has a zoom slider, an editable percentage and <em>Fit width</em> (#273).</li>
                <li><strong>Line Spacing</strong> &mdash; <em>Format &rarr; Line Spacing&hellip;</em> opens the script up a little or a lot, with a preview and the change in page count before you apply it. The screen, the PDF, Word and Final Draft exports all follow it. The Multi-Cam Sitcom format&rsquo;s double-spaced dialogue now reaches the screen and exports too, so the PDF has the same number of pages as the editor (#273).</li>
                <li><strong>Changing the Script&rsquo;s Font Size</strong> &mdash; Select the whole script and pick a size, and that becomes the script&rsquo;s size: pages re-flow on the same paper, and the PDF breaks its pages exactly where the editor does (#270).</li>
                <li><strong>PDFs in Every Language</strong> &mdash; Polish and other accented letters print in the same typeface as the rest of the line, in Courier and Arial scripts alike, instead of switching font mid-word. Vietnamese now prints in full, Khmer, Lao, Myanmar, Ethiopic, Cherokee and Tibetan print for the first time, and a script in Chinese makes a PDF of kilobytes rather than megabytes (#269).</li>
                <li><strong>Settings, Sorted</strong> &mdash; Settings now has seven sections in a sidebar &mdash; General, Saving &amp; Backups, Writing Tools, Print &amp; Export, Account &amp; Sharing, Add-ons and Advanced &mdash; and a search box that finds the one you want. Server addresses moved to Advanced, since most writers never need them.</li>
                <li><strong>Foldables and Phones</strong> &mdash; Held open like a book, the menu bar and status bar fit on the script&rsquo;s side of the hinge, with the menus showing icons only when their names do not fit. On a phone held sideways, the writing pad keeps its <em>Insert</em> button in reach (#231).<NotOnApple> On Android, the keyboard stays closed once you close it, the writing pad stays above the keyboard, and Table Read with the system voice keeps reading in the background, with play, pause and skip in its notification.</NotOnApple></li>
                <li><strong>Also Fixed</strong> &mdash; Table Read stays on the line you chose when you or a collaborator edit the script above it. A default invite length of 30 minutes no longer turns into one hour after a restart. Long scripts scroll more smoothly in the Linux app (#229). In the PDF import preview, the selected row stays visible when you move with <kbd>Ctrl</kbd>/<kbd>&#8984;</kbd> and the arrow keys.<NotOnApple> On Android, picking a file far too large to be a script, such as a video, now says so instead of closing the app.</NotOnApple></li>
              </ul>
              <div className="about-subsection-title">v2.13.0</div>
              <ul className="about-list">
                <li><strong>Foldable Phones</strong> &mdash; When OpenDraft can see a phone&rsquo;s fold, it lays itself out for each way you hold it. Folded, the script fills the cover screen under a compact toolbar; where the cover keeps its clock in a column down one edge, the menu button sits at the foot of that column, covering nothing, and can be dragged out and back. Opened like a book, the page fits the width with the Navigator and your panels beside it in one column of tabs, and the writing pad shares those tabs without losing its draft. Half-open like a laptop, panels move below the script. Layout choices made folded and open are remembered separately, and <em>Help &rarr; Diagnostics</em> reports what OpenDraft sees of the fold (#231).</li>
                <li><strong>Script Health</strong> &mdash; <em>Tools &rarr; Analytics &rarr; Script Health</em> finds repeated production references, empty scene headings, incomplete dialogue blocks and unresolved notes. The checks run on your device, with no account, connection or API key. It is also one of the <em>Reports</em>, with the same CSV and PDF export (#243).</li>
                <li><strong>Spellcheck in Several Languages</strong> &mdash; <em>Edit &rarr; Spelling &amp; Grammar &rarr; Spellcheck Languages</em> lists every dictionary, including Polish and any you installed from a link. Tick several for a script written in more than one language; one not yet installed downloads when you pick it. The choice is saved with the script and kept when you switch between scripts.</li>
                <li><strong>Better Keyboard and Screen Reader Support</strong> &mdash; Dialogs keep the keyboard inside them and hand it back to where you were when they close. Menus and their submenus, panels and tabs can all be worked from the keyboard, formatting buttons say whether they are on, and notifications are read out: routine ones close after four seconds, errors stay until dismissed. Focus outlines are easy to see, and high-contrast and reduced-motion settings are followed. In keyboard lists, the row under the mouse is a quieter grey, so two rows never look selected.</li>
                <li><strong>Faster Typing in Long Scripts</strong> &mdash; The Navigator and the status bar&rsquo;s word count and running time catch up when you pause, and at least every three seconds while you keep typing, instead of on every key. In a 150-page script each keystroke does a fraction of the work it did (#229).</li>
                <li><strong>Also Fixed</strong> &mdash; Printing without the title page leaves it out again (#98). Resizing the window keeps your place in the script and the zoom you chose. On the Mac, <em>File &rarr; Recover Original File</em> keeps the copies of files with the same name in different folders apart, and saves that cannot replace a file safely back it up first. Typing to jump in a menu works with Indian-language scripts, and opening <em>Help &rarr; Diagnostics</em> from the menu button closes the menu.</li>
              </ul>
              <div className="about-subsection-title">v2.12.0</div>
              <ul className="about-list">
                <li><strong>Exports Work Again in the Mac App Store Version</strong> &mdash; Every export, <em>Save As</em> and save of a linked file could fail with &ldquo;Operation not permitted&rdquo; in the Mac App Store version, because OpenDraft first wrote a temporary file beside the one you picked and macOS only lets it use the file itself. Saves now go through macOS&rsquo;s own file replacement, which keeps them safe without needing the rest of the folder. On the Mac, the copy kept before replacing another app&rsquo;s file now lives inside OpenDraft: get it back with <em>File &rarr; Recover Original File&hellip;</em> (#241).</li>
                <li><strong>Highlights You Can Remove in Word</strong> &mdash; Highlights in a Word export are now Word&rsquo;s own highlights, so Word&rsquo;s highlighter can change or remove them. Word has a fixed set of highlight colours, so each one uses the closest: pale yellow becomes yellow, sky blue turquoise. To keep the exact colours instead, turn on <em>Settings &rarr; Word Export &rarr; Keep the exact highlight colors</em> (#226).</li>
                <li><strong>Faster Typing in Long Scripts</strong> &mdash; Typing, and especially holding <kbd>Backspace</kbd>, no longer redraws the menus, toolbar, Navigator and status bar on every key, so long scripts stay responsive. On Linux, the desktop app also keeps WebKitGTK&rsquo;s fast GPU drawing on with Intel and AMD graphics (#229).</li>
                <li><strong>Media Keys for Table Read</strong> &mdash; In a web browser, your keyboard&rsquo;s media keys, headset buttons and the system&rsquo;s media controls play, pause and step through Table Read, and show the scene and speaker being read.</li>
                <li><strong>Signing In for the First Time</strong> &mdash; On a device where nobody has signed in yet, <em>Sign In</em> reminds you to create an account first, with a link to <em>Create Account</em>. An email with no account says so and offers the same link.</li>
                <li><strong>Clearer Diagnostics</strong> &mdash; <em>Help &rarr; Diagnostics</em> shows the version actually installed, and the last file save that failed in this session, with the step that failed. <em>Copy Report</em> includes both.</li>
                <li><strong>Also Fixed</strong> &mdash; Scene numbers of two or more digits no longer stack one digit per line in the margin (#233). On narrow screens, submenus open where they fit, the Locations panel opens over the script like the other panels, and Navigator edge swipes keep working after the window is resized.</li>
              </ul>
              <div className="about-subsection-title">v2.11.0</div>
              <ul className="about-list">
                <li><strong>Colours and Highlights in Word and PDF</strong> &mdash; Text colour and highlighting now reach your exports; before, every export came out as plain black text. Word files keep them when you import them back, and PDFs print strikethrough too. A new <em>Text colors and highlights</em> box in <em>File &rarr; Export &rarr; PDF</em> turns colour off for a black-on-white copy. It remembers your choice, and printing, revised pages and sides follow it (#226).</li>
                <li><strong>Deleted Versions Are Really Gone</strong> &mdash; Deleting a version in Version History now erases its text from disk as well as from the list, in the desktop and mobile apps and on the web. Before, the deleted text could still be recovered from OpenDraft&rsquo;s files (#183).</li>
                <li><strong>SmartType Understands Scene Intros</strong> &mdash; An intro from your SmartType lists, such as <code>DREAM SEQUENCE:</code>, can come before <code>INT.</code>/<code>EXT.</code> or another intro. SmartType offers the prefixes after it and then your locations, and <code>DREAM SEQUENCE: INT. CASTLE</code> adds <code>CASTLE</code> to your locations. A longer prefix such as <code>INT. DREAM:</code> is suggested after <code>INT. D</code>, and your own scene times complete after a dot as well as a dash, as in <code>INT. ROOM. NOON</code> (#223).</li>
                <li><strong>Admin Console for Collaboration Servers</strong> &mdash; A self-hosted collaboration server can show its health, its database and who is signed in at <code>/admin</code>, for the accounts listed in <code>ADMIN_EMAILS</code>. Every refused sign-in renewal is now logged with its reason, so frequent sign-outs can be traced.</li>
                <li><strong>Also Fixed</strong> &mdash; The AI Assistant and Dictation add-ons were missing from <em>Settings &rarr; Add-ons</em> and the Tools menu in 2.10.0. They are back, with their settings as you left them.</li>
              </ul>
              <div className="about-subsection-title">v2.10.0</div>
              <ul className="about-list">
                <li><strong>OpenDraft in Your Language</strong> &mdash; Menus, toolbars, dialogs, settings and messages are now translated into Spanish, French, Brazilian Portuguese, Russian, Turkish, Arabic, Persian, Hindi, Urdu, Marathi, Gujarati, Telugu, Tamil, Odia, Punjabi, Malayalam, Kannada and Bengali. It follows your device&rsquo;s language, and <em>Settings &rarr; Language</em> changes it: every language is one click, under its own name.</li>
                <li><strong>Right-to-Left</strong> &mdash; Arabic, Persian and Urdu mirror the whole app. The script page itself is laid out exactly as the format says, and your scripts and exports never change when you switch language.</li>
                <li><strong>On Every Device</strong> &mdash; The Mac menu bar is translated too<NotOnApple>, and Android 13+ lists OpenDraft&rsquo;s languages under the app&rsquo;s own language setting</NotOnApple>. These translations were written with AI and have not yet been reviewed by native screenwriters, so tell us where a word could be better. Release notes and the user manual stay in English for now.</li>
              </ul>
              <div className="about-subsection-title">v2.9.0</div>
              <ul className="about-list">
                <li><strong>The Outline</strong> &mdash; <em>View &rarr; Panels &rarr; Outline</em> shows the whole script as structure: acts, sequences, Fountain sections and scenes, each scene with its number, synopsis and length in pages. Drag a scene to move it (one undo step), add an act break, a sequence or a section from the header, and group scenes into named sequences. Click a scene to jump to it (#195).</li>
                <li><strong>Export Only the Scenes You Need</strong> &mdash; <em>File &rarr; Export &rarr; PDF&hellip;</em> now asks first. Export a range of scenes or pick any combination (with search), and choose the title page, page numbers, scene numbers, one scene per page and a watermark for this copy only. Your script&rsquo;s own settings don&rsquo;t change (#194).</li>
                <li><strong>Dictation</strong> &mdash; An optional add-on: speak, review the transcript, then insert it at the cursor. English voice commands such as <em>new scene</em> or <em>character Sarah</em> start the right element. It is off until you turn it on in <em>Settings &rarr; Add-ons</em>, which shows what it records and where audio goes. On a computer it can run entirely on your device with Local Whisper; on <NotOnApple apple="iPhone and iPad">iPhone, iPad and Android</NotOnApple> it can use the device&rsquo;s speech recognition (#184).</li>
                <li><strong>AI Assistant</strong> &mdash; Another optional add-on. Ask an AI model running on your own computer (Ollama, LM Studio, Unsloth Studio, llama.cpp) to write a line, a scene or a rewrite of the selected text. It arrives already formatted, as a proposal you insert or discard. It sends your request, the selection and a little context, never the whole script, and nothing at all until you turn it on in <em>Settings &rarr; Add-ons</em> (#198).</li>
                <li><strong>SmartType</strong> &mdash; Character names, scene-heading prefixes, locations, times of day and transitions you have already used are offered as you type. Arrow keys pick one, and <kbd>Tab</kbd> or <kbd>Enter</kbd> accepts it (#197).</li>
                <li><strong>Compare Drafts Sees Rewrites and Moves</strong> &mdash; A line edited in place now shows as one rewritten line with the changed words marked, instead of a deletion plus an addition. A line moved to another scene is marked in blue with the scene it came from. Big scripts compare faster (#196, #218).</li>
                <li><strong>Suggest Formatting Changes</strong> &mdash; In Suggest mode, bold, italic, underline, strikethrough, subscript and superscript become suggestions to accept or reject, like text changes. Collaborators on an older version can still join scripts with no pending formatting suggestions (#188).</li>
                <li><strong>Custom Elements and Formats</strong> &mdash; Making your own elements is quicker: <em>+ New</em> in the template editor adds one with its name selected, ready to type (Sound Effect, Lyric, Insert&hellip;). Your template&rsquo;s own elements now appear in the element menu that opens on <kbd>Enter</kbd>, not only in the toolbar list.</li>
                <li><strong>Custom Formats Travel With Your Scripts</strong> &mdash; A script now carries its complete custom format: custom elements, numbering, fonts, spacing and flow rules. It opens the same on another device or for a collaborator, even without your template there. Your template library is never overwritten. <em>Format &rarr; Formatting Template</em> shows the script&rsquo;s own copy under <em>This Document</em>, where <em>Edit Document Format</em> changes only this script and <em>Save to My Templates</em> keeps a reusable copy. In a collaboration session, only collaborators who can edit may change the format and page setup (#186).</li>
                <li><strong>Locked Element Numbers</strong> &mdash; <em>Tools &rarr; Production &rarr; Lock Element Numbers</em> fixes numbered lines, such as the dialogue of a podcast or audio drama, where they are. A line added later becomes 12A instead of renumbering everything after it. <em>Edit Element Number&hellip;</em> sets one by hand, and numbers on non-scene lines in Final Draft files are kept on import (#201).</li>
                <li><strong>Long Speeches Continue on the Next Page</strong> &mdash; A paragraph or dual-dialogue exchange too tall for any page used to run past the bottom margin. It now continues on the next page, on screen and in the PDF, with (MORE) and (CONT&rsquo;D) on speeches. Ordinary scripts paginate exactly as before (#199, #200).</li>
                <li><strong>Small Things</strong> &mdash; The status bar shows the script&rsquo;s total word count (#193). The toolbar&rsquo;s element list and the element menu show each element&rsquo;s <kbd>&#8984;1</kbd>&ndash;<kbd>&#8984;8</kbd> shortcut (#203). A second click on the <em>Script Notes</em> or <em>Production Tags</em> button closes its panel (#204). Version History can delete a version you no longer need.</li>
                <li><strong>Also Fixed</strong> &mdash; Importing a script while a Stage Play was open no longer lays the import out as a stage play. Table Read in the Mac and iOS apps can use a speech server on your own computer, such as VoiceStudio, which refused the app before; its address field no longer loses the slashes you type, and its voices show their names. With page numbers off in a PDF, the rest of a header such as <em>Blue Rev.</em> or <em>Draft:</em> keeps its punctuation (#206, #210, #220). A collaboration server refusing a formatting update now says so plainly instead of reporting that you couldn&rsquo;t join (#219).</li>
              </ul>
              <div className="about-subsection-title">v2.8.2</div>
              <ul className="about-list">
                <li><strong>Delete a Script From the File Menu</strong> &mdash; Deleting a draft meant finding Manage Projects under Tools and the &#8942; menu on the script&rsquo;s card, and writers could not find it. <em>File &rarr; Delete Script&hellip;</em> now deletes the script you have open, on this device or in OpenDraft Cloud. You type its name to confirm (capitals, spacing and curly dashes don&rsquo;t count against you), and land in its project with the scripts that are left. A script also saved to a file on disk asks whether to delete the file too, and keeps it unless you say so.</li>
                <li><strong>Manage Projects, Where You Look for It</strong> &mdash; <em>Manage Projects&hellip;</em> is in the File menu as well as Tools. <em>File &rarr; Open Script&hellip;</em> links to it at the bottom, with a <em>Manage</em> link beside each project, and the delete dialog points there for clearing out several drafts at once. Deleting a project&rsquo;s last script, from either place, asks whether to delete the empty project too; keeping it is the default.</li>
                <li><strong>Tamil PDFs Look the Way You Typed Them</strong> &mdash; Tamil looked right in the editor but came out of a PDF garbled: vowel signs landed on the wrong letter (எப்போது printed as எபேபாது), and letters such as கு, டு and ரு came out as the bare consonant with a loose hook beside it. PDF export now builds every letter from the font&rsquo;s own Tamil rules, the same way the editor does, so the PDF matches the screen &mdash; bold included &mdash; and text copied or searched in it reads as typed.</li>
                <li><strong>Every Indian Script, Properly Joined</strong> &mdash; The same fix covers Hindi, Marathi, Bengali, Gujarati, Punjabi, Odia, Telugu, Kannada, Malayalam and Sinhala. Joined letters such as क्ष and श्र, and the reph in कर्म, now print joined instead of spelled out with a visible halant.</li>
              </ul>
              <div className="about-subsection-title">v2.8.1</div>
              <ul className="about-list">
                <li><strong>Fade In Scripts Keep Their Layout</strong> &mdash; A Fade In <code>.fadein</code> or Open Screenplay Format <code>.osf</code> file now opens with its own page size and margins, and each element keeps its indents, spacing, alignment and styles. The title page uses the same page. Saving or exporting writes the script&rsquo;s actual settings back, instead of a fixed US Letter layout, so a script that goes back and forth between Fade In and OpenDraft no longer drifts (#181).</li>
                <li><strong>Your Original Files Are Safe</strong> &mdash; The first time you save over a Final Draft, Fade In or Fountain file you opened, OpenDraft asks first: <em>Save a Copy</em>, <em>Cancel</em>, or <em>Overwrite</em> once you confirm. The original is backed up before it is replaced (the newest five backups of each file are kept), and a save that fails leaves the original untouched. After that, saves go ahead without asking, unless another application changes the file. Auto-save never overwrites another app&rsquo;s file you haven&rsquo;t approved. On <NotOnApple apple="iPhone and iPad">iPhone, iPad and Android</NotOnApple>, <em>File &rarr; Recover Original File&hellip;</em> gets a backed-up original back (#181).</li>
                <li><strong>OpenDraft No Longer Takes Over Other Apps&rsquo; Files</strong> &mdash; OpenDraft opens <code>.odraft</code> files by default and is only <em>offered</em> for Final Draft, Fade In, Fountain, Highland, WriterDuet, Celtx and OSF files, so the app you already use for them stays the default. Plain <code>.txt</code> files are no longer claimed (you can still open and import them). Updating from 2.8.0 on Windows gives your previous defaults back, <code>.txt</code> included. On Linux, OpenDraft is no longer offered for every text, XML, ZIP and JSON file (#179).</li>
                <li><strong>US Letter by Default</strong> &mdash; New scripts and <em>Page Setup &rarr; Reset Default</em> now use US Letter (8.5&Prime; &times; 11&Prime;) with 1.5&Prime; and 1&Prime; side margins, as the manual says. They had been A4. Scripts you already have keep their own page settings (#177).</li>
                <li><strong>A Scrollbar You Can Grab</strong> &mdash; The script now always has a full-size scrollbar to drag, on Windows too, with or without the Navigator open (#178).</li>
                <li><strong>Dual Dialogue in Word</strong> &mdash; Word export used to drop dual dialogue. Both speeches now appear side by side, with their cues, parentheticals and styling, and a Word file exported this way imports back as dual dialogue.</li>
                <li><strong>Also Fixed</strong> &mdash; In Suggest mode, a typed word is one suggestion instead of one per letter; dragging a scene heading no longer disconnects the suggester; a Beat Board beat can be linked to a scene during a suggester&rsquo;s session; and two collaborators invited under the same name can no longer withdraw each other&rsquo;s suggestions. Versions of a line or scene can&rsquo;t be added or switched during a live collaboration session, where that could duplicate text; end the session (or leave it) first. Saving a script opened through a shortcut (symlink) now updates the real file. A Fade In file whose margins leave no room for text opens with standard margins instead of failing, and Fade In export on A4 no longer pushes lines into the right margin.</li>
              </ul>
              <div className="about-subsection-title">v2.8.0</div>
              <ul className="about-list">
                <li><strong>Bring Your Scripts From Anywhere</strong> &mdash; Import a screenplay PDF, a Highland <code>.highland</code>, a WriterDuet <code>.wdz</code> or a Celtx <code>.celtx</code> file. A PDF opens in an <em>Import Preview</em> first, where you can fix any misread lines in bulk &mdash; select every line read as Action and make them General in one step &mdash; before anything replaces the open script.</li>
                <li><strong>Sides, Selected Pages and Two to a Sheet</strong> &mdash; <em>File &rarr; Print Selected Pages&hellip;</em> prints sides, or every page with a character, a location or a tag, keeping the script&rsquo;s page and scene numbers. <em>Two pages per sheet</em> puts them side by side on landscape paper, as sides are handed out on set. Also under <em>File &rarr; Export</em>, with watermarked and password-protected PDFs, one copy per recipient.</li>
                <li><strong>Reports</strong> &mdash; Scene, character, location, cast, breakdown and notes reports in <em>Tools &rarr; Analytics &rarr; Reports</em>, as CSV or PDF.</li>
                <li><strong>Alternates</strong> &mdash; Keep other versions of a line of dialogue or action, or of a whole scene, and step between them with the chip beside it. Only the version you choose prints and exports. Right-click &rarr; <em>Alternates</em>.</li>
                <li><strong>Plotlines and the Story Timeline</strong> &mdash; Give scenes to your A story, B story or a character&rsquo;s arc and see them as coloured rows sized by screen time (<em>View &rarr; Panels &rarr; Story Timeline</em>). Beat Board beats can link to the scenes that carry them, and jump straight there.</li>
                <li><strong>Comic Book Scripts</strong> &mdash; A new <em>Comic Book</em> format: pages spelled out (PAGE ONE), panels numbered on each page, captions and balloons lettered in order. Turn it on in <em>Format &rarr; Script Format Preferences</em>.</li>
                <li><strong>Notes You Can Discuss</strong> &mdash; Reply to a note, resolve it, assign it to a collaborator, and @mention people. Replies posted at the same moment by two collaborators no longer lose one. A Notes Report lists them all.</li>
                <li><strong>Writing Tools</strong> &mdash; Rename a character everywhere in one step (right-click a cue &rarr; <em>Character</em>); the <em>Dialogue Tuner</em> lists every line one character speaks; bookmarks; macros for text you type often; <em>Focus Mode</em> with typewriter scrolling (<kbd>&#8679;&#8984;F</kbd>); and daily goals, sprints and a words-written calendar.</li>
                <li><strong>Your Work Travels</strong> &mdash; Bookmarks and line alternates are kept in Final Draft, Fade In and Fountain files and come back when OpenDraft opens them. Update OpenDraft on every device you use: an older version opens these scripts but drops bookmarks, alternates and plotlines if it saves them.</li>
                <li><strong>Also Fixed</strong> &mdash; <kbd>&#8679;&#8984;N</kbd> adds a script note, as the menu says, instead of starting a new script, and <kbd>&#8679;&#8984;F</kbd> no longer opens Find as well. Script notes showed the scene before their own. In PDFs, the scene after an OMITTED heading lost its scene number. A damaged file you import now says so instead of replacing your script with a blank one.</li>
              </ul>
              <div className="about-subsection-title">v2.7.2</div>
              <ul className="about-list">
                <li><strong>Auto-Save Stops Failing to Renew Your Sign-In</strong> &mdash; The server that keeps you signed in had to check every open session to renew one, so it slowed as more people signed in, until renewals timed out. Auto-save then stopped with <em>&ldquo;Could not renew your sign-in just now&rdquo;</em>, every few minutes. Renewing now takes a few milliseconds however many people are signed in (#147).</li>
                <li><strong>Password Reset Links Open the Right Page</strong> &mdash; Password reset and email verification links pointed at <code>localhost</code>, so they opened nothing. They now go to open-draft.com (#158).</li>
                <li><strong>Collaboration Lasts as Long as Your Invite</strong> &mdash; Your own connection as host expired after an hour, whatever you chose under <em>Token Valid For</em>, so a session dropped you at the first network hiccup after that. It now lasts as long as the invite &mdash; up to 30 days (#147).</li>
                <li><strong>Signing Out</strong> &mdash; Sign out now shows <em>Signing out&hellip;</em> while it works and finishes within five seconds even when the server is slow, instead of sitting there with no sign it had heard you. Signing out during a collaboration session clears the script from the screen, and it is no longer offered as <em>unsaved changes</em> to whoever opens the app next.</li>
                <li><strong>Also Fixed</strong> &mdash; The reset-password and email-verification pages had dark text on a dark card in the light theme. After someone else signed in on the same browser, the app no longer tries to reopen the previous account's script and reports <em>Script not found</em>.</li>
              </ul>
              <div className="about-subsection-title">v2.7.1</div>
              <ul className="about-list">
                <li><strong>Zoom Keeps Your Place</strong> &mdash; Pinching or zooming now holds the line you were looking at still: pinch, and the words under your fingers stay under them; zoom from the toolbar or menu, and the middle of the screen stays put. In Phone View, zooming used to land you pages away &mdash; from page 17 to page 9, then 30 &mdash; because the text rewraps at a new size (#156).</li>
                <li><strong>Also Fixed</strong> &mdash; After zooming in Phone View, the page number in the status bar could name a page the screen was not on until you scrolled.</li>
              </ul>
              <div className="about-subsection-title">v2.7.0</div>
              <ul className="about-list">
                <li><strong>Phone View</strong> &mdash; Phones now open in <em>Phone View</em> instead of a whole page shrunk to fit the screen: the text runs the width of the screen at full size, indents are narrowed to fit, character names are centred, and each page break is a thin line marked <em>Page 2</em>, <em>Page 3</em>&hellip;. Pages break on exactly the same lines as on paper, so the page count, print and every export are unchanged. Pinch to change the text size &mdash; the lines rewrap instead of running off the side. <em>View &rarr; Layout</em> switches between <em>Phone</em> and the real <em>Page</em>. <NotOnApple apple="iPhone">Android and iPhone</NotOnApple>, app and mobile browser alike.</li>
                <li><strong>Built For Fingers On A Phone</strong> &mdash; Full-size toolbar buttons on a phone, an element pulldown wide enough to read, and Search and Go To in the <em>&#8942;</em> menu to make room &mdash; on the narrowest phones Notes and Tags join them, so the zoom button always fits. The page count in the status bar no longer gets pushed off the edge.</li>
                <li><strong>iPhone Keyboard</strong> &mdash; The menu and toolbar now stay put when the keyboard opens, instead of sliding under the camera cut-out, and the line you tapped is scrolled into view above the keyboard.</li>
                <li><strong>Also Fixed</strong> &mdash; Zoomed in past the width of the window, the left side of the page could not be scrolled to (#154).</li>
              </ul>
              <div className="about-subsection-title">v2.6.0</div>
              <ul className="about-list">
                <li><strong>Element Numbering</strong> &mdash; Number any element, not only scene headings: every line of dialogue, every sound effect, every shot. In the format editor, tick <em>Number this element</em>, then choose which elements restart the count, a prefix such as <em>FX</em>, the first number, and a plain (3) or scene-prefixed (12.3) style. The numbers sit in the left margin on screen, in print and in PDF, Word and Final Draft exports, and renumber themselves as you write. <em>Tools &rarr; Production &rarr; Show Element Numbers</em> hides them for a reading draft; <em>Element Numbering&hellip;</em> opens the formats. Fountain has no way to carry them.</li>
                <li><strong>Podcast Format</strong> &mdash; A new built-in format for podcasts and audio drama, with numbering already on: every line of dialogue is numbered through the script, and sound effects and music cues count on their own as FX 1, FX 2&hellip; and MX 1, MX 2&hellip;.</li>
                <li><strong>Collaborators Follow You Between Scripts</strong> &mdash; When the host opens another script during a session, guests are now taken to it &mdash; including guests who are not signed in, and guests who joined through an invite link for a different collaboration server than the one in their own Settings. A guest who cannot follow is told why and stays on the previous script. <em>End Session</em> now ends the session in every script it used, not just the open one, and guests are told at once that it has ended instead of showing <em>Reconnecting</em>.</li>
                <li><strong>Staying Signed In</strong> &mdash; In the browser, and when signing in to collaborate, OpenDraft could sign you out after a quarter of an hour, when the server was busy, or when it was open in two tabs at once. It now renews your sign-in quietly; only a sign-in the server no longer accepts asks you to sign in again, and a passing connection problem asks you to try again instead.</li>
                <li><strong>Also Fixed</strong> &mdash; Applying a copy of any built-in format other than Industry Standard left a blank window. The Scenes search box could draw over the Element pulldown&rsquo;s list, and over the toolbar&rsquo;s <em>&#8942;</em> menu; pulldown lists and toolbar menus now open on top.</li>
              </ul>
              <div className="about-subsection-title">v2.5.4</div>
              <ul className="about-list">
                <li><strong>Runtime To The Second</strong> &mdash; The <em>Est.</em> runtime in the status bar, Script Statistics, the Timing Report and the <em>Genre &amp; Pacing</em> previews now show minutes and seconds &mdash; <em>1h 47m 12s</em> rather than <em>1h 47m</em> &mdash; so a short film or a single scene no longer rounds to a whole minute. A scene just short of two minutes read <em>1:60</em> in the Timing Report; it now reads <em>2:00</em>.</li>
                <li><strong>No Server Check At Startup</strong> &mdash; The desktop and mobile apps asked the OpenDraft server whether it was a demo server every time they opened, even for writers who never sign in, and waited ten seconds for an answer with no connection. They now ask only when you open Settings or sign in.</li>
              </ul>
              <div className="about-subsection-title">v2.5.3</div>
              <ul className="about-list">
                <li><strong>A Runtime Estimate That Matches The Screen</strong> &mdash; The <em>Est.</em> runtime in the status bar ran well short &mdash; a 110-page feature came out at little over an hour. It counted words at 250 a page, which is a page of prose, not of screenplay, and gave character names, scene headings and every blank line no time at all. It now measures the printed page the way the rule of thumb means it &mdash; one page, about a minute &mdash; counting each element at its own width and the white space around it. Checked against thirteen released films, it lands on their running time without the end credits, give or take the pace each was directed at. Scene timings in the Scene Navigator and the Timing Report follow it.</li>
                <li><strong>Genre &amp; Pacing</strong> &mdash; <em>Format &rarr; Genre &amp; Pacing&hellip;</em>, or a click on <em>Est.</em>, tells OpenDraft how your film will play. <strong>Brisk</strong> is for fast talk and quick cutting, <strong>Measured</strong> for slow-burn and lingering images, and <strong>Standard</strong> for everything else; each shows the runtime it gives your script before you choose, and timings you set on a scene by hand are kept. Tag the script with as many genres as fit, or type your own. Both are saved with the script and shared with collaborators; genre is for you and does not change the estimate.</li>
              </ul>
              <div className="about-subsection-title">v2.5.2</div>
              <ul className="about-list">
                <li><strong>Dark Pulldowns</strong> &mdash; Under the Dark theme, the lists that drop down from the element, font size, sort and other pulldowns opened white when the computer itself was set to Light &mdash; on Windows almost unreadable. OpenDraft now draws every pulldown list itself, so it follows the app&rsquo;s theme, Light or Dark, whatever the system is set to. The desktop window&rsquo;s title bar follows the theme too. To make the script page dark as well, choose <em>View &rarr; Theme &rarr; Dark Pages</em>.</li>
              </ul>
              <div className="about-subsection-title">v2.5.1</div>
              <ul className="about-list">
                <li><strong>Character Voices Are Kept</strong> &mdash; A voice chosen for a character under <em>Table Read Voice</em> was lost the next time the script was opened, and the following save wrote the profile back without it. The voice now stays with the character on every platform. Voices chosen in 2.5.0 need picking once more.</li>
              </ul>
              <div className="about-subsection-title">v2.5.0</div>
              <ul className="about-list">
                <li><strong>Table Read</strong> &mdash; <em>Tools &rarr; Table Read</em> reads your script aloud, with a different voice for each character and a narrator for scene headings, action and transitions. A panel under the script shows the line being read with the word being spoken highlighted, and the same word is highlighted in the script, which scrolls to keep up. Pause picks up at the word it stopped on; skip a line or a scene, change the speed, or click any line to read from there.</li>
                <li><strong>A Voice For Each Character</strong> &mdash; Every character gets a voice of their own automatically, matched to the Gender on their profile or to how the script introduces them. To choose one yourself, pick it under <em>Table Read Voice</em> on the character&rsquo;s profile. The choice is saved with the script.</li>
                <li><strong>Your Device&rsquo;s Voices, Or AI Voices</strong> &mdash; Use the voices already installed on your device, free and offline, or AI voices: <strong>Kokoro</strong>, free and running on your own device, or Google Gemini, OpenAI, ElevenLabs, Microsoft Azure Speech or your own speech server, with your own API key.</li>
                <li><strong>Confidentiality</strong> &mdash; Every AI voice except Kokoro sends the text of your script to that company. This may breach your data security or confidentiality obligations, and OpenDraft does not guarantee the confidentiality of anything sent to a third-party provider. Table Read says so wherever one is in use.</li>
                <li><strong>Projects In A Folder On Disk</strong> &mdash; On the desktop, a project can save its scripts as files in a folder you choose &mdash; an external disk, a RAID, a network drive &mdash; as OpenDraft, Fountain or Final Draft files. <em>File &rarr; Open Folder as Project&hellip;</em> turns an existing folder into a project. A file changed somewhere else is never overwritten: OpenDraft opens the new version, or asks which to keep.</li>
                <li><strong>Auto-Save, Your Way</strong> &mdash; Separate auto-save switches for library scripts and for files opened from disk, in <em>Tools &rarr; System Settings &rarr; Saving</em>. With auto-save off, leaving a script or closing the window asks first.</li>
                <li><strong>Back Up Now Asks For A Folder</strong> &mdash; With no backup folder chosen, <em>Back Up Now</em> asks for one right there instead of sending you to Settings.</li>
                <li><strong>Also Fixed</strong> &mdash; Leaving a script can no longer save an empty page over your saved text.<NotOnApple> OpenDraft now needs Android 8 or later; on Android 7 it closed as soon as it opened.</NotOnApple></li>
              </ul>
              <div className="about-subsection-title">v2.4.0</div>
              <ul className="about-list">
                <li><strong>Dark Pages</strong> &mdash; View &rarr; Theme is one menu now: Light, Dark, and Dark Pages. Dark Pages turns the script page itself dark, with light text, for writing at night. Black text that came in from a formatting template, or was pasted from Word or Google Docs, turns light with the page instead of disappearing into it, and a colour you actually chose is left alone. It is a screen setting only &mdash; PDF, print and every export are still black on white. Whichever theme you pick is remembered.</li>
                <li><strong>Revision Mode Marks What You Change</strong> &mdash; Revision Mode used to put the revision colour in the header and nothing more. Now every line you change while it is on gets an asterisk in the right margin &mdash; text you type or paste, a line you shorten, join, split or turn into another element &mdash; and it prints on the PDF beside each revised line, AV tables included. Tools &rarr; Production has the colour, <em>Next Revision Color</em> to start the next round in the White, Blue, Pink, Yellow&hellip; sequence, <em>Show Revision Colors</em>, and <em>Clear Revision Marks</em>. The marks are saved with the script and shared with collaborators. An older version of OpenDraft still opens a revised script; it just does not show the asterisks.</li>
                <li><strong>Your Own Revision Mark</strong> &mdash; <em>Tools &rarr; Production &rarr; Revision Settings</em> sets the character printed beside a revised line, and can give each revision a mark of its own, so a page carrying Blue and Pink changes shows which is which. A line changed in two rounds shows the later round&rsquo;s mark. The marks are used on screen, in the PDF and in print.</li>
                <li><strong>Revised Pages On Coloured Paper</strong> &mdash; Revision Settings can tint every revised page in the PDF and in print with its revision&rsquo;s colour, the way revised pages go out on coloured stock. <em>File &rarr; Export &rarr; PDF (Revised Pages Only)</em> writes just the pages that carry a revision &mdash; what goes to cast and crew between full drafts.</li>
                <li><strong>Locked Pages And A Pages</strong> &mdash; <em>Tools &rarr; Production &rarr; Lock Pages</em> fixes every page where it is. Text added to page 12 then spills onto 12A and 12B instead of pushing every later page along, text added above page 1 goes onto A1, and a page whose text is all cut is folded into the one before it as 12-13. The labels show in the header, the status bar and the page thumbnails, and print on the PDF.</li>
                <li><strong>Locked Scene Numbers That Stay Put</strong> &mdash; With scene numbers locked, a scene added after 12 is now 12A rather than taking a number another scene already has, and one added before scene 1 is A1. A copied heading never brings its number with it, and hiding the numbers no longer erases the locked ones. Scripts locked in an earlier version that ended up with two scenes sharing a number are put right when they open. <em>Omit Scene</em> cuts a scene but leaves its heading, numbered, reading OMITTED.</li>
                <li><strong>Revisions In Every Format</strong> &mdash; Final Draft files keep their revisions both ways: export writes each revision with its colour and mark, and import now reads them back &mdash; the revised text, the colours, the marks and the current revision &mdash; and keeps a production&rsquo;s locked scene numbers instead of renumbering them. Word marks each revised paragraph in the right margin, Fountain carries the mark in a note on each revised line, and Fade In gets its own revision table and marks; all three read them back in.</li>
                <li><strong>Exporting And Importing A Project</strong> &mdash; Importing a project that had been exported as a zip brought every screenplay in twice &mdash; once as itself, and once as a script named after its <code>.meta.json</code> file. Each script now comes back once, in the order it was in, with its colour, pin and the project&rsquo;s properties, and with its images when the project was exported from the app. A script that cannot be read stops the export with its name rather than being quietly left out of the zip.</li>
                <li><strong>Treatments Stay Treatments</strong> &mdash; On the <NotOnApple apple="desktop, iPhone and iPad">desktop, iPhone, iPad and Android</NotOnApple> apps a treatment opened in the treatment editor the first time and in the screenplay editor every time after. It now always opens as a treatment, and treatments written before this update are recognised and put right the first time the app starts.</li>
              </ul>
              <div className="about-subsection-title">v2.3.3</div>
              <ul className="about-list">
                <li><strong>Linux On Older Graphics Cards</strong> &mdash; On some Linux machines the OpenDraft window came up dark and empty, and on an older NVIDIA card using the open-source <em>nouveau</em> driver it could freeze the whole desktop until a restart. The page is drawn by the web engine on the graphics card, and two of the ways it does that are ones those drivers cannot handle. OpenDraft now turns off the faster buffer-sharing path on every Linux machine, and on nouveau it also draws the window without the graphics card &mdash; slower to scroll, but a window you can write in. Setting <code>WEBKIT_DISABLE_DMABUF_RENDERER</code> or <code>WEBKIT_DISABLE_COMPOSITING_MODE</code> yourself still wins, <code>=0</code> included.</li>
                <NotOnApple><li><strong>A Crash On Android From Another App&rsquo;s Link</strong> &mdash; Another app could ask OpenDraft to open something it was not allowed to read &mdash; a contact, say &mdash; and OpenDraft closed instead of saying no. It now turns the request down and keeps running.</li></NotOnApple>
              </ul>
              <div className="about-subsection-title">v2.3.2</div>
              <ul className="about-list">
                <li><strong>A PDF In The Script You Wrote It In</strong> &mdash; Write in Hindi and export, and the page came back blank where the dialogue had been: the words were in the file, but the only embedded typeface had no Devanagari in it and drew nothing. Eleven writing systems now travel with the app &mdash; Devanagari, Bengali, Gujarati, Gurmukhi, Kannada, Malayalam, Odia, Sinhala, Tamil, Telugu and Thai &mdash; each cut down to its own block, so the lot adds under half a megabyte. The vowel signs that are stored after their consonant and read before it are put back into reading order, so &#2361;&#2367;&#2344;&#2381;&#2342;&#2368; comes out as it was typed. A Latin word inside an Indic line keeps Courier&rsquo;s fixed cell, and an English screenplay&rsquo;s PDF is byte for byte what it was.</li>
                <li><strong>Chinese, Japanese And Korean</strong> &mdash; Those faces are five to ten megabytes apiece and cannot be cut down in advance, because which characters a screenplay uses is not known until it is exported. They are fetched the first time a script needs one and kept on the machine afterwards &mdash; once per computer, not once per export &mdash; so the app does not double in size for writers who will never draw a glyph from them. Which of the four a document gets is read off its own text. A line of them breaks in the right place now, too: those characters are twice the width of a Latin one, and a page measured by counting characters ran off the margin.</li>
                <li><strong>Hebrew And Arabic, In The Order They Are Read</strong> &mdash; Both are written right to left and stored in the order they are read, so a font on its own would have turned &#1513;&#1500;&#1493;&#1501; back to front &mdash; worse than a blank page, because it looks like text and would be sent out. Every line is now reordered before it is drawn, by the standard bidirectional algorithm, brackets and mixed-in English included. Arabic letters change shape according to what they join to, so each is swapped for the shape it needs and a word comes out joined rather than as a row of separate letters; what Persian and Urdu add is covered too. The page itself is not mirrored &mdash; margins and indents stay where Final Draft puts them.</li>
                <li><strong>Word Files Ask Word For The Right Typeface</strong> &mdash; Word picks a font per character out of four names written into the file, and the export put the document&rsquo;s own family into all four &mdash; telling Word that the Hindi in the script was set in Courier Prime, which has no Devanagari in it. The complex-script name now comes from what is actually in the line, so Hindi, Thai, Hebrew, Arabic and Chinese, Japanese and Korean all reach a face that can draw them, and a sentence mixing English and Hindi needs no splitting. A font you chose yourself is taken at your word and left alone, and an English screenplay&rsquo;s file is unchanged.</li>
                <li><strong>A Missing Font Now Says So</strong> &mdash; Typefaces are loaded as the export runs, and one that failed to load left the export to carry on and write nothing where the text was &mdash; the same silent blank page the whole problem was reported as. The face that would not load is now named beside the result, in <em>File &rarr; Export &rarr; PDF</em> and in every print route: <NotOnApple apple="desktop, browser and the iOS share sheet">desktop, browser, the iOS share sheet and the Android print dialog</NotOnApple>. A script nothing covers at all &mdash; Khmer, Tibetan, Lao, Myanmar and the rest &mdash; is named as well, by name rather than as &ldquo;some characters&rdquo;, because one of those may come right on the next attempt and the other will not. The PDF is still written either way: a script is not worth losing over a font.</li>
              </ul>
              <NotOnApple>
              <div className="about-subsection-title">v2.3.1</div>
              <ul className="about-list">
                <li><strong>Export And Print On Older Android</strong> &mdash; On Android 12 and earlier, <em>File &rarr; Export</em> stopped with &ldquo;Permission denied (os error 13)&rdquo; and no permission anywhere to grant, and <em>File &rarr; Print</em> did nothing at all. Every format went the same way &mdash; PDF, Final Draft, Fountain, Word &mdash; because each of them writes the file out before handing it to Android&rsquo;s save dialog, and it was writing it to a folder no app is allowed into. It writes inside the app&rsquo;s own storage now. Android 13 and later were never affected.</li>
              </ul>
              </NotOnApple>
              <div className="about-subsection-title">v2.3.0</div>
              <ul className="about-list">
                <li><strong>A Cue Column, And A Clock That Keeps Itself</strong> &mdash; An AV script can carry shot numbers and timings beside its columns. Type a duration on a row and every start time below it moves with it; insert a row in the middle and the numbering follows. Neither is stored &mdash; both are worked out from the script as it stands, so there is nothing to renumber by hand &mdash; and either can be overridden on the row that needs it. The running total is the section&rsquo;s runtime, and it carries on through a script that has several tables in it rather than starting again at each one.</li>
                <li><strong>A Storyboard Column</strong> &mdash; Each row can hold a frame: a picture of the shot, at 16:9, 4:3, 1:1, 9:16, 2.39:1 or free. Double-click an empty frame to choose an image, or use <em>Format &rarr; AV Script &rarr; Storyboard</em>. Turning the column off hides the frames rather than throwing them away, and the menu tells you how many rows would go quiet before it does it.</li>
                <li><strong>Columns You Can Size</strong> &mdash; Drag the divider between any two columns to set their widths, and double-click it to put that pair back to where they started. <em>Format &rarr; AV Script &rarr; Columns &rarr; Column Width</em> does the same in steps, which is the route on a touchscreen. The widths travel with the document, and the printed page, the PDF and the spreadsheet all use them.</li>
                <li><strong>Screenplay Elements Inside The Columns</strong> &mdash; An AV body could hold four paragraph types and no more, so there was no way to write an on-camera interview or a spokesperson &mdash; which is most of what a corporate or documentary script is made of. A cell now takes Action, Shot, Character, Dialogue, Parenthetical and Lyrics as well, and the template decides which column offers which: the AV Script format puts Action and Shot in Video, and Character, Dialogue, Parenthetical and Lyrics in Audio. Your own templates set it per element, in the template editor.</li>
                <li><strong>AV Scripts In And Out As Spreadsheets</strong> &mdash; <em>File &rarr; Export</em> writes an AV script as .xlsx or .csv for a shot-list tool, as plain text, or as OpenDraft AV YAML &mdash; a readable file that keeps the paragraph styles, cue timings and column widths a spreadsheet flattens. <em>File &rarr; Import</em> reads .xlsx and .csv back and works out what each column is, so a sheet from another production still lands in the right places: <em>Visual</em>, <em>Picture</em> and <em>Vision</em> are video, <em>Sound</em>, <em>Narration</em> and <em>VO</em> are audio, <em>Length</em> and <em>Run Time</em> are durations. PDF and Word get a real table, with the header repeated on every page and no row ever split across a page break.</li>
                <li><strong>AV Controls A Finger Can Reach</strong> &mdash; Adding a row meant Tab or Cmd-Enter, and a phone or tablet keyboard has neither &mdash; so on touch the format could be filled in but not extended: one row, and no way to a second. Every AV control now has a route that is not a keystroke. There is <em>+ Row</em> and a delete button in the toolbar while the cursor is in a cell, the same three on the long-press menu, and rows, columns and storyboard sit together under one <em>Format &rarr; AV Script</em> menu instead of three.</li>
                <li><strong>A Way Out Of An AV Table</strong> &mdash; On a phone there was no way to write anything that was not inside the table. The AV Script format opened as the table and nothing else, every route out was a key the on-screen keyboard has not got, and tapping the empty page below the table did nothing at all. An AV script now opens with a line beneath the table, and <em>Format &rarr; AV Script &rarr; Line After Table</em> &mdash; or <em>Line Before Table</em> &mdash; puts the cursor on an ordinary line outside it whenever you need one, adding it if it is not already there. With a keyboard, Down and Up do it too.</li>
                <NotOnApple><li><strong>Pictures On Android</strong> &mdash; Choosing an image for a storyboard frame opened the picker, took the photo you chose, and then quietly did nothing &mdash; the frame stayed empty with nothing to say why. Pictures could not be shown on Android at all, either, so an image inserted anywhere in a script was blank space. Both are fixed.</li></NotOnApple>
                <li><strong>A Picture Put In An AV Row</strong> &mdash; Inserting, pasting or dropping an image while the cursor was in a cell split the table in two: an empty row appeared belonging to a second table with its own column widths, and the picture was nowhere to be seen. An image in an AV row is that row&rsquo;s storyboard frame now, in the row you put it in, with the storyboard column turned on to show it.</li>
                <li><strong>The PDF Turns Its Pages Where The Editor Does</strong> &mdash; A 33-page script came out as 35, and from the first page that disagreed onwards nothing was on the page you had put it on &mdash; which in a screenplay is a change to the script. It was not one fault but several, each worth a line or two, in the places where the PDF measured a line differently from the screen: where a long line wraps, what a blank line is worth, where a page may be broken. They measure the same now.</li>
                <li><strong>Signing In On A Fresh Desktop Install</strong> &mdash; Every desktop build shipped pointing at an address on your own machine with nothing behind it &mdash; left over from a version that ran a small server alongside the app. Signing in failed straight out of the box with <em>error sending request for url</em>, and Settings offered that address as the default.</li>
                <li><strong>A Second Browser Tab Stopped Overwriting The First</strong> &mdash; In a browser every tab shared one slot for unsaved-work recovery, so opening OpenDraft in a second tab destroyed the protection the first one was holding &mdash; within ten seconds, and without a word. Each tab keeps its own now. The recovery prompt has also stopped offering you a document that is open and being edited in another tab, which it used to describe as unsaved work from a previous session while you were looking at it.</li>
                <li><strong>Downloading An Asset With An Awkward Name</strong> &mdash; Any file whose name was not plain ASCII failed to download with a server error. It took no exotic name to hit: every screenshot taken on a Mac carries an unusual kind of space before the AM or PM.</li>
              </ul>
              <div className="about-subsection-title">v2.2.0</div>
              <ul className="about-list">
                <li><strong>Your Own Template As The Default</strong> &mdash; A custom template could be applied to the script in front of you and nowhere else: every new script still started in one of the built-in formats. Your templates are now offered alongside those formats, and <em>Make default</em> &mdash; in the template manager, or in <em>Format &rarr; Script Format Preferences</em> &mdash; puts one at the top of the New Screenplay picker, already selected, so Enter takes it. The picker still asks, because keeping several formats means the next script could be any of them. Duplicating a format now also keeps its starter pages, act breaks and dialogue spacing, which a copy used to lose.</li>
                <li><strong>A Blank White Window On Linux</strong> &mdash; The AppImage came up as an empty white window on any distribution newer than the one it is built on &mdash; reported from Arch, and the same on Fedora and anything else current. It carried its own copy of a system library that has to match the machine it is running on, and the mismatch left the graphics driver unable to start, so there was nothing to draw the editor with. That copy is gone, and every release is now checked for it before it ships.</li>
                <li><strong>The Mac App Store Said You Were Up To Date</strong> &mdash; A Mac App Store user on 2.0.0 was told there was nothing new while 2.1.0 was already on sale. The two Apple stores share one product page but approve and publish separately, so either can be a release ahead &mdash; and the check that watches them asked once and gave both the iPhone and iPad answer. Each store is now asked for itself, and a store that cannot answer leaves the notice looking rather than being told the wrong version.</li>
                <li><strong>Handwriting Kept Up With The Cursor</strong> &mdash; The handwriting panel floats over the script, so everything that moves the cursor happens behind it: tapping another line, a scribble being converted, the keyboard coming and going. It read the cursor once and trusted it afterwards, so it could offer to insert somewhere the cursor had long left, and its <em>Keyboard on</em> label could describe a keyboard that had gone down. It now keeps up &mdash; including when you resize the panel, which rewraps every line inside it.</li>
              </ul>
              <div className="about-subsection-title">v2.1.0</div>
              <ul className="about-list">
                <li><strong>Handles On A Selection, On iPad</strong> &mdash; Selecting text on an iPad highlighted it and left it at that: with no grabber at either end, widening a selection by a word meant throwing it away and starting again. There is now a handle at each end to drag, and dragging one past the other turns the selection around, the way it does everywhere else on the device.</li>
                <li><strong>The Selection Stays Visible</strong> &mdash; Reaching for a menu, or the keyboard coming and going, made the highlight disappear &mdash; while the selection itself was still there and still what the next command would act on. Cutting a selected line from the Edit menu also moved the cursor before cutting it. The highlight now stays put, and so does the cursor.</li>
                <li><strong>A Handwriting Panel That Stays Open</strong> &mdash; On iPad, handwriting opened as a sheet over the script and the page underneath could not be touched, so moving the insertion point meant closing it, tapping the new line and opening it again. It is a floating panel now: drag it by its title bar, tap any line behind it to choose where the next insert goes, and it stays up between inserts, so a run of small revisions is one panel and no reopening. Where you leave it is remembered.</li>
                <li><strong>A Handwriting Panel You Can Size And See Through</strong> &mdash; Drag its bottom-right corner to make it bigger or smaller; made narrow, the buttons keep their icons and drop their words. The gear in the title bar sets how much of the script shows through the panel and through the writing box &mdash; turned right down you can read the line you are adding to straight through the place you are writing &mdash; and picks the ink colour your handwriting comes out in, so it stays legible against whatever shows through.</li>
                <li><strong>The Page Holds Still When You Insert</strong> &mdash; Inserting handwriting scrolled the script so the cursor cleared the panel, which moved the page at the one moment you were looking for what had just landed. It now stays exactly where it was.</li>
                <li><strong>Handwriting Added To A Line You Already Wrote</strong> &mdash; Handwriting inserted in the middle of a line arrived with no space around it, so writing &ldquo;(CONTINUOUS)&rdquo; at the end of a scene heading gave you DAY(CONTINUOUS). It is now spaced against the words either side, while a full stop, a comma or a bracket stays tight to what it belongs to.</li>
                <li><strong>Print Prints The Pages You Are Looking At</strong> &mdash; The editor draws its page turns rather than making them, and printing asked the browser to lay the script out a second time by its own rules &mdash; so the printed pages could end somewhere you had never seen, which in a screenplay is a change to the script. Print now sends the PDF, the same pages <em>File &rarr; Export &rarr; PDF</em> produces, so what comes off the printer is what is on screen and what anyone you send it to would read. The browser's date, title, URL and page number are gone with it. <em>Settings &rarr; Printing</em> turns it off if you would rather have the browser's own dialog and its margin and scaling controls.</li>
                <li><strong>Print Did Nothing On The Desktop App</strong> &mdash; <em>File &rarr; Print</em> was a menu item that did nothing at all, silently and with no error to find: the desktop web view's print command had never been permitted, so the call was refused and the refusal went nowhere. It works, and if it ever cannot it now says why.</li>
                <li><strong>Printing From The File Menu Printed The File Menu</strong> &mdash; The print started before the menu had closed, and the menu is drawn outside everything the print styles hide, so what came out was a picture of it.</li>
                <li><strong>Pasting A Line Into The Middle Of Another</strong> &mdash; <em>Paste as Fountain</em> read an ordinary line of prose as a screenplay element and put it in as a block, which split the line the cursor was in: a scene heading pasted into came back torn in half around it. A single plain line now goes in as text at the cursor. Anything with real structure &mdash; a heading, a character cue and its dialogue, a transition, a centred line &mdash; still arrives as those elements.</li>
                <li><strong>Pasting A Line That Starts With An Ellipsis</strong> &mdash; <em>Paste as Fountain</em> read a leading &ldquo;&hellip;&rdquo; as markup, so pasting a continued line of dialogue into the middle of an element broke that element in two. Fountain does not treat an ellipsis as markup and neither does this any more.</li>
              </ul>
              <div className="about-subsection-title">v2.0.0</div>
              <ul className="about-list">
                <li><strong>Blank Lines, And A Way Out Of The Element Menu</strong> — Pressing Enter on a blank line opened the element menu with no keystroke left to mean “just another blank line”. Enter again accepted the highlighted row, and on a blank Action line that row is Action, so nothing happened; Escape and then Enter only reopened the menu. Five things now insert the line: Enter with nothing chosen, choosing the element the line is already on, a <em>Blank Line</em> row for touch, a line that already follows a blank one, and Escape then Enter. If you would rather Enter never opened the menu at all, there is a switch for it in <em>Settings &rarr; Editing</em>.</li>
                <li><strong>An Element Menu Shortcut Of Your Own</strong> — Alt+Enter, or ⌥↩ on a Mac, opens the element menu wherever the cursor is — on a blank line, or in the middle of a line with text, where it is an ordinary type chooser. Change it in <em>Settings &rarr; Editing</em> by clicking the box and pressing the keys you want.</li>
                <li><strong>Footnotes Missing From A Page Ending In (MORE)</strong> — When a speech carried over to the next page, the page it left printed none of its footnotes. They were being counted against the part of the speech that fitted rather than against the page they belonged to.</li>
                <li><strong>A Speech That Would Not Split</strong> — A speech near the foot of a page moved to the next page whole, rather than breaking, whenever breaking would have left a single line behind. It now breaks a paragraph earlier instead of not at all, so the page still fills and no orphan line is left on either side. The shaded break band also drew a line too tall when the CONT'D marker was switched off.</li>
                <li><strong>Context Menus That Ran Off The Screen</strong> — <em>Element</em>, <em>Style</em>, <em>Revision Color</em> and <em>Add to Dictionary</em> opened flush against the right edge, so near the side of the window the rest of the list could not be reached. They now flip to the left when there is no room on the right, lift clear of the bottom edge, and scroll when the list is taller than the window.</li>
                <li><strong>ALL CAPS Across Several Lines</strong> — Selecting more than one line and choosing <em>ALL CAPS</em> merged them into a single line, taking bold, italic and colour with them. Each line is now changed where it sits and keeps its formatting.</li>
                <li><strong>One Version Number Everywhere</strong> — The same app was numbered 1.8 on the App Store and 0.26.3 on <NotOnApple apple="Windows, Linux and the Mac download">Windows, Linux, Android and the Mac download</NotOnApple>, so the version in <em>Help &rarr; About</em> did not match the one on the page you installed it from. From this release there is a single number on every platform. That is why this release is 2.0.0 rather than 0.27.0 — nothing in the app changes because of it.</li>
              </ul>
              <NotOnApple>
              <div className="about-subsection-title">v0.26.3</div>
              <ul className="about-list">
                <li><strong>Paste Works Again On Android</strong> — <em>Edit &rarr; Paste</em> and <em>Paste as Fountain</em> failed on Android with &ldquo;Could not read the clipboard&rdquo;, even though the text was still there and pressing and holding in the script could still paste it. Android does not let a web page read the clipboard at all, so OpenDraft now asks Android itself. Bold, italic and colour come across with the text, the way they do when you press and hold.</li>
              </ul>
              </NotOnApple>
              <div className="about-subsection-title">v0.26.2</div>
              <ul className="about-list">
                <li><strong>Blank Space Where The Title Page Was</strong> — Clearing every field on the title page and pressing Apply took the words away but left the page's empty lines behind, so the script opened on a gap instead of the first scene. An emptied title page is now removed outright, in the editor and in anything you print or export.</li>
                <li><strong>The Title Page Switch Moved</strong> — <em>Include Title Page</em> has left the File menu for the bottom of the Title Page editor, under the preview, where the question comes up. It takes effect the moment you tick it — no Apply, and Cancel leaves it alone, because it is a preference rather than part of your script.</li>
              </ul>
              <div className="about-subsection-title">v0.26.1</div>
              <ul className="about-list">
                <li><strong>A Title Page You Never Wrote</strong> — Opening a Fade In file could bring a title page with it reading TITLE, Author's Name and Draft information. Every new Fade In document ships one already filled in with that boilerplate, so having a title page in the file and having written one are not the same thing. A title page you never touched is left behind; one you did keep — even if you left Fade In's copyright line alone — comes across whole.</li>
                <li><strong>&ldquo;Untitled Screenplay&rdquo; On The Title Page</strong> — Exporting a script that had no title page to Final Draft wrote one anyway, using the name of the document. Reopening that file read the name back in as a real title page. A script without a title page now exports without one.</li>
                <li><strong>Written By, Twice</strong> — A title page imported from Fade In printed its credit line a second time at the foot of the page, because Fade In marks the credit differently from every other field and it was being filed as a note.</li>
                <li><strong>Print Without The Title Page</strong> — <em>Format &rarr; Title Page</em>, under the fields. Turn it off and the title page stays in the script but out of anything you print or export to PDF or Word. Sending someone the pages should not mean deleting the title page to do it. The choice is remembered, and the screenplay formats — Final Draft, Fountain, Fade In — always carry the title page either way.</li>
                <li><strong>Print On <NotOnApple apple="iPhone And iPad">iPhone, iPad And Android</NotOnApple></strong> — Print used to land on an error screen you could only leave by force-quitting the app<NotOnApple>, and on Android did nothing at all</NotOnApple>. iPhone and iPad now hand the script to the share sheet, where AirPrint is<NotOnApple>; Android opens the system print dialog, with Save as PDF alongside the printers</NotOnApple>.</li>
                <li><strong>Panels Below The Status Bar</strong> — On iPhone the Notes, Characters and Tags panels ran their headers under the clock, putting the close button out of reach.<NotOnApple> On Android the scene navigator did the same, so its tabs and its close button could not be tapped at all.</NotOnApple></li>
                <li><strong>About Uses The Screen</strong> — About and Diagnostics opened as a short card on phones and tablets, scrolling a sliver of themselves on a device with room to spare. They now fill the screen, the way the manual does.</li>
              </ul>

              <div className="about-subsection-title">v0.26.0</div>
              <ul className="about-list">
                <li><strong>Notes That Print — Footnotes And Endnotes</strong> — A script note can now go on the page. Pick where from the note's own dropdown: <em>Do not print</em>, <em>Page footer</em>, or <em>End note</em>. A superscript number appears beside the text and the note prints at the foot of that page, or on a NOTES page at the end. Written for anyone quoting a source who needs the citation on the page rather than beside it.</li>
                <li><strong>Configured The Way Word Does It</strong> — Format → Footnotes &amp; Endnotes… sets the default location, the number format (1, 2, 3 &middot; a, b, c &middot; i, ii, iii &middot; *, &dagger;, &Dagger;, &sect;), superscript or bracketed markers, the number to start at, and whether numbering runs continuously or restarts each page. A preview shows your own citations in the script's typeface.</li>
                <li><strong>A Long Footnote Splits Rather Than Spills</strong> — As much as fits prints at the foot of the page and the rest continues on the next, without repeating the number — the same thing Word does. No page gives up more than half of itself, so the script always keeps the greater part of every page.</li>
                <li><strong>Footnotes Reach Your Exports</strong> — PDF gets them exactly as they appear on screen, page for page. Word gets <em>real</em> Word footnotes and endnotes, which Word lays out and reflows itself. Final Draft carries the citation as a script note. One switch turns the lot off for a clean send-out.</li>
                <li><strong>General Notes Print Too</strong> — A note attached to the file rather than to a line of it has nowhere on the page to point from, so it can only ever be an end note. It is numbered after the anchored ones, and its title prints above its text.</li>
                <li><strong>Find The Text A Note Belongs To</strong> — Every script note has a Go&nbsp;to button that scrolls to the words it is attached to and flashes them, so you can see what the note was about even with highlights turned off.</li>
                <li><strong>A Tidier Notes Panel</strong> — The colour swatches, the print dropdown and the buttons were on one line and the last of them fell off the edge of a narrow panel. They are on two rows now, and a long note scrolls inside its card instead of growing taller than the panel.</li>
                <li><strong>Deleting A Note Takes Its Highlight</strong> — A note's colour could outlive the note, leaving a stubborn yellow on a passage nothing was attached to any more. It was a second highlight, harvested from the note's own span whenever the document's HTML was parsed again — a copy and paste inside the editor was enough. New pastes no longer make one, and any left in a script are cleared when it opens.</li>
                <li><strong>General Notes Stay With Their Script</strong> — Starting a new script, opening another, importing a file or leaving a project each left the previous script's general notes in place, so they turned up under the next one. They belong to the file and now go with it.</li>
                <NotOnApple><li><strong>Android: The Panel Header Is Reachable</strong> — The Notes, Characters and Tags panels slide over the whole screen, and their headers sat underneath the status bar, which put the close button out of reach.</li></NotOnApple>
                <li><strong>The Manual Is In The App</strong> — Help → User Manual… opens the whole manual inside OpenDraft, contents down the side and links between pages working the way they do on the web. It is not bundled with the app: download it once, about 8&nbsp;MB of pages and screenshots, and it stays on the device and works with no connection after that. Update fetches a newer copy when the manual changes; Remove takes the space back.</li>
                <li><strong>Search What You Have Downloaded</strong> — Type in the reader and it searches every page, matching titles first and showing a line of context under each result. It runs against the local copy, so it works on a plane.</li>
                <li><strong>A Mark That Survives Being Small</strong> — The old icon was a detailed illustration: a pen, a flock of birds, film strips, a painterly background and two lines of type. Below about 128 pixels none of it survived, so the app was hard to pick out on a home screen or in a browser tab. It is now one shape — a nib whose body opens into three feather planes — that still reads at 32 pixels and in a single colour.</li>
                <li><strong>Help Is A Menu</strong> — It sits after Tools, where the three dots used to be at the far right of the bar, and holds the manual, About and Diagnostics. Keyboard Shortcuts has gone from it: dropping six shortcuts into a toast was never much use, and the manual has a page listing all of them.</li>
                <li><strong>About Opens Shorter</strong> — The compatibility table is collapsed until you ask for it. It is there for filing bug reports, not for the first thing you read.</li>
              </ul>

              <div className="about-subsection-title">v0.25.0</div>
              <ul className="about-list">
                <li><strong>A Font Library Worth The Name</strong> — Around 185 fonts, grouped by what they are: screenplay, typewriter, serif, sans-serif, monospace, display faces for title pages, handwriting, and the Noto families covering most writing systems. The picker searches, and every name is drawn in its own face so you can see what you are choosing. Courier Prime 12pt is still what a new script is.</li>
                <li><strong>Install Your Own Fonts</strong> — Format → Fonts… takes TrueType and OpenType files. The family name is read out of the font itself, so weights group together rather than arriving as separate families. Because OpenDraft holds the file, a font you install is embedded in exported PDFs — a title page in your own typeface comes out looking like the one on screen.</li>
                <li><strong>The Fonts Already On Your Device</strong> — Faces from your operating system are checked before they are offered: one this platform hasn't got is greyed out and marked <em>not installed</em>, instead of silently rendering as Courier. On <NotOnApple apple="iPad">iPad and Android</NotOnApple>, where no app can list installed fonts, you can add one by name.</li>
                <li><strong>A Font Choice Travels With The Script</strong> — Open a script on a machine without the font and OpenDraft substitutes the closest match of the same kind — a typewriter face for a typewriter face, a serif for a serif — rather than dropping everything to Courier. The original name is kept, so the font returns the moment you open it somewhere it exists.</li>
                <li><strong>The Title Page Is Part Of The Template</strong> — Title, Credit &amp; Author, Draft &amp; Date, Contact, Copyright and Notes are formatting elements like any other, so you can set the title in a display face at 24pt and leave the contact block in Courier. Anything you change by hand outranks the template and stays put.</li>
                <li><strong>Comfortable On A Tablet</strong> — Touch devices start in the comfortable toolbar, and the menus, font list and dialogs have finger-sized targets rather than mouse-sized ones. The font picker no longer closed itself the instant the on-screen keyboard appeared, which on iPad made tapping it look like it did nothing at all.</li>
                <li><strong>Cut, Copy And Paste From The Menus</strong> — All three ran on the DOM selection, and tapping a menu item takes focus out of the editor — which on iOS collapses the selection with it, so Cut and Copy silently did nothing and Paste had never worked from a menu at all.</li>
                <li><strong>Pasted Text Keeps Its Font</strong> — A paste used to have every font stripped out of it. It now keeps the face it came with, while taking the element type of wherever it lands.</li>
                <li><strong>Highlights Come Across</strong> — Google Docs, Word Online, Notes and the browsers all write a highlight as a coloured background rather than a <code>&lt;mark&gt;</code>, so a highlighted sentence pasted in as plain text. It arrives highlighted now.</li>
                <li><strong>Images Live Outside The Document</strong> — An image added to a script with no project behind it was embedded inside the document, where a single phone photo weighed about as much as five hundred pages of screenplay — enough to push the file past the crash-recovery limit and leave it with no crash protection at all.</li>
                <NotOnApple><li><strong>Android: Back At The First Screen</strong> — Pressing Back on the opening screen now backgrounds the app, the way every Android app does, instead of tearing down the view and reopening to a blank white page.</li></NotOnApple>
              </ul>

              <div className="about-subsection-title">v0.24.1</div>
              <ul className="about-list">
                <li><strong>Header &amp; Footer Has Its Own Dialog</strong> — Format → Header &amp; Footer, out of the bottom of Page Setup where nobody found it. Buttons insert the page number, total pages, title, date and revision colour into whichever slot you are typing in, and a preview of the first two pages shows what you will actually get.</li>
                <li><strong>Edit The Header Where It Prints</strong> — Double-click a header or footer on the page and type into it. You edit the template, so <code>{'{page}'}.</code> stays a live page number rather than freezing as the number of the page you happened to click. Enter keeps the change, Escape drops it, and it updates every page and the settings dialog at once.</li>
                <li><strong>Show The Page Number On Page 1</strong> — A plain <em>Show on first page</em> checkbox, instead of a <em>Start on page</em> number box you had to reason about. Off is still the default, because a screenplay's first page is not numbered — and now it says so rather than looking like a bug.</li>
                <li><strong>Start Numbering At Any Page</strong> — For a script whose opening sheet is a synopsis or other front matter, set the number the first script page carries and everything after it follows. <code>{'{page}'}</code> and <code>{'{pages}'}</code> both shift with it, on screen and in every export.</li>
                <li><strong>Word Exports Number Pages Correctly</strong> — With a title page, Word counted it, so the opening page of the script printed "2." and carried a header the layout said to hide; <code>{'{pages}'}</code> read one page too many. A footer set to appear on page 1 also vanished whenever the header was set to skip it, because one switch decided both. Each band is now decided on its own.</li>
                <li><strong>Final Draft Exports Carry Your Header</strong> — <code>.fdx</code> export wrote a fixed right-aligned page number whatever your document said, and never wrote a footer at all. Your own header, footer, first-page rule and starting page number now go out with the file, and come back when you open one.</li>
                <li><strong>Header And Footer Sit Where You Put Them</strong> — The header and footer margins now move the bands on screen too, instead of only in the PDF.</li>
              </ul>

              <div className="about-subsection-title">v0.24.0</div>
              <ul className="about-list">
                <li><strong>Fountain Files Survive Being Saved</strong> — A screenplay opened from a <code>.fountain</code> file could come back with <code>**</code> around its scene headings, and the action beneath them turned into dialogue. Emphasis, scene numbers and headings that don't start with INT./EXT. are now written the way the Fountain specification asks, so a script reopens as the script you saved. Asterisks and underscores you typed yourself stay literal instead of turning into italics.</li>
                <li><strong>Two Blank Lines Before Scene Headings</strong> — The industry standard, and Final Draft's default. OpenDraft already wrote two into every Final Draft and Fade In export while showing one on screen, so exported scripts came out longer than the app said. Scripts written under the old spacing open unchanged and ask once whether to adopt it.</li>
                <li><strong>Space Before Is A Real Setting</strong> — Format → Formatting Template sets the blank lines before any element, counted in lines. It now reaches page breaks, PDF and Word as well as the screen — before, changing it moved the gap on screen only, and the page count stayed where it was.</li>
                <li><strong>General Keeps Your Indentation</strong> — Text you deliberately indent in a General element stays indented, in the editor, in PDF and through Fountain and Word round-trips. Pressing Enter on an indented line adds a line instead of asking you to pick an element type and quietly changing it.</li>
                <li><strong>Clearer Element And Menu Names</strong> — <em>General</em> is now <em>General (Unformatted text)</em>, and the element pickers explain what the less obvious elements are for. The File menu now says <em>Script</em> rather than <em>Screenplay</em>, because five of the six formats you can choose are not screenplays: <em>New Script</em>, <em>Open Script…</em>, <em>Close Script</em>. And Save names where it is going — a script you opened from a file says <em>Save to File</em>, so it is clear ⌘S overwrites that file rather than filing a copy.</li>
                <li><strong>The Title Page Stays A Title Page</strong> — Exported scripts could open with the title, credit, draft and copyright piled at the top of page 1 and the first scene heading directly underneath. A single blank line above the title was enough to cause it, and a fully filled title page quietly lost its draft, contact and copyright off the bottom of the page. A title page with no title at all was dropped from PDF and Word entirely. All of it is fixed, the title page no longer takes a page number of its own, and an imported <code>.fdx</code>, <code>.fountain</code>, <code>.fadein</code> or Word title page now arrives laid out properly instead of as a single near-blank page.</li>
                <li><strong>Recovering Unsaved Work On iPad</strong> — Losing power or force-quitting could still lose the last few lines: the recovery copy was only written every ten seconds, and a sudden stop inside that window wrote nothing at all. It is now written a moment after you stop typing. Work that never touches the script itself counts too — beats, notes, tags, character profiles and page setup were not being protected at all. And after a crash OpenDraft reopens the script you had open, instead of starting on a blank page that made it look as though everything was gone.</li>
              </ul>

              <div className="about-subsection-title">v0.23.2</div>
              <ul className="about-list">
                <li><strong>Cyrillic Scripts Export To PDF</strong> — A screenplay written in Cyrillic came out of PDF export as a run of unrelated Latin letters. Cyrillic, Greek, Armenian and Georgian are now written into the PDF properly — on the same page layout as before, and searchable and copyable out of the file. Title pages, headers and footers too.</li>
                <li><strong>Exports Keep The Title In The Filename</strong> — A script whose title was not written in English was saved as <em>Untitled</em>. The title now survives into the filename, in any alphabet, for PDF, Word, Final Draft, Fountain and Fade In exports.</li>
              </ul>

              <div className="about-subsection-title">v0.23.1</div>
              <ul className="about-list">
                <li><strong>Taking A Photo No Longer Closes The App</strong> — On iPhone and iPad, choosing <em>Take Photo</em> when adding an image to a script, title page, character profile or beat board shut OpenDraft down on the spot. It now asks for the camera and returns your photo.</li>
                <li><strong>Fade In Files Open From Files Again</strong> — <code>.fadein</code> and <code>.osf</code> files offer <em>Open in OpenDraft</em> on iPhone and iPad, as they were always meant to. App Store builds had been shipping without the declarations that make the two formats visible to the Files app.</li>
              </ul>

              <div className="about-subsection-title">v0.23.0</div>
              <ul className="about-list">
                <li><strong>Automatic Backups On <NotOnApple apple="iPad And iPhone">iPad, iPhone And Android</NotOnApple></strong> — Timed backups are no longer desktop-only. Choose a folder in Files, iCloud Drive, Google Drive or Dropbox and OpenDraft writes the same timestamped copies it writes on the desktop — same filenames, same per-project folders, so a backup made on your Mac restores on your iPad. On phones and tablets a copy is also written whenever you leave the app, before the system can suspend it.</li>
                <li><strong>More Than One Window</strong> — File → New Window opens a second window <NotOnApple apple="on iPad and on the desktop">on iPad, on Android 12L and later, and on the desktop</NotOnApple>, so you can write in one script while reading another. Opening a screenplay that is already open in another window offers to switch to it rather than open a second copy that would save over the first.</li>
                <li><strong>Open And Save Files Where They Live</strong> — File → Open File from Disk (Open from Files on mobile) edits a <code>.fdx</code>, <code>.fountain</code>, <code>.fadein</code>, <code>.osf</code>, <code>.odraft</code> or <code>.txt</code> in place: Save writes back to the original file, wherever it lives, instead of filing a copy in the library. Opening a foreign format explains what saving back to it can and cannot carry.</li>
                <li><strong>Export To Fade In</strong> — File → Export → Fade In (.fadein) writes a real Fade In file: elements, bold/italic/underline/strikethrough, colour and highlighting, fonts, forced page breaks, scene numbers, synopses, dual dialogue and the title page all make the trip.</li>
                <li><strong>Recovering Unsaved Work Is Safer</strong> — The recovery prompt now appears only when the document really was edited, asks once per launch before anything else, and keeps a separate snapshot per window so two windows can no longer overwrite each other's protection.</li>
                <li><strong>Close, And A Way Back</strong> — File → Close on every platform, the projects screen has a back button at last, and every close control is now big enough to hit with a thumb.</li>
                <li><strong>Fixes</strong> — Saving a file opened in place no longer leaves it asking to be recovered on the next launch (and no longer risks an older copy replacing your saved work). Starting a new screenplay while a file is open no longer leaves Save aimed at that file.</li>
              </ul>

              <div className="about-subsection-title">v0.22.0</div>
              <ul className="about-list">
                <li><strong>Start Any Element On A New Page</strong> — Put the cursor in an element and choose Format → Start On New Page to force a page break before it. A tick shows while it's on. The flag is saved with the script, exports to Final Draft and Fountain (as <code>===</code>), and is read back from <code>.fdx</code>, <code>.osf</code> and <code>.fountain</code> files you import.</li>
                <li><strong>Acts On Their Own Page</strong> — Templates can now require an element to open a fresh page. Tick <em>Starts on a new page</em> against any element in the template editor. The 1-Hour TV Drama, Multi-Cam Sitcom and Stage Play formats break before every New Act out of the box, on screen and in PDF/Word exports.</li>
                <li><strong>Fonts In Exports</strong> — The typeface you choose now survives export: PDF, Word and Final Draft carry the document font and any per-selection font, and Final Draft files bring their own typeface in on import.</li>
                <li><strong>More Fonts In The Picker</strong> — Times New Roman, Georgia, Helvetica, Verdana, Tahoma and Trebuchet MS are now listed under a new System group, instead of appearing only after you imported a document that used one.</li>
                <li><strong>Font Picker Styles The Selection</strong> — Choosing a font or size now styles just the selected text rather than redefining the document's own font; picking the document font clears the override again.</li>
                <li><strong>Page Break Fixes</strong> — A scene heading no longer swallows the act that follows it, which had put every act on one page until you typed inside the scene. Changing formatting template now repaginates straight away instead of waiting for your next keystroke, and pressing Enter into a new page now scrolls there.</li>
              </ul>

              <div className="about-subsection-title">v0.21.0</div>
              <ul className="about-list">
                <li><strong>Open Fade In Scripts</strong> — Import <code>.fadein</code> files straight from Fade In, along with Open Screenplay Format (<code>.osf</code>) files. Use File → Import, drag one onto the editor, or just double-click the file. Elements, custom element styles, bold/italic/underline, highlighting, fonts, the title page, scene numbers, synopses, dual dialogue, centred text and page breaks all come across.</li>
                <li><strong>Paste as Fountain</strong> — Copy Fountain text from anywhere and use Edit → Paste as Fountain (⇧⌘V, or Ctrl+Shift+V on Windows and Linux) to drop it in as real scene headings, character cues, dialogue and transitions instead of one undifferentiated block. Also on the right-click menu.</li>
                <li><strong>Better Fountain Import</strong> — Emphasis (<code>*italic*</code>, <code>**bold**</code>, <code>_underline_</code>) now arrives as formatting rather than literal asterisks, and forced action (<code>!</code>), lyrics (<code>~</code>), centred text (<code>&gt;text&lt;</code>) and page breaks (<code>===</code>) are recognised.</li>
              </ul>

              <div className="about-subsection-title">v0.20.0</div>
              <ul className="about-list">
                <li><strong>Automatic Backups</strong> — Choose a folder and OpenDraft saves timestamped copies of your script there while you write. Each project gets its own folder and the first copy is written the moment you turn backups on. Back up on demand with File → Backups → Back Up Now, and bring any snapshot back with Recover Backup. Backups include your notes, tags, beats, characters and images, and live outside the app's database — so they survive even if something happens to it. (Desktop only.)</li>
                <li><strong>Hard Line Breaks</strong> — Shift+Enter starts a new line inside a screenplay element without creating a new element. Breaks are preserved in PDF, Word, Final Draft and Fountain exports, and counted correctly when paginating.</li>
                <li><strong>More Reliable Saving</strong> — Manual saves no longer drop per-script spelling and grammar settings, and exported <code>.odraft</code> files now carry all of a script's notes, tags, beats and character profiles.</li>
                <li><strong>Your Script Survives a Trip to Settings</strong> — Opening Settings (or the project list) and coming back no longer leaves the editor blank. Whatever you had open returns exactly as you left it, including unsaved edits and files opened straight from disk.</li>
              </ul>

              <div className="about-subsection-title">v0.19.0</div>
              <ul className="about-list">
                <li><strong>Mobile-Friendly Title Page</strong> — The Title Page editor now adapts to small screens: the form and live preview stack vertically and the dialog fits the viewport, so there's no more horizontal scrolling on phones.</li>
              </ul>

              <div className="about-subsection-title">v0.18.0</div>
              <ul className="about-list">
                <li><strong>Insert Images</strong> — Add images anywhere in the script and on the title page via Format → Insert Image, paste from the clipboard, or drag &amp; drop. Resize with the corner handle, set alignment, and they export to PDF and Word.</li>
                <li><strong>Redesigned Title Page</strong> — Manage title-page images (add, place top/bottom, align, remove), choose a larger title font size, and preview the page live. The editor, preview, and PDF/DOCX exports all match.</li>
                <li><strong>Mores &amp; Continueds</strong> — A new Format dialog to control automatic character (CONT'D) and the (MORE)/(CONT'D) at dialogue page breaks, with customizable marker text.</li>
                <li><strong>Smarter (CONT'D)</strong> — (CONT'D) no longer carries across a new scene, and deleting it at a specific cue is remembered. Manually typed (CONT'D) is never removed.</li>
                <li><strong>Larger Font Sizes</strong> — The font-size menus now go up to 96pt.</li>
                <li><strong>Data-Loss Protection</strong> — A safeguard prevents a blank/just-loaded editor from ever overwriting a saved script with an empty document.</li>
              </ul>

              <div className="about-subsection-title">v0.17.7</div>
              <ul className="about-list">
                <NotOnApple><li><strong>Edge-to-Edge Display on Android</strong> — Updated how the editor handles modern Android screens so content reaches the screen edges without sitting under the status bar or gesture pill, addressing Play Console pre-launch warnings.</li></NotOnApple>
                <li><strong>Floating Menu Accessibility</strong> — The hidden-menu icon now stays clear of the status bar so it's tappable on every device.</li>
                <li><strong>Curved-Edge Layouts</strong> — Spelling, grammar, search, and dialog panels now respect the safe area on devices with curved displays so the panel never disappears under the curve.</li>
                <NotOnApple><li><strong>Reliable Spell-Check Markers</strong> — Replaced the wavy underline on misspelled and grammar-flagged words with a version that renders consistently across Android WebView builds, including older OEM variants where the native style was silently skipped.</li></NotOnApple>
              </ul>

              <div className="about-subsection-title">v0.17.6</div>
              <ul className="about-list">
                <li><strong>Improved Stability</strong> — Resolves a startup crash that affected the app on certain devices.</li>
                <li><strong>Per-Document Language &amp; Dictionary</strong> — Choose a spellcheck language per script (English, Hindi, Odia, and others) with a global custom-word library that follows you across projects.</li>
              </ul>

              <div className="about-subsection-title">v0.17.5</div>
              <ul className="about-list">
                <li><strong>Stable Caret on Format Changes</strong> — Toggling bold, italic, underline, font, or size across a multi-block selection no longer scrolls the viewport to one end of the selection. The page stays put so you can keep editing where you were.</li>
              </ul>

              <div className="about-subsection-title">v0.17.4</div>
              <ul className="about-list">
                <li><strong>Resend Verification Code</strong> — When signing in on a new device with two-factor verification, you can now request a fresh 6-digit code if the original email didn't arrive.</li>
                <li><strong>Smarter Two-Factor Toggle</strong> — The Settings two-factor switch is automatically disabled when the collaboration server can't send email, so accounts can't be accidentally locked out of new devices.</li>
              </ul>

              <div className="about-subsection-title">v0.17.3</div>
              <ul className="about-list">
                <li><strong>Save Prompt Before New / Open / Import</strong> — The unsaved-changes dialog now also fires when auto-save hasn't caught up yet. Edits made just before resetting the editor are no longer silently discarded.</li>
                <li><strong>Faster Panel &amp; Search Navigation</strong> — Clicking a character, scene, note, tag, or search match now jumps the editor instantly instead of animating, removing a noticeable lag on long paginated documents.</li>
              </ul>

              <div className="about-subsection-title">v0.17.2</div>
              <ul className="about-list">
                <li><strong>Save Reliability on Windows</strong> — Switched the local SQLite database to WAL journal mode and added a post-write byte-count verification step. Fixes silent save failures on large files (issue #39). Any remaining write corruption now produces a visible error instead of failing silently.</li>
                <li><strong>OneDrive Detection</strong> — Warns you at startup if OpenDraft's data folder is inside a OneDrive-synced location (a known cause of silent SQLite corruption on Windows) and shows how to fix it.</li>
                <li><strong>Diagnostics Dialog</strong> — New <em>Help → Diagnostics</em> with a Copy Report button. Captures storage backend, DB path, OS, and last storage error so it can be pasted into bug reports.</li>
              </ul>

              <div className="about-subsection-title">v0.17.1</div>
              <ul className="about-list">
                <li><strong>Storage Fallback Recovery</strong> — If the app falls back to in-memory storage after a SQLite failure, it now recovers cleanly the next time SQLite becomes available, and surfaces fallback errors instead of swallowing them.</li>
                <li><strong>No More Lost Edits on Close</strong> — Pending edits are flushed before the window closes, even on unclean exits.</li>
                <li><strong>Mobile Stability</strong> — Dialogs survive the soft keyboard on <NotOnApple apple="iOS">Android &amp; iOS; fixed an Android cold-start crash</NotOnApple>.</li>
              </ul>

              <div className="about-subsection-title">v0.17.0</div>
              <ul className="about-list">
                <li><strong>Treatment Documents</strong> — Write a 20–25 page prose treatment alongside your screenplay. Use "+ New Document" in a project to open the manuscript-format editor.</li>
                <li><strong>Location Database</strong> — Sidebar panel for managing screenplay locations: list / detail / edit, auto-discovery from scene headings, aliases, and rename-in-scene-headings.</li>
                <li><strong>Act &amp; Sequence Structure</strong> — Tag scenes into acts and sequences, browse them in a new Structure tab in the Scene Navigator, with "A1"/"A2" badges on each scene.</li>
                <li><strong>Version Diff View</strong> — Compare any two checked-in versions side-by-side, unified, or changes-only, with a summary of scenes changed and per-character dialogue delta.</li>
                <li><strong>Multi-Format Templates</strong> — AV (two-column), multicam sitcom, one-hour drama, radio play, and stage play templates with a format picker for new screenplays.</li>
                <li><strong>DOCX Import / Export</strong> — Round-trip your screenplay through Microsoft Word.</li>
                <li><strong>Title Page Editor</strong> — Structured editor with live preview (Format &gt; Title Page); data flows into PDF, FDX, and Fountain exports.</li>
                <li><strong>Script Statistics &amp; Timing</strong> — Tools &gt; Analytics opens dialogue distribution, gender analysis, pacing chart, and character presence map. Per-scene timing in the Navigator and a runtime estimate in the status bar.</li>
                <li><strong>WGA &amp; Registration Fields</strong> — Project Properties gains WGA registration, copyright, agent/manager fields, and a submission log.</li>
                <li><strong>Scene Navigator: Search &amp; Synopsis</strong> — Search scene headings and synopses with highlighting; inline synopsis preview on each collapsed scene.</li>
                <li><strong>Character Relationships</strong> — Inline relationship editor, relationship map tab, and profile-completeness indicator on the Characters panel.</li>
                <li><strong>Cloud Projects &amp; Per-User Files</strong> — Configurable cloud server URL, per-user file isolation, free 5-file quota, Local/Cloud project tabs, and mobile-friendly tap targets.</li>
                <li><strong>Save As Replaces Save to Cloud</strong> — Shift+Cmd+S now offers an explicit Local/Cloud destination tab.</li>
                <li><strong>Self-Hosted Docker Image</strong> — Single <code>ghcr.io/&hellip;/opendraft-combined</code> image bundling backend + collab server for one-image deployment targets.</li>
              </ul>
              {/* i18n-ignore-end */}
              </div>
            </div>

            <div className="about-whats-new">
              <button
                className="about-disclosure"
                aria-expanded={compatOpen}
                onClick={() => setCompatOpen((v) => !v)}
              >
                <span className="about-disclosure-caret">&#9654;</span>
                <span className="about-section-title" style={{ margin: 0 }}>{t('menu:about.compatibility.title')}</span>
              </button>
              {compatOpen && (
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', marginTop: 8 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--fd-text-secondary)' }}>
                    <th style={{ padding: '4px 8px', fontWeight: 500 }}>{t('menu:about.compatibility.subsystem')}</th>
                    <th style={{ padding: '4px 8px', fontWeight: 500 }}>{t('menu:about.compatibility.status')}</th>
                    <th style={{ padding: '4px 8px', fontWeight: 500 }}>{t('menu:about.compatibility.implementation')}</th>
                  </tr>
                </thead>
                <tbody>
                  {getCompatEntries().map((entry) => (
                    <React.Fragment key={entry.label}>
                      <tr>
                        <td style={{ padding: '4px 8px', color: 'var(--fd-text)' }}>{entry.label}</td>
                        <td style={{ padding: '4px 8px' }}>
                          <span style={{
                            display: 'inline-block',
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: entry.mode === 'primary' ? '#4caf50' : '#ff9800',
                            marginRight: 6,
                            verticalAlign: 'middle',
                          }} />
                          <span style={{ color: entry.mode === 'primary' ? '#4caf50' : '#ff9800', verticalAlign: 'middle' }}>
                            {entry.mode === 'primary' ? t('menu:about.compatibility.latest') : t('menu:about.compatibility.fallback')}
                          </span>
                        </td>
                        <td style={{ padding: '4px 8px', color: 'var(--fd-text-secondary)', fontSize: 11 }}>
                          {entry.using}
                        </td>
                      </tr>
                      {entry.errorReason && (
                        <tr>
                          <td colSpan={3} style={{ padding: '0 8px 8px 8px' }}>
                            <pre style={{
                              margin: 0,
                              padding: '6px 8px',
                              fontSize: 11,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              background: '#f4f4f4',
                              border: '1px solid #ddd',
                              borderRadius: 4,
                              color: '#1a1a1a',
                            }}>{entry.errorReason}</pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
              )}
            </div>
          </div>
          <div className="dialog-actions">
            <button className="dialog-primary" onClick={() => setAboutOpen(false)}>{t('common:close')}</button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {/* The first dialog in the page, so any other, such as Save As, opens in front of it. */}
    {practiceOpen && editor && <RewritePracticeDialog editor={editor} onClose={() => setPracticeOpen(false)} />}
    {removeFormattingOpen && editor && <RemoveFormattingDialog editor={editor} onClose={() => setRemoveFormattingOpen(false)} />}
    {textLanguageOpen && editor && <TextLanguageDialog editor={editor} onClose={() => setTextLanguageOpen(false)} />}
    {manualOpen && <UserManualDialog onClose={() => setManualOpen(false)} />}
    {diagnosticsOpen && (
      <ModalOverlay className="dialog-overlay" onClick={() => setDiagnosticsOpen(false)}>
        <div className="dialog-box about-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:help.diagnostics')}</div>
          <div className="dialog-body about-body">
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fd-text-secondary)' }}>
              {t('menu:diagnostics.intro')}
            </p>
            {diagnosticsReport ? (
              <>
                {diagnosticsReport.oneDriveSuspect && (
                  <div style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    background: '#fff8e1',
                    border: '1px solid #ffcc80',
                    borderRadius: 4,
                    color: '#8b5a00',
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}>
                    <Trans ns="menu" i18nKey="diagnostics.oneDrive" components={{ strong: <strong /> }} />
                  </div>
                )}
                <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', marginTop: 12 }}>
                  <tbody>
                    <DiagRow label={t('menu:diagnostics.version')} value={diagnosticsReport.appVersion} />
                    <DiagRow label={t('menu:diagnostics.os')} value={diagnosticsReport.os} />
                    <DiagRow label={t('menu:diagnostics.storageBackend')} value={diagnosticsReport.storageMode} />
                    {diagnosticsReport.storageError && (
                      <DiagRow label={t('menu:diagnostics.storageError')} value={diagnosticsReport.storageError} mono />
                    )}
                    {diagnosticsReport.fileFailure && (
                      <tr>
                        <td style={{ padding: '4px 8px', verticalAlign: 'top' }}>{t('menu:diagnostics.fileFailure')}</td>
                        <td><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', textAlign: 'start', fontSize: 12 }}>{formatFileFailure(diagnosticsReport.fileFailure)}</pre></td>
                      </tr>
                    )}
                    {diagnosticsReport.appDataDir && (
                      <DiagRow label={t('menu:diagnostics.appDataDir')} value={diagnosticsReport.appDataDir} mono />
                    )}
                    {diagnosticsReport.sqliteDbPath && (
                      <DiagRow label={t('menu:diagnostics.sqliteDbPath')} value={diagnosticsReport.sqliteDbPath} mono />
                    )}
                  </tbody>
                </table>
                {diagnosticsReport.display && <details className="diagnostics-display" style={{ marginTop: 12 }}>
                  <summary>{t('menu:diagnostics.displayPosture')}</summary>
                  {/* i18n-ignore: fixed technical field names match the copyable diagnostic report. */}
                  <pre dir="ltr" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', textAlign: 'start', fontSize: 12 }}>
                    {JSON.stringify(diagnosticsReport.display, null, 2)}
                  </pre>
                </details>}
              </>
            ) : (
              <div style={{ marginTop: 12, color: 'var(--fd-text-secondary)' }}>{t('common:loading')}</div>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="dialog-secondary"
              onClick={handleCopyDiagnostics}
              disabled={!diagnosticsReport}
            >
              {diagnosticsCopied ? t('menu:diagnostics.copied') : t('menu:diagnostics.copyReport')}
            </button>
            <button className="dialog-primary" onClick={() => setDiagnosticsOpen(false)}>{t('common:close')}</button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {scriptProfileOpen && (
      <ScriptProfileDialog
        onClose={() => useEditorStore.getState().setScriptProfileOpen(false)}
        getDoc={getEditorDoc}
      />
    )}
    {coverSheetOpen && (
      <RevisionCoverSheetDialog
        onClose={() => setCoverSheetOpen(false)}
        load={loadRevisedPages}
        scriptTitle={documentTitle}
        pageWidthPt={pageLayout.pageWidth * 72}
        pageHeightPt={pageLayout.pageHeight * 72}
      />
    )}
    {revisionSettingsOpen && (
      <RevisionSettingsDialog onClose={() => setRevisionSettingsOpen(false)} />
    )}
    {branchMapOpen && editor && <BranchesDialog editor={editor} onClose={() => useBranchesStore.getState().setMapOpen(false)} />}
    {editingBranch !== null && editor && (
      <ChoiceDialog key={editingBranch} editor={editor} pos={editingBranch} suggesting={suggesting} onClose={() => useBranchesStore.getState().edit(null)} />
    )}
    {scriptHealthOpen && <ScriptHealthDialog editor={editor} isCollabGuest={isCollabGuest} onClose={() => setScriptHealthOpen(false)} />}
    {readerCopiesOpen && editor && (
      <ReaderCopiesDialog editor={editor} onClose={() => setReaderCopiesOpen(false)} />
    )}
    {draftsOpen && editor && (
      <DraftsDialog editor={editor} live={isCollabActive === true} onClose={() => { setDraftsOpen(false); editor.commands.focus(); }} />
    )}
    {budgetOpen && editor && (
      <BudgetDialog editor={editor} onClose={() => setBudgetOpen(false)} />
    )}
    {scheduleOpen && editor && (
      <ShootingScheduleDialog editor={editor} onExportLined={handleExportLined} onClose={() => setScheduleOpen(false)} />
    )}
    {promptBookOpen && editor && (
      <Suspense fallback={null}><PromptBookDialog editor={editor} onExportCopy={handleExportPromptCopy} onClose={() => setPromptBookOpen(false)} /></Suspense>
    )}
    {storyExport && (
      <StoryExportDialog editor={editor} kind={storyExport} onClose={() => setStoryExport(null)} />
    )}
    {ideaInboxOpen && editor && currentProject && (
      <IdeaInboxDialog editor={editor} projectId={currentProject.id} scriptId={currentScriptId} onClose={() => setIdeaInboxOpen(false)} />
    )}
    {nameIdeasOpen && <NameIdeasDialog editor={editor} onClose={() => setNameIdeasOpen(false)} />}
    {arcsOpen && <CharacterArcsDialog editor={editor} onClose={() => setArcsOpen(false)} />}
    {studyOpen && editor && <ScriptStudyDialog editor={editor} exportDoc={() => exportJSON(editor)} onClose={() => setStudyOpen(false)} />}
    {(bibleOpen || bibleEntryAsked !== null) && (
      <StoryBibleDialog
        editor={editor}
        isCollabGuest={isCollabGuest}
        onSave={handleSave}
        initialId={bibleEntryAsked ?? undefined}
        onClose={() => {
          setBibleOpen(false);
          if (bibleEntryAsked !== null) useEditorStore.getState().setProfileFocus(null);
        }}
      />
    )}
    {storyboardOpen && <StoryboardDialog editor={editor} onClose={() => setStoryboardOpen(false)} />}
    {teleprompterOpen && <TeleprompterView editor={editor} onClose={() => setTeleprompterOpen(false)} />}
    {removeElementsOpen && <RemoveElementsDialog editor={editor} isCollabGuest={isCollabGuest} onClose={() => setRemoveElementsOpen(false)} />}
    {shortenOpen && <ShortenScriptDialog editor={editor} onClose={() => setShortenOpen(false)} />}
    {houseStyleOpen && <Suspense fallback={null}><HouseStyleDialog editor={editor} onClose={() => setHouseStyleOpen(false)} /></Suspense>}
    {selfCheckOpen && editor && (
      <Suspense fallback={null}>
        {isCollabGuest || currentProject?.shared
          ? <LiveUnavailable title={t('dialogs:selfCheck.title')} reason={isCollabGuest ? t('dialogs:selfCheck.live') : t('dialogs:selfCheck.ownerOnly')} onClose={() => setSelfCheckOpen(false)} />
          : <SelfCheckDialog editor={editor} onClose={() => setSelfCheckOpen(false)} />}
      </Suspense>
    )}
    {submission && (
      <SubmissionPackageDialog {...submission} onClose={() => setSubmission(null)} />
    )}
    {pitch && <PitchDocumentDialog doc={pitch.doc} pages={pitch.pages} canKeep={pitch.canKeep} onClose={() => setPitch(null)} />}
    {pitchScript && <PitchScriptDialog {...pitchScript} onClose={() => setPitchScript(null)} />}
    {coverage && <ScriptCoverageDialog {...coverage} onClose={() => setCoverage(null)} />}
    {uploadScript && (
      <BeforeUploadDialog
        script={uploadScript}
        onExport={() => { setUploadScript(null); handleExportPDF(); }}
        onClose={() => setUploadScript(null)}
      />
    )}
    {dubbing && <DubbingPackDialog doc={dubbing} onClose={() => setDubbing(null)} />}
    {postScript && <PostProductionDialog doc={postScript} onClose={() => setPostScript(null)} />}
    {reportsOpen && (
      <ReportsDialog editor={editor} isCollabGuest={isCollabGuest} onClose={() => setReportsOpen(false)} />
    )}
    {lineNotesOpen && editor && (
      <Suspense fallback={null}>
        {isCollabGuest
          ? <LiveUnavailable title={t('tools:lineNotes.title')} reason={t('tools:lineNotes.live')} onClose={closeLineNotes} />
          : <LineNotesDialog editor={editor} onClose={closeLineNotes} />}
      </Suspense>
    )}
    {distributionOpen && (
      <Suspense fallback={null}>
        {isCollabGuest
          ? <LiveUnavailable title={t('tools:distribution.title')} reason={t('tools:distribution.live')} onClose={() => setDistributionOpen(false)} />
          : <DistributionDialog onMakeCopies={setDistributionCopies} onClose={() => setDistributionOpen(false)} />}
      </Suspense>
    )}
    {(pdfSecurityOpen || distributionCopies) && (
      <PdfSecurityDialog
        onExport={handleExportSecured}
        copiesFor={distributionCopies ?? undefined}
        canRecord={!isCollabGuest}
        onClose={() => { setPdfSecurityOpen(false); setDistributionCopies(null); }}
      />
    )}
    {deleteScriptInfo && (
      <DeleteScriptDialog
        scriptTitle={deleteScriptInfo.title}
        projectName={deleteScriptInfo.projectName}
        source={deleteScriptInfo.source}
        pageCount={deleteScriptInfo.pageCount}
        updatedAt={deleteScriptInfo.updatedAt}
        linkedFilePath={deleteScriptInfo.linkedFilePath}
        onOpenProject={handleDeleteScriptOpenProject}
        onCancel={() => setDeleteScriptInfo(null)}
        onConfirm={handleConfirmDeleteScript}
      />
    )}
    {bookDoc && (
      <PublishBookDialog
        doc={bookDoc}
        documentTitle={documentTitle}
        onClose={() => setBookDoc(null)}
      />
    )}
    {printCheckOpen && <PrintCheckDialog onClose={() => setPrintCheckOpen(false)} />}
    {serialDoc && (
      <SerialChaptersDialog
        doc={serialDoc}
        documentTitle={documentTitle}
        onClose={() => setSerialDoc(null)}
      />
    )}
    {musicCuesDoc && (
      <Suspense fallback={null}><MusicCueSheetDialog doc={musicCuesDoc} onClose={() => setMusicCuesDoc(null)} /></Suspense>
    )}
    {rightsDoc && (
      <RightsDialog
        doc={rightsDoc}
        documentTitle={documentTitle}
        onClose={() => setRightsDoc(null)}
      />
    )}
    {bookDetailsDoc && (
      <BookDetailsDialog
        doc={bookDetailsDoc}
        documentTitle={documentTitle}
        onClose={() => setBookDetailsDoc(null)}
      />
    )}
    {kdpAiOpen && <KdpAiDialog onClose={() => setKdpAiOpen(false)} />}
    {podcastDoc && (
      <PodcastExportDialog
        doc={podcastDoc}
        documentTitle={documentTitle}
        onClose={() => setPodcastDoc(null)}
      />
    )}
    {narrationDoc && (
      <NarrationScriptDialog
        doc={narrationDoc}
        documentTitle={documentTitle}
        onClose={() => setNarrationDoc(null)}
      />
    )}
    {pdfExportOpen && (
      <PdfExportDialog
        doc={pdfExportDoc}
        scenes={pdfExportScenes}
        characters={pdfExportCharacters}
        onExport={handleExportPDFWithChoice}
        onClose={() => setPdfExportOpen(false)}
      />
    )}
    {sidesDoc && (
      <SidesDialog
        doc={sidesDoc}
        intent={sidesIntent}
        onExport={handleExportSelection}
        onPrint={handlePrintSelection}
        onClose={() => setSidesDoc(null)}
      />
    )}
    {clearRevisionsOpen && (
      <ModalOverlay className="dialog-overlay" onClick={() => setClearRevisionsOpen(false)}>
        <div className="dialog-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
          <div className="dialog-header">{t('menu:clearRevisions.title')}</div>
          <div className="dialog-body">
            <p style={{ margin: 0, fontSize: 14, color: 'var(--fd-text)' }}>
              {t('menu:clearRevisions.body')}
            </p>
          </div>
          <div className="dialog-actions">
            <button onClick={() => setClearRevisionsOpen(false)}>{t('common:cancel')}</button>
            <button
              className="dialog-primary"
              onClick={() => {
                setClearRevisionsOpen(false);
                try {
                  editor?.chain().focus().clearRevisionMarks().run();
                  // The dialog's button had focus; once it unmounts focus
                  // falls to <body>. Put it back in the script so the Undo
                  // the dialog promises is one keystroke away.
                  requestAnimationFrame(() => { if (editor && !editor.isDestroyed) editor.commands.focus(); });
                  showToast(t('menu:toasts.revisionMarksCleared'), 'success');
                } catch (err) {
                  console.error('[revisions] clear failed', err);
                  showToast(t('menu:toasts.clearRevisionMarksFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
                }
              }}
            >
              {t('menu:clearRevisions.confirm')}
            </button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {discardConfirmOpen && (
      <ModalOverlay className="dialog-overlay" onClick={handleDiscardConfirmCancel}>
        <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:unsaved.title')}</div>
          <div className="dialog-body">
            <p style={{ margin: 0, fontSize: 14, color: 'var(--fd-text)' }}>
              {t('menu:unsaved.body')}
            </p>
          </div>
          <div className="dialog-actions">
            <button onClick={handleDiscardConfirmCancel}>{t('common:cancel')}</button>
            <button onClick={handleDiscardConfirmDiscard}>{t('menu:unsaved.discard')}</button>
            <button className="dialog-primary" onClick={handleDiscardConfirmSave}>{t('menu:unsaved.saveAndContinue')}</button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {inPlaceElsewhere && (
      <DocumentOpenElsewhereDialog
        other={inPlaceElsewhere.other}
        documentTitle={inPlaceElsewhere.document.name}
        onSwitch={async () => {
          const target = inPlaceElsewhere.other.window;
          setInPlaceElsewhere(null);
          try {
            await focusWindow(target);
          } catch (err) {
            showToast(
              t('menu:toasts.switchWindowFailed', { message: err instanceof Error ? err.message : String(err) }),
              'error',
            );
          }
        }}
        onOpenAnyway={() => {
          const pending = inPlaceElsewhere.document;
          setInPlaceElsewhere(null);
          applyInPlaceDocument(pending);
        }}
      />
    )}
    {foreignFormatNotice && (
      <ModalOverlay className="dialog-overlay" onClick={() => setForeignFormatNotice(null)}>
        <div className="dialog-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
          <div className="dialog-header">{t('menu:foreignFormat.title', { extension: foreignFormatNotice.extension })}</div>
          <div className="dialog-body">
            <p style={{ margin: '0 0 8px 0', fontSize: 14, color: 'var(--fd-text)' }}>
              <Trans ns="menu" i18nKey="foreignFormat.saveAsks" values={{ name: foreignFormatNotice.name }} components={{ strong: <strong /> }} />
            </p>
            <p style={{ margin: '0 0 8px 0', fontSize: 14, color: 'var(--fd-text)' }}>
              {t('menu:foreignFormat.explanation')}
            </p>
            <ul style={{ margin: '0 0 8px 18px', fontSize: 13, color: 'var(--fd-text)' }}>
              <li>{t('menu:foreignFormat.lostNotes')}</li>
              <li>{t('menu:foreignFormat.lostCharacters')}</li>
              <li>{t('menu:foreignFormat.lostRevisions')}</li>
            </ul>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fd-text-muted, #888)' }}>
              <Trans ns="menu" i18nKey="foreignFormat.keepAll" components={{ strong: <strong /> }} />
            </p>
          </div>
          <div className="dialog-actions">
            <button onClick={() => setForeignFormatNotice(null)}>
              {t('menu:foreignFormat.keepEditing')}
            </button>
            <button
              className="dialog-primary"
              onClick={() => {
                setForeignFormatNotice(null);
                handleSaveAs();
              }}
            >
              {t('menu:foreignFormat.saveAs')}
            </button>
          </div>
        </div>
      </ModalOverlay>
    )}
    {avColumnWarning && (() => {
      const isCue = avColumnWarning.which === 'cue';
      const rows = avColumnWarning.rows;
      const what = isCue
        ? t('menu:avColumnWarning.cueCount', { count: rows })
        : t('menu:avColumnWarning.storyboardCount', { count: rows });
      return (
        <ModalOverlay className="dialog-overlay" onClick={() => setAvColumnWarning(null)}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">
              {isCue ? t('menu:avColumnWarning.titleCue') : t('menu:avColumnWarning.titleStoryboard')}
            </div>
            <div className="dialog-body">
              <p style={{ margin: '0 0 8px 0', fontSize: 14, color: 'var(--fd-text)' }}>
                {what} {isCue ? t('menu:avColumnWarning.hidingCue') : t('menu:avColumnWarning.hidingStoryboard')}
              </p>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--fd-text-muted, #888)' }}>
                {isCue ? t('menu:avColumnWarning.keptCue') : t('menu:avColumnWarning.keptStoryboard')}
              </p>
            </div>
            <div className="dialog-actions">
              <button onClick={() => setAvColumnWarning(null)}>{t('common:cancel')}</button>
              <button className="dialog-primary" onClick={confirmAvColumnToggle}>{t('menu:avColumnWarning.confirm')}</button>
            </div>
          </div>
        </ModalOverlay>
      );
    })()}
    {docxImportWarningOpen && (
      <ModalOverlay className="dialog-overlay" onClick={() => setDocxImportWarningOpen(false)}>
        <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
          <div className="dialog-header">{t('menu:docxWarning.title')}</div>
          <div className="dialog-body">
            <p style={{ margin: '0 0 8px 0', fontSize: 14, color: 'var(--fd-text)' }}>
              {t('menu:docxWarning.detect')}
            </p>
            <p style={{ margin: '0 0 8px 0', fontSize: 14, color: 'var(--fd-text)' }}>
              <Trans ns="menu" i18nKey="docxWarning.bestEffort" components={{ strong: <strong /> }} />
            </p>
            <ul style={{ margin: '0 0 8px 18px', fontSize: 13, color: 'var(--fd-text)' }}>
              <li>{t('menu:docxWarning.styleNames')}</li>
              <li>{t('menu:docxWarning.indents')}</li>
              <li>{t('menu:docxWarning.patterns')}</li>
            </ul>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fd-text-muted, #888)' }}>
              {t('menu:docxWarning.unclassified')}
            </p>
          </div>
          <div className="dialog-actions">
            <button onClick={() => setDocxImportWarningOpen(false)}>{t('common:cancel')}</button>
            <button className="dialog-primary" onClick={handleConfirmDocxImport}>{t('common:continue')}</button>
          </div>
        </div>
      </ModalOverlay>
    )}
    </>
  );
};

export default React.memo(MenuBar);
