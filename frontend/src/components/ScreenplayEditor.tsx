import { restoreSceneNumbering } from '../utils/sceneNumbering';
import { readSourceFidelity } from '../utils/sourceFidelity';
import { normalizePluginData } from '../utils/pluginData';
import { dragCarriesFiles } from '../utils/fileDropGuard';
import { isNotFoundError } from '../utils/notFound';
import { usePluginDataStore } from '../stores/pluginDataStore';
import React, { useEffect, useLayoutEffect, useCallback, useRef, useState, useMemo, useSyncExternalStore } from 'react';
import {
  MIN_BOTTOM_HEIGHT, clampBottomHeight, panelColumns, panelDrag, panelResize, readPanelSizes, writePanelSizes, type PanelSide,
} from '../utils/panelResize';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation, Trans } from 'react-i18next';
import { t as tg } from '../i18n';
import { offerBeatPictures } from '../services/beatPictureUpload';
import { pendingBeatPictures } from '../utils/beatPictures';
import { templatePlaceholder } from '../editor/elementLabels';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import { ScreenplayHardBreak, HardBreakLeafText } from '../editor/extensions/ScreenplayHardBreak';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import History from '@tiptap/extension-history';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Dropcursor from '@tiptap/extension-dropcursor';
import Gapcursor from '@tiptap/extension-gapcursor';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { InkAwareColor } from '../editor/extensions/InkAwareColor';
import { RevisionMark, RevisionTextStyle } from '../editor/extensions/RevisionMark';
import { Language } from '../editor/extensions/Language';
import { useCaretAnnouncements } from '../hooks/useCaretAnnouncements';
import { Authorship } from '../editor/extensions/Authorship';
import AuthorLegend from './AuthorLegend';
import StructureBandsOverlay from './StructureBandsOverlay';
import StoryLinks from './StoryLinks';
import { useStoryLinksStore } from '../stores/storyLinksStore';
import { LockedPages } from '../editor/extensions/LockedPages';
import { assignSceneNumbers, plainSceneNumber } from '../utils/sceneNumbers';
import FontFamily from '../editor/extensions/ScreenplayFontFamily';
import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { prosemirrorJSONToYXmlFragment } from 'y-prosemirror';

import {
  SceneHeading, Action, Character, Dialogue, Parenthetical,
  Transition, General, Shot, NewAct, EndOfAct, Lyrics,
  Section, Note,
  ShowEpisode, CastList, FontSize, PasteFormatting, ScriptNoteMark, TagMark,
  FormatOverride, CustomElement, DualDialogue, DualDialogueColumn,
  TitlePage,
  AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage, AvKeymap, AvCueDecorations,
  StartsNewPage, Bookmark, EpisodeMarkers, Branches, Alternates, Suggestions,
} from '../editor/extensions';
import { hasWordsLock, sayWordsLocked, useWordsLockStore, wordsLocked } from '../utils/wordsLock';
import { StudyLock } from '../editor/extensions/StudyLock';
import { ElementNumbers, ELEMENT_NUMBERS_REFRESH } from '../editor/extensions/ElementNumbers';
import { FocusMode, FOCUS_MODE_REFRESH } from '../editor/extensions/FocusMode';
import { SceneFolding } from '../editor/extensions/SceneFolding';
import { onBrowserFullscreenExit, setAppFullscreen } from '../services/fullscreen';
import { getElementNumberingRules } from '../utils/elementNumbers';
import { activeTargetStyle } from '../utils/branchTargetStyle';
import { registerAvCellPicker, isInAvCell, AV_BASE_CELL_ELEMENT_IDS } from '../editor/extensions/AvBlock';
import { avCellElementRules } from '../utils/avCellElements';
import { isBlankBlock, previousSiblingBlock, blankLineTypeFor } from '../editor/blankLine';
import { enterFromNumberedHeading, showsInlineNumber } from '../editor/numberedHeadingEnter';
import Strike from '@tiptap/extension-strike';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { PastedHighlight } from '../editor/extensions/PastedHighlight';
import { SmartPunctuation } from '../editor/extensions/SmartPunctuation';
import { AutoParentheses } from '../editor/extensions/AutoParentheses';
import { DEFAULT_NEXT_TYPE } from '../editor/nextElement';
import { ParentheticalKeyboard } from '../editor/extensions/ParentheticalKeyboard';
import { tabToElement } from '../editor/tabToElement';
import { useFormattingTemplateStore, subscribeActiveTemplate } from '../stores/formattingTemplateStore';
import { generateTemplateCss, generatePlaceholderLocaleCss, generateLineSpacingCss, generateFirstLineIndentCss, generateSpeechBesideCss, injectTemplateCss } from '../utils/templateCss';
import { docHasAnyText } from '../utils/docText';
import { getCurrentElementRule, getLockedFormatting } from '../utils/effectiveFormatting';
import { fontScaleOf } from '../utils/fontScale';
import { createPaginationPlugin, getPageMetrics, activeTemplateHints } from '../editor/pagination';
import { createSpeechBesidePlugin } from '../editor/speechBeside';
import type { FootnotePageAssignment } from '../editor/pagination';
import type { EndnotePage } from '../utils/footnotes';
import { createContdCasePlugin } from '../editor/contdCase';
import { installMobileMouseSelection } from '../editor/mobileMouseSelection';
import { ScreenplayImage } from '../editor/extensions/ScreenplayImage';
import { buildImageAttrs, insertImageNode, warnIfImageDegraded } from '../utils/insertImage';
import { demoteDataUrlsToScratch, promoteScratchImages } from '../services/promoteScratchAssets';
import { docHasInlineImageBytes, docHasScratchImages } from '../utils/scratchRefs';
import { setLiveScratchDocSource } from '../services/scratchSweep';

import { useEditorStore, useEditorFields, DEFAULT_PAGE_LAYOUT, DEFAULT_TAG_CATEGORIES, resolveMoresContds, resolveHeaderFooter, printedPageNumber, savedProfileFields, type SceneInfo } from '../stores/editorStore';
import type { ElementType, HeaderFooterContent } from '../stores/editorStore';
import HeaderFooterBand from './HeaderFooterBand';
import HeaderFooterDialog from './HeaderFooterDialog';
import type { BandKind } from './HeaderFooterBand';
import type { ActScene } from '../utils/actScenePages';
import MenuBar from './MenuBar';
import Toolbar, { PhoneElements } from './Toolbar';
import SceneNavigator from './SceneNavigator';
import { PanelWindows } from './PanelPopout';
import { onPanelWindowClosed, usePanelPopoutStore } from '../stores/panelPopoutStore';
import StoryMap from './StoryMap';
import ParallelOutline from './ParallelOutline';
import { topLevelElements } from '../utils/scriptLayout';
import ScriptStatistics from './ScriptStatistics';
import TableReadPanel from './TableReadPanel';
import FoldablePanelDock, { type FoldablePanel } from './FoldablePanelDock';
import CompanionPane from './CompanionPane';
import { companionView, foldCompanionPlacement } from '../utils/foldCompanion';
import WorkspaceDock, { type DockPanelDef, type NavigatorRender } from './WorkspaceDock';
import { useCompactViewport, useMediaQuery } from '../hooks/useWorkspaceDocks';
import { usePhoneScreen } from '../hooks/usePhoneScreen';
import { usePhoneBars, useWritingOnPhone, useWritingOnTablet } from '../hooks/usePhoneBars';
import { useWritingViewport } from '../utils/writingViewport';
import { usePanelsAside } from '../hooks/usePanelsAside';
import { PhoneTabBar } from './PhoneBars';
import FormattingBubble from './FormattingBubble';
import WhatMovedCard from './WhatMovedCard';
/** Add-on panels come and go at runtime (an add-on switched on, or removed), and
 *  the dock decides from their count whether to show the Add-ons panel. */
const subscribeAddOnPanels = (listener: () => void) => pluginRegistry.subscribe(listener);
const addOnPanelCount = () => {
  try {
    return pluginRegistry.getPanels('right-sidebar').length;
  } catch (error) {
    console.error('[workspace] could not read the add-on panels:', error);
    return 0;
  }
};
import LayoutDialog from './LayoutDialog';
import { closePanelDimming, panelOpenIn } from '../utils/panelActions';
import { BUILT_IN_PANELS, isNavigatorPanel, layoutWithStrayPanels, sideBarPanels, visibleGroups } from '../utils/workspaceLayout';
import { useFoldState } from '../hooks/useFoldState';
import { useFoldWritingPadDock } from '../hooks/useFoldWritingPadDock';
import { FOLD_CHANGE_EVENT, FOLD_WILL_CHANGE_EVENT, isFoldableDevice } from '../utils/foldPosture';
import { foldLayout, FOLD_NAV_WIDTH } from '../utils/foldLayout';
import VoiceProviderDialog from './VoiceProviderDialog';
import { TableReadHighlight } from '../editor/extensions/TableReadHighlight';
import { StoryLinks as StoryLinksExtension } from '../editor/extensions/StoryLinks';
import { CharacterNameColors } from '../editor/extensions/CharacterNameColors';
import { useCharacterNameColors } from '../hooks/useCharacterNameColors';
import { useTableReadStore } from '../stores/tableReadStore';
import ScriptNotes from './ScriptNotes';
import CharacterProfiles from './CharacterProfiles';
import TagsPanel from './TagsPanel';
import { PluginPanelTabs, type ActivePluginPanel } from './PluginPanelTabs';
import SideBar from './SideBar';
import { useOnePanel } from '../hooks/useOnePanel';
import { PluginBottomPanels, PluginStatusBarItems } from './PluginBottomPanels';
import LocationDatabase from './LocationDatabase';
import SceneDetailsPanel from './SceneDetailsPanel';
import DialogueTuner from './DialogueTuner';
import SuggestionsPanel from './SuggestionsPanel';
import WritingGoalsDialog from './WritingGoalsDialog';
import ThesaurusDialog from './ThesaurusDialog';
import { useThesaurusStore } from '../stores/thesaurusStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { useWritingTracker } from '../hooks/useWritingTracker';
import { UNSAVED_SCRIPT } from '../utils/writingGoals';
import FormatPanel from './FormatPanel';
import StatusBar from './StatusBar';
import { StatusItem } from './StatusItems';
import { useTypingSound } from '../hooks/useTypingSound';
import SearchReplace, { createSearchPlugin } from './SearchReplace';
import GoToPage from './GoToPage';
import ElementPicker from './ElementPicker';
import SmartTypePopup from './SmartTypePopup';
import SpellCheckModal from './SpellCheckModal';
import WritingSuggestionsModal from './WritingSuggestionsModal';
import GrammarRulesPanel from './GrammarRulesPanel';
import ScriptContextMenu from './ScriptContextMenu';
import RenameCharacterDialog from './RenameCharacterDialog';
import BookmarkDialog from './BookmarkDialog';
import ScribbleInput from './ScribbleInput';
import PencilCaret from './PencilCaret';
import SelectionHandles from './SelectionHandles';
import { useFootnotePlan } from '../hooks/useFootnotePlan';
import { footnotePlanSignature, type FootnotePlan } from '../utils/footnotes';
import { createFootnoteMarkerPlugin } from '../editor/footnoteMarkers';
import { stripNoteBackgrounds } from '../editor/stripNoteBackgrounds';
import { sweepStrayNoteHighlights } from '../editor/scriptNoteMarks';
import FootnoteBlock from './FootnoteBlock';
import FootnoteDialog from './FootnoteDialog';
import NotesRoundsDialog from './NotesRoundsDialog';
import EndnotePages from './EndnotePages';

/** Things on screen that close on Esc, and so keep Esc from leaving Focus Mode. */
const ESC_OWNERS = '.dialog-overlay, .menu-dropdown, .menu-bar--floating, .smarttype-popup, '
  + '.story-link-card, .element-picker, .spell-context-menu, .script-context-menu, .search-replace-panel, .teleprompter';

/** Shared empty list, so "nothing prints" never re-renders the overlays. */
const NO_FOOTNOTE_PAGES: FootnotePageAssignment[] = [];
const EDITOR_SHORTCUT_COMMANDS: ShortcutCommandId[] = [
  ...ELEMENT_SHORTCUT_TYPES.map((type) => `element-${type}` as const), 'paste-fountain', 'dual-dialogue', 'story-element',
];
const NO_ENDNOTE_PAGES: EndnotePage[] = [];
/** What Focus Mode's strip shows along the bottom (View → Focus Mode → Word count strip). */
const FOCUS_STRIP_ITEMS = ['status-words', 'status-progress', 'status-page'];
import { HANDWRITING_EVENT } from '../utils/handwriting';
import { ELEMENT_MENU_EVENT } from '../utils/elementMenu';
import { insertMacro, macroForEvent } from './macroActions';
import { formatShortcut, matchesShortcut, shortcutFromEvent } from '../utils/shortcuts';
import { SpellCheck, spellCheckPluginKey } from '../editor/extensions/SpellCheck';
import { Grammar, grammarPluginKey } from '../editor/extensions/Grammar';
import { spellChecker, BUILTIN_LANGUAGE } from '../editor/spellchecker';
import { grammarIgnore } from '../editor/grammar/grammarIgnore';
import { buildSaveContent as buildSaveContentShared, stripSaveMetadata } from '../utils/saveContent';
import { readDraftTree } from '../utils/draftTree';
import { onScriptLanguagesChange } from '../editor/spellcheckLanguages';
import { hydrateEditorStoresFromContent } from '../utils/hydrateStores';
import { DEFAULT_SCRIPT_PROFILE, normalizeScriptProfile } from '../utils/scriptProfile';
import { restoreRevisionState } from '../utils/revisionState';
import { characterKey } from '../utils/nodeText';
import { buildScriptIndex, collectScriptBlocks, emptyScriptIndex, suggestSmartType, isLocalSmartTypeUpdate, isNonLatinComposition, type ScriptIndex, type SmartTypeTransactionLike } from '../editor/smartType';
import { ELEMENT_SHORTCUT_TYPES } from '../utils/elementShortcuts';
import { commandForSpec, type ShortcutCommandId } from '../utils/keyboardShortcuts';
import { computeContdChanges, type ContdBlock } from '../editor/contdAuto';
import { useBackupScheduler } from '../hooks/useBackupScheduler';
import { usePromptBookPlaces } from '../hooks/usePromptBookPlaces';
import { useRecoverySnapshot } from '../hooks/useRecoverySnapshot';
import { useOpenDocumentGuard } from '../hooks/useOpenDocumentGuard';
/** Formats Save can write back, so a file opened from the OS can stay attached. */
const IN_PLACE_ORIGIN_EXTENSIONS = ['odraft', 'fdx', 'fountain', 'fadein', 'osf', 'txt'];
import { documentKey } from '../services/openDocuments';
import RecoveryPromptDialog from './RecoveryPromptDialog';
import SceneSpacingPromptDialog from './SceneSpacingPromptDialog';
import { resolveSceneHeadingSpaceBefore, predatesStandardSceneSpacing } from '../utils/elementSpacing';
import DocumentOpenElsewhereDialog from './DocumentOpenElsewhereDialog';
import {
  clearRecoverySnapshot,
  hasRecoverableSnapshot,
  type RecoverySnapshot,
} from '../services/recoveryService';
import { readLastSession, rememberLastSession, clearLastSession, forgetLastSessionFor } from '../services/lastSession';
import { useBackupStatusStore } from '../stores/backupStatusStore';
import { runRetext, RETEXT_CATEGORIES, type RetextCategory } from '../editor/grammar/retextProvider';
import { runHarper } from '../editor/grammar/harperProvider';
import { clearEditorHistory, hasEditsSinceLoad } from '../editor/clearHistory';
import { belongsToPreviousAccount, useProjectStore } from '../stores/projectStore';
import { api, isSharedProjectId } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { projectApi } from '../services/projectApi';
import { scriptApi } from '../services/scriptApi';
import { getApiBase, getCollabWsUrl } from '../config';
import { showToast } from './Toast';
import { useSuggestModeStore, suggestionAuthor } from '../stores/suggestModeStore';
import { suggesterIdOf } from '../utils/suggesterId';

/**
 * How collab-server/src/services/suggestionGuard closes a connection over a
 * refused change. Hocuspocus closes one document of a shared socket with the
 * reason it was given but a plain code, so the reason is what to look for.
 */
const SUGGESTION_REFUSED_REASON = 'suggestion-refused';

type CollabRole = 'editor' | 'viewer' | 'suggester';
interface CowriteGuest { invite: InviteSecrets; wsUrl: string; name: string }
type CowriteEntry = { host: CowriteHost } | CowriteGuest;
/** The role an invite carries, as the editor understands it; anything unknown is an editor's, as before. */
function collabRoleOf(role: unknown): CollabRole {
  return role === 'viewer' || role === 'suggester' ? role : 'editor';
}

/** Said once in a while, not on every keystroke, when a suggester tries what a suggestion cannot carry. */
let blockedToastAt = 0;
function sayCannotBeSuggested(what: 'formatting' | 'lineBreak' | 'alternates' | 'formatConflict' | 'formatCompatibility') {
  const now = Date.now();
  // Alternates are a deliberate click, not a keystroke: always say why it did nothing.
  if (what !== 'alternates' && now - blockedToastAt < 8000) return;
  blockedToastAt = now;
  showToast(what === 'formatCompatibility'
    ? tg('editor:blocked.formatCompatibility')
    : what === 'lineBreak'
    ? tg('editor:blocked.lineBreak')
    : what === 'alternates'
      ? tg('editor:blocked.alternates')
      : what === 'formatConflict'
        ? tg('editor:blocked.formatConflict')
        : tg('editor:blocked.formatting'), 'info');
}
import VersionHistory from './VersionHistory';
import ParagraphHistoryDialog from './ParagraphHistoryDialog';
import { useAssetStore } from '../stores/assetStore';
import AssetManager from './AssetManager';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { getSampleScript, resolveSampleParam, applySampleMetadataToStores } from '../utils/sampleScripts';
import { useGoBack, useGoBackTo } from '../hooks/useGoBack';
import { useWritingReview } from '../hooks/useWritingReview';
import { setPendingSaveFlush, leaveEditor as leaveEditorScreen } from '../services/pendingSave';
import OpenFile from './OpenFile';
import type { OpenSource } from './OpenFile';
import WelcomeDialog, { type WelcomeChoice } from './WelcomeDialog';
import { downloadOdraft } from '../utils/odraftFormat';
import { pasteAsFountain } from '../utils/pasteFountain';
import {
  parseScreenplayImport,
  isImportCancelled,
  extensionOf,
  isBinaryImportExtension,
  isImportableExtension,
  importExtensions,
  importFilters,
  binaryImportExtensions,
} from '../utils/importScreenplay';
import { setUpdateGuard } from '../services/desktopUpdate';
import { stashSessionDoc, takeSessionDoc, clearSessionDoc } from '../utils/sessionDoc';
import ProjectFindDialog from './ProjectFindDialog';
import { useProjectFindStore, type FindLanding } from '../stores/projectFindStore';
import SaveAsDialog from './SaveAsDialog';
import TitlePageEditor from './TitlePageEditor';
import MoresContdsDialog from './MoresContdsDialog';
import FontsDialog from './FontsDialog';
import { fontStack } from '../utils/fonts';
import { plotlineIdsOf } from '../utils/plotlines';
import { sceneStatusFields } from '../utils/sceneDetails';
import StoryTimeline from './StoryTimeline';
import { STORY_TIMELINE_PANEL, VISUAL_BOARDS_PANEL } from './panelPlace';
import VisualBoardsDialog from './VisualBoardsDialog';
import { titlePageRuleId, AV_BLOCK_RULE_ID } from '../stores/formattingTypes';
import { titlePageStyleField } from '../utils/customTitlePage';
import ShareDialog from './ShareDialog';
import CollabLoginDialog from './CollabLoginDialog';
import JoinCollabDialog from './JoinCollabDialog';
import InviteCodeDialog from './InviteCodeDialog';
import CompareVersionPicker from './CompareVersionPicker';
import { recoverRejectedCollaboration } from '../services/rejectedCollabRecovery';
import { reviewServerSupportsFormatting, reviewAuthToken, hasPendingFormat, isReviewRefusal, reviewCapability } from '../services/reviewProtocol';
import ZoomPanel from './ZoomPanel';
import { captureZoomAnchor, isMultiTouch, restoreZoomAnchor, type ZoomAnchor } from '../utils/zoomAnchor';
import { isNoteResolved } from '../utils/noteThreads';
import { useIsTouchDevice, useSwipeEdge, usePinchZoom } from '../hooks/useTouch';
import { commandShortcut, useSettingsStore } from '../stores/settingsStore';
import { useLinkedFileStore, autoSaveAppliesToOpenDocument } from '../stores/linkedFileStore';
import { startCollabSync, stopCollabSync } from '../services/collabSync';
import { CowriteHost } from '../services/cowrite/CowriteHost';
import { cowriteProblemText } from '../services/cowrite/words';
import { CowriteProvider } from '../services/cowrite/CowriteProvider';
import { canEncrypt, deriveInvite, type InviteSecrets } from '../services/cowrite/crypto';
import type { ParsedInviteCode } from '../services/cowrite/inviteCode';
import { CowriteError, checkCowriteServer, type CowriteRole } from '../services/cowrite/protocol';
import { errorText, forgetLiveMoves, isMovingToLive, isScriptLiveError, keepEditsBeside, moveToLiveSession, openLiveScript, opensLive } from '../services/liveScripts';
import { collabAuthApi, setLogoutCollabTeardown, setLogoutEditorReset, ensureCollabAuthenticated, collabAuthUnavailableMessage } from '../services/collabAuth';
import { getOS, isIpad, platformFetch, isTauri, isDesktopTauri, needsSelectionHandles } from '../services/platform';
import { reportSaveError } from '../stores/saveErrorStore';
import { offlineCloudStatus, readOfflineCloudMerge, resolveOfflineCloudConflict, subscribeOfflineCloud } from '../services/offlineCloud';
import { MergeConflictDialog, type MergeOutcome } from './MergeConflictDialog';
import { pluginRegistry } from '../plugins/registry';
import { createTrackChangesPlugin, trackChangesPluginKey } from '../editor/trackChanges';
import type { VersionInfo } from '../services/api';
import { confirmAction } from '../utils/confirmAction';
import { DeviceSyncEditorNotice } from './SyncIssues';


/**
 * Bring a linked script's library copy and its file on disk into agreement
 * before the script is shown (issue #135), and tell the writer what happened.
 * Returns the linked file's path, or null when the script is not linked.
 *
 * Never throws: a file that cannot be reached is reported, and the library
 * copy — which is always there — is what opens.
 */
async function syncLinkedFileBeforeOpen(
  projectId: string,
  scriptId: string,
  scriptTitle?: string,
): Promise<string | null> {
  try {
    if (useProjectStore.getState().isCloudScript(projectId, scriptId)) return null;
    const lf = await import('../services/linkedFiles');
    if (!lf.linkingSupported()) return null;
    const result = await lf.syncScriptWithFile(projectId, scriptId, { scriptTitle });
    const name = 'path' in result && result.path ? lf.basenameOf(result.path) : '';
    switch (result.kind) {
      case 'none':
        return null;
      case 'loaded-from-file':
        showToast(tg('editor:toast.changedOutsideOpened', { name }), 'info');
        break;
      case 'kept-library':
        showToast(
          result.preservedAs
            ? tg('editor:toast.keptLibraryWithOther', { name, other: lf.basenameOf(result.preservedAs) })
            : tg('editor:toast.keptLibrary', { name }),
          'success',
        );
        break;
      case 'missing':
        showToast(tg('editor:toast.linkedFileMissing', { name }), 'error');
        break;
      case 'unreachable':
        showToast(
          tg('editor:toast.linkedFileUnreachable', { name: name || tg('editor:toast.linkedFileFallback'), error: result.error }),
          'error',
        );
        break;
    }
    return result.path || (await lf.getLink(scriptId))?.path || null;
  } catch (err) {
    console.error('[linked-files] check before opening failed:', err);
    return null;
  }
}

// Vibrant dark colors for collaboration cursors and avatars
const COLLAB_COLORS = [
  '#7C3AED', '#DC2626', '#D97706', '#059669', '#2563EB',
  '#DB2777', '#7C2D12', '#4338CA', '#0E7490', '#9333EA',
];
function randomCollabColor() {
  return COLLAB_COLORS[Math.floor(Math.random() * COLLAB_COLORS.length)];
}

const ALL_ELEMENT_TYPES: ElementType[] = [
  'sceneHeading', 'action', 'character', 'dialogue', 'parenthetical',
  'transition', 'general', 'shot', 'newAct', 'endOfAct', 'lyrics',
  'showEpisode', 'castList', 'section', 'note',
];

/**
 * Load a shared script's project and saved content for a collaboration guest.
 *
 * Best-effort: the backend serves a project only to its owner, so a guest
 * signed in as somebody else — or not at all — gets nulls back. That is fine:
 * the guest edits the host's live Yjs document, and the saved copy only lets
 * the editor show text before the first sync. Plain fetches on purpose, so a
 * refusal cannot raise the sign-in prompt.
 */
async function fetchSharedScript(projectId: string, scriptId: string, collabWsUrl = getCollabWsUrl()): Promise<{ project: any; scriptResp: any }> {
  // Try multiple backends (local + alternatives) for cross-backend joins.
  // Derive host from the collab server URL so cross-machine access works.
  const collabHttpUrl = collabWsUrl.replace(/^ws/, 'http');
  const collabHost = (() => { try { return new URL(collabHttpUrl).hostname; } catch { return 'localhost'; } })();
  const backends = [
    getApiBase(),
    `http://${collabHost}:8000/api`,
    `http://${collabHost}:18321/api`,
  ].filter((v, i, a) => a.indexOf(v) === i);

  let project: any = null;
  let scriptResp: any = null;
  for (const base of backends) {
    try {
      const pRes = await platformFetch(`${base}/projects/${projectId}`);
      if (!pRes.ok) continue;
      project = await pRes.json();
      const sRes = await platformFetch(`${base}/projects/${projectId}/scripts/${scriptId}`);
      if (!sRes.ok) continue;
      scriptResp = await sRes.json();
      break;
    } catch { /* try next */ }
  }
  return { project, scriptResp };
}

/** The collab server refused an invite: revoked, expired or never issued there. */
class CollabInviteRefusedError extends Error {}

/**
 * Look an invite up on the collab server the session lives on.
 *
 * A guest's own settings may name a different server (or none — the default
 * is production), so the lookup goes to `collabWsUrl`, the server the guest
 * actually joined through. A plain fetch, like joining: the invite is the
 * credential, and the guest's own sign-in has no say. Only when that server
 * cannot be reached at all does it fall back to the configured one.
 */
async function lookupCollabSession(token: string, collabWsUrl: string): Promise<import('../services/api').CollabSession> {
  const collabHttpUrl = collabWsUrl.replace(/^ws/, 'http');
  let res: Response;
  try {
    res = await platformFetch(`${collabHttpUrl}/api/collab/session/${token}`);
  } catch (err) {
    console.warn(`[Collab] ${collabHttpUrl} unreachable for invite lookup, trying the configured server:`, err);
    return api.validateCollabSession(token);
  }
  if (res.ok) return res.json();
  const detail = await res.text().catch(() => '');
  if (res.status === 404) throw new CollabInviteRefusedError(`Invite refused by ${collabHttpUrl}: ${detail}`);
  throw new Error(`Collab server ${collabHttpUrl} answered ${res.status}: ${detail}`);
}

/** The ProseMirror document to seed a collab room with, or null if there is none. */
function collabSeedFrom(content: unknown): Record<string, unknown> | null {
  if (!content || typeof content !== 'object') return null;
  const doc = content as Record<string, unknown>;
  if (doc.type === 'doc') {
    return stripSaveMetadata(doc).pmDoc;
  }
  return Object.keys(doc).length > 0 ? doc : null;
}

/**
 * Hours from now until `expiresAt`, for a token meant to last as long as the
 * session the host started. Never under an hour, so a session about to lapse
 * (or an unreadable timestamp) still gets a usable token.
 */
function collabHoursLeft(expiresAt: string | null): number {
  const ms = expiresAt ? Date.parse(expiresAt) - Date.now() : NaN;
  return Number.isFinite(ms) ? Math.max(1, ms / 3_600_000) : 1;
}

/**
 * Which element the caret is standing on, or null when nothing answers.
 *
 * Shared by `onSelectionUpdate` and every path that replaces the document
 * wholesale. Tiptap raises `selectionUpdate` only when the mapped selection
 * differs from the old one, so swapping in a whole new document can leave the
 * store reporting the element the *previous* document's caret was on — and
 * every control derived from it reading the wrong script: the toolbar's element
 * list, the AV row buttons, the language selector.
 *
 * Order matters. Custom elements and title-page fields are one node type with
 * an attribute, and the four AV cell paragraph types are deliberately absent
 * from ALL_ELEMENT_TYPES (they are not top-level screenplay elements and have
 * to stay out of TextAlign's node list), so each needs asking about separately
 * before the general sweep.
 */
function resolveActiveElement(ed: Editor): ElementType | null {
  try {
    if (ed.isActive('customElement')) {
      const attrs = ed.getAttributes('customElement');
      if (attrs?.customTypeId) return attrs.customTypeId as ElementType;
    }
    if (ed.isActive('titlePage')) {
      const field = (ed.getAttributes('titlePage')?.field as string) || 'title';
      return titlePageRuleId(titlePageStyleField(field)) as ElementType;
    }
    // Only the four AV paragraph types need asking about here — the screenplay
    // elements a cell also accepts are in ALL_ELEMENT_TYPES below.
    for (const type of AV_BASE_CELL_ELEMENT_IDS) {
      if (ed.isActive(type)) return type as ElementType;
    }
    for (const type of ALL_ELEMENT_TYPES) {
      if (ed.isActive(type)) return type;
    }
  } catch (err) {
    console.warn('[editor] could not resolve the active element', err);
  }
  return null;
}

/** Height of the divider that stands in for the gap between sheets in the
 *  phone view. Must match --phone-page-gap in screenplay.css. */
const PHONE_PAGE_GAP_PX = 36;

/** The gap drawn between two sheets (.page-sep-gap). */
const PAGE_GAP_PX = 40;

interface OverlayInfo {
  top: number;
  pageNumber: number;
  isDialogueSplit: boolean;
  characterName: string;
  isTitlePage: boolean;
  /** The name's column when the continued speech starts on the CONT'D line (BreakInfo.contdBeside). */
  contdBeside?: [number, number];
}

function sameActScenes(a: ActScene[] | null, b: ActScene[] | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((x, i) => x.act === b[i].act && x.scene === b[i].scene);
}

/** Overlays are re-measured after every edit; most edits move no page break. */
function sameOverlays(a: OverlayInfo[], b: OverlayInfo[]): boolean {
  return a.length === b.length && a.every((x, i) => {
    const y = b[i];
    return x.top === y.top && x.pageNumber === y.pageNumber && x.isDialogueSplit === y.isDialogueSplit
      && x.characterName === y.characterName && x.isTitlePage === y.isTitlePage
      && x.contdBeside?.[0] === y.contdBeside?.[0] && x.contdBeside?.[1] === y.contdBeside?.[1];
  });
}

const ScreenplayEditor: React.FC = () => {
  const { t: tl, i18n: i18nInstance } = useTranslation(['editor', 'common', 'story', 'collab']);
  const { projectId: urlProjectId, scriptId: urlScriptId, commitHash: urlCommitHash, collabToken: urlCollabToken } = useParams<{ projectId?: string; scriptId?: string; commitHash?: string; collabToken?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const sampleParam = resolveSampleParam(location.search);
  const goBack = useGoBack();
  const isHistoryMode = Boolean(urlCommitHash);
  // Read by the revision plugin, which lives as long as the editor does —
  // longer than any one render's isHistoryMode.
  const isHistoryModeRef = useRef(isHistoryMode);
  isHistoryModeRef.current = isHistoryMode;
  // Leaving read-only history mode unwinds to the editor entry it was opened
  // from; pushing a second one instead left the version sitting on the stack
  // for the next Back press to walk into (issue #66).
  const leaveHistoryMode = useGoBackTo(
    urlProjectId && urlScriptId ? `/project/${urlProjectId}/edit/${urlScriptId}` : '/',
  );

  const {
    setActiveElement, setScenes, setPageCount, setCurrentPage,
    zoomLevel, setZoomLevel, fontFamily, fontSize, pageLayout, tagsVisible, notesVisible, authorsVisible,
    viewLayout,
    beatBoardOpen, statisticsOpen, indexCardsOpen,
    splitScreenOpen, splitScreenMode, splitScreenPane, splitScreenActivation,
    storyMapOpen, toggleStoryMap,
    outlineOpen,
    navigatorOpen, toggleNavigator, scriptNotesOpen, toggleScriptNotes,
    characterProfilesOpen, tagsPanelOpen, locationDatabaseOpen, sceneDetailsOpen, dialogueTunerOpen,
    spellCheckEnabled, spellModalOpen, setSpellModalOpen,
    grammarCheckEnabled, grammarModalOpen, setGrammarModalOpen,
    grammarRulesPanelOpen, setGrammarRulesPanelOpen,
    setDocumentTitle,
    sceneNumbersVisible, sceneNumbersLocked,
    includeTitlePageInOutput,
    showRevisionColors,
    saveStatus, saveError, setSaveStatus,
  } = useEditorFields(
    'setActiveElement', 'setScenes', 'setPageCount', 'setCurrentPage', 'zoomLevel', 'setZoomLevel',
    'fontFamily', 'fontSize', 'pageLayout', 'tagsVisible', 'notesVisible', 'authorsVisible', 'viewLayout',
    'beatBoardOpen', 'statisticsOpen', 'indexCardsOpen', 'splitScreenOpen', 'splitScreenMode',
    'splitScreenPane', 'splitScreenActivation', 'storyMapOpen', 'toggleStoryMap', 'outlineOpen',
    'navigatorOpen', 'toggleNavigator', 'scriptNotesOpen', 'toggleScriptNotes', 'characterProfilesOpen',
    'tagsPanelOpen', 'locationDatabaseOpen', 'sceneDetailsOpen', 'dialogueTunerOpen', 'spellCheckEnabled',
    'spellModalOpen', 'setSpellModalOpen', 'grammarCheckEnabled', 'grammarModalOpen', 'setGrammarModalOpen',
    'grammarRulesPanelOpen', 'setGrammarRulesPanelOpen', 'setDocumentTitle', 'sceneNumbersVisible',
    'sceneNumbersLocked', 'includeTitlePageInOutput', 'showRevisionColors', 'saveStatus', 'saveError',
    'setSaveStatus',
  );
  const foldState = useFoldState();
  const foldToolbarMode = useEditorStore(s => s.toolbarMode);
  const [foldPlugin, setFoldPlugin] = useState<ActivePluginPanel | null>(null);
  const foldDock = foldState.foldable && (foldState.size === 'wide' || foldState.fold !== 'flat');
  const tableReadHome = useRef<HTMLDivElement>(null);
  const companionSplitHome = useRef<HTMLDivElement>(null);
  const companionMainHome = useRef<HTMLDivElement>(null);
  const companion = companionView({ outlineOpen, beatBoardOpen, indexCardsOpen,
    statisticsOpen, splitScreenOpen, splitScreenPane }, isHistoryMode);
  const companionPlacement = foldCompanionPlacement(foldState);
  const companionDocked = !!companion.pane && companionPlacement !== null;
  const companionMain = !!companion.pane && companion.main && !companionDocked;
  const companionSplit = !!companion.pane && !companionMain && !companionDocked;
  const statisticsMain = !isHistoryMode && !outlineOpen && statisticsOpen;
  const tableReadOpen = useTableReadStore((s) => s.open);
  const storyTimelineOpen = useEditorStore((s) => s.storyTimelineOpen);
  const visualBoardsOpen = useEditorStore((s) => s.visualBoardsOpen);
  const navigatorClosed = useEditorStore((s) => s.navigatorClosed);
  const parallelOutlineOpen = useEditorStore((s) => s.parallelOutlineOpen);
  const toggleParallelOutline = useEditorStore((s) => s.toggleParallelOutline);
  const structureBandsVisible = useEditorStore((s) => s.structureBandsVisible);

  const { currentProject, currentScriptId, setCurrentProject, setCurrentScriptId, scriptReloadKey, markCloudScript, isCloudScript } = useProjectStore();
  const paragraphHistoryOpen = useProjectStore((s) => s.paragraphHistoryOpen);
  const setParagraphHistoryOpen = useProjectStore((s) => s.setParagraphHistoryOpen);
  const cloudSync = useSyncExternalStore(subscribeOfflineCloud, () =>
    offlineCloudStatus(currentProject?.id, currentScriptId));
  const [resolvingCloudConflict, setResolvingCloudConflict] = useState(false);
  // The merge dialog for a cloud script changed here and on another device.
  const [cloudMerge, setCloudMerge] = useState<null | {
    projectId: string; scriptId: string; title: string;
    base: Record<string, unknown> | null; device: Record<string, unknown>; cloud: Record<string, unknown>;
  }>(null);

  // ── Collaboration state ──
  const [collabMode, setCollabMode] = useState(false);
  const alternatesCollabRef = useRef(collabMode);
  alternatesCollabRef.current = collabMode;
  const [collabUserName, setCollabUserName] = useState('Owner');
  const [isCollabHost, setIsCollabHost] = useState(false);
  const [collabRole, setCollabRole] = useState<CollabRole>('editor');
  // A suggester stays in suggest mode for as long as they are in the session.
  useEffect(() => {
    const store = useSuggestModeStore.getState();
    const locked = collabMode && collabRole === 'suggester';
    if (locked !== store.locked) store.setLocked(locked);
  }, [collabMode, collabRole]);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [collabLoginOpen, setCollabLoginOpen] = useState(false);
  const [joinCollabOpen, setJoinCollabOpen] = useState(false);
  const [collabUsers, setCollabUsers] = useState<{ name: string; color: string }[]>([]);
  const collabColor = useMemo(() => randomCollabColor(), []);
  // Co-writing by invite code (services/cowrite): this window's side of the
  // session, as its host or a guest. Null in an ordinary session.
  const [cowrite, setCowrite] = useState<CowriteEntry | null>(null);
  const cowriteHost = cowrite && 'host' in cowrite ? cowrite.host : null;
  const [inviteCodeOpen, setInviteCodeOpen] = useState(false);
  const [collabConnectionState, setCollabConnectionState] = useState<'connecting' | 'connected' | 'synced' | 'disconnected'>('connecting');
  // ── Collaboration activity log ──
  const [collabActivityLog, setCollabActivityLog] = useState<{ time: Date; message: string }[]>([]);
  const [collabActivityOpen, setCollabActivityOpen] = useState(false);
  const addCollabActivity = useCallback((message: string) => {
    setCollabActivityLog((prev) => [...prev.slice(-49), { time: new Date(), message }]);
  }, []);

  // ── Panel resize state ──
  const [initialPanelSizes] = useState(() => readPanelSizes());
  const [navWidth, setNavWidth] = useState(initialPanelSizes.left);
  const [rightPanelWidth, setRightPanelWidth] = useState(initialPanelSizes.right);
  /** Height of the bottom dock when it holds more than Table Read: as the
   * writer set it, and as this window has room for. */
  const [bottomDockSetting, setBottomDockHeight] = useState(initialPanelSizes.bottom);
  const bottomDockHeight = clampBottomHeight(bottomDockSetting, window.innerHeight);
  useEffect(() => {
    writePanelSizes({ left: navWidth, right: rightPanelWidth, bottom: bottomDockSetting });
  }, [navWidth, rightPanelWidth, bottomDockSetting]);

  /** Follow the pointer until it is let go, or the system takes it away. */
  const trackResize = useCallback((cursor: string, move: (event: PointerEvent) => void) => {
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
    document.body.style.cursor = cursor;
    document.body.style.userSelect = 'none';
  }, []);

  const handleBottomResizePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    trackResize('row-resize', (ev) => {
      setBottomDockHeight(clampBottomHeight(bottomDockHeight - (ev.clientY - startY), window.innerHeight));
    });
  }, [bottomDockHeight, trackResize]);

  const handleResizePointerDown = useCallback((side: PanelSide, e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = side === 'left' ? navWidth : rightPanelWidth;
    const setWidth = side === 'left' ? setNavWidth : setRightPanelWidth;
    const handle = e.currentTarget;
    const rtl = getComputedStyle(handle).direction === 'rtl';
    // Between the handle and the window's edge on its side: the panels.
    const edge = handle.getBoundingClientRect();
    const space = (side === 'left') !== rtl ? edge.left : window.innerWidth - edge.right;
    const columns = panelColumns(space, startWidth);
    trackResize('col-resize', (ev) => setWidth(panelDrag(startWidth, ev.clientX - startX, side, rtl, columns)));
  }, [navWidth, rightPanelWidth, trackResize]);

  const suggestionsPanelOpen = useSuggestModeStore((s) => s.panelOpen);
  const rightPanelVisible = scriptNotesOpen || characterProfilesOpen || tagsPanelOpen || locationDatabaseOpen || sceneDetailsOpen || dialogueTunerOpen || suggestionsPanelOpen;
  const foldOpen = foldState.foldable && foldState.size === 'wide' && foldState.fold === 'flat';
  const foldRightColumnVisible = rightPanelVisible || tableReadOpen || !!foldPlugin || companionDocked;
  const foldNavigatorDocked = foldOpen && !(companionDocked && companionPlacement === 'side') && foldLayout(
    foldState.viewportWidth, pageLayout.pageWidth * 96, navigatorOpen, foldRightColumnVisible,
  ).dockNavigator;
  const foldNavigationClass = foldOpen ? (foldNavigatorDocked ? ' fold-nav-docked' : ' fold-nav-overlay') : '';
  const effectiveNavWidth = foldOpen ? (foldNavigatorDocked ? FOLD_NAV_WIDTH : 300) : navWidth;
  // Layout › Panels places the panels in docks on a wide window. At 1100px
  // and below the Navigator (and at 900px the right-hand panels) become
  // overlays that slide in and out (screenplay.css), so narrower windows, a
  // foldable's postures and phones keep that arrangement, slide included.
  // useWorkspaceDocks.ts holds the breakpoint, shared with the places that offer the layouts.
  const compactViewport = useCompactViewport();
  const narrowViewport = useMediaQuery('(max-width: 768px)');
  // Re-render when an add-on registers or removes a panel: only the dock knows
  // whether the Add-ons panel is open, and PluginPanelTabs (which listens too)
  // is not mounted until it is.
  const addOnPanels = useSyncExternalStore(subscribeAddOnPanels, addOnPanelCount, addOnPanelCount);
  const dockLayout = !isHistoryMode && !foldDock && !compactViewport;
  useEffect(() => { useEditorStore.getState().setPanelDocksShown(dockLayout); }, [dockLayout]);
  const workspaceLayout = useEditorStore((s) => s.workspaceLayout);
  usePanelsAside(!!workspaceLayout.sideBar && !isHistoryMode, !dockLayout && !foldDock);
  // The strip of panel icons. On a phone the More sheet has the panels, and on
  // a foldable half folded the toolbar does.
  const phoneScreen = usePhoneScreen();
  const phoneBars = usePhoneBars() && !isHistoryMode;
  const sideBarShown = !!workspaceLayout.sideBar && !isHistoryMode && !(foldDock && foldState.fold !== 'flat') && !phoneScreen && !narrowViewport;
  // The saved drag width must not override the fixed foldable column width,
  // including the min-width and the floating menu's positioning hint.
  useEffect(() => {
    // In the docks the Navigator may be anywhere; what matters to the floating
    // menu is whether something takes room on the left.
    const left = dockLayout ? (startDockVisible ? navWidth : 0) : (navigatorOpen ? effectiveNavWidth : 0);
    if (useEditorStore.getState().navPanelWidth !== left) useEditorStore.getState().setNavPanelWidth(left);
  });

  // Yjs document & provider — stable across renders while collab is active
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | CowriteProvider | null>(null);
  // Editor ref for onSynced callback to seed content when Yjs doc is empty
  const collabEditorRef = useRef<ReturnType<typeof useEditor>>(null);
  // Track current collab document name to prevent duplicate setup (React StrictMode)
  const collabDocNameRef = useRef<string | null>(null);
  // Every room the host has had open this session. A guest who did not follow
  // a document switch is still in an earlier one, so ending the session has
  // to close all of them, not only the current one.
  const collabSessionDocsRef = useRef<{ projectId: string; scriptId: string; docName: string }[]>([]);
  // When the invite the host picked in the Share dialog runs out. The host's
  // own token, and the invites for any document switched to, last that long:
  // the server checks a token on every reconnect, so a shorter one cuts the
  // host off at the first network blip after it lapses.
  const collabSessionExpiresAtRef = useRef<string | null>(null);
  // True from the moment sign-out ends a collab session until the editor has
  // been reset. Turning collab mode off re-arms the URL loader while the URL
  // still names the script, and a reload landing mid sign-out put the script
  // back on screen after the reset had cleared it.
  const signingOutRef = useRef(false);

  const collabSetupEpoch = useRef(0);
  // What saving would write, for the handlers defined before it is.
  const buildSaveContentRef = useRef<() => Record<string, unknown> | undefined>(() => undefined);
  const rejectedCollabDocRef = useRef<Record<string, unknown> | null>(null);

  // Cleanup collab provider
  const destroyCollab = useCallback(() => {
    collabSetupEpoch.current++;
    stopCollabSync();
    collabDocNameRef.current = null;
    if (providerRef.current) {
      providerRef.current.destroy();
      providerRef.current = null;
    }
    if (ydocRef.current) {
      ydocRef.current.destroy();
      ydocRef.current = null;
    }
    useSuggestModeStore.getState().setUid(null);
    useSuggestModeStore.getState().setFormatSuggesting(true);
    setCollabUsers([]);
  }, []);

  // Guard to prevent duplicate collab-exit handling (awareness fires multiple
  // times, and onAuthenticationFailed may also fire after session-ended).
  const collabExitingRef = useRef(false);

  // Called when host broadcasts session-ended — guest auto-disconnects
  const handleSessionEnded = useCallback((message = tg('editor:toast.hostEnded')) => {
    if (collabExitingRef.current) return;
    collabExitingRef.current = true;
    showToast(message, 'info');
    destroyCollab();
    setCollabMode(false);
    setCowrite(null);
    setIsCollabHost(false);
    setCollabRole('editor');
    // Clear project context so sample content can't overwrite the real file on save
    setCurrentProject(null);
    setCurrentScriptId(null);
    setDocumentTitle('Untitled Screenplay');
    setEditorKey((k) => k + 1);
    // replace, not push: the session behind us is over, and leaving
    // /collab/:token on the stack puts a dead session one Back press away.
    navigate('/', { replace: true });
  }, [destroyCollab, navigate, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  // Shared invite of the last host document switch this guest followed.
  const followedSwitchTokenRef = useRef('');
  // The collab server this session is on — the one from the invite link,
  // which need not be the one in Settings. Following the host stays there.
  const collabWsUrlRef = useRef('');
  const handleSessionEndedRef = useRef(handleSessionEnded);
  handleSessionEndedRef.current = handleSessionEnded;

  /** Show who is here, noting arrivals and departures in the activity log. */
  const showCollabUsers = useCallback((users: { name: string; color: string }[]) => {
    setCollabUsers((prev) => {
      const prevNames = new Set(prev.map((u) => u.name));
      const newNames = new Set(users.map((u) => u.name));
      for (const u of users) {
        if (!prevNames.has(u.name)) addCollabActivity(tg('editor:activity.joined', { name: u.name }));
      }
      for (const u of prev) {
        if (!newNames.has(u.name)) addCollabActivity(tg('editor:activity.left', { name: u.name }));
      }
      return users;
    });
  }, [addCollabActivity]);

  // Ref for document-switch handler (defined after setupCollab to avoid circular dependency)
  const handleDocumentSwitchRef = useRef<(projectId: string, scriptId: string, token: string, title?: string) => void>(() => {});

  const setupCollab = useCallback(async (docName: string, inviteToken: string, _userName: string, isHost = false, overrideWsUrl?: string, role: CollabRole = 'editor', betweenRooms?: () => void) => {
    // Skip if already setting up the same document (prevents React StrictMode
    // double-invoke from destroying a provider that's still connecting)
    if (collabDocNameRef.current === docName && providerRef.current) {
      return true;
    }
    const setupEpoch = ++collabSetupEpoch.current;
    const wsUrl = overrideWsUrl || getCollabWsUrl();
    const formatSuggesting = await reviewServerSupportsFormatting(wsUrl);
    if (setupEpoch !== collabSetupEpoch.current) return false;
    if (!formatSuggesting && hasPendingFormat(collabInitialContent.current)) {
      showToast(tg('editor:toast.resolvePendingFormat'), 'error');
      return false;
    }
    destroyCollab();
    // The old room no longer hears this window and the new one has not been
    // seeded: the only moment the notes and beats on hand can be swapped.
    betweenRooms?.();
    useSuggestModeStore.getState().setFormatSuggesting(formatSuggesting);
    collabDocNameRef.current = docName;
    collabExitingRef.current = false;
    // What this window's suggestions are signed with in the session, as the
    // collab server works it out from the same token (utils/suggesterId).
    useSuggestModeStore.getState().setUid(suggesterIdOf(inviteToken));
    setCollabConnectionState('connecting');
    setCollabActivityLog([]);
    addCollabActivity(tg('editor:activity.starting'));
    const ydoc = new Y.Doc();

    // Build compound token: "jwt:<access>|invite:<invite>" when auth is available and valid
    const { collabAuth } = useSettingsStore.getState();
    let token = inviteToken;
    if (collabAuth.accessToken) {
      // Check JWT expiry client-side to avoid sending expired tokens. An
      // expired or unreadable one just means using the invite token alone —
      // never sign out over it: the refresh token is what keeps the session,
      // and the next authed request renews the access token from it.
      try {
        const payload = JSON.parse(atob(collabAuth.accessToken.split('.')[1]));
        if (payload.exp && payload.exp * 1000 > Date.now()) {
          token = `jwt:${collabAuth.accessToken}|invite:${inviteToken}`;
        }
      } catch (err) {
        console.warn('[Collab] could not read the access token, joining with the invite only:', err);
      }
    }

    // Use the collab server URL extracted from the invite link if provided,
    // otherwise fall back to the local setting.
    collabWsUrlRef.current = wsUrl;
    console.log(`[Collab] setupCollab: docName="${docName}", wsUrl="${wsUrl}", isHost=${isHost}, tokenPrefix="${inviteToken.slice(0, 8)}..."`);

    const handleCollabRefusal = (reason: string, source: 'authentication' | 'update') => {
      // Ignore auth failures from a stale provider (e.g. old provider fires
      // after host switched documents and a new provider replaced it)
      if (providerRef.current !== provider) return;
      // Skip if session-ended already handled the exit
      if (collabExitingRef.current) {
        provider.disconnect();
        return;
      }
      collabExitingRef.current = true;

      console.error(`[Collab] Collaboration refused for "${docName}": ${reason}`);
      // Hocuspocus reports a refused invite as "permission-denied" — what a
      // guest gets back once the host has ended the session and revoked it.
      // A link that was bad from the start never gets this far: joining
      // validates it first.
      const isSessionEnded = reason?.includes('expired') || reason?.includes('Invalid')
        || reason === 'permission-denied';
      const refusalMessage = source === 'authentication'
        ? tg('editor:toast.unableToJoin', { reason })
        : reason;
      showToast(
        isSessionEnded
          ? tg('editor:toast.sessionHasEnded')
          : refusalMessage,
        isSessionEnded ? 'info' : 'error',
      );
      // Preserve any local text/proposals made while connecting. An auth
      // refusal must not turn the pending Y.Doc into a discarded document.
      const localEditor = collabEditorRef.current;
      const localDoc = localEditor && !localEditor.isDestroyed ? localEditor.getJSON() : null;
      const project = useProjectStore.getState();
      recoverRejectedCollaboration({
        isHost,
        projectId: project.currentProject?.id ?? null,
        scriptId: project.currentScriptId,
        doc: localDoc && docHasAnyText(localDoc) ? localDoc : null,
        preserve: (doc, projectId, scriptId) => {
          rejectedCollabDocRef.current = doc;
          stashSessionDoc({ doc, projectId, scriptId });
        },
        disconnect: () => provider.configuration.websocketProvider.disconnect(),
        isCurrent: () => providerRef.current === provider,
        leave: () => {
          destroyCollab();
          setCollabMode(false);
          setCollabRole('editor');
        },
        clearGuestProject: () => {
          setCurrentProject(null);
          setCurrentScriptId(null);
          setDocumentTitle('Untitled Screenplay');
          navigate('/', { replace: true });
        },
        markUnsaved: () => useEditorStore.getState().setSaveStatus('unsaved'),
        remount: () => setEditorKey((k) => k + 1),
      });
    };

    const provider = new HocuspocusProvider({
      url: wsUrl,
      name: docName,
      document: ydoc,
      token: reviewAuthToken(token),
      onStateless: ({ payload }) => {
        if (providerRef.current !== provider) return;
        const enabled = reviewCapability(payload);
        if (enabled !== null) useSuggestModeStore.getState().setFormatSuggesting(enabled);
      },
      onConnect: () => {
        console.log(`[Collab] Connected to room "${docName}" (${isHost ? 'host' : 'guest'})`);
        setCollabConnectionState('connected');
        addCollabActivity(tg('editor:activity.connected'));
      },
      onClose: ({ event }) => {
        console.log(`[Collab] Connection closed for "${docName}": code=${event.code}`);
        setCollabConnectionState('disconnected');
        addCollabActivity(tg('editor:activity.connectionLost', { code: event.code }));

        // The server refused a change from a suggester that was not a
        // suggestion (collab-server/src/services/suggestionGuard). Reconnecting
        // would send the same change again, so stop and say so.
        if (isReviewRefusal((event as { reason?: string }).reason, event.code)) {
          handleCollabRefusal(
            'Formatting suggestions cannot sync with an older app in this session. Your local text is retained. Resolve pending formatting suggestions or ask everyone to update before rejoining.',
            'update',
          );
          return;
        }

        if ((event as { reason?: string }).reason === SUGGESTION_REFUSED_REASON) {
          provider.disconnect();
          showToast(tg('editor:toast.serverRefusedChange'), 'error');
          return;
        }

        // The server closed this document but left the socket open — what
        // Hocuspocus does when the host ends the session (close-document) or
        // an idle room is evicted. The provider only reconnects when the
        // socket itself drops, so without this a guest sat on "Reconnecting…"
        // until the socket timed out, a minute or more. Reconnect now: an
        // invite the host revoked is refused at once (onAuthenticationFailed
        // takes the guest out), and a valid one simply resyncs.
        const socket = (event as { target?: unknown }).target;
        const socketStillOpen = typeof WebSocket !== 'undefined'
          && socket instanceof WebSocket && socket.readyState === WebSocket.OPEN;
        if (socketStillOpen && !collabExitingRef.current) {
          setTimeout(() => {
            if (providerRef.current !== provider || collabExitingRef.current) return;
            console.log(`[Collab] Server closed "${docName}" — reconnecting to re-check access`);
            const socketProvider = provider.configuration.websocketProvider;
            // connect() is a no-op until the old socket has finished closing,
            // so reconnect from its disconnect event rather than straight away.
            const reconnect = () => {
              socketProvider.off('disconnect', reconnect);
              if (providerRef.current !== provider || collabExitingRef.current) return;
              provider.connect().catch((err: unknown) => {
                console.error(`[Collab] Could not reconnect to "${docName}":`, err);
              });
            };
            try {
              socketProvider.on('disconnect', reconnect);
              provider.disconnect();
            } catch (err) {
              socketProvider.off('disconnect', reconnect);
              console.error(`[Collab] Could not reconnect to "${docName}":`, err);
            }
          }, 0);
        }
      },
      onSynced: ({ state }) => {
        console.log(`[Collab] Synced for "${docName}": state=${state}, isHost=${isHost}`);
        if (state) {
          setCollabConnectionState('synced');
          addCollabActivity(tg('editor:activity.synced'));
        }
        // After initial sync, if the Yjs doc is empty (fresh room) and we have
        // content to seed, force-set it via the editor.
        if (state && isHost && providerRef.current === provider) {
          const fragment = ydoc.getXmlFragment('default');
          if (fragment.length === 0 && collabInitialContent.current) {
            console.log('[Collab] Yjs doc empty after sync — seeding from initial content');
            const ed = collabEditorRef.current;
            if (ed && !ed.isDestroyed) {
              ed.commands.setContent(collabInitialContent.current);
            }
          }
        }
      },
      onAuthenticationFailed: ({ reason }) => {
        handleCollabRefusal(reason, 'authentication');
      },
      onAwarenessUpdate: ({ states }) => {
        // Ignore events from a stale provider after doc switch
        if (providerRef.current !== provider) return;

        const users: { name: string; color: string }[] = [];
        let sessionEnded = false;
        let switchProjectId = '';
        let switchScriptId = '';
        let switchToken = '';
        let switchTitle: string | undefined;
        states.forEach((state: Record<string, unknown>) => {
          const user = state.user as { name: string; color: string; sessionEnded?: boolean; documentSwitch?: { projectId: string; scriptId: string; token: string; title?: string } } | undefined;
          if (user?.sessionEnded) sessionEnded = true;
          if (user?.documentSwitch) {
            switchProjectId = user.documentSwitch.projectId;
            switchScriptId = user.documentSwitch.scriptId;
            switchToken = user.documentSwitch.token;
            switchTitle = user.documentSwitch.title;
          }
          if (user?.name) users.push(user);
        });
        showCollabUsers(users);
        // Only guests react to sessionEnded / documentSwitch — the host
        // handles these itself via handleStopCollab / switchCollabDocument.
        // Without this guard the host processes its OWN awareness broadcast,
        // causing a second setupCollab that fights with the first.
        if (isHost) return;
        if (sessionEnded) {
          handleSessionEndedRef.current();
        }
        if (switchProjectId && switchScriptId && switchToken) {
          handleDocumentSwitchRef.current(switchProjectId, switchScriptId, switchToken, switchTitle);
        }
      },
    });
    ydocRef.current = ydoc;
    providerRef.current = provider;

    // Start syncing metadata (characters, notes, tags, beats) via Yjs
    startCollabSync(ydoc, isHost, () => role === 'editor');
    return true;
  }, [destroyCollab, showCollabUsers]);

  // Called when host broadcasts document-switch — guest auto-follows
  const handleDocumentSwitch = useCallback(async (projectId: string, scriptId: string, sharedToken: string, title?: string) => {
    // The host's awareness keeps carrying the switch, so every awareness
    // update repeats it. Follow each switch once.
    if (followedSwitchTokenRef.current === sharedToken) return;
    followedSwitchTokenRef.current = sharedToken;
    const collabWs = collabWsUrlRef.current || getCollabWsUrl();
    const named = title ? `“${title}”` : 'the new script';

    // A dropped request should not strand the guest: try twice before giving up.
    let session: import('../services/api').CollabSession | null = null;
    for (let attempt = 1; attempt <= 2 && !session; attempt++) {
      try {
        session = await lookupCollabSession(sharedToken, collabWs);
      } catch (err) {
        console.error(`[Collab] Could not follow the host to ${projectId}/${scriptId} (attempt ${attempt}):`, err);
        if (err instanceof CollabInviteRefusedError || attempt === 2) {
          showToast(
            err instanceof CollabInviteRefusedError
              ? tg('editor:toast.hostMovedInvalid', { name: named })
              : tg('editor:toast.cannotFollowRetry', { name: named }),
            'error',
          );
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    // A newer switch arrived while this one was retrying — that one wins.
    if (!session || followedSwitchTokenRef.current !== sharedToken) return;

    try {
      const nonce = session.session_nonce || '';

      // Optional, as when joining: a guest is rarely allowed to read the
      // host's project, and following must not depend on it.
      const { project, scriptResp } = await fetchSharedScript(projectId, scriptId, collabWs);

      // Reset even when nothing loaded, so the previous document's text is
      // never carried into the new room.
      const content = scriptResp?.content as Record<string, unknown> | null | undefined;
      collabInitialContent.current = collabSeedFrom(content);

      // Restore per-document template
      useFormattingTemplateStore.getState().restoreDocumentTemplate((content as any)?._templateId, (content as any)?._templateSnapshot);
      useEditorStore.setState({ sourceFidelity: readSourceFidelity((content as any)?._sourceFidelity) });

      const docName = `${projectId}/${scriptId}${nonce ? `/${nonce}` : ''}`;
      if (!await setupCollab(docName, sharedToken, collabUserName, false, collabWs, collabRole)) return;

      const docTitle = scriptResp?.meta?.title || title || 'Untitled';
      setCurrentProject(project || { id: projectId, name: 'Collaboration' });
      setCurrentScriptId(scriptId);
      setDocumentTitle(docTitle);
      setEditorKey((k) => k + 1);
      showToast(tg('editor:toast.hostSwitched', { title: docTitle }), 'info');
    } catch (err) {
      console.error('[Collab] Could not open the document the host switched to:', err);
      showToast(tg('editor:toast.cannotFollow', { name: named }), 'error');
    }
  }, [setupCollab, collabUserName, collabRole, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  handleDocumentSwitchRef.current = handleDocumentSwitch;

  // ── Co-writing by invite code: the same editor and metadata sync as above,
  // over a relay that only ever holds ciphertext (services/cowrite) ──

  /** The host opened another script; set below, once following can be defined. */
  const followCowriteRef = useRef<(entry: CowriteGuest) => void>(() => {});

  /** Connect as the host or a guest. Resolves once let in; rejects with a CowriteError. */
  const connectCowrite = useCallback(async (entry: CowriteEntry) => {
    const host = 'host' in entry ? entry.host : null;
    const guest = 'host' in entry ? null : entry;
    const setupEpoch = ++collabSetupEpoch.current;
    const ydoc = new Y.Doc();
    if (host) {
      // The room starts empty, so what the host has open is the script. A
      // guest's current session is left alone until the code is known to work.
      destroyCollab();
      const schema = collabEditorRef.current?.schema;
      if (schema && collabInitialContent.current) {
        prosemirrorJSONToYXmlFragment(schema, collabInitialContent.current, ydoc.getXmlFragment('default'));
      }
      startCollabSync(ydoc, true);
    }
    setCollabConnectionState('connecting');
    const isStale = () => providerRef.current !== null && providerRef.current !== provider;
    const provider = new CowriteProvider({
      wsUrl: 'host' in entry ? entry.host.wsUrl : entry.wsUrl,
      document: ydoc,
      entry,
      onStatus: (status) => {
        if (isStale()) return;
        setCollabConnectionState(status);
        if (status === 'synced') addCollabActivity(tg('editor:activity.synced'));
      },
      onEnded: (why) => {
        if (isStale()) return;
        handleSessionEndedRef.current(why === 'revoked' ? tg('collab:cowrite.revoked') : undefined);
      },
      onDocumentChanged: () => { if (guest && !isStale()) followCowriteRef.current(guest); },
    });
    if (host) {
      ydocRef.current = ydoc;
      providerRef.current = provider;
    }
    try {
      const welcome = await provider.ready;
      if (!host) {
        if (setupEpoch !== collabSetupEpoch.current) throw new CowriteError('refused');
        destroyCollab();
        ydocRef.current = ydoc;
        providerRef.current = provider;
        startCollabSync(ydoc, false, () => welcome.role === 'editor');
      }
      provider.awareness.on('update', () => {
        if (isStale()) return;
        const users = [...provider.awareness.getStates().values()]
          .map((state) => state.user as { name: string; color: string } | undefined)
          .filter((user): user is { name: string; color: string } => !!user?.name);
        showCollabUsers(users);
      });
      collabExitingRef.current = false;
      setCollabActivityLog([]);
      addCollabActivity(tg('editor:activity.connected'));
      // Signs this window's own suggestions; a hash, as in an ordinary session.
      useSuggestModeStore.getState().setUid(suggesterIdOf('host' in entry ? entry.host.secret : entry.invite.id));
      useSuggestModeStore.getState().setFormatSuggesting(true);
      return welcome;
    } catch (err) {
      provider.destroy();
      if (providerRef.current === provider) destroyCollab();
      ydoc.destroy();
      throw err;
    }
  }, [addCollabActivity, destroyCollab, showCollabUsers]);

  /** Show the script a guest was just let in to. */
  const enterCowriteAsGuest = useCallback(async (entry: CowriteGuest): Promise<{ role: CowriteRole; title: string }> => {
    collabInitialContent.current = null;
    const welcome = await connectCowrite(entry);
    // Stands for the host's script: a guest has no copy of it to load or save.
    setCurrentProject({ id: 'cowriting', name: 'Collaboration' } as Parameters<typeof setCurrentProject>[0]);
    setCurrentScriptId('cowriting');
    setDocumentTitle(welcome.title || 'Untitled');
    setCollabUserName(entry.name);
    setCollabRole(welcome.role);
    setIsCollabHost(false);
    setCowrite(entry);
    setCollabMode(true);
    setEditorKey((k) => k + 1);
    return welcome;
  }, [connectCowrite, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  followCowriteRef.current = (entry) => {
    enterCowriteAsGuest(entry)
      .then(({ title }) => showToast(tg('editor:toast.hostSwitched', { title }), 'info'))
      .catch((err) => {
        console.error('[cowrite] Could not follow the host to the next script:', err);
        handleSessionEndedRef.current(tg('editor:toast.cannotFollow', { name: tg('collab:cowrite.newScript') }));
      });
  };

  const handleJoinByCode = useCallback(async ({ code, wsUrl }: ParsedInviteCode, name: string) => {
    if (!canEncrypt()) throw new CowriteError('insecure');
    await checkCowriteServer(wsUrl);
    const { role } = await enterCowriteAsGuest({ invite: await deriveInvite(code), wsUrl, name });
    setJoinCollabOpen(false);
    if (role === 'viewer') showToast(tg('editor:toast.connectedViewer'), 'info');
    else showToast(tg('editor:toast.joinedCollab', { name }), 'success');
  }, [enterCowriteAsGuest]);

  // Force editor recreation when collab mode toggles
  const [editorKey, setEditorKey] = useState(0);

  const editorMainRef = useRef<HTMLDivElement>(null);
  // The same element as state, for the memoised panels that scroll it. Read
  // from the ref while rendering, they got null on the render that mounted it,
  // and this screen no longer re-renders per edit to hand them the real one.
  const [editorMainEl, setEditorMainEl] = useState<HTMLDivElement | null>(null);
  const attachEditorMain = useCallback((el: HTMLDivElement | null) => {
    editorMainRef.current = el;
    setEditorMainEl(el);
  }, []);
  const pageRef = useRef<HTMLDivElement>(null);
  const setPageCountRef = useRef(setPageCount);
  setPageCountRef.current = setPageCount;
  const pageLayoutRef = useRef(pageLayout);
  pageLayoutRef.current = pageLayout;
  // Phone view: the same pages, reflowed to the screen (see ViewLayout).
  const phoneView = viewLayout === 'phone' || (foldState.foldable && foldState.fold === 'book');
  // Folded scenes (editor/extensions/SceneFolding) hide whole runs of the
  // script, so the page breaks would land in the wrong places: while any scene
  // is folded the sheet is drawn as in speed view.
  const [scenesFolded, setScenesFolded] = useState(false);
  // Speed view: the page's sheet with the page breaks taken out, for drafting.
  // Focus Mode's text-only option writes on the same sheet.
  const focusPlainActive = useEditorStore((s) => s.focusMode && s.focusPlain) && !isHistoryMode;
  const speedView = viewLayout === 'speed' || focusPlainActive || scenesFolded;
  const phoneViewRef = useRef(phoneView);
  phoneViewRef.current = phoneView;
  // Speed view draws no gap between pages, so the overlay must not subtract
  // one: measureOverlays reads both refs while computing the page anchors.
  const speedViewRef = useRef(speedView);
  speedViewRef.current = speedView;

  // ── Touch gestures (must be after editorMainRef) ──
  const isTouch = useIsTouchDevice();
  const ipad = isIpad();
  useSwipeEdge({
    edge: 'left',
    // iPadOS can claim swipes from the physical edge, including for Stage Manager.
    edgeInsetPx: ipad ? 24 : 0,
    edgeZonePx: ipad ? 40 : 20,
    onSwipe: toggleNavigator,
    enabled: isTouch && !navigatorOpen,
    maxWidthPx: ipad ? Infinity : 1100,
  });
  useSwipeEdge({
    edge: 'right',
    onSwipe: toggleScriptNotes,
    enabled: isTouch && !rightPanelVisible,
  });
  // Where the fingers are, for the zoom anchor below to hold still.
  const pinchFocusRef = useRef<{ x: number; y: number } | null>(null);
  usePinchZoom(editorMainRef, {
    currentZoom: zoomLevel,
    onZoomChange: (zoom, focus) => {
      pinchFocusRef.current = focus;
      setZoomLevel(zoom);
    },
    enabled: isTouch && (!beatBoardOpen || companionDocked),
  });

  // 3-finger touch opens context menu on touch devices
  useEffect(() => {
    if (!isTouch) return;
    const handleThreeFingerTouch = (e: TouchEvent) => {
      if (e.touches.length === 3) {
        // Not inside the handwriting panel. It has its own selection and
        // clipboard controls, and the field's native callout carries the
        // Pencil's own gestures — opening the script's context menu on top of
        // it would take both away.
        if ((e.target as HTMLElement | null)?.closest?.('.scribble-panel')) return;
        e.preventDefault();
        // Use center of the three touches as position
        let cx = 0, cy = 0;
        for (let i = 0; i < 3; i++) {
          cx += e.touches[i].clientX;
          cy += e.touches[i].clientY;
        }
        cx /= 3;
        cy /= 3;
        setCtxMenuState({ visible: true, position: { x: cx, y: cy }, spellInfo: null, grammarInfo: null });
      }
    };
    document.addEventListener('touchstart', handleThreeFingerTouch, { passive: false });
    return () => document.removeEventListener('touchstart', handleThreeFingerTouch);
  }, [isTouch]);

  const zoomLevelRef = useRef(zoomLevel);
  // Keep the writer's place when zoom changes (issue #156). The store's
  // listener runs inside set(), before React re-renders, so the old layout is
  // still on screen: record the line under the pinch (or mid-screen), then
  // scroll it back under the same point once the new zoom is laid out. See
  // utils/zoomAnchor.ts for why scaling scrollTop does not do this.
  const zoomAnchorRef = useRef<ZoomAnchor | null>(null);
  // Until then, later reflows (fonts, remeasured page breaks) re-apply it.
  const zoomAnchorUntilRef = useRef(0);
  const postureAnchorHeldRef = useRef(false);
  useEffect(() => {
    const beforeFold = () => {
      if (!isFoldableDevice()) return;
      const container = editorMainRef.current;
      const root = pageRef.current?.querySelector('.ProseMirror');
      if (!container || !root) return;
      zoomAnchorRef.current = captureZoomAnchor(container, root);
      // Pagination and font layout can finish much later on a long script.
      // Keep this anchor until the writer navigates, rather than timing out.
      postureAnchorHeldRef.current = true;
      zoomAnchorUntilRef.current = performance.now() + 500;
    };
    const release = () => { postureAnchorHeldRef.current = false; zoomAnchorUntilRef.current = 0; };
    const onInput = (event: Event) => {
      if (isMultiTouch(event)) return;
      release();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    window.addEventListener(FOLD_WILL_CHANGE_EVENT, beforeFold);
    events.forEach(name => window.addEventListener(name, onInput, { capture: true, passive: true }));
    const stopRead = useTableReadStore.subscribe((state, previous) => {
      if (state.current !== previous.current || state.status !== previous.status) release();
    });
    return () => {
      window.removeEventListener(FOLD_WILL_CHANGE_EVENT, beforeFold);
      events.forEach(name => window.removeEventListener(name, onInput, true));
      stopRead();
    };
  }, []);
  useEffect(() => {
    const unsub = useEditorStore.subscribe((state, prev) => {
      if (state.zoomLevel === prev.zoomLevel && state.viewLayout === prev.viewLayout) return;
      const focus = pinchFocusRef.current;
      pinchFocusRef.current = null;
      const container = editorMainRef.current;
      const root = pageRef.current?.querySelector('.ProseMirror');
      if (!container || !root) return;
      try {
        // Mid-pinch, keep the anchor taken at the first step: re-capturing
        // after every step would let rounding creep the place away.
        const held = zoomAnchorRef.current;
        const holdingPosture = held && held.el.isConnected && postureAnchorHeldRef.current;
        if (!holdingPosture && !(focus && held && held.el.isConnected && performance.now() < zoomAnchorUntilRef.current)) {
          zoomAnchorRef.current = captureZoomAnchor(container, root, focus?.y);
        }
        zoomAnchorUntilRef.current = performance.now() + 500;
      } catch (err) {
        console.warn('[zoom] could not record scroll anchor', err);
        zoomAnchorRef.current = null;
      }
    });
    return unsub;
  }, []);
  useLayoutEffect(() => {
    const container = editorMainRef.current;
    const anchor = zoomAnchorRef.current;
    if (!container || !anchor || (!postureAnchorHeldRef.current && performance.now() >= zoomAnchorUntilRef.current)) return;
    try {
      if (!restoreZoomAnchor(container, anchor)) zoomAnchorRef.current = null;
    } catch (err) {
      console.warn('[zoom] could not restore scroll anchor', err);
      zoomAnchorRef.current = null;
    }
  }, [zoomLevel, viewLayout, phoneView, foldState]);
  useEffect(() => {
    const container = editorMainRef.current;
    const page = pageRef.current;
    if (!container || !page || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const anchor = zoomAnchorRef.current;
      if (!container.clientWidth || !container.clientHeight || !anchor || (!postureAnchorHeldRef.current && performance.now() > zoomAnchorUntilRef.current)) return;
      try {
        restoreZoomAnchor(container, anchor);
      } catch (err) {
        console.warn('[zoom] could not restore scroll anchor', err);
      }
    });
    ro.observe(page);
    // The writer's own scrolling ends the hold.
    const release = (e: Event) => {
      if (isMultiTouch(e)) return;
      zoomAnchorUntilRef.current = 0;
      postureAnchorHeldRef.current = false;
    };
    container.addEventListener('keydown', release);
    container.addEventListener('wheel', release, { passive: true });
    container.addEventListener('touchstart', release, { passive: true });
    return () => {
      ro.disconnect();
      container.removeEventListener('keydown', release);
      container.removeEventListener('wheel', release);
      container.removeEventListener('touchstart', release);
    };
  }, [statisticsOpen, beatBoardOpen, outlineOpen, isHistoryMode]);
  // The Outline takes over the editor area; a Table Read docked under it would
  // have no script to read.
  useEffect(() => {
    if (!outlineOpen || companionDocked) return;
    if (useTableReadStore.getState().open) useTableReadStore.getState().setOpen(false);
  }, [outlineOpen, companionDocked]);
  zoomLevelRef.current = zoomLevel;

  const [overlays, setOverlays] = useState<OverlayInfo[]>([]);
  /**
   * The page Go to Page just asked for. The scroll handler consumes it before
   * its own heuristic so the status bar names the page the writer jumped to,
   * even when that page's break cannot reach the top (Speed has no page gap to
   * scroll through).
   */
  const pendingCurrentPageRef = useRef<number | null>(null);

  const {
    openFileOpen, setOpenFileOpen, saveAsOpen, setSaveAsOpen,
    titlePageEditorOpen, setTitlePageEditorOpen,
    moresContdsOpen, setMoresContdsOpen,
    footnoteDialogOpen, setFootnoteDialogOpen,
    notesRoundsView, setNotesRoundsView,
    fontsDialogOpen, setFontsDialogOpen,
    compareVersionOpen, setCompareVersionOpen,
    setTrackChangesEnabled, setTrackChangesLabel,
  } = useEditorFields(
    'openFileOpen', 'setOpenFileOpen', 'saveAsOpen', 'setSaveAsOpen', 'titlePageEditorOpen',
    'setTitlePageEditorOpen', 'moresContdsOpen', 'setMoresContdsOpen', 'footnoteDialogOpen',
    'setFootnoteDialogOpen', 'notesRoundsView', 'setNotesRoundsView', 'fontsDialogOpen', 'setFontsDialogOpen', 'compareVersionOpen',
    'setCompareVersionOpen', 'setTrackChangesEnabled', 'setTrackChangesLabel',
  );

  // Auto-fit page to viewport on mobile/tablet
  const autoZoomApplied = useRef(false);
  useEffect(() => {
    const handleAutoZoom = () => {
      if (isFoldableDevice()) return; // dedicated fitting below owns foldable layouts
      // The phone view has no sheet to fit: its zoom is the size of the text,
      // and the writer's own.
      if (phoneView) {
        autoZoomApplied.current = false;
        return;
      }
      if (window.innerWidth <= 768 && editorMainRef.current?.clientWidth) {
        const containerWidth = editorMainRef.current.clientWidth - 16; // small padding
        const pageWidthPx = pageLayout.pageWidth * 96; // 1in = 96px
        const fitZoom = Math.floor((containerWidth / pageWidthPx) * 100);
        setZoomLevel(Math.max(50, Math.min(100, fitZoom)));
        autoZoomApplied.current = true;
      } else if (autoZoomApplied.current && window.innerWidth > 768) {
        setZoomLevel(100);
        autoZoomApplied.current = false;
      }
    };
    // Delay initial call to ensure editorMainRef is measured
    const timer = setTimeout(handleAutoZoom, 100);
    window.addEventListener('resize', handleAutoZoom);
    window.addEventListener('orientationchange', handleAutoZoom);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', handleAutoZoom);
      window.removeEventListener('orientationchange', handleAutoZoom);
    };
  }, [pageLayout.pageWidth, setZoomLevel, phoneView]);

  // Cover Page view fits on a width/posture change or an explicit page
  // layout change, never because a panel or toolbar changed underneath it.
  useEffect(() => {
    if (!foldState.foldable || foldState.fold !== 'flat' || foldOpen || phoneView || window.innerWidth > 768) return;
    const timer = setTimeout(() => {
      const container = editorMainRef.current;
      if (!container) return;
      const zoom = Math.floor((container.clientWidth - 16) / (pageLayout.pageWidth * 96) * 100);
      setZoomLevel(Math.max(50, Math.min(100, zoom)));
    }, 100);
    return () => clearTimeout(timer);
  }, [foldState.foldable, foldState.fold, foldState.size, foldState.viewportWidth, foldOpen, phoneView, pageLayout.pageWidth, setZoomLevel]);

  const [collabLoading, setCollabLoading] = useState(Boolean(urlCollabToken));

  // Where the editor starts, for the laptop posture's height above the crease.
  // Measured in the same task the posture classes change, before the reading
  // anchor is restored: the book posture lifts the toolbar out of the flow, so
  // a value left from book is a toolbar short, and correcting it 100ms later
  // would move the writer's line after it had been put back.
  useLayoutEffect(() => {
    if (!foldState.foldable) return;
    const container = document.querySelector('.app-container');
    if (!container) return;
    const measure = () => {
      const root = container.querySelector<HTMLElement>('.editor-layout');
      if (root) root.style.setProperty('--fold-content-top', `${root.getBoundingClientRect().top}px`);
    };
    let toolbar: Element | null = null;
    const geometry = new MutationObserver(measure);
    const observeToolbar = () => {
      const next = container.querySelector('.toolbar');
      if (toolbar !== next) {
        geometry.disconnect();
        toolbar = next;
        if (toolbar) geometry.observe(toolbar, { attributes: true, attributeFilter: ['class', 'style'] });
      }
      measure();
    };
    observeToolbar();
    const children = new MutationObserver(observeToolbar);
    children.observe(container, { childList: true });
    window.addEventListener(FOLD_CHANGE_EVENT, measure);
    return () => {
      children.disconnect();
      geometry.disconnect();
      window.removeEventListener(FOLD_CHANGE_EVENT, measure);
    };
  }, [foldState.foldable, collabLoading]);

  // Foldable panel/toolbar changes must never refit an ordinary user's page.
  useEffect(() => {
    if (!foldState.foldable) return;
    const fit = () => {
      const root = document.querySelector<HTMLElement>('.editor-layout');
      if (root) root.style.setProperty('--fold-content-top', `${root.getBoundingClientRect().top}px`);
      if (!foldOpen || phoneView || !editorMainRef.current) return;
      const available = editorMainRef.current.clientWidth - 16;
      const zoom = Math.floor(available / (pageLayout.pageWidth * 96) * 100);
      setZoomLevel(Math.max(70, Math.min(100, zoom)));
    };
    // React has already applied the single render-time docking decision.
    const timer = setTimeout(fit, 100);
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, [foldState, foldOpen, foldNavigatorDocked, foldRightColumnVisible, companionDocked, companionPlacement, foldToolbarMode, navWidth, pageLayout.pageWidth, setZoomLevel, phoneView]);

  // ── Handle /collab/:token route — resolve token to project/script, then enter collab mode ──
  const collabInitDone = useRef(false);
  const collabInitialContent = useRef<Record<string, unknown> | null>(null);
  useEffect(() => {
    if (!urlCollabToken || collabInitDone.current) return;
    collabInitDone.current = true;
    (async () => {
      try {
        // Try collab server first (validates against all configured backends),
        // then fall back to local backend
        let session: import('../services/api').CollabSession | null = null;
        const collabHttpUrl = getCollabWsUrl().replace(/^ws/, 'http');
        try {
          const res = await platformFetch(`${collabHttpUrl}/api/collab/session/${urlCollabToken}`);
          if (res.ok) session = await res.json();
        } catch { /* collab server unreachable */ }
        if (!session) {
          session = await api.validateCollabSession(urlCollabToken);
        }

        // Load script content FIRST so the editor can seed the Yjs doc.
        const { project, scriptResp } = await fetchSharedScript(session.project_id, session.script_id);

        // Seed the Yjs doc if content was loaded; otherwise Yjs will sync from host
        if (scriptResp) {
          const seed = collabSeedFrom(scriptResp.content);
          if (seed) collabInitialContent.current = seed;
        }

        // Setup provider synchronously before triggering editor rebuild
        // Include session_nonce so guest joins the exact same Yjs room as the host
        const nonce = session.session_nonce || '';
        const docName = `${session.project_id}/${session.script_id}${nonce ? `/${nonce}` : ''}`;
        if (!await setupCollab(docName, urlCollabToken, session.collaborator_name, false, undefined, collabRoleOf(session.role))) {
          setCollabLoading(false);
          return;
        }

        setCollabUserName(session.collaborator_name);
        setCollabRole(collabRoleOf(session.role));
        setCollabMode(true);
        setEditorKey((k) => k + 1);

        setCurrentProject(project || { id: session.project_id, name: 'Collaboration' });
        setCurrentScriptId(session.script_id);
        setDocumentTitle(scriptResp?.meta?.title || 'Untitled');
        setCollabLoading(false);

        if (session.role === 'suggester') {
          showToast(tg('editor:toast.connectedSuggester'), 'info');
        }
        if (session.role === 'viewer') {
          showToast(tg('editor:toast.connectedViewer'), 'info');
        }
      } catch (err) {
        showToast(tg('editor:toast.invalidLink'), 'error');
        setCollabLoading(false);
        // replace: pushing here left the bad link one Back press away, and
        // returning to it just failed and pushed again.
        navigate('/', { replace: true });
      }
    })();
  }, [urlCollabToken, navigate, setCurrentProject, setCurrentScriptId, setDocumentTitle, setupCollab]);

  // handleStartCollab is defined after the editor — see below useEditor

  const handleStopCollab = useCallback(async () => {
    const isHost = isCollabHost;

    // Host: save the latest editor content before tearing down collab so it's not lost
    const ed = collabEditorRef.current;
    if (isHost && ed && !ed.isDestroyed && currentProject && currentScriptId) {
      try {
        // Everything a save writes: the script is read back from this below, so
        // whatever is left out here (beats, page layout, format) would be lost.
        const content = buildSaveContentShared(ed);
        if (content) await scriptApi.saveScript(currentProject.id, currentScriptId, { content });
      } catch (err) {
        // Best effort: auto-save will catch up.
        console.warn('[Collab] Could not save the script when the session ended:', err);
      }
    }

    if (cowriteHost && providerRef.current instanceof CowriteProvider) {
      providerRef.current.end();
    } else if (isHost && currentProject && currentScriptId) {
      // Host: broadcast session-ended to all connected guests via awareness
      if (providerRef.current) {
        providerRef.current.setAwarenessField('user', {
          name: collabUserName,
          color: collabColor,
          sessionEnded: true,
        });
        // Brief delay to allow awareness to propagate before destroying
        await new Promise((r) => setTimeout(r, 300));
      }
      // Every document this session visited, the current one included.
      const docs = [...collabSessionDocsRef.current];
      const currentDocName = collabDocNameRef.current || `${currentProject.id}/${currentScriptId}`;
      if (!docs.some((d) => d.docName === currentDocName)) {
        docs.push({ projectId: currentProject.id, scriptId: currentScriptId, docName: currentDocName });
      }
      collabSessionDocsRef.current = [];

      // Host: revoke all invitation links
      const scripts = new Map(docs.map((d) => [`${d.projectId}/${d.scriptId}`, d]));
      for (const d of scripts.values()) {
        try {
          await api.revokeAllCollabSessions(d.projectId, d.scriptId);
        } catch (err) {
          console.warn(`[Collab] Could not revoke invites for ${d.projectId}/${d.scriptId}:`, err);
        }
      }

      // Host: kick all remaining connections on the collab server.
      // Use the actual room name (includes nonce) so closeConnections matches.
      for (const d of docs) {
        try {
          await collabAuthApi.closeDocument(d.docName);
        } catch (err) {
          console.warn(`[Collab] Could not close ${d.docName}:`, err);
        }
      }
    }

    destroyCollab();
    setCollabMode(false);
    setCowrite(null);
    setIsCollabHost(false);
    setCollabRole('editor');

    if (isHost && currentProject && currentScriptId) {
      // Navigate to the project URL so the content-loading effect reloads the
      // saved file. replace: the collab route it came from is finished.
      navigate(`/project/${currentProject.id}/edit/${currentScriptId}`, { replace: true });
      showToast(tg('editor:toast.sessionEnded'), 'success');
    } else if (isHost) {
      setEditorKey((k) => k + 1);
      showToast(tg('editor:toast.sessionEnded'), 'success');
    } else {
      // Clear project context so sample content can't overwrite the real file
      setCurrentProject(null);
      setCurrentScriptId(null);
      setDocumentTitle('Untitled Screenplay');
      setEditorKey((k) => k + 1);
      navigate('/', { replace: true });
    }
  }, [destroyCollab, isCollabHost, cowriteHost, collabUserName, collabColor, currentProject, currentScriptId, navigate, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  // Host switches to a different document while collab is active
  const switchCollabDocument = useCallback(async (newProjectId: string, newScriptId: string) => {
    if (!providerRef.current) return;

    // 1. Load the new script before telling anyone: its title travels with
    //    the switch (guests usually cannot read the host's project), and a
    //    failure here leaves everybody in the current document together.
    let project: Awaited<ReturnType<typeof projectApi.getProject>>;
    let scriptResp: Awaited<ReturnType<typeof scriptApi.getScript>>;
    try {
      project = await projectApi.getProject(newProjectId);
      scriptResp = await scriptApi.getScript(newProjectId, newScriptId);
    } catch (err) {
      console.error('[Collab] Could not load the document to switch to:', err);
      showToast(tg('editor:toast.switchDocFailed'), 'error');
      return;
    }

    if (cowriteHost) {
      // Autosave waits meanwhile: for a moment the notes and beats on hand are
      // the new script's while the open script is still the old one.
      scriptSwitchingRef.current = true;
      const leaving = buildSaveContentRef.current();
      try {
        if (leaving && currentProject && currentScriptId) {
          await scriptApi.saveScript(currentProject.id, currentScriptId, { content: leaving });
        }
        const content = scriptResp.content as Record<string, unknown> | null;
        // A script saved without any notes or beats still has to clear these.
        hydrateEditorStoresFromContent({ _notes: [], ...content });
        collabInitialContent.current = collabSeedFrom(content);
        cowriteHost.shareDocument(scriptResp.meta.title);
        await connectCowrite({ host: cowriteHost });
        setCurrentProject(project);
        setCurrentScriptId(newScriptId);
        setDocumentTitle(scriptResp.meta.title);
        setEditorKey((k) => k + 1);
      } catch (err) {
        console.error('[cowrite] Could not switch to the next script:', err);
        showToast(tg('editor:toast.switchDocFailed'), 'error');
        // The session is gone; the script that was open is not.
        if (leaving) {
          hydrateEditorStoresFromContent(leaving);
          rejectedCollabDocRef.current = collabSeedFrom(leaving);
        }
        setCollabMode(false);
        setCowrite(null);
        setIsCollabHost(false);
        setEditorKey((k) => k + 1);
      } finally {
        scriptSwitchingRef.current = false;
      }
      return;
    }

    // 2. Save the script being left: loading the next one's notes and beats
    //    replaces what is on hand. With auto-save off the writer was already
    //    asked on the way here, and "Discard" has to mean discard.
    const saveLeaving = async () => {
      if (!currentProject || !currentScriptId || !autoSaveAppliesToOpenDocument(useSettingsStore.getState(), false)) return;
      const content = buildSaveContentRef.current();
      // As in auto-save: a body that is suddenly empty is not the writer's.
      if (!content || (!docHasAnyText(content) && lastSavedNonEmptyRef.current)) return;
      const json = JSON.stringify(content);
      if (json === lastSavedJsonRef.current) return;
      await scriptApi.saveScript(currentProject.id, currentScriptId, { content });
      lastSavedJsonRef.current = json;
    };
    try {
      await saveLeaving();
    } catch (err) {
      console.error('[Collab] Could not save the document being left:', err);
      showToast(tg('editor:toast.switchDocFailed'), 'error');
      return;
    }

    // Reopening the script that is already open: read back what was just saved.
    if (newProjectId === currentProject?.id && newScriptId === currentScriptId) {
      try {
        scriptResp = await scriptApi.getScript(newProjectId, newScriptId);
      } catch (err) {
        console.error('[Collab] Could not load the document to switch to:', err);
        showToast(tg('editor:toast.switchDocFailed'), 'error');
        return;
      }
    }

    // 3. Create a shared invite token for the new document so guests can follow
    let sharedToken: string;
    let sharedNonce: string;
    const sessionHours = collabHoursLeft(collabSessionExpiresAtRef.current);
    try {
      const invite = await api.createCollabInvite(newProjectId, newScriptId, 'Guest', 'editor', sessionHours);
      sharedToken = invite.token;
      sharedNonce = invite.session_nonce || '';
    } catch {
      showToast(tg('editor:toast.inviteNewDocFailed'), 'error');
      return;
    }

    // 4. Broadcast document-switch to all guests via awareness
    // (Old invites are NOT revoked here — a guest still on the old document
    //  would lose it mid-sentence. Ending the session revokes them all; see
    //  collabSessionDocsRef.)
    providerRef.current?.setAwarenessField('user', {
      name: collabUserName,
      color: collabColor,
      documentSwitch: { projectId: newProjectId, scriptId: newScriptId, token: sharedToken, title: scriptResp.meta.title },
    });
    await new Promise((r) => setTimeout(r, 400));
    // Whatever was typed while the guests were being told.
    await saveLeaving().catch((err) => console.warn('[Collab] Could not save the last changes to the document being left:', err));

    // 5. Reconnect host to the new document. Auto-save waits meanwhile: for a
    //    moment the notes and beats on hand are the new script's while the open
    //    script is still the old one.
    scriptSwitchingRef.current = true;
    let leaving: Record<string, unknown> | undefined;
    try {
      collabInitialContent.current = collabSeedFrom(scriptResp.content);

      // Create host's own token for the new document, sharing the same nonce
      let hostToken: string;
      try {
        const hostInvite = await api.createCollabInvite(newProjectId, newScriptId, collabUserName, 'editor', sessionHours, sharedNonce);
        hostToken = hostInvite.token;
      } catch {
        hostToken = sharedToken;
      }

      const docName = `${newProjectId}/${newScriptId}${sharedNonce ? `/${sharedNonce}` : ''}`;
      const loadNewScript = () => {
        leaving = buildSaveContentRef.current();
        // A script saved without any notes or beats still has to clear these.
        hydrateEditorStoresFromContent({ _notes: [], ...(scriptResp.content as Record<string, unknown> | null) });
      };
      if (!await setupCollab(docName, hostToken, collabUserName, true, undefined, 'editor', loadNewScript)) return;
      // Pending dictionary installs belong to the script we just left.
      spellChecker.beginDocument();
      collabSessionDocsRef.current.push({ projectId: newProjectId, scriptId: newScriptId, docName });

      setCurrentProject(project);
      setCurrentScriptId(newScriptId);
      setDocumentTitle(scriptResp.meta.title);
      setEditorKey((k) => k + 1);
    } catch (err) {
      console.error('[Collab] Could not switch the collab document:', err);
      showToast(tg('editor:toast.switchDocFailed'), 'error');
      // Disconnected by then: the session is gone, the script that was open is not.
      if (leaving) {
        destroyCollab();
        hydrateEditorStoresFromContent(leaving);
        rejectedCollabDocRef.current = collabSeedFrom(leaving);
        setCollabMode(false);
        setIsCollabHost(false);
        setEditorKey((k) => k + 1);
      }
    } finally {
      scriptSwitchingRef.current = false;
    }
  }, [collabColor, collabUserName, cowriteHost, connectCowrite, currentProject, currentScriptId, destroyCollab, setupCollab, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  // Join a collab session via pasted link/token (works from app without browser)
  const handleJoinCollab = useCallback(async (session: import('../services/api').CollabSession, token: string, collabServerUrl?: string) => {
    try {
      // Determine the collab server to use: prefer URL extracted from invite link,
      // fall back to local setting.
      const collabWs = collabServerUrl || getCollabWsUrl();

      // Connect to the collab WebSocket immediately — Yjs will sync content from the host.
      // Do NOT wait for backend content loading (which may hang on unreachable ports).
      const nonce = session.session_nonce || '';
      const docName = `${session.project_id}/${session.script_id}${nonce ? `/${nonce}` : ''}`;
      if (!await setupCollab(docName, token, session.collaborator_name, false, collabWs, collabRoleOf(session.role))) return;

      setCollabUserName(session.collaborator_name);
      setCollabRole(collabRoleOf(session.role));
      setCollabMode(true);
      setJoinCollabOpen(false);
      setEditorKey((k) => k + 1);

      // Set a placeholder project — Yjs will sync the actual content from the host
      setCurrentProject({ id: session.project_id, name: 'Collaboration' } as any);
      setCurrentScriptId(session.script_id);
      setDocumentTitle('Untitled');

      if (session.role === 'viewer') {
        showToast(tg('editor:toast.connectedViewer'), 'info');
      } else if (session.role === 'suggester') {
        showToast(tg('editor:toast.joinedSuggest', { name: session.collaborator_name }), 'success');
      } else {
        showToast(tg('editor:toast.joinedCollab', { name: session.collaborator_name }), 'success');
      }

      // Try to load project metadata in the background (non-blocking).
      // This fills in the title and project name if reachable, but is not required.
      try {
        const pRes = await platformFetch(`${getApiBase()}/projects/${session.project_id}`);
        if (pRes.ok) {
          const project = await pRes.json();
          setCurrentProject(project as any);
          const sRes = await platformFetch(`${getApiBase()}/projects/${session.project_id}/scripts/${session.script_id}`);
          if (sRes.ok) {
            const scriptResp = await sRes.json();
            setDocumentTitle(scriptResp?.meta?.title || 'Untitled');
          }
        }
      } catch {
        // Backend unreachable — fine, Yjs handles content sync
      }
    } catch (err) {
      console.error('[Collab] handleJoinCollab failed:', err);
      showToast(tg('editor:toast.joinFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [setupCollab, setCurrentProject, setCurrentScriptId, setDocumentTitle]);

  // Register collab teardown so performLogout can end the session before clearing auth.
  // Uses a fast path: destroy locally first, then fire-and-forget server cleanup.
  useEffect(() => {
    setLogoutCollabTeardown(async () => {
      if (!collabMode) return;
      signingOutRef.current = true;

      // Immediately disconnect — no awareness delay needed during signout
      const docName = collabDocNameRef.current;
      const projectId = currentProject?.id;
      const scriptId = currentScriptId;

      if (cowriteHost && providerRef.current instanceof CowriteProvider) providerRef.current.end();
      destroyCollab();
      setCollabMode(false);
      setCowrite(null);
      setIsCollabHost(false);
      setCollabRole('editor');
      if (cowriteHost) return;

      // Fire-and-forget server cleanup (don't block signout)
      if (isCollabHost && projectId && scriptId) {
        // Revoke first: once the invites are gone the room closes even if
        // the sign-in has already been cleared.
        void api.revokeAllCollabSessions(projectId, scriptId)
          .catch((err) => console.warn('[Collab] Could not revoke invites during sign-out:', err))
          .then(() => (docName ? collabAuthApi.closeDocument(docName) : undefined))
          .catch((err) => console.warn('[Collab] Could not close the room during sign-out:', err));
      }
    });
    return () => { setLogoutCollabTeardown(null); };
  }, [collabMode, isCollabHost, cowriteHost, currentProject, currentScriptId, destroyCollab]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      // The codes and the key go with this screen, so nobody could end the
      // session or revoke a code after it.
      if (providerRef.current instanceof CowriteProvider) providerRef.current.end();
      destroyCollab();
    };
  }, [destroyCollab]);

  // Welcome dialog — show on first visit (suppressed when opening a URL sample)
  const [showWelcome, setShowWelcome] = useState(() => {
    return !localStorage.getItem('opendraft:welcomed') && !urlScriptId && !urlCollabToken && !sampleParam;
  });

  // ── Drag-and-drop file import state ──
  const [dragOverEditor, setDragOverEditor] = useState(false);
  const [pendingDropFile, setPendingDropFile] = useState<File | null>(null);
  const [dropConfirmOpen, setDropConfirmOpen] = useState(false);

  // Element picker state. `availableTypes`, when set, restricts the picker to
  // that exact list — used inside AV cells, where the list is whatever the
  // active template allows in that column (utils/avCellElements.ts).
  const [pickerState, setPickerState] = useState<{
    visible: boolean;
    position: { top: number; left: number };
    defaultType: ElementType;
    availableTypes?: ElementType[];
    /**
     * Whether the line the menu opened on is blank. The menu used to open only
     * on blank lines; the shortcut and the Format menu can now open it on a
     * line with text, where "one more blank line" is not what a writer means
     * and the menu is a plain type chooser again (issue #100).
     */
    blankLine: boolean;
    /**
     * Whether the menu opened inside an AV cell. The type list is already
     * scoped by `availableTypes`; this additionally offers "New AV Row", which
     * on touch is the only row control reachable from the keyboard's Return
     * key (issue #116).
     */
    avCell: boolean;
  }>({ visible: false, position: { top: 0, left: 0 }, defaultType: 'action', blankLine: false, avCell: false });
  /** Read by the shortcut handler, which must not re-open a menu already up. */
  const pickerVisibleRef = useRef(false);
  pickerVisibleRef.current = pickerState.visible;

  const showPickerRef = useRef<(defaultType: ElementType, availableTypes?: ElementType[]) => void>(() => {});
  /** Opens the menu wherever the caret is, from a shortcut or a menu item. */
  const openElementMenuRef = useRef<() => void>(() => {});
  /** Splits the current (blank) block to leave one more blank line behind. */
  const insertBlankLineRef = useRef<(typeId?: string) => void>(() => {});
  /**
   * Start position of the block whose element menu was last dismissed, so the
   * next Enter there inserts a line instead of re-opening the menu the writer
   * just refused. Cleared as soon as the caret is anywhere else (issue #100).
   */
  const pickerDismissedAtRef = useRef<number | null>(null);

  // SmartType state: the completion popup for character cues, scene headings
  // and transitions. `from` is the character offset in the block that the
  // chosen item replaces (see editor/smartType).
  const smartTypeLists = useSettingsStore((s) => s.smartTypeLists);
  const smartTypeIndexRef = useRef<ScriptIndex>(emptyScriptIndex());
  const [smartTypeState, setSmartTypeState] = useState<{
    visible: boolean;
    position: { top: number; left: number };
    suggestions: string[];
    from: number;
    /** Scene headings and transitions only accept Enter/Tab after an arrow key. */
    requireNavigation: boolean;
  }>({ visible: false, position: { top: 0, left: 0 }, suggestions: [], from: 0, requireNavigation: false });
  /**
   * The exact block text the popup was dismissed at, or accepted into. Hidden
   * only while the text is unchanged, so typing again — or accepting a prefix —
   * never leaves the writer without suggestions until they change line.
   */
  const smartTypeHiddenForRef = useRef<string | null>(null);

  const [formatPanelOpen, setFormatPanelOpen] = useState(false);
  const renamingCharacter = useEditorStore((s) => s.renamingCharacter);
  const setRenamingCharacter = useEditorStore((s) => s.setRenamingCharacter);
  const bookmarkEditing = useEditorStore((s) => s.bookmarkEditing);
  const setBookmarkEditing = useEditorStore((s) => s.setBookmarkEditing);
  /**
   * Whether the handwriting panel is up. Only whether — where it inserts is the
   * editor's live selection, read by the panel itself, because the panel is not
   * modal and the writer moves the insertion point by tapping the script behind
   * it (issue #90).
   */
  const [scribbleOpen, setScribbleOpen] = useState(false);
  const [scribbleActivation, setScribbleActivation] = useState(0);
  const scribbleHome = useRef<HTMLDivElement>(null);
  const padPosture = foldState.foldable && foldState.fold !== 'flat';
  const padCanDock = useFoldWritingPadDock(padPosture, foldState.fold === 'laptop' && foldState.foldRect ? foldState.foldRect.bottom : null);

  // Script context menu state
  const [ctxMenuState, setCtxMenuState] = useState<{
    visible: boolean;
    position: { x: number; y: number };
    spellInfo: { word: string; from: number; to: number; suggestions: string[] } | null;
    grammarInfo: { from: number; to: number; ruleId: string; message: string; severity: 'style' | 'grammar'; suggestions: string[] } | null;
    savedSelection?: { from: number; to: number };
  }>({ visible: false, position: { x: 0, y: 0 }, spellInfo: null, grammarInfo: null });

  const breaksRef = useRef<import('../editor/pagination').BreakInfo[]>([]);

  // Measure overlay positions from the actual DOM after decorations are applied
  const measureOverlays = useCallback(() => {
    if (!pageRef.current) return;
    const pageEl = pageRef.current;
    const root = pageEl.querySelector('.tiptap');
    if (!root) return;
    // While a full-screen view (Beat Board, Index Cards, Outline, Statistics)
    // hides the script, every box reads as zero; measuring then would stack the
    // sheets at the top and leave the page gaps as blank space inside them
    // (discussion #419). Keep the last good overlays; showing the script again
    // measures afresh.
    if (pageEl.getClientRects().length === 0) return;

    const pageRect = pageEl.getBoundingClientRect();
    const m = getPageMetrics(pageLayoutRef.current);
    const children = topLevelElements(root);
    const breaks = breaksRef.current;

    // The title-page region's `.sp-title-region` is a decoration from the
    // pagination plugin (titleRegionDecorations), not set here: a class added
    // to the editor's DOM is redrawn away by ProseMirror (issue #98).

    if (breaks.length === 0) { setOverlays((prev) => (prev.length === 0 ? prev : [])); return; }

    // getBoundingClientRect returns coordinates in viewport space (affected by
    // CSS transform: scale), but the overlay top is in the page's local
    // (unscaled) coordinate system.  Divide by zoom to convert.
    const scale = (zoomLevelRef.current || 100) / 100;
    const lineHeightPx = 12 * (96 / 72); // 16px — matches pagination LINE_HEIGHT_PT
    // Room for the CONT'D line is only reserved when the marker is actually
    // drawn — the pagination decoration reads the same setting the same way.
    // Subtracting it here unconditionally moved the whole break band, footer
    // and header included, a line higher than the break it belongs to whenever
    // a writer had turned (MORE)/(CONT'D) off.
    const showContd = resolveMoresContds(pageLayoutRef.current).dialogueBreakContd;
    const newOverlays: OverlayInfo[] = [];
    for (const brk of breaks) {
      let el = children[brk.nodeIndex] as HTMLElement | undefined;
      if (!el) continue;
      // A page that starts inside a folded scene has no height on screen: its
      // marker goes on the folded heading above it, so the status bar and Go
      // to Page land there instead of on whatever follows the fold.
      let anchorIndex = brk.nodeIndex;
      while (el && anchorIndex > 0 && el.classList.contains('sp-folded-away')) el = children[--anchorIndex] as HTMLElement | undefined;
      if (!el) continue;
      const dualGap = brk.dualRow === undefined ? null
        : el.querySelector<HTMLElement>(`[data-dual-row="${brk.dualRow}"]`);
      const internal = brk.contentOffset === undefined ? null
        : el.querySelector<HTMLElement>(`.sp-paragraph-page-break[data-page-number="${brk.pageNumber}"]`);
      const gap = dualGap || internal;
      const elRect = gap ? gap.getBoundingClientRect() : el.getBoundingClientRect();
      // A speech continued beside its CONT'D shares the label's line: no extra line.
      const contdHeight = brk.isDialogueSplit && showContd && !brk.contdBeside ? lineHeightPx : 0;
      // The phone view replaces the gap between sheets with a divider of its
      // own height (--phone-page-gap in screenplay.css) directly above the
      // first element of the page.
      const separatorHeight = phoneViewRef.current ? PHONE_PAGE_GAP_PX : m.sepHeightPx;
      const dualContdHeight = dualGap?.dataset.contd === 'true' ? lineHeightPx : 0;
      const overlayTop = gap
        ? (elRect.bottom - pageRect.top) / scale - separatorHeight - (internal ? contdHeight : dualContdHeight)
        : phoneViewRef.current
        ? (elRect.top - pageRect.top) / scale - PHONE_PAGE_GAP_PX
        : speedViewRef.current
          // No page gap to step over in the one continuous sheet.
          ? (elRect.top - pageRect.top) / scale
          : (elRect.top - pageRect.top) / scale - m.sepHeightPx - contdHeight;
      newOverlays.push({
        top: overlayTop,
        pageNumber: brk.pageNumber,
        isDialogueSplit: brk.isDialogueSplit,
        characterName: brk.characterName,
        isTitlePage: brk.isTitlePage,
        ...(brk.contdBeside ? { contdBeside: brk.contdBeside } : {}),
      });
    }
    // Each new array re-renders the whole editor screen (#229).
    setOverlays((prev) => (sameOverlays(prev, newOverlays) ? prev : newOverlays));
  }, []);

  // A keystroke asks for a measurement twice — once when pagination has the
  // new breaks, once on the editor's update — and each run forces a layout of
  // the whole script. Both want the DOM as it is two frames on, so one run
  // serves them (#229).
  const measureQueuedRef = useRef(false);
  const scheduleMeasureOverlays = useCallback(() => {
    if (measureQueuedRef.current) return;
    measureQueuedRef.current = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      measureQueuedRef.current = false;
      measureOverlays();
    }));
  }, [measureOverlays]);
  const scheduleMeasureOverlaysRef = useRef(scheduleMeasureOverlays);
  scheduleMeasureOverlaysRef.current = scheduleMeasureOverlays;

  // Which notes print, where, and how much room they need. Null — and free —
  // whenever nothing prints. Held in a ref as well, because the pagination and
  // marker plugins are built once and read it lazily, exactly as they read the
  // page layout and the template hints.
  const footnotePlanRef = useRef<FootnotePlan | null>(null);

  const [FootnoteMarkerExtension] = React.useState(() =>
    Extension.create({
      name: 'footnoteMarkers',
      addProseMirrorPlugins() {
        return [createFootnoteMarkerPlugin(() => footnotePlanRef.current)];
      },
    })
  );

  // Which notes each page owes at its foot. Always empty while nothing prints.
  const [footnotePages, setFootnotePages] = useState<FootnotePageAssignment[]>(NO_FOOTNOTE_PAGES);
  const setFootnotePagesRef = useRef(setFootnotePages);
  setFootnotePagesRef.current = setFootnotePages;
  const [endnotePages, setEndnotePages] = useState<EndnotePage[]>(NO_ENDNOTE_PAGES);
  const setEndnotePagesRef = useRef(setEndnotePages);
  setEndnotePagesRef.current = setEndnotePages;

  const [pageActScenes, setPageActScenes] = useState<ActScene[] | null>(null);
  const setPageActScenesRef = useRef(setPageActScenes);
  setPageActScenesRef.current = setPageActScenes;

  const [PaginationExtension] = React.useState(() =>
    Extension.create({
      name: 'pagination',
      addProseMirrorPlugins() {
        return [
          createPaginationPlugin(
            (state) => {
              setPageCountRef.current(state.pageCount);
              useEditorStore.getState().setScriptPageCount(state.pageCount - (state.endnotePages?.length ?? 0));
              breaksRef.current = state.breaks;
              useEditorStore.getState().setPageLabels(state.pageLabels ?? null);
              setPageActScenesRef.current((prev) => (sameActScenes(prev, state.actScenes) ? prev : state.actScenes ?? null));
              // Keep the identity stable when nothing prints, so the overlays
              // do not re-render for a change that cannot have happened.
              setFootnotePagesRef.current(state.footnotePages ?? NO_FOOTNOTE_PAGES);
              setEndnotePagesRef.current(state.endnotePages ?? NO_ENDNOTE_PAGES);
              // Measure from DOM after ProseMirror applies decoration margins
              scheduleMeasureOverlaysRef.current();
            },
            () => pageLayoutRef.current,
            // Template-driven page rules (e.g. "every New Act starts a page").
            () => activeTemplateHints(),
            // Room to hold back for printing notes; null when none print.
            () => footnotePlanRef.current,
          ),
          // A speech on its character name's line, when the format asks for it.
          createSpeechBesidePlugin(() => pageLayoutRef.current, () => activeTemplateHints()),
        ];
      },
    })
  );

  const [ContdCaseExtension] = React.useState(() =>
    Extension.create({
      name: 'contdCase',
      addProseMirrorPlugins() {
        return [createContdCasePlugin(() => pageLayoutRef.current)];
      },
    })
  );

  // Search highlight plugin
  const [SearchExtension] = React.useState(() =>
    Extension.create({
      name: 'searchHighlight',
      addProseMirrorPlugins() {
        return [createSearchPlugin()];
      },
    })
  );

  // Track changes plugin
  const [TrackChangesExtension] = React.useState(() =>
    Extension.create({
      name: 'trackChanges',
      addProseMirrorPlugins() {
        return [createTrackChangesPlugin()];
      },
    })
  );

  // Block formatting shortcuts (Mod-b/i/u) when the attribute is locked by the template
  const [EnforceGuardExtension] = React.useState(() =>
    Extension.create({
      name: 'enforceGuard',
      priority: 1001,
      addKeyboardShortcuts() {
        const isLocked = (editor: any, attr: 'bold' | 'italic' | 'underline') => {
          const tpl = useFormattingTemplateStore.getState().getActiveTemplate();
          if (tpl.mode !== 'enforce') return false;
          const rule = getCurrentElementRule(editor, tpl);
          const locked = getLockedFormatting(rule, true);
          return locked[attr];
        };
        return {
          'Mod-b': ({ editor }) => isLocked(editor, 'bold'),
          'Mod-i': ({ editor }) => isLocked(editor, 'italic'),
          'Mod-u': ({ editor }) => isLocked(editor, 'underline'),
        };
      },
    })
  );

  // Centralized Enter handler — overrides per-extension Enter handlers via high priority
  const [EnterHandlerExtension] = React.useState(() =>
    Extension.create({
      name: 'enterHandler',
      priority: 1000,
      addKeyboardShortcuts() {
        return {
          Enter: ({ editor }) => {
            const { $from } = editor.state.selection;
            const currentNode = $from.parent;
            const currentType = currentNode.type.name;
            // A line of nothing but spaces counts as blank for the element
            // picker — except in General, whose whole purpose is text that does
            // not follow screenplay shape. Indentation there is content, and
            // calling it blank meant Enter opened the picker instead of adding a
            // line, so whatever the writer picked replaced the General type they
            // had deliberately set, and the spacing went with it (issue #74).
            const isEmpty = currentType === 'general'
              ? currentNode.textContent.length === 0
              : currentNode.textContent.trim() === '';

            // A non-text selection (e.g. a selected image atom) — let ProseMirror's
            // default Enter handle it. Computing block positions below would throw
            // "no position before the top-level node" for a top-level NodeSelection.
            if (!$from.parent.isTextblock) return false;

            // Title-page lines must STAY in the title page: Enter adds another
            // (blank) title-page line instead of a body element, so the content
            // shifts down one line rather than breaking to the next page.
            if (currentType === 'titlePage') {
              const atStartTp = $from.parentOffset === 0;
              const unsplitTp = editor.state.doc;
              editor.chain().splitBlock().run();
              // Refused, as while the words are locked: the line below is still the one it was.
              if (editor.state.doc === unsplitTp) return true;
              const s2 = editor.state;
              const np = s2.selection.$from;
              if (np.depth > 0) {
                const cursorStart = np.before(np.depth);
                let blankPos = -1;
                if (atStartTp) {
                  if (cursorStart > 0) {
                    const prev = s2.doc.resolve(cursorStart - 1);
                    if (prev.depth > 0) blankPos = prev.before(prev.depth);
                  }
                } else {
                  const n = s2.doc.nodeAt(cursorStart);
                  if (n && n.textContent.trim() === '') blankPos = cursorStart;
                }
                if (blankPos >= 0) {
                  const bn = s2.doc.nodeAt(blankPos);
                  if (bn && bn.type.name === 'titlePage' && bn.attrs.field !== 'blank') {
                    editor.view.dispatch(s2.tr.setNodeMarkup(blankPos, undefined, { ...bn.attrs, field: 'blank' }));
                  }
                }
              }
              return true;
            }

            // An empty heading that still reads "PANEL 3" moves on like one
            // with text, rather than opening the menu (editor/numberedHeadingEnter).
            if (isEmpty && enterFromNumberedHeading(
              editor.state, editor.view.dispatch,
              useFormattingTemplateStore.getState().getActiveTemplate().rules,
              useEditorStore.getState().elementNumbersVisible,
            )) return true;

            // Inside dualDialogue on an empty line: exit the container
            if (isEmpty) {
              for (let d = $from.depth; d >= 0; d--) {
                if ($from.node(d).type.name === 'dualDialogue') {
                  // Delete the empty node, then insert action after dual dialogue
                  const emptyFrom = $from.before($from.depth);
                  const emptyTo = $from.after($from.depth);
                  const afterDual = $from.after(d);
                  editor.chain()
                    .deleteRange({ from: emptyFrom, to: emptyTo })
                    .insertContentAt(afterDual - (emptyTo - emptyFrom), { type: 'action' })
                    .focus(afterDual - (emptyTo - emptyFrom) + 1)
                    .run();
                  return true;
                }
              }
              // Enter opens the element menu on a blank line, which left the
              // keystroke no way to mean "just another blank line" — and at the
              // end of a script there is no populated line below to insert
              // against either, so there was no workaround at all (issue #100).
              // Three conditions insert the line rather than open the menu; the
              // menu's own Enter and its Blank Line row reach the same code.
              const blockStart = $from.before($from.depth);
              const menuEnabled = useSettingsStore.getState().elementMenuOnEnter;
              //   1. the writer turned the menu off outright;
              //   2. this blank line already follows a blank line, so the menu
              //      offered itself on the first one and the answer was "space";
              //   3. the menu was just dismissed on this very line — Escape has
              //      to leave Enter meaning what it means everywhere else.
              if (!menuEnabled
                  || isBlankBlock(previousSiblingBlock($from))
                  || pickerDismissedAtRef.current === blockStart) {
                insertBlankLineRef.current();
                return true;
              }
              // Normal blank line: show element picker. Pass the custom id
              // rather than the `customElement` wrapper, so the menu can mark
              // the row the line is already on.
              showPickerRef.current((currentType === 'customElement'
                ? (currentNode.attrs?.customTypeId || currentType)
                : currentType) as ElementType);
              return true;
            }

            // Check if cursor is at the very beginning of the block
            const atBlockStart = $from.parentOffset === 0;

            // Non-empty line: split block, then fix up both halves' types
            // Use template rules if available, fall back to DEFAULT_NEXT_TYPE
            const templateStore = useFormattingTemplateStore.getState();
            const activeTemplate = templateStore.getActiveTemplate();
            // For custom elements, use customTypeId to find the rule
            const effectiveType = currentType === 'customElement'
              ? (currentNode.attrs?.customTypeId || currentType)
              : currentType;
            const elementRule = activeTemplate.rules[effectiveType];
            const nextType = elementRule?.nextOnEnter || DEFAULT_NEXT_TYPE[currentType] || currentType;
            const unsplit = editor.state.doc;
            editor.chain().splitBlock().run();
            // Refused, as while the words are locked: there is no second block to fix up.
            if (editor.state.doc === unsplit) return true;

            // After split, cursor is in the new (second) block.
            const { tr, schema, selection } = editor.state;
            const pos = selection.$from;
            const newBlockStart = pos.before(pos.depth);

            if (atBlockStart) {
              // Cursor was at position 0: user is inserting a blank line above.
              // The second block (with content) should keep the original type.
              // The first block (empty, above) becomes action for a clean blank
              // line — except in General, which stays General. A blank Action
              // above a screenplay element is the right neutral default, but in
              // General it silently converted a line the writer had explicitly
              // set, and the new line could no longer hold indentation (#74).
              const origNodeType = schema.nodes[currentType];
              if (origNodeType && tr.doc.nodeAt(newBlockStart)?.type.name !== currentType) {
                tr.setNodeMarkup(newBlockStart, origNodeType);
              }
              const prevResolved = tr.doc.resolve(newBlockStart - 1);
              const prevBlockStart = prevResolved.before(prevResolved.depth);
              // On a title page the blank line stays a title-page node. An
              // Action here would sit above the title page and end the region
              // the exporters recognise, dropping the whole title page onto the
              // top of script page 1 (issue #52).
              const blankTypeName = currentType === 'general' || currentType === 'titlePage'
                ? currentType
                : 'action';
              const blankType = schema.nodes[blankTypeName];
              if (blankTypeName === 'titlePage') {
                // A spacer, not a second title: the split copied the title
                // node's attrs onto both halves, structured fields and all.
                tr.setNodeMarkup(prevBlockStart, blankType, { field: 'blank', tpCustom: currentNode.attrs.tpCustom });
              } else if (blankType && tr.doc.nodeAt(prevBlockStart)?.type.name !== blankTypeName) {
                tr.setNodeMarkup(prevBlockStart, blankType);
              }
            } else {
              // Cursor was in the middle/end: apply normal type transition.
              // Fix the new block's type, and ensure the first block kept original type.
              const isNextBuiltIn = !!schema.nodes[nextType];
              if (isNextBuiltIn) {
                const newNodeType = schema.nodes[nextType];
                if (newNodeType && tr.doc.nodeAt(newBlockStart)?.type.name !== nextType) {
                  tr.setNodeMarkup(newBlockStart, newNodeType);
                }
              } else {
                // Custom element transition
                const customNodeType = schema.nodes['customElement'];
                const nextRule = activeTemplate.rules[nextType];
                if (customNodeType && nextRule) {
                  tr.setNodeMarkup(newBlockStart, customNodeType, {
                    customTypeId: nextType,
                    customLabel: nextRule.label,
                  });
                }
              }
              const prevResolved = tr.doc.resolve(newBlockStart - 1);
              const prevBlockStart = prevResolved.before(prevResolved.depth);
              const origNodeType = schema.nodes[currentType] || schema.nodes['customElement'];
              if (origNodeType && tr.doc.nodeAt(prevBlockStart)?.type.name !== currentType) {
                if (schema.nodes[currentType]) {
                  tr.setNodeMarkup(prevBlockStart, schema.nodes[currentType]);
                }
                // For customElement, the type is already correct from splitBlock
              }
            }
            if (tr.steps.length > 0) {
              editor.view.dispatch(tr);
            }
            return true;
          },
        };
      },
    })
  );

  // The editor's remappable shortcuts (Settings → Writing Tools → Keyboard
  // Shortcuts): the eight element shortcuts, Paste as Fountain, Dual Dialogue
  // and Show Story Element. Read from the settings store on each key, so a remap applies at
  // once without rebuilding the editor.
  const [CommandShortcutExtension] = React.useState(() =>
    Extension.create({
      name: 'commandShortcuts',
      priority: 999,
      addProseMirrorPlugins() {
        const editor = this.editor;
        return [new Plugin({
          props: {
            handleKeyDown: (_view, event) => {
              const command = commandForSpec(shortcutFromEvent(event), EDITOR_SHORTCUT_COMMANDS,
                useSettingsStore.getState().shortcutOverrides);
              if (!command) return false;
              if (command === 'paste-fountain') {
                // Clipboard reads are async; the handler still claims the key so
                // the browser's own paste-as-plain-text doesn't also fire.
                pasteAsFountain(editor).then((result) => {
                  if (!result.ok && result.error) showToast(result.error, 'error');
                });
                return true;
              }
              if (command === 'story-element') {
                useStoryLinksStore.getState().ask(editor.state.selection.head);
                return true;
              }
              if (command === 'dual-dialogue') return editor.commands.toggleDualDialogue();
              const type = command.slice('element-'.length);
              if (!editor.schema.nodes[type]) return false;
              editor.chain().focus().setNode(type).run();
              return true;
            },
          },
        })];
      },
    })
  );

  // Centralized Tab handler — reads nextOnTab from active template
  const [TabHandlerExtension] = React.useState(() =>
    Extension.create({
      name: 'tabHandler',
      priority: 1000,
      addKeyboardShortcuts() {
        return {
          Tab: ({ editor }) => {
            const { $from } = editor.state.selection;
            const currentNode = $from.parent;
            const currentType = currentNode.type.name;

            // For custom elements, look up by customTypeId
            const effectiveType = currentType === 'customElement'
              ? (currentNode.attrs?.customTypeId || currentType)
              : currentType;

            const templateStore = useFormattingTemplateStore.getState();
            const activeTemplate = templateStore.getActiveTemplate();
            const rule = activeTemplate.rules[effectiveType];

            if (!rule?.nextOnTab) return false;

            const nextId = rule.nextOnTab;
            // Check if next type is a built-in or custom element
            const isBuiltIn = ALL_ELEMENT_TYPES.includes(nextId as ElementType);

            // An empty heading that still reads "PANEL 3" stays, as on Enter.
            const options = {
              keepLine: showsInlineNumber(currentNode, activeTemplate.rules, useEditorStore.getState().elementNumbersVisible),
              suggesting: useSuggestModeStore.getState().suggesting,
            };

            if (isBuiltIn) return tabToElement(editor, nextId, {}, options);
            const nextRule = activeTemplate.rules[nextId];
            if (nextRule) {
              return tabToElement(editor, 'customElement', {
                customTypeId: nextId,
                customLabel: nextRule.label,
              }, options);
            }
            return false;
          },
        };
      },
    })
  );

  // A resolved note keeps its anchor, so it can be reopened and jumped to, but
  // stops painting the script: only a faint dashed underline is left. A style
  // rule rather than a mark change, so resolving never edits the document.
  const notesForHighlight = useEditorStore((s) => s.notes);
  const resolvedNoteCss = useMemo(() => {
    const selectors = notesForHighlight
      .filter(isNoteResolved)
      .map((n) => `.script-note-highlight[data-note-id="${CSS.escape(n.id)}"]`);
    if (selectors.length === 0) return '';
    return `${selectors.join(',\n')} {\n  background-color: transparent !important;\n  border-bottom: 1px dashed rgba(128, 128, 128, 0.6) !important;\n}`;
  }, [notesForHighlight]);

  // Notes sign what is written here with the session name, and offer whoever
  // is connected for assigning and @mentions.
  useEffect(() => {
    useEditorStore.getState().setCollabIdentity(
      collabMode ? collabUserName : null,
      collabMode ? collabUsers.map((u) => u.name) : [],
    );
  }, [collabMode, collabUserName, collabUsers]);

  // Build collaboration extensions when in collab mode
  const collabExtensions = useMemo(() => {
    if (!collabMode || !ydocRef.current || !providerRef.current) {
      return [];
    }
    return [
      Collaboration.configure({
        document: ydocRef.current,
      }),
      CollaborationCursor.configure({
        provider: providerRef.current,
        user: { name: collabUserName, color: collabColor },
      }),
    ];
  }, [collabMode, collabUserName, collabColor, editorKey]);

  const editor = useEditor({
    extensions: [
      Document,
      // HardBreakLeafText must travel with ScreenplayHardBreak — see that module.
      Text, ScreenplayHardBreak, HardBreakLeafText,
      Bold, Italic, Underline, Strike, Dropcursor, Gapcursor,
      Subscript, Superscript,
      PastedHighlight.configure({ multicolor: true }),
      RevisionTextStyle, Language, InkAwareColor, FontFamily, FontSize, PasteFormatting,
      FormatOverride, CustomElement, ScreenplayImage,
      // Use History in normal mode, Collaboration in collab mode
      ...(collabMode ? collabExtensions : [History.configure({ newGroupDelay: 150 })]),
      TextAlign.configure({ types: [...ALL_ELEMENT_TYPES, 'customElement'] }),
      Placeholder.configure({
        placeholder: ({ node }) => {
          // Check template rules first for custom placeholders
          const tplStore = useFormattingTemplateStore.getState();
          const tpl = tplStore.getActiveTemplate();
          // For custom elements, use customTypeId attribute
          if (node.type.name === 'customElement') {
            const customTypeId = node.attrs?.customTypeId;
            if (customTypeId && tpl.rules[customTypeId]) {
              return templatePlaceholder(tpl.rules[customTypeId].placeholder || '');
            }
            return '';
          }
          // For built-in elements, check template rule
          if (tpl.rules[node.type.name]?.placeholder) {
            return templatePlaceholder(tpl.rules[node.type.name].placeholder);
          }
          // Fallback defaults
          const m: Record<string, string> = {
            // i18n-ignore-start: screenplay vocabulary hints (scene heading, cue, transition, act) stay English
            sceneHeading: 'INT./EXT. LOCATION - TIME',
            character: 'CHARACTER NAME',
            parenthetical: '(direction)', transition: 'CUT TO:',
            newAct: 'ACT ONE', endOfAct: 'END OF ACT',
            // i18n-ignore-end
            action: tg('editor:placeholders.action'), dialogue: tg('editor:placeholders.dialogue'),
            general: tg('editor:placeholders.general'), shot: tg('editor:placeholders.shot'),
            lyrics: tg('editor:placeholders.lyrics'), showEpisode: tg('editor:placeholders.showEpisode'), castList: tg('editor:placeholders.castList'),
            section: tg('editor:placeholders.section'), note: tg('editor:placeholders.note'),
          };
          return m[node.type.name] || '';
        },
      }),
      SceneHeading, Action, Character, Dialogue, Parenthetical,
      Transition, General, Shot, NewAct, EndOfAct, Lyrics,
      Section, Note, SmartPunctuation, AutoParentheses, ParentheticalKeyboard,
      ShowEpisode, CastList, DualDialogue, DualDialogueColumn, TitlePage,
      AvBlock, AvRow, AvCell, AvPara, AvShot, AvDirection, AvGraphic, AvImage, AvKeymap, AvCueDecorations,
      ElementNumbers.configure({
        getRules: getElementNumberingRules,
        canRepair: () => !useSuggestModeStore.getState().suggesting,
        getSceneNumbersVisible: () => useEditorStore.getState().sceneNumbersVisible,
      }),
      ScriptNoteMark, TagMark, TableReadHighlight,
      RevisionMark.configure({
        // A checked-in draft is read-only: draw its revisions, add none.
        getConfig: () => {
          if (isHistoryModeRef.current) return null;
          const st = useEditorStore.getState();
          // The name is set only while a collaboration session is live.
          return { enabled: st.revisionMode, color: st.revisionColor, author: st.collabSelfName };
        },
        getSettings: () => useEditorStore.getState().revisionSettings,
      }),
      Authorship,
      StartsNewPage,
      Bookmark,
      EpisodeMarkers,
      Branches.configure({ getStyle: activeTargetStyle }),
      SceneFolding.configure({ onFoldedChange: setScenesFolded, onFoldsChange: () => scheduleMeasureOverlaysRef.current() }),
      FocusMode.configure({
        getConfig: () => {
          const st = useEditorStore.getState();
          return st.focusMode && !isHistoryModeRef.current
            ? { typewriter: st.focusTypewriter, dim: st.focusDim, mark: st.focusTypewriterMark }
            : null;
        },
      }),
      Alternates.configure({
        isCollaborating: () => alternatesCollabRef.current,
        onBlocked: () => showToast(tg('editor:toast.alternatesBlockedLive'), 'info'),
      }),
      // While suggesting, edits become suggestions (editor/suggestions).
      Suggestions.configure({
        suggester: () => (useSuggestModeStore.getState().suggesting ? suggestionAuthor() : null),
        onBlocked: sayCannotBeSuggested,
        allowFormatting: () => useSuggestModeStore.getState().formatSuggesting,
        dropHousekeeping: () => useSuggestModeStore.getState().locked,
      }),
      StudyLock.configure({ isLocked: wordsLocked, onBlocked: sayWordsLocked }),
      LockedPages,
      FootnoteMarkerExtension,
      PaginationExtension,
      ContdCaseExtension,
      SearchExtension,
      TrackChangesExtension,
      ...(isHistoryMode ? [] : [EnforceGuardExtension, EnterHandlerExtension, TabHandlerExtension, CommandShortcutExtension]),
      SpellCheck,
      Grammar,
      StoryLinksExtension,
      CharacterNameColors,
      ...pluginRegistry.getEditorExtensions(),
    ],
    // In collab mode, pass fetched content so TipTap seeds the Yjs doc on first connect.
    // For normal editing from URL, content is loaded later via useEffect.
    content: collabMode
      ? (collabInitialContent.current || { type: 'doc', content: [{ type: 'action', content: [] }] })
      : rejectedCollabDocRef.current || ((urlScriptId || urlCommitHash) ? undefined : { type: 'doc', content: [{ type: 'action', content: [] }] }),
    editable: !isHistoryMode && !(collabMode && collabRole === 'viewer'),
    editorProps: {
      attributes: { class: `screenplay-content${isHistoryMode ? ' history-readonly' : ''}`, spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-readonly': String(isHistoryMode || (collabMode && collabRole === 'viewer')), 'aria-label': tl('common:accessibility.screenplayEditor') },
      // A script note paints itself with an inline background, and the pasted
      // highlight rule matches any element carrying one — so pasting a noted
      // passage back used to lay a second highlight over it. See
      // editor/stripNoteBackgrounds.
      transformPastedHTML: (html) => stripNoteBackgrounds(html),
    },
    // Components that read editor state while rendering subscribe with
    // useEditorTransactions. Re-rendering this whole screen per transaction
    // made every keystroke cost a full menu bar and toolbar render (#229).
    shouldRerenderOnTransaction: false,
    onCreate: () => {
      if (!collabMode) rejectedCollabDocRef.current = null;
    },
    onTransaction: ({ editor: ed, transaction }) => {
      // Pagination, spellcheck/grammar decorations and remote steps dispatch
      // transactions that cannot change the element under the caret. Only a
      // document change or a moved selection can, and the setter is only
      // reached when the type actually differs — 26 components subscribe to
      // the store without a selector.
      if (!transaction.docChanged && !transaction.selectionSet) return;
      const type = resolveActiveElement(ed);
      if (type && type !== useEditorStore.getState().activeElement) setActiveElement(type);
    },
  }, [editorKey]);
  const phoneWriting = useWritingOnPhone(editor, phoneBars);
  const tabletWriting = useWritingOnTablet(editor) && !isHistoryMode;
  // The footer gives its line to the script when the keyboard leaves little of it, as on a foldable held sideways.
  const shortWhileWriting = (useWritingViewport(tabletWriting)?.height ?? Infinity) < 520;
  const typingSideBar = useEditorStore((s) => s.typingSideBar);
  useLayoutEffect(() => {
    const { setTypingSideBar } = useEditorStore.getState();
    setTypingSideBar(tabletWriting && sideBarShown ? 'away' : null);
    return () => setTypingSideBar(null);
  }, [tabletWriting, sideBarShown]);
  // A panel over the script on a narrow window closes with a click on the page it dims.
  useEffect(() => {
    document.addEventListener('click', closePanelDimming);
    return () => document.removeEventListener('click', closePanelDimming);
  }, []);

  useEffect(() => {
    if (!editor) return;
    const os = getOS();
    if (os === 'ios' || os === 'android' || (isTouch && phoneView)) {
      return installMobileMouseSelection(editor.view);
    }
  }, [editor, isTouch, phoneView]);

  // Keep editor ref updated for onSynced callback
  collabEditorRef.current = editor;
  // Tell plugins which editor is open: the first one starts their init, and the
  // context init receives keeps reading the current one. A history view is
  // read-only and shows no plugin UI, so it is not reported.
  useEffect(() => {
    if (!editor || isHistoryMode) return;
    pluginRegistry.setEditor(editor).catch((err) => {
      console.error('[plugins] could not start plugins for this script', err);
    });
    return () => { pluginRegistry.releaseEditor(editor); };
  }, [editor, isHistoryMode]);
  useEffect(() => {
    if (!editor) return;
    const release = () => { postureAnchorHeldRef.current = false; zoomAnchorUntilRef.current = 0; };
    editor.on('selectionUpdate', release);
    return () => { editor.off('selectionUpdate', release); };
  }, [editor]);

  // Route native undo/redo (e.g. iOS shake-to-undo) to the editor
  useEffect(() => {
    if (!editor) return;
    const handleBeforeInput = (e: Event) => {
      // prosemirror-history (1.5+) answers historyUndo/historyRedo itself when
      // the event reaches the editor, and marks it handled. Acting again here
      // undid two steps for one Cmd+Z whenever the browser routed its native
      // undo through the editor — after any click outside it, a closed dialog
      // or a menu. This is only for the events ProseMirror never saw.
      if (e.defaultPrevented) return;
      const ie = e as InputEvent;
      if (ie.inputType === 'historyUndo') {
        e.preventDefault();
        try { editor.chain().undo().run(); } catch {}
      } else if (ie.inputType === 'historyRedo') {
        e.preventDefault();
        try { editor.chain().redo().run(); } catch {}
      }
    };
    document.addEventListener('beforeinput', handleBeforeInput);
    return () => document.removeEventListener('beforeinput', handleBeforeInput);
  }, [editor]);

  // ── Dynamic CSS injection for custom formatting templates ──
  const activeTemplateId = useFormattingTemplateStore((s) => s.activeTemplateId);
  const templatesLoaded = useFormattingTemplateStore((s) => s.loaded);
  const templates = useFormattingTemplateStore((s) => s.templates);
  const documentTemplate = useFormattingTemplateStore((s) => s.documentTemplate);
  const sceneHeadingSpaceBefore = useEditorStore((s) => s.sceneHeadingSpaceBefore);

  useEffect(() => {
    // Load templates on mount
    useFormattingTemplateStore.getState().loadTemplates();
  }, []);

  useEffect(() => {
    const template = useFormattingTemplateStore.getState().getActiveTemplate();
    // A document pinned to its original scene-heading spacing overrides whatever
    // the template says, including the static industry-standard stylesheet.
    // Without this the editor would show the new two-line gap while pagination
    // and the exporters used the pinned one — the exact desync this whole
    // change exists to remove.
    const overrideCss = typeof sceneHeadingSpaceBefore === 'number'
      ? `.screenplay-content .scene-heading { margin-top: ${sceneHeadingSpaceBefore}pt; }\n`
        + '.screenplay-content .scene-heading:first-child { margin-top: 0; }'
      : '';
    // If the resolved template is industry standard, the body elements are
    // served by the static stylesheet — but the title page is not. It has no
    // static rules a template can reach, so its own are emitted even here, or
    // setting a title-page font would work on every template except the one
    // most writers are using. The format's own Text Message element is the same.
    if (template.id === '__industry_standard__') {
      const nonStaticCss = generateTemplateCss(template, pageLayout, { withoutStaticRules: true });
      // Line spacing is emitted here too: the static stylesheet has none, and
      // pagination counts it whichever template is in use.
      const combined = [nonStaticCss, generatePlaceholderLocaleCss(template), generateLineSpacingCss(template), generateFirstLineIndentCss(template, pageLayout), generateSpeechBesideCss(template, pageLayout), overrideCss].filter(Boolean).join('\n');
      injectTemplateCss(combined || null);
      return () => { injectTemplateCss(null); };
    }
    const css = [generateTemplateCss(template, pageLayout), generatePlaceholderLocaleCss(template), generateLineSpacingCss(template), generateFirstLineIndentCss(template, pageLayout), generateSpeechBesideCss(template, pageLayout)].filter(Boolean).join('\n');
    injectTemplateCss(overrideCss ? `${css}\n${overrideCss}` : css);

    return () => { injectTemplateCss(null); };
  }, [activeTemplateId, templatesLoaded, templates, documentTemplate, pageLayout, sceneHeadingSpaceBefore, i18nInstance.language]);

  // Element numbers follow the format and the scene numbers, neither of which
  // is in the document — so a change to either has to ask for a recount.
  const elementNumbersVisible = useEditorStore((s) => s.elementNumbersVisible);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    try {
      editor.view.dispatch(editor.state.tr.setMeta(ELEMENT_NUMBERS_REFRESH, true).setMeta('addToHistory', false));
    } catch (err) {
      console.warn('[elementNumbers] could not refresh element numbers', err);
    }
  }, [editor, activeTemplateId, templatesLoaded, templates, documentTemplate, sceneNumbersVisible]);

  // ── Focus Mode (View → Focus Mode) ──
  const focusMode = useEditorStore((s) => s.focusMode);
  const focusTypewriter = useEditorStore((s) => s.focusTypewriter);
  const focusTypewriterMark = useEditorStore((s) => s.focusTypewriterMark);
  const focusDim = useEditorStore((s) => s.focusDim);
  const focusStrip = useEditorStore((s) => s.focusStrip);
  const focusSound = useEditorStore((s) => s.focusSound);
  const setFocusMode = useEditorStore((s) => s.setFocusMode);
  const focusActive = focusMode && !isHistoryMode;
  const scribbleDocked = !isHistoryMode && !focusActive && padPosture && padCanDock;

  useCharacterNameColors(editor);

  // The dimming lives in the editor, which cannot see the store change.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(FOCUS_MODE_REFRESH, true).setMeta('addToHistory', false));
  }, [editor, focusActive, focusTypewriter, focusTypewriterMark, focusDim]);

  useEffect(() => {
    if (!focusActive) return;
    void setAppFullscreen(true);
    // No Esc on a touch screen: say where the way out is in the menu.
    showToast(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
      ? tg('editor:toast.focusModeTouch', { path: [tg('menu:view.view'), tg('menu:view.focusMode'), tg('menu:view.leaveFocusMode')].join(' → ') })
      : tg('editor:toast.focusMode', { shortcut: formatShortcut(commandShortcut('focus-mode')) }), 'info');
    const stopListening = onBrowserFullscreenExit(() => setFocusMode(false));
    return () => {
      stopListening();
      void setAppFullscreen(false);
    };
  }, [focusActive, setFocusMode]);

  useTypingSound(editor && !editor.isDestroyed ? editor.view.dom : null, focusActive && focusSound);

  // Leaving the editor (back to projects, a version preview) leaves Focus Mode too.
  useEffect(() => () => useEditorStore.getState().setFocusMode(false), []);

  useEffect(() => {
    if (isHistoryMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, commandShortcut('focus-mode'))) {
        e.preventDefault();
        const st = useEditorStore.getState();
        st.setFocusMode(!st.focusMode);
        return;
      }
      // Esc leaves Focus Mode unless something on screen uses Esc itself.
      // Checked in the capture phase: the editor marks every Escape as
      // handled, so by the time it bubbles here it always looks taken.
      if (e.key === 'Escape' && useEditorStore.getState().focusMode
        && !document.querySelector(ESC_OWNERS)) {
        useEditorStore.getState().setFocusMode(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [isHistoryMode]);
  // Screen readers: say the element, scene and page as the caret moves between them.
  useCaretAnnouncements(editor, !isHistoryMode);
  // Writing goals: count words written, run sprints (Tools → Writing Goals & Sprints).
  useWritingTracker(editor, currentScriptId || UNSAVED_SCRIPT, !isHistoryMode);
  const writingGoalsOpen = useWritingGoalsStore((s) => s.dialogOpen);
  const thesaurusOpen = useThesaurusStore((s) => s.open);
  const closeThesaurus = useCallback(() => useThesaurusStore.getState().setOpen(false), []);

  // ── Owner starts collaboration — save current content, create own token, switch to collab mode ──
  const handleStartCollab = useCallback(async (guestSession: import('../services/api').CollabSession) => {
    if (!editor || !currentProject || !currentScriptId) return;

    // Save current editor content so it can seed the Yjs doc
    const doc = editor.getJSON();
    const { _notes, _generalNotes: _gn3, _tags, _tagCategories, _characterProfiles, _characterRelationships, _templateId: _tpl3, _pageLayout: _pl3, ...pmDoc } = doc as Record<string, unknown>;
    collabInitialContent.current = pmDoc;

    // The guest invite carries a session_nonce that makes the Yjs room unique
    // per collab session, so stale state from previous sessions is never loaded.
    const nonce = guestSession.session_nonce || '';

    // Create a separate session token for the owner, sharing the same nonce
    collabSessionExpiresAtRef.current = guestSession.expires_at;
    let ownerToken: string;
    try {
      const ownerSession = await api.createCollabInvite(
        currentProject.id, currentScriptId, 'Host', 'editor',
        collabHoursLeft(guestSession.expires_at), nonce,
      );
      ownerToken = ownerSession.token;
    } catch {
      ownerToken = guestSession.token;
    }

    // Include the nonce in the room name so each session gets a fresh Yjs document
    const docName = `${currentProject.id}/${currentScriptId}/${nonce}`;
    // Use the logged-in user's display name so remote users see the real name
    const hostDisplayName = useSettingsStore.getState().collabAuth.user?.displayName || 'Host';
    if (!await setupCollab(docName, ownerToken, hostDisplayName, true)) return;
    collabSessionDocsRef.current = [{ projectId: currentProject.id, scriptId: currentScriptId, docName }];

    setCollabUserName(hostDisplayName);
    setIsCollabHost(true);
    setCollabMode(true);
    // Keep ShareDialog open so the host can immediately copy the invite link
    setEditorKey((k) => k + 1);
  }, [editor, currentProject, currentScriptId, setupCollab]);

  /** Start co-writing by invite code: this window becomes the host. */
  const handleStartCowrite = useCallback(async (hostName: string): Promise<CowriteHost> => {
    if (!editor || !currentProject || !currentScriptId) throw new CowriteError('refused');
    if (!canEncrypt()) throw new CowriteError('insecure');
    const host = new CowriteHost(getCollabWsUrl());
    host.onRefused = (problem) => showToast(cowriteProblemText(problem), 'error');
    await checkCowriteServer(host.wsUrl);
    collabInitialContent.current = collabSeedFrom(editor.getJSON());
    host.shareDocument(useEditorStore.getState().documentTitle);
    await connectCowrite({ host });
    setCollabUserName(hostName);
    setIsCollabHost(true);
    setCollabRole('editor');
    setCowrite({ host });
    setCollabMode(true);
    setEditorKey((k) => k + 1);
    return host;
  }, [editor, currentProject, currentScriptId, connectCowrite]);

  // --- Image insertion: upload to the project's assets, then insert a node that
  // references the asset (keeps the document small). Falls back to an inline data
  // URL only when there is no project to upload to. ---
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  // The cursor position captured when the menu/toolbar triggers image insertion,
  // so the upload's async gap (file dialog) doesn't lose the insertion point.
  const imageInsertPosRef = useRef<number | null>(null);
  const setImageInsertHandler = useEditorStore((s) => s.setImageInsertHandler);
  useEffect(() => {
    setImageInsertHandler(() => {
      imageInsertPosRef.current = editor ? editor.state.selection.to : null;
      imageFileInputRef.current?.click();
    });
    return () => setImageInsertHandler(null);
  }, [setImageInsertHandler, editor]);

  const handleImageFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file || !editor) return;
    if (!file.type.startsWith('image/')) { showToast(tg('editor:toast.chooseImage'), 'error'); return; }
    // Insert at the captured cursor position (valid block position), not doc start.
    const pos = imageInsertPosRef.current ?? editor.state.selection.to;
    try {
      // Shared with paste and drop: a project asset when there is a project, the
      // scratch store when there isn't, and never bytes inside the document.
      const attrs = await buildImageAttrs(file);
      insertImageNode(editor, attrs, pos);
      warnIfImageDegraded(attrs);
    } catch (err) {
      showToast(tg('editor:toast.insertImageFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor]);

  // Helper: clear track changes when switching documents
  const clearTrackChanges = useCallback(() => {
    const store = useEditorStore.getState();
    if (!store.trackChangesEnabled) return;
    store.setTrackChangesEnabled(false);
    store.setTrackChangesLabel('');
    if (editor) {
      const { tr } = editor.state;
      tr.setMeta(trackChangesPluginKey, { enabled: false, baseline: null });
      editor.view.dispatch(tr);
    }
  }, [editor]);

  // The revision gutter measures on editor updates; a change of mark (Revision
  // Settings, or a collaborator's) changes no document, so nudge it to redraw.
  const revisionSettings = useEditorStore((st) => st.revisionSettings);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    try {
      editor.view.dispatch(editor.state.tr.setMeta('addToHistory', false));
    } catch (err) {
      console.warn('[revisions] could not redraw revision marks', err);
    }
  }, [editor, revisionSettings]);

  // --- Scene navigator + scene number assignment ---
  // The numbering rules — locked numbers kept, A-numbers for inserted scenes,
  // numbers that survive being hidden — live in utils/sceneNumbers.
  const sceneLetters = useEditorStore((s) => s.sceneLetters);
  const updateScenes = useCallback(() => {
    if (!editor) return;
    const { sceneNumbersLocked: locked, sceneNumbersVisible: visible } = useEditorStore.getState();
    const headings: { pos: number; node: import('@tiptap/pm/model').Node }[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'sceneHeading') headings.push({ pos, node });
      // Headings are blocks; there is nothing to find inside a block's text.
      return !node.isTextblock;
    });
    const current = headings.map((h) => (h.node.attrs.sceneNumber == null ? null : String(h.node.attrs.sceneNumber)));
    // The script's own setting: a pasted 1, 2, 3 heading never turns it back to numbers.
    const letters = useEditorStore.getState().sceneLetters;
    const numbers = assignSceneNumbers(current, { visible, locked, letters });
    const list: SceneInfo[] = headings.map(({ node }, i) => ({
      id: `scene-${i + 1}`,
      heading: node.textContent || 'Untitled Scene',
      // The navigator always shows a number; hidden unlocked numbers are
      // just the scene's place in the script.
      sceneNumber: numbers[i] ?? plainSceneNumber(i, letters),
      color: node.attrs.sceneColor || '',
      synopsis: node.attrs.synopsis || '',
      plotlineIds: plotlineIdsOf(node.attrs),
      ...sceneStatusFields(node.attrs),
    }));
    const attrUpdates = headings
      .map((h, i) => ({ pos: h.pos, number: numbers[i], was: h.node.attrs.sceneNumber }))
      .filter((u) => (u.was == null ? null : String(u.was)) !== u.number);
    // Batch attribute updates in a single transaction
    if (attrUpdates.length > 0) {
      const { tr } = editor.state;
      for (const { pos, number } of attrUpdates) {
        tr.setNodeAttribute(pos, 'sceneNumber', number);
      }
      tr.setMeta('addToHistory', false);
      editor.view.dispatch(tr);
    }
    setScenes(list);
  }, [editor, setScenes]);

  useEffect(() => {
    if (!editor) return;
    updateScenes();
    editor.on('update', updateScenes);
    return () => { editor.off('update', updateScenes); };
  }, [editor, updateScenes]);

  // Re-run when scene numbering visibility, lock state or lettering changes
  useEffect(() => {
    if (editor) updateScenes();
  }, [editor, sceneNumbersVisible, sceneNumbersLocked, sceneLetters, updateScenes]);

  // --- Collect character names from document ---
  // `characterKey` (utils/nodeText) is the one normalization: collapse hard
  // breaks to spaces, drop extensions like (CONT'D)/(V.O.)/(O.S.), uppercase.
  // Every site that compares a cue to a stored name must use it on both sides.
  const setCharacters = useEditorStore((s) => s.setCharacters);
  // Per-document "Mores & Continueds" config. Reactive: editing it re-runs the
  // CONT'D effect and re-renders the page-break markers.
  const moresContds = resolveMoresContds(pageLayout);
  const { characterContd, contdText } = moresContds;

  // ── Header / footer ───────────────────────────────────────────────────────
  // One template per document, drawn on every page it applies to and editable
  // in place. `editingBand` names the single band instance holding the caret —
  // the kind plus the printed page it was opened on, so double-clicking the
  // header on page 4 doesn't open every other page's header at the same time.
  // Memoized, like everything else handed to the bands: they skip rendering
  // only while their props keep the same identity.
  const headerFooter = useMemo(() => resolveHeaderFooter(pageLayout), [pageLayout]);
  const [editingBand, setEditingBand] = useState<{ kind: BandKind; page: number } | null>(null);
  const { headerFooterOpen, setHeaderFooterOpen } = useEditorFields('headerFooterOpen', 'setHeaderFooterOpen');

  const commitBand = useCallback(
    (kind: BandKind, next: HeaderFooterContent) => {
      const store = useEditorStore.getState();
      const key = kind === 'header' ? 'headerContent' : 'footerContent';
      store.setPageLayout({ ...store.pageLayout, [key]: next });
      setEditingBand(null);
    },
    [],
  );

  // Which band the dialog should land in, when it was opened from one.
  const [headerFooterFocus, setHeaderFooterFocus] = useState<BandKind | undefined>(undefined);
  const openHeaderFooterSettings = useCallback(
    (band?: BandKind) => {
      setEditingBand(null);
      setHeaderFooterFocus(band);
      setHeaderFooterOpen(true);
    },
    [setHeaderFooterOpen],
  );

  const { documentTitle: hfDocTitle, revisionColor: hfRevColor, pageCount: hfPageCount, pageLabels } = useEditorFields('documentTitle', 'revisionColor', 'pageCount', 'pageLabels');
  /** A locked page's printed label, by script page index; undefined when
   *  pages are not locked and the band prints its number. */
  const lockedLabel = useCallback(
    (pageIndex: number): string | undefined => pageLabels?.[pageIndex - 1],
    [pageLabels],
  );
  // `{pages}` reads as the number on the LAST page, so it stays consistent with
  // `{page}` once the starting number is offset.
  const hfTotalPrinted = printedPageNumber(Math.max(1, hfPageCount || 1), headerFooter.startingPageNumber);

  const startBandEdit = useCallback((kind: BandKind, page: number) => setEditingBand({ kind, page }), []);
  const cancelBandEdit = useCallback(() => setEditingBand(null), []);
  // Follow the margin settings rather than the CSS default, so moving the
  // header on screen moves it in the PDF by the same amount.
  const headerBandStyle = useMemo(() => ({ top: `${pageLayout.headerMargin}pt` }), [pageLayout.headerMargin]);
  const footerBandStyle = useMemo(() => ({ bottom: `${pageLayout.footerMargin}pt` }), [pageLayout.footerMargin]);
  /** The act and scene at the top of a script page, for `{act-scene-page}`. */
  const actSceneOf = useCallback((pageIndex: number) => pageActScenes?.[pageIndex - 1], [pageActScenes]);

  const renderHFBand = useCallback(
    (kind: BandKind, printedPage: number, pageLabel?: string, actScene?: ActScene) => (
      <HeaderFooterBand
        kind={kind}
        content={kind === 'header' ? headerFooter.headerContent : headerFooter.footerContent}
        printedPage={printedPage}
        pageLabel={pageLabel}
        actScene={actScene}
        totalPages={hfTotalPrinted}
        docTitle={hfDocTitle}
        revisionColor={hfRevColor}
        editable={!isHistoryMode && collabRole !== 'viewer'}
        editing={editingBand?.kind === kind && editingBand.page === printedPage}
        onStartEdit={startBandEdit}
        onCommit={commitBand}
        onCancel={cancelBandEdit}
        onOpenSettings={openHeaderFooterSettings}
        style={kind === 'header' ? headerBandStyle : footerBandStyle}
      />
    ),
    [
      headerFooter.headerContent, headerFooter.footerContent, hfTotalPrinted,
      hfDocTitle, hfRevColor, isHistoryMode, collabRole, editingBand,
      startBandEdit, commitBand, cancelBandEdit, openHeaderFooterSettings,
      headerBandStyle, footerBandStyle,
    ],
  );

  const updateCharacters = useCallback(() => {
    if (!editor) return;
    const names = new Set<string>();
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'character') {
        const base = characterKey(node.textContent);
        if (base) names.add(base);
      }
      // Cues are blocks; there is nothing to find inside a block's text.
      return !node.isTextblock;
    });
    const sorted = Array.from(names).sort();
    setCharacters(sorted);
  }, [editor, setCharacters]);

  useEffect(() => {
    if (!editor) return;
    updateCharacters();
    // Only update character list when the cursor leaves a character node
    // (i.e., user finished typing the name and pressed Enter / moved away)
    let prevInCharNode = false;
    const handleSelectionUpdate = () => {
      const { $from } = editor.state.selection;
      const inCharNode = $from.parent.type.name === 'character';
      // Update when leaving a character node, or when entering a non-character node after being in one
      if (prevInCharNode && !inCharNode) {
        updateCharacters();
      }
      prevInCharNode = inCharNode;
    };
    // Also update on transaction that changes node type (e.g., setNode from character to dialogue)
    const handleUpdate = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      const { $from } = editor.state.selection;
      if ($from.parent.type.name !== 'character') {
        updateCharacters();
      }
    };
    editor.on('selectionUpdate', handleSelectionUpdate);
    editor.on('update', handleUpdate);
    return () => {
      editor.off('selectionUpdate', handleSelectionUpdate);
      editor.off('update', handleUpdate);
    };
  }, [editor, updateCharacters]);

  // --- Auto CONT'D: add/remove (CONT'D) based on previous dialogue ---
  // Industry rule (Final Draft / WriterDuet / Fade In): append the continued
  // marker when the same character resumes speaking after action *within the same
  // scene*. A scene heading / transition resets continuation. A per-cue override
  // remembers when the writer deletes it so it is not re-added there. Gated by the
  // per-document characterContd setting; page-break (CONT'D)/(MORE) is separate.
  useEffect(() => {
    if (!editor || !characterContd) return;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    // Configured marker, e.g. "(CONT'D)".
    const contdMarker = contdText.trim() || "(CONT'D)";

    const updateContd = () => {
      if (wordsLocked()) return;
      const { doc } = editor.state;

      // Collect every top-level block. `nodeSize` travels with each one so the
      // replace range is derived from it rather than from the text length —
      // the latter is short by one per hard break, which would leave the tail
      // of the cue behind and duplicate it.
      const blocks: ContdBlock[] = [];
      doc.forEach((node, offset) => {
        blocks.push({
          type: node.type.name,
          text: node.textContent,
          pos: offset,
          nodeSize: node.nodeSize,
          attrs: node.attrs,
        });
      });

      const changes = computeContdChanges(blocks, { contdMarker });
      if (changes.length === 0) return;

      // Apply changes in reverse document order so earlier positions don't shift.
      const { tr } = editor.state;
      for (let i = changes.length - 1; i >= 0; i--) {
        const c = changes[i];
        if (c.attrs) tr.setNodeMarkup(c.pos, undefined, c.attrs);
        if (c.oldText !== null && c.newText !== null) {
          tr.insertText(c.newText, c.from, c.to);
        }
      }
      tr.setMeta('addToHistory', false);
      editor.view.dispatch(tr);
    };

    const debouncedUpdate = () => {
      if (timeout) clearTimeout(timeout);
      timeout = setTimeout(updateContd, 800);
    };

    editor.on('update', debouncedUpdate);
    // What was held back while the words were locked.
    const unsubscribeLock = usePluginDataStore.subscribe((now, before) => {
      if (hasWordsLock(before.data) && !hasWordsLock(now.data)) debouncedUpdate();
    });
    setTimeout(updateContd, 500);
    return () => {
      editor.off('update', debouncedUpdate);
      unsubscribeLock();
      if (timeout) clearTimeout(timeout);
    };
  }, [editor, characterContd, contdText]);

  // --- SmartType: what the script already uses ---
  // Rebuilt on a short debounce, so typing never waits on a walk of the whole
  // document. Until the first rebuild the popup still has the built-in lists,
  // and a location only has to exist in an earlier block to be offered here.
  useEffect(() => {
    if (!editor) return;
    const rebuild = () => {
      const { $from } = editor.state.selection;
      const blockPos = $from.depth > 0 ? $from.before($from.depth) : null;
      smartTypeIndexRef.current = buildScriptIndex(collectScriptBlocks(editor.state.doc, blockPos), smartTypeLists);
    };
    rebuild();
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const onUpdate = () => {
      // Do not restart the timer on every update: a collaborator typing
      // continuously would otherwise postpone the rebuild indefinitely,
      // leaving the local index stale.
      if (timeout) return;
      timeout = setTimeout(() => { timeout = null; rebuild(); }, 250);
    };
    editor.on('update', onUpdate);
    return () => {
      editor.off('update', onUpdate);
      if (timeout) clearTimeout(timeout);
    };
  }, [editor, smartTypeLists]);

  // --- SmartType: show on typing, hide when the caret moves without typing ---
  useEffect(() => {
    if (!editor) return;
    const hide = () => setSmartTypeState(s => (s.visible ? { ...s, visible: false } : s));
    hide();
    smartTypeHiddenForRef.current = null;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelHide = () => {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    };

    const compute = () => {
      const { $from } = editor.state.selection;
      const element = $from.parent.type.name;
      if (element !== 'character' && element !== 'sceneHeading' && element !== 'shot' && element !== 'transition') {
        hide();
        smartTypeHiddenForRef.current = null;
        return;
      }

      const text = $from.parent.textContent;
      // A dismissal (or an accepted item) hides the popup for that exact text
      // only: the next keystroke offers again, and Tab after accepting a
      // prefix cannot accept a location the writer never asked for.
      if (smartTypeHiddenForRef.current !== null) {
        if (smartTypeHiddenForRef.current === text) return;
        smartTypeHiddenForRef.current = null;
      }
      // An IME composition owns the text being built; rewriting it with a
      // completion would break the composition. Latin keyboards also compose
      // each word (Gboard keeps "MAR" composed until a space), so the guard
      // is limited to scripts where mid-composition rewriting is unsafe.
      if (isNonLatinComposition(editor.view.composing, text)) {
        hide();
        return;
      }
      // A hard break is a leaf node with no text, so the offset would no
      // longer map to a document position; those blocks have no completions.
      if ($from.parent.content.size !== text.length) {
        hide();
        return;
      }

      const result = suggestSmartType(element, text, $from.parentOffset, smartTypeIndexRef.current, smartTypeLists);
      if (!result) {
        hide();
        return;
      }

      const coords = editor.view.coordsAtPos($from.pos);
      setSmartTypeState({
        visible: true,
        position: { top: coords.bottom + 4, left: coords.left },
        suggestions: result.items,
        from: result.from,
        // A location, shot or transition suggestion is only accepted once the
        // writer has stepped into the list; Enter and Tab keep moving on.
        requireNavigation: element !== 'character',
      });
    };

    const onUpdate = ({ transaction }: { transaction?: SmartTypeTransactionLike }) => {
      // Only the writer's own typing opens the popup. A remote Yjs edit, an
      // undo or the auto-CONT'D pass must not offer a name the writer never
      // typed: the next Enter would accept it.
      if (transaction) {
        if (transaction.getMeta('y-sync$') || transaction.getMeta('history$')) {
          // The text or the positions under the popup changed outside the
          // writer's typing. Keeping it open would let Enter replace text
          // that was not there when the suggestion was computed.
          hide();
          return;
        }
        const { $from } = editor.state.selection;
        if (!isLocalSmartTypeUpdate(transaction, $from.start(), $from.end())) return;
      }
      cancelHide();
      compute();
    };
    // Tiptap emits selectionUpdate before update. A pure caret move (arrow keys
    // at the end of a cue) schedules a hide; a typed character is followed by
    // update, which cancels it.
    const onSelection = () => {
      cancelHide();
      hideTimer = setTimeout(() => { hideTimer = null; hide(); }, 0);
    };

    editor.on('update', onUpdate);
    editor.on('selectionUpdate', onSelection);
    return () => {
      cancelHide();
      editor.off('update', onUpdate);
      editor.off('selectionUpdate', onSelection);
    };
  }, [editor, smartTypeLists]);

  // Re-measure overlays after editor updates (decorations settle)
  useEffect(() => {
    if (!editor) return;
    const run = () => scheduleMeasureOverlays();
    editor.on('update', run);
    // Initial measurement passes
    const timers = [200, 500, 1000].map(ms => setTimeout(run, ms));
    return () => { editor.off('update', run); timers.forEach(clearTimeout); };
  }, [editor, scheduleMeasureOverlays]);

  // Switching layout moves every page break without an editor update, and so
  // does showing the script again after a full-screen view hid it, when edits
  // made meanwhile could not be measured.
  const scriptHidden = companionMain || statisticsMain;
  useEffect(() => {
    if (scriptHidden) return;
    const raf = requestAnimationFrame(() => requestAnimationFrame(measureOverlays));
    return () => cancelAnimationFrame(raf);
  }, [viewLayout, speedView, scriptHidden, measureOverlays]);

  // So does anything that reflows the phone view: zoom (which sets its line
  // length), turning the phone, a web font arriving. The page view's sheet is
  // a fixed width, which is why it never needed this.
  useEffect(() => {
    const el = pageRef.current;
    if (!phoneView || !el || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measureOverlays);
    });
    ro.observe(el);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [phoneView, measureOverlays]);

  const footnotePlan = useFootnotePlan(editor);
  footnotePlanRef.current = footnotePlan;
  // Changes exactly when the footnotes would lay out differently, so editing a
  // note's text does not dispatch a repagination on every debounce tick.
  const footnoteSig = footnotePlanSignature(footnotePlan);

  // Re-paginate when the page layout changes (e.g. after FDX import), when the
  // active formatting template changes, or when a printing note appears, moves
  // or grows. None of those touches the document, and the pagination plugin only
  // recomputes on doc changes — so without this nudge a template's page rules
  // (forceBreakBefore, lineHeightMultiplier), or the room a footnote needs,
  // would not take effect until the writer's next keystroke.
  useEffect(() => {
    if (!editor) return;
    const t = setTimeout(() => {
      const { tr } = editor.state;
      tr.setMeta('forceRepaginate', true);
      editor.view.dispatch(tr);
    }, 300);
    return () => clearTimeout(t);
  }, [editor, pageLayout, activeTemplateId, templates, documentTemplate, templatesLoaded, sceneHeadingSpaceBefore, footnoteSig]);

  // --- Initialize spell checker on mount ---
  useEffect(() => {
    spellChecker.init().catch(() => {});
  }, []);

  // --- Toggle spell check plugin when store changes ---
  useEffect(() => {
    if (!editor) return;
    const { tr } = editor.state;
    tr.setMeta(spellCheckPluginKey, { toggle: spellCheckEnabled });
    editor.view.dispatch(tr);
  }, [editor, spellCheckEnabled]);

  // --- Spell modal needs decorations to highlight the active word.
  //     If auto-check is off, enable the plugin while the modal is open and
  //     restore the store's setting on close. ---
  useEffect(() => {
    if (!editor) return;
    if (!spellModalOpen) return;
    if (spellCheckEnabled) return; // plugin already on via the toggle effect above
    const tr1 = editor.state.tr.setMeta(spellCheckPluginKey, { toggle: true });
    editor.view.dispatch(tr1);
    return () => {
      if (editor.isDestroyed) return;
      // Re-read the latest setting; if user turned auto-check on while the modal was open, leave it on.
      const stillOff = !useEditorStore.getState().spellCheckEnabled;
      if (stillOff) {
        const tr2 = editor.state.tr.setMeta(spellCheckPluginKey, { toggle: false });
        editor.view.dispatch(tr2);
      }
    };
  }, [editor, spellModalOpen, spellCheckEnabled]);

  // --- Register the local rule-based grammar providers exactly once. ---
  // retext: style/wordiness checks (passive voice, weak intensifiers, etc.)
  // harper: actual grammar (subject-verb agreement, tense, articles, ...)
  useEffect(() => {
    pluginRegistry.registerGrammarProvider('opendraft-retext', async (text, baseOffset, signal) => {
      const enabledSet = new Set<RetextCategory>();
      const rulesEnabled = useEditorStore.getState().grammarRulesEnabled || {};
      for (const cat of RETEXT_CATEGORIES) {
        if (rulesEnabled[cat] !== false) enabledSet.add(cat);
      }
      return runRetext(text, baseOffset, enabledSet, signal);
    });
    pluginRegistry.registerGrammarProvider('opendraft-harper', (text, baseOffset, signal) => {
      return runHarper(text, baseOffset, signal);
    });
    return () => {
      pluginRegistry.unregisterGrammarProvider('opendraft-retext');
      pluginRegistry.unregisterGrammarProvider('opendraft-harper');
    };
  }, []);

  // --- Toggle grammar plugin when store changes ---
  useEffect(() => {
    if (!editor) return;
    const { tr } = editor.state;
    tr.setMeta(grammarPluginKey, { toggle: grammarCheckEnabled });
    editor.view.dispatch(tr);
  }, [editor, grammarCheckEnabled]);

  // --- If auto-grammar is off but the modal is open, enable it temporarily. ---
  useEffect(() => {
    if (!editor) return;
    if (!grammarModalOpen) return;
    if (grammarCheckEnabled) return;
    const tr1 = editor.state.tr.setMeta(grammarPluginKey, { toggle: true });
    editor.view.dispatch(tr1);
    return () => {
      if (editor.isDestroyed) return;
      const stillOff = !useEditorStore.getState().grammarCheckEnabled;
      if (stillOff) {
        const tr2 = editor.state.tr.setMeta(grammarPluginKey, { toggle: false });
        editor.view.dispatch(tr2);
      }
    };
  }, [editor, grammarModalOpen, grammarCheckEnabled]);

  // Build a saveable content object: editor JSON + store metadata at top level.
  // The payload shape lives in utils/saveContent so MenuBar's Cmd+S and the
  // backup writer cannot drift from it again. Keep the useCallback wrapper —
  // its identity is a dependency of the auto-save and metadata-save effects.
  const buildSaveContent = useCallback(
    (): Record<string, unknown> | undefined => buildSaveContentShared(editor),
    [editor],
  );
  buildSaveContentRef.current = buildSaveContent;

  // --- Auto-save to the library on a timer if a project/script is active ---
  // Skip for collab guests — they don't own the document and the project may
  // not exist on their local backend. The writer can switch it off or change
  // the interval in Settings → Saving (issue #135).
  // A script saved to a file on disk (issue #135) follows this setting too —
  // see autoSaveAppliesToOpenDocument.
  const autoSaveLibrary = useSettingsStore((s) => s.autoSaveLibrary);
  const openScriptFile = useLinkedFileStore((s) => s.openScriptFile);
  const poppedOut = usePanelPopoutStore((s) => s.placed);
  // Closing the Story Timeline's own window closes the timeline, rather than
  // bringing it back as a dialog over the script. Visual Boards the same.
  useEffect(() => onPanelWindowClosed((panels) => {
    if (panels.includes(STORY_TIMELINE_PANEL)) useEditorStore.getState().setStoryTimelineOpen(false);
    if (panels.includes(VISUAL_BOARDS_PANEL)) useEditorStore.getState().setVisualBoardsOpen(false);
  }), []);
  // Nor do they open by themselves over the next script.
  useEffect(() => () => {
    useEditorStore.getState().setStoryTimelineOpen(false);
    useEditorStore.getState().setVisualBoardsOpen(false);
  }, []);
  const scriptIsLinked = Boolean(openScriptFile && openScriptFile.scriptId === currentScriptId);
  const autoSaveIntervalSeconds = useSettingsStore((s) => s.autoSaveIntervalSeconds);
  const lastSavedJsonRef = useRef<string>('');
  // Tracks whether the script currently in the editor has real (textful) content
  // saved. When true, an auto-save that finds the editor body suddenly empty is
  // treated as an editor glitch (reset/remount) and skipped — never written.
  //
  // Seeded from the store rather than `false`: mounting with a script already
  // open (a remount after a trip to Settings) means a saved script exists that
  // this mount has not read yet, and until it does, the safe assumption is that
  // it has content. Starting at `false` left that window unguarded — the only
  // thing that stopped the blank body being written was the storage-layer guard
  // throwing, which surfaced as a save-error modal.
  const lastSavedNonEmptyRef = useRef<boolean>(Boolean(currentProject && currentScriptId));

  // Register an editor-reset hook so performLogout can flush any pending
  // save for a cloud file and then drop the editor back to a blank, local
  // "Untitled Screenplay". Runs while the access token is still valid so the
  // final PUT is authenticated; without this the auto-save loop keeps firing
  // after signout and every save returns 401.
  // A fresh, blank document: what signing out leaves, and what replaces a
  // screenplay this account cannot open. Kept in a ref so the effects that
  // call it always reach the current editor without re-registering.
  const resetToBlankDocumentRef = useRef<() => void>(() => {});
  resetToBlankDocumentRef.current = () => {
    // Reset the editor to a fresh, blank document — mirrors handleNewScreenplay.
    // Drop the stash and the crash-recovery copy too, so the signed-out
    // document cannot be restored into the blank one on the next route
    // change, or offered as "unsaved changes" to whoever uses the app next.
    clearSessionDoc();
    clearRecoverySnapshot();
    if (collabMode) {
      // This editor is still bound to the collaboration document the
      // teardown just destroyed, and setContent on it does not take: the
      // script stayed on screen after signing out. Mount a fresh one, as
      // ending a session does. Collab mode is already off, so it starts blank.
      setEditorKey((k) => k + 1);
    } else if (editor && !editor.isDestroyed) {
      clearTrackChanges();
      editor.commands.setContent(
        { type: 'doc', content: [{ type: 'sceneHeading', content: [] }] },
        true,
      );
      clearEditorHistory(editor);
    }
    setCurrentProject(null);
    setCurrentScriptId(null);
    const store = useEditorStore.getState();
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
    store.setVisualBoards([]);
    store.setProductionContacts([]);
    store.setHouseStyle(null);
    store.setSceneFieldSetup(null);
    store.setDismissedTagSuggestions([]);
    store.setDraftTree(null);
    store.setBeatArrangeMode('auto');
    store.setNotes([]);
    store.setGeneralNotes([]);
    store.setTags([]);
    store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
    store.setCharacterProfiles([]);
    store.setCharacterRelationships([]);
    restoreSceneNumbering(null);
    store.setScenes([]);
    store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT });
    store.setScriptProfile(DEFAULT_SCRIPT_PROFILE);
    usePluginDataStore.getState().setAll({});
    // Replacing the content above counted as an edit to the screenplay that
    // was still current; a blank document has nothing unsaved.
    store.setSaveStatus('idle');
    lastSavedJsonRef.current = '';
    // Signing out must not leave a cloud script queued to reopen itself on
    // the next launch, under whoever signs in next.
    clearLastSession();
    if (window.location.pathname !== '/') {
      navigate('/', { replace: true });
    }
  };

  useEffect(() => {
    setLogoutEditorReset(async () => {
      scriptSwitchingRef.current = true;
      spellChecker.beginDocument();
      try {
        if (currentProject && currentScriptId && isCloudScript(currentProject.id, currentScriptId)) {
          const pendingContent = buildSaveContent();
          if (pendingContent) {
            const pendingJson = JSON.stringify(pendingContent);
            if (pendingJson !== lastSavedJsonRef.current) {
              try {
                await scriptApi.saveScript(currentProject.id, currentScriptId, { content: pendingContent });
                lastSavedJsonRef.current = pendingJson;
              } catch (err) {
                // Save can fail if the token already expired — log and keep going.
                console.warn('Final cloud save on signout failed:', err);
              }
            }
          }
        }

        resetToBlankDocumentRef.current();
      } finally {
        scriptSwitchingRef.current = false;
        // Not cleared here when the URL still names a script: navigate() lands
        // as a transition, so the render for the reset above still sees the old
        // route params, and the URL loader re-fetched the script into the blank
        // editor. The effect below clears it once the params have caught up.
        if (!urlScriptId) signingOutRef.current = false;
      }
    });
    return () => { setLogoutEditorReset(null); };
  }, [editor, collabMode, currentProject, currentScriptId, isCloudScript, buildSaveContent, setCurrentProject, setCurrentScriptId, navigate, urlScriptId]);

  // Sign-out is finished once the route has moved off the script it started
  // on — to "/" normally, or to whatever the writer opens next if the reset
  // could not navigate. The render still on the old params does not run this.
  useEffect(() => {
    signingOutRef.current = false;
  }, [urlScriptId]);
  // Guard: suppress auto-save while switching scripts.  During the switch the
  // store metadata is cleared (0 relationships, 0 profiles, etc.) but the
  // auto-save closure still holds the OLD project/script IDs.  Without this
  // guard the auto-save would overwrite the old script with empty metadata.
  const scriptSwitchingRef = useRef(false);
  const isCollabGuest = collabMode && !isCollabHost;
  // Only the host locks and unlocks the words in a live session (utils/wordsLock).
  useEffect(() => {
    useWordsLockStore.setState({ guest: isCollabGuest });
    return () => useWordsLockStore.setState({ guest: false });
  }, [isCollabGuest]);
  const captureWritingSave = useWritingReview(editor, !isCollabGuest && !isHistoryMode);

  // Subscribed (not getState) so a rename is reflected in the next snapshot's
  // filename without waiting for an unrelated re-render.
  const backupDocumentTitle = useEditorStore((s) => s.documentTitle);

  // Timed snapshots to the user's backup folder. Separate from the auto-save
  // below — different cadence, and it also covers documents that were never
  // saved to the library. No-ops unless the writer has turned backups on and
  // chosen a folder.
  useBackupScheduler({
    buildSaveContent,
    documentTitle: backupDocumentTitle,
    projectId: currentProject?.id ?? null,
    scriptId: currentScriptId,
    projectTitle: currentProject?.name,
    scriptSwitchingRef,
    isCollabGuest,
    isHistoryMode,
  });

  /**
   * True while the recovery prompt has the screen. The snapshot loop pauses on
   * it, so the work being offered cannot be overwritten by whatever the editor
   * holds behind the dialog while the writer decides.
   */
  const [recoveryPromptOpen, setRecoveryPromptOpen] = useState(false);
  /** Whether the script just loaded predates the two-line scene-heading standard. */
  const [sceneSpacingPrompt, setSceneSpacingPrompt] = useState(false);

  /**
   * True while unsaved work from a previous session is still waiting to be
   * offered back — read synchronously, before the first paint.
   *
   * Launch has two modals wanting the same moment: "how would you like to
   * start?" and "recover unsaved changes?". Asked in that order, the writer
   * picks a blank page or a sample and is *then* told there was unsaved work,
   * which is both alarming and backwards. Recovery goes first; the welcome
   * dialog waits its turn, and only appears if there was nothing to recover or
   * the writer decided against it.
   */
  const [recoveryPending, setRecoveryPending] = useState(() => {
    try {
      return hasRecoverableSnapshot();
    } catch (err) {
      console.warn('[recovery] could not check for recoverable work:', err);
      return false;
    }
  });

  const handleRecoveryChecked = useCallback((found: boolean) => {
    if (!found) setRecoveryPending(false);
  }, []);

  const handleRecoveryOpenChange = useCallback((open: boolean) => {
    setRecoveryPromptOpen(open);
    // Closed means the writer has decided, so the welcome dialog can have the
    // screen if the document is still empty.
    if (!open) setRecoveryPending(false);
  }, []);

  /**
   * Record the writer's answer to the scene-heading spacing offer (issue #76).
   *
   * Either answer is persisted: `null` follows the template's standard two
   * lines, `12` pins this script to the one it was written with. Marking the
   * document dirty is deliberate — the choice is only durable once saved, and
   * without it the prompt would return on the next open.
   */
  const handleSceneSpacingAnswer = useCallback((adoptStandard: boolean) => {
    setSceneSpacingPrompt(false);
    const store = useEditorStore.getState();
    store.setSceneHeadingSpaceBefore(adoptStandard ? null : 12);
    store.setSaveStatus('unsaved');
  }, []);

  // Two windows on one screenplay auto-save over each other, so say so rather
  // than let the writer find out later (issue #63).
  const documentOriginPath = useEditorStore((s) => s.documentOrigin?.bookmark ?? null);
  const {
    openElsewhere,
    promptTitle: openElsewhereTitle,
    promptIsPreflight: openElsewhereIsPreflight,
    guardOpen,
    openAnyway: openDuplicateAnyway,
    dismiss: dismissOpenElsewhere,
  } = useOpenDocumentGuard({
    projectId: currentProject?.id ?? null,
    scriptId: currentScriptId,
    originPath: documentOriginPath,
    documentTitle: backupDocumentTitle,
    ready: !!editor && !isHistoryMode,
  });

  /**
   * Hand the document back to the window that already had it.
   *
   * Bringing the other window forward is only half of it: this window has the
   * same screenplay loaded, and leaving it there is the very thing the prompt
   * exists to prevent — two editors auto-saving one document. So it steps back
   * to an empty screenplay and lets go of its claim.
   *
   * The route matters as much as the content: on a /project/:id/edit/:scriptId
   * URL the script would simply be loaded again on the next render.
   */
  const switchToOtherWindow = useCallback(async () => {
    if (!openElsewhere) return;
    const target = openElsewhere.window;
    // Captured before dismissing: a pre-flight prompt means this window never
    // loaded the document, so whatever it *is* showing must be left alone.
    const wasPreflight = openElsewhereIsPreflight;
    dismissOpenElsewhere();

    try {
      const { focusWindow, releaseOpenDocument } = await import('../services/openDocuments');
      await focusWindow(target);
      releaseOpenDocument();
    } catch (err) {
      // Reported, but this window still steps away: the other window has the
      // document either way, and two live copies is the outcome to avoid.
      showToast(
        tg('editor:toast.switchWindowFailed', { error: err instanceof Error ? err.message : String(err) }),
        'error',
      );
    }

    // Only when this window actually loaded the duplicate. Asked before the
    // load, there is nothing here to step away from — and clearing would throw
    // away the screenplay the writer already had open.
    if (wasPreflight) return;

    navigate('/', { replace: true });
    setCurrentProject(null);
    setCurrentScriptId(null);
    useEditorStore.getState().setImportedSource(null);
    setDocumentTitle('Untitled Screenplay');
    spellChecker.beginDocument([BUILTIN_LANGUAGE]);
    if (editor) {
      // See File ▸ Close: an emptied document has no block to type into.
      editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] }, true);
      clearEditorHistory(editor);
    }
    // Nothing here is worth auto-saving or snapshotting now.
    lastSavedJsonRef.current = '';
    useEditorStore.getState().setSaveStatus('saved');
  }, [
    openElsewhere,
    openElsewhereIsPreflight,
    dismissOpenElsewhere,
    editor,
    navigate,
    setCurrentProject,
    setCurrentScriptId,
    setDocumentTitle,
  ]);

  /**
   * Put a recovered session back into the editor.
   *
   * Mirrors the import path rather than the script-load path: the snapshot is
   * content, not a stored script, so it is applied to the editor and left for
   * the user to save. When it came from a *different* document than the one
   * open, the project/script association is dropped as well, so saving cannot
   * write one screenplay's recovered text over another's stored copy — the
   * dialog says as much before the user commits.
   */
  const handleRecoveryRestore = useCallback((snapshot: RecoverySnapshot) => {
    if (!editor || editor.isDestroyed) return;

    const { pmDoc } = stripSaveMetadata(snapshot.content);
    const sameDocument =
      snapshot.projectId === (currentProject?.id ?? null) &&
      snapshot.scriptId === currentScriptId;

    editor.commands.setContent(pmDoc, true);
    clearEditorHistory(editor);
    hydrateEditorStoresFromContent(snapshot.content);
    // Resync by hand: `setContent` raises `selectionUpdate` only when the
    // mapped selection differs from the old one, so a restore can leave the
    // store naming the element the *previous* document's caret was on. For a
    // recovered AV script that meant the toolbar was still scoped to the blank
    // screenplay it replaced — an element list whose types an avCell rejects,
    // and no AV row buttons — with nothing left to move the caret and put it
    // right.
    const restoredElement = resolveActiveElement(editor);
    if (restoredElement) setActiveElement(restoredElement);
    setDocumentTitle(snapshot.title || 'Untitled Screenplay');
    // Recovered content is not the file any in-place origin points at, and the
    // snapshot does not carry the origin's security-scoped bookmark. Clearing
    // it stops Save from writing recovered text over an unrelated document.
    useEditorStore.getState().setImportedSource(null);

    if (!sameDocument) {
      setCurrentProject(null);
      setCurrentScriptId(null);
    }

    // The restored body is unsaved by definition — clear the auto-save
    // comparison so the next tick writes it rather than deciding nothing
    // changed against whatever was loaded before.
    lastSavedJsonRef.current = '';
    setShowWelcome(false);
    useBackupStatusStore.getState().noteDocumentOpened();
    useEditorStore.getState().setSaveStatus('unsaved');
    showToast(tg('editor:toast.unsavedRestored'), 'success');

    // A snapshot written by an older build can carry its images inline. Moving
    // them into the scratch store shrinks the payload immediately, so the
    // restored document is protected again rather than staying over the size
    // limit until the writer happens to save it somewhere.
    if (docHasInlineImageBytes(snapshot.content)) void demoteDataUrlsToScratch(editor);
  }, [editor, currentProject, currentScriptId, setDocumentTitle, setCurrentProject, setCurrentScriptId, setActiveElement]);

  // Crash-recovery copy. Unlike the two above it covers every platform and
  // every document, including one that was never saved to the library — which
  // on iPad is the only thing standing between a terminated app and lost work.
  useRecoverySnapshot({
    buildSaveContent,
    documentTitle: backupDocumentTitle,
    projectId: currentProject?.id ?? null,
    scriptId: currentScriptId,
    editor,
    lastSavedJsonRef,
    scriptSwitchingRef,
    isCollabGuest,
    isHistoryMode,
    isPaused: recoveryPromptOpen || recoveryPending,
    hasEdits: () => (editor ? hasEditsSinceLoad(editor) : false),
  });
  usePromptBookPlaces(editor, !isCollabGuest && !isHistoryMode, scriptSwitchingRef);

  useEffect(() => {
    if (!editor || !currentProject || !currentScriptId || isCollabGuest || !autoSaveLibrary) return;
    const { setSaveStatus } = useEditorStore.getState();
    const timer = setInterval(() => {
      if (scriptSwitchingRef.current) return;
      const content = buildSaveContent();
      if (!content) return;
      // Data-loss guard: never let an empty/just-reset editor body overwrite a
      // script that has real content saved (the blank-document bug).
      if (!docHasAnyText(content) && lastSavedNonEmptyRef.current) {
        console.warn('Auto-save skipped: editor body is empty but saved content is not (likely editor reset).');
        return;
      }
      const json = JSON.stringify(content);
      if (json !== lastSavedJsonRef.current) {
        if (isMovingToLive(currentProject.id, currentScriptId)) {
          setSaveStatus('error', tg('projects:view.liveSavePaused'));
          return;
        }
        lastSavedJsonRef.current = json;
        lastSavedNonEmptyRef.current = docHasAnyText(content);
        setSaveStatus('saving');
        const writingSaved = captureWritingSave();
        scriptApi.saveScript(currentProject.id, currentScriptId, { content }).then(() => {
          writingSaved?.();
          setSaveStatus('saved');
        }).catch((err) => {
          if (isScriptLiveError(err)) {
            // Shared since it was opened: keep these edits as a copy, then
            // continue in the live session.
            setSaveStatus('saving');
            void moveToLiveSession(currentProject.id, currentScriptId, useEditorStore.getState().documentTitle, content, navigate)
              .then((moved) => { if (!moved) setSaveStatus('error', errorText(err)); });
            return;
          }
          console.error('Auto-save failed:', err);
          const msg = err instanceof Error ? err.message : String(err);
          setSaveStatus('error', msg);
          // AuthGate / QuotaExceededDialog already showed a dialog for handled
          // errors (401/402/403); reportSaveError skips them.  All other
          // failures get a blocking modal the user must acknowledge.
          reportSaveError(err, 'auto-save');
        });
      }
    }, autoSaveIntervalSeconds * 1000);
    return () => clearInterval(timer);
  }, [editor, currentProject, currentScriptId, buildSaveContent, isCollabGuest, autoSaveLibrary, autoSaveIntervalSeconds, captureWritingSave]);

  // Let the scratch sweeper see the document on screen, so it never mistakes a
  // picture in the open screenplay for an orphan.
  useEffect(() => {
    if (!editor) return;
    setLiveScratchDocSource(() => (editor.isDestroyed ? null : editor.getJSON()));
    return () => setLiveScratchDocSource(null);
  }, [editor]);

  // --- Migrate images that predate the scratch store ---
  // A script saved by an older build can hold its images as base64 inside the
  // document, which is what used to push a screenplay past the recovery
  // snapshot's size limit and silently cost it crash protection. Once, per
  // document, move them into the project's assets; the resulting edit is picked
  // up by the auto-save above, so the conversion is paid for exactly once
  // rather than repeated on every open.
  const migratedImagesForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editor || !currentProject || !currentScriptId || isCollabGuest || isHistoryMode) return;
    const key = `${currentProject.id}:${currentScriptId}`;
    if (migratedImagesForRef.current === key) return;

    const timer = setTimeout(() => {
      if (scriptSwitchingRef.current || editor.isDestroyed) return;
      // Beat Board photos still inside the script become project files too,
      // each uploaded on its own (#406; services/beatPictureUpload).
      const pictures = pendingBeatPictures(useEditorStore.getState().beats,
        (n) => tg('story:beatBoard.pictures.untitled', { n }));
      if (pictures.length) offerBeatPictures(currentProject.id, currentScriptId, pictures);
      const content = editor.getJSON();
      if (!docHasInlineImageBytes(content) && !docHasScratchImages(content)) {
        migratedImagesForRef.current = key;
        return;
      }
      migratedImagesForRef.current = key;
      void promoteScratchImages(
        editor,
        currentProject.id,
        useProjectStore.getState().isCloudProject(currentProject.id) ? cloudApi : api,
      );
    }, 2000);
    return () => clearTimeout(timer);
  }, [editor, currentProject, currentScriptId, isCollabGuest, isHistoryMode]);

  // --- Track unsaved changes for status bar ---
  // A file opened in place needs this as much as a library script: it is what
  // the close prompt and the file auto-save both read. It used to be tracked
  // for library scripts only, so edits to an opened file never counted as
  // unsaved and closing the window dropped them without asking.
  const hasSaveTarget = Boolean((currentProject && currentScriptId) || documentOriginPath);
  useEffect(() => {
    if (!editor || !hasSaveTarget || isCollabGuest) return;
    const markUnsaved = () => {
      const { saveStatus } = useEditorStore.getState();
      // Only mark unsaved if we're in idle or saved state (not during saving or error)
      if (saveStatus === 'idle' || saveStatus === 'saved') {
        useEditorStore.getState().setSaveStatus('unsaved');
      }
    };
    editor.on('update', markUnsaved);
    return () => { editor.off('update', markUnsaved); };
  }, [editor, hasSaveTarget, isCollabGuest]);

  // --- Keep a linked script and its file on disk in agreement (issue #135) ---
  // The link belongs to one script; opening anything else drops it.
  useEffect(() => {
    const open = useLinkedFileStore.getState().openScriptFile;
    if (open && open.scriptId !== currentScriptId) useLinkedFileStore.getState().setOpenScriptFile(null);
  }, [currentScriptId]);

  // The file may be edited elsewhere while the script is open — on another
  // machine, in another app, by a sync client. Check again whenever the window
  // comes back into focus, and whenever a save finds the file changed under
  // it; load the file's version if nothing here is unsaved, and ask if both
  // changed. Auto-save is held off while that happens, so it cannot write the
  // editor's copy over the one the writer is choosing between.
  const linkCheckRunningRef = useRef(false);
  const recheckLinkedFile = useCallback(async () => {
    if (!editor || !currentProject || !currentScriptId || !scriptIsLinked || isCollabGuest || collabMode) return;
    if (linkCheckRunningRef.current || scriptSwitchingRef.current) return;
    linkCheckRunningRef.current = true;
    const pid = currentProject.id;
    const sid = currentScriptId;
    scriptSwitchingRef.current = true;
    let reload = false;
    let storedJson: string | null = null;
    try {
      const lf = await import('../services/linkedFiles');
      const status = useEditorStore.getState().saveStatus;
      const result = await lf.syncScriptWithFile(pid, sid, {
        scriptTitle: useEditorStore.getState().documentTitle,
        hasUnsavedEdits: status === 'unsaved' || status === 'error',
        // Edits only on screen go into the library once the writer has
        // answered: kept, they are what goes to the file; replaced, they are
        // in the version recorded first.
        saveUnsavedEdits: async () => {
          const content = buildSaveContent();
          if (!content) return;
          await api.saveScript(pid, sid, { content, skipFileSync: true });
          storedJson = JSON.stringify(content);
        },
      });
      if (result.kind === 'loaded-from-file') {
        spellChecker.beginDocument();
        // What the editor holds is now superseded by the file. Mark it as
        // saved so nothing on the way to the reload writes it back.
        const current = buildSaveContent();
        if (current) lastSavedJsonRef.current = JSON.stringify(current);
        useEditorStore.getState().setSaveStatus('idle');
        showToast(tg('editor:toast.changedOutsideLoaded', { name: lf.basenameOf(result.path) }), 'info');
        reload = true;
      } else if (result.kind === 'kept-library') {
        // What was on screen is now in the library and the file. Edits typed
        // while the question was open stay unsaved and go with the next save.
        if (result.unsavedStored && storedJson !== null) {
          lastSavedJsonRef.current = storedJson;
          const now = buildSaveContent();
          useEditorStore.getState().setSaveStatus(now && JSON.stringify(now) !== storedJson ? 'unsaved' : 'saved');
        }
        showToast(
          result.preservedAs
            ? tg('editor:toast.keptLibraryIn', { name: lf.basenameOf(result.path), other: lf.basenameOf(result.preservedAs) })
            : tg('editor:toast.keptLibrary', { name: lf.basenameOf(result.path) }),
          'success',
        );
      }
    } catch (err) {
      console.error('[linked-files] re-check failed:', err);
    } finally {
      scriptSwitchingRef.current = false;
      linkCheckRunningRef.current = false;
    }
    if (reload) {
      if (urlProjectId === pid && urlScriptId === sid) useProjectStore.getState().triggerScriptReload();
      else navigate(`/project/${pid}/edit/${sid}`, { replace: true });
    }
  }, [editor, currentProject, currentScriptId, scriptIsLinked, isCollabGuest, collabMode, buildSaveContent, urlProjectId, urlScriptId, navigate]);

  useEffect(() => {
    if (!scriptIsLinked || !currentScriptId) return;
    const onFocus = () => { void recheckLinkedFile(); };
    window.addEventListener('focus', onFocus);
    // A save that found the file changed under it raises 'conflict' rather
    // than overwrite it; that is the same question, asked now.
    const sid = currentScriptId;
    const unsub = useLinkedFileStore.subscribe((state, prev) => {
      if (state.byScript[sid]?.state === 'conflict' && prev.byScript[sid]?.state !== 'conflict') {
        void recheckLinkedFile();
      }
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      unsub();
    };
  }, [scriptIsLinked, currentScriptId, recheckLinkedFile]);

  // --- Flush metadata-only changes to backend ---
  // Store metadata (profiles, relationships, notes, etc.) can change without an
  // editor document update.  The 30s auto-save would eventually persist them, but
  // users expect "Save" to mean "saved" — a refresh within 30s would lose data.
  // This effect watches key metadata fields and triggers a debounced save (2s).
  // With auto-save off — or for a file opened in place, whose own auto-save
  // runs from the menu bar — it only marks the document unsaved.
  useEffect(() => {
    if (!editor || !hasSaveTarget || isCollabGuest || isHistoryMode) return;
    const pid = currentProject?.id ?? null;
    const sid = currentScriptId;
    const saveToLibrary = Boolean(pid && sid) && autoSaveLibrary;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const persistMetadataChange = () => {
      if (scriptSwitchingRef.current) return;
      // Mark unsaved immediately
      const { saveStatus, setSaveStatus } = useEditorStore.getState();
      if (saveStatus === 'idle' || saveStatus === 'saved') setSaveStatus('unsaved');
      if (!saveToLibrary || !pid || !sid) return;
      // Debounce the actual save (2s)
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (scriptSwitchingRef.current) return;
        const content = buildSaveContent();
        if (!content) return;
        // Data-loss guard (see auto-save): don't overwrite real content with an
        // empty/just-reset editor body.
        if (!docHasAnyText(content) && lastSavedNonEmptyRef.current) {
          console.warn('Metadata-save skipped: editor body is empty but saved content is not.');
          return;
        }
        const json = JSON.stringify(content);
        if (json !== lastSavedJsonRef.current) {
          if (isMovingToLive(pid, sid)) {
            useEditorStore.getState().setSaveStatus('error', tg('projects:view.liveSavePaused'));
            return;
          }
          lastSavedJsonRef.current = json;
          lastSavedNonEmptyRef.current = docHasAnyText(content);
          useEditorStore.getState().setSaveStatus('saving');
          const writingSaved = captureWritingSave();
          scriptApi.saveScript(pid, sid, { content }).then(() => {
            writingSaved?.();
            useEditorStore.getState().setSaveStatus('saved');
          }).catch((err) => {
            if (isScriptLiveError(err)) {
              useEditorStore.getState().setSaveStatus('saving');
              void moveToLiveSession(pid, sid, useEditorStore.getState().documentTitle, content, navigate)
                .then((moved) => { if (!moved) useEditorStore.getState().setSaveStatus('error', errorText(err)); });
              return;
            }
            console.error('Metadata save failed:', err);
            const msg = err instanceof Error ? err.message : String(err);
            useEditorStore.getState().setSaveStatus('error', msg);
            reportSaveError(err, 'metadata-save');
          });
        }
      }, 2000);
    };

    const unsub = useEditorStore.subscribe((state, prev) => {
      // Only react to metadata field changes
      if (
        state.characterRelationships === prev.characterRelationships &&
        state.characterProfiles === prev.characterProfiles &&
        state.notes === prev.notes &&
        state.generalNotes === prev.generalNotes &&
        state.tags === prev.tags &&
        state.beats === prev.beats &&
        state.beatColumns === prev.beatColumns &&
        state.plotlines === prev.plotlines &&
        state.shootingSchedule === prev.shootingSchedule &&
        state.scheduleBaseline === prev.scheduleBaseline &&
        state.budget === prev.budget &&
        state.shootLog === prev.shootLog &&
        state.musicCueSheet === prev.musicCueSheet &&
        state.promptBook === prev.promptBook &&
        state.visualBoards === prev.visualBoards &&
        state.productionContacts === prev.productionContacts &&
        state.distribution === prev.distribution &&
        state.rights === prev.rights &&
        state.lineNotes === prev.lineNotes &&
        state.selfCheck === prev.selfCheck &&
        state.sceneFieldSetup === prev.sceneFieldSetup &&
        state.savedSceneFilters === prev.savedSceneFilters &&
        state.dismissedTagSuggestions === prev.dismissedTagSuggestions &&
        state.houseStyle === prev.houseStyle &&
        state.draftTree === prev.draftTree &&
        state.scriptProfile === prev.scriptProfile &&
        state.spellCheckEnabled === prev.spellCheckEnabled &&
        state.grammarCheckEnabled === prev.grammarCheckEnabled
      ) return;
      persistMetadataChange();
    });
    const unsubTemplate = subscribeActiveTemplate(persistMetadataChange);
    const unsubLanguages = onScriptLanguagesChange(persistMetadataChange);
    // A plugin's own data (pluginRegistry.setDocumentData) saves like a note.
    const unsubPluginData = usePluginDataStore.subscribe((state, prev) => {
      if (state.data !== prev.data) persistMetadataChange();
    });

    return () => { unsub(); unsubTemplate(); unsubLanguages(); unsubPluginData(); if (timer) clearTimeout(timer); };
  }, [editor, hasSaveTarget, currentProject, currentScriptId, buildSaveContent, isCollabGuest, isHistoryMode, autoSaveLibrary, captureWritingSave]);

  // A never-saved blank still needs to advertise its language choice as unsaved.
  // Documents with a save target use the normal metadata debounce above.
  useEffect(() => {
    if (!editor || hasSaveTarget || isCollabGuest || isHistoryMode) return;
    return onScriptLanguagesChange(() => {
      if (scriptSwitchingRef.current) return;
      const { saveStatus, setSaveStatus } = useEditorStore.getState();
      if (saveStatus === 'idle' || saveStatus === 'saved') setSaveStatus('unsaved');
    });
  }, [editor, hasSaveTarget, isCollabGuest, isHistoryMode]);

  // --- Persist project dictionary words when they change ---
  // Words live on the Project entity (shared by every script in the project).
  // Subscribe to spell-checker changes and write the new list back to the
  // project via projectApi, debounced. Skipped for collab guests.
  useEffect(() => {
    if (!currentProject || isCollabGuest) return;
    const pid = currentProject.id;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Baseline: whatever the project currently believes its words are.
    let lastSavedKey = JSON.stringify(
      [...((currentProject.properties?.dictionary_words ?? []) as string[])].sort(),
    );
    const unsub = spellChecker.onChange(() => {
      const words = spellChecker.getProjectWords();
      const key = JSON.stringify(words);
      if (key === lastSavedKey) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const proj = useProjectStore.getState().currentProject;
          if (!proj || proj.id !== pid) return;
          const updated = await projectApi.updateProject(pid, {
            properties: { ...proj.properties, dictionary_words: words } as any,
          });
          setCurrentProject(updated);
          lastSavedKey = key;
        } catch (err) {
          console.warn('Failed to persist project dictionary words', err);
        }
      }, 800);
    });
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [currentProject, isCollabGuest, setCurrentProject]);

  // --- Save on page unload (refresh / close) ---
  // Two strategies depending on platform:
  //   1. Tauri desktop / mobile — register a `onCloseRequested` handler that
  //      preventDefault()s the close, awaits the SQLite save, and only then
  //      closes the window.  Plain `beforeunload` is unreliable on WebView2
  //      (Windows): the renderer is torn down before the async IPC save
  //      completes, so the last unsaved edits are silently lost.
  //   2. Web — `beforeunload` is the only hook available.  We fire the save
  //      and, if there are unsaved changes, also set returnValue so the
  //      browser shows its standard "Leave this page?" prompt.  That gives
  //      the in-flight save a few extra milliseconds before the tab dies.
  //
  // NOTE: We intentionally do NOT save on component unmount because the
  // editor may already be destroyed at that point, and editor.getJSON()
  // would return an empty doc, overwriting the saved file with blank content.
  useEffect(() => {
    if (!editor || !currentProject || !currentScriptId || isCollabGuest) return;
    const pid = currentProject.id;
    const sid = currentScriptId;

    // Auto-save off: nothing is written on the way out. The desktop close
    // button is asked about by the menu bar, leaving for another screen by the
    // leave guard; all that is left here is the browser's own "Leave page?"
    // for a tab with unsaved changes.
    if (!autoSaveLibrary) {
      const promptBeforeUnload = (event: BeforeUnloadEvent) => {
        if (editor.isDestroyed) return;
        const status = useEditorStore.getState().saveStatus;
        if (status !== 'unsaved' && status !== 'error') return;
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', promptBeforeUnload);
      return () => window.removeEventListener('beforeunload', promptBeforeUnload);
    }

    // The timed auto-save's data-loss guard, for the saves on the way out: an
    // empty body never goes over a script that has text saved. An editor reset
    // while still bound to a script would otherwise be written over it by
    // closing the tab or leaving the screen.
    const blankOverSaved = (content: Record<string, unknown>): boolean => {
      if (docHasAnyText(content) || !lastSavedNonEmptyRef.current) return false;
      console.warn('Save on leaving skipped: editor body is empty but saved content is not.');
      return true;
    };

    const flushPendingSave = async (): Promise<void> => {
      if (editor.isDestroyed) return;
      const content = buildSaveContent();
      if (!content || blankOverSaved(content)) return;
      const json = JSON.stringify(content);
      if (json === lastSavedJsonRef.current) return;
      lastSavedJsonRef.current = json;
      const writingSaved = captureWritingSave();
      try {
        await scriptApi.saveScript(pid, sid, { content });
        writingSaved?.();
      } catch (err) {
        // Bubble through console — the close handler decides what to do
        // about persistence failures (it asks the writer).
        console.error('Save-on-close failed:', err);
        throw err;
      }
    };

    // ── Tauri path ────────────────────────────────────────────────────────
    let unlistenCloseRequested: (() => void) | null = null;
    let cancelled = false;

    if (isTauri()) {
      (async () => {
        try {
          const { getCurrentWebviewWindow } = await import(
            '@tauri-apps/api/webviewWindow'
          );
          const win = getCurrentWebviewWindow();
          const unlisten = await win.onCloseRequested(async (event) => {
            if (editor.isDestroyed) return;
            const content = buildSaveContent();
            if (!content || blankOverSaved(content)) return;
            const json = JSON.stringify(content);
            if (json === lastSavedJsonRef.current) return;
            // We have unsaved edits.  Block the close, run the save, then
            // close programmatically.  If the save fails, ask the user
            // before discarding their work.
            event.preventDefault();
            try {
              await flushPendingSave();
              await win.destroy();
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              const proceed = await confirmAction(
                tg('editor:toast.closeConfirm', { error: msg }),
              );
              if (proceed) await win.destroy();
            }
          });
          if (cancelled) unlisten();
          else unlistenCloseRequested = unlisten;
        } catch (err) {
          console.error('Failed to register onCloseRequested handler:', err);
        }
      })();
    }

    // ── Web path (and a defensive fallback for Tauri) ─────────────────────
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (editor.isDestroyed) return;
      const content = buildSaveContent();
      if (!content || blankOverSaved(content)) return;
      const json = JSON.stringify(content);
      if (json === lastSavedJsonRef.current) return;
      lastSavedJsonRef.current = json;
      // Fire-and-forget save.  The browser will give the request a brief
      // grace window before terminating the tab.  If the user cancels the
      // unload (returnValue prompt below), they'll still be in the editor
      // and need to know the save failed — so push it to the modal store.
      scriptApi.saveScript(pid, sid, { content }).catch((err) => {
        console.error('Save-on-unload failed:', err);
        reportSaveError(err, 'save-on-close');
      });
      // Trigger the browser's native confirm prompt so the user gets a
      // chance to abort the close while the save is still in flight.
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    // ── Router path ───────────────────────────────────────────────────────
    // Neither hook above fires when the app navigates to another screen of
    // its own, so hand the same flush to whatever is doing the navigating
    // (issue #65). Unregistered below, so a destroyed editor is never asked.
    const unregisterFlush = setPendingSaveFlush(flushPendingSave);

    return () => {
      cancelled = true;
      if (unlistenCloseRequested) unlistenCloseRequested();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      unregisterFlush();
    };
  }, [editor, currentProject, currentScriptId, buildSaveContent, isCollabGuest, autoSaveLibrary, captureWritingSave]);

  // --- Keep the open document across route changes ---
  // Going to Settings (or any other route) unmounts this component and destroys
  // the editor, and only a script whose ids are in the URL is refetched below.
  // Everything else — File → Open, an imported file, an unsaved draft — used to
  // come back blank. TipTap schedules the destroy a tick after unmount, so the
  // document is still readable from this cleanup.
  useEffect(() => {
    if (!editor || collabMode || isHistoryMode) return;
    return () => {
      if (editor.isDestroyed) return;
      try {
        const doc = editor.getJSON();
        // A blank body is never worth restoring, and stashing one could put an
        // empty document back over a real one.
        if (!docHasAnyText(doc)) return;
        stashSessionDoc({
          doc,
          projectId: currentProject?.id ?? null,
          scriptId: currentScriptId ?? null,
        });
      } catch (err) {
        console.warn('Could not stash the open document:', err);
      }
    };
  }, [editor, collabMode, isHistoryMode, currentProject, currentScriptId]);

  // Put it back on the way in. Skipped when the URL carries script ids — that
  // load path owns the content and reads the saved version, which is newer than
  // anything stashed.
  //
  // Strictly a mount-time action: the attempt is marked done as soon as the
  // editor exists, whether or not anything was restored. Retrying later would
  // mean a stash left over from an earlier document could land on top of a
  // script that has since been loaded from the library.
  const sessionRestoreDoneRef = useRef(false);
  const sessionRestoredRef = useRef(false);
  useEffect(() => {
    if (!editor || collabMode || isHistoryMode) return;
    if (sessionRestoreDoneRef.current) return;
    sessionRestoreDoneRef.current = true;
    if (urlScriptId || urlCommitHash || sampleParam) return;

    const doc = takeSessionDoc(currentProject?.id ?? null, currentScriptId ?? null);
    if (!doc) return;
    sessionRestoredRef.current = true;
    try {
      editor.commands.setContent(doc as Record<string, unknown>, false);
      clearEditorHistory(editor);
      setShowWelcome(false);
      updateScenes();
    } catch (err) {
      console.error('Could not restore the open document:', err);
      showToast(tg('editor:toast.restoreFailed'), 'error');
    }
  }, [editor, collabMode, isHistoryMode, urlScriptId, urlCommitHash, sampleParam, currentProject, currentScriptId, updateScenes]);

  // 1-click sample script loading via URL (?sample=short-film, etc.)
  const sampleLoadDoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sampleParam) {
      sampleLoadDoneRef.current = null;
      return;
    }
    if (!editor || collabMode || isHistoryMode) return;
    if (urlScriptId || urlCommitHash) return;
    if (sampleLoadDoneRef.current === sampleParam) return;
    sampleLoadDoneRef.current = sampleParam;

    const sample = getSampleScript(sampleParam);
    clearSessionDoc();
    setCurrentProject(null);
    setCurrentScriptId(null);
    applySampleMetadataToStores(sample);
    editor.commands.setContent(sample.doc, false);
    clearEditorHistory(editor);
    updateScenes();
    localStorage.setItem('opendraft:welcomed', 'true');
    setShowWelcome(false);
    navigate('/', { replace: true });
  }, [editor, collabMode, isHistoryMode, urlScriptId, urlCommitHash, sampleParam, setCurrentProject, setCurrentScriptId, updateScenes, navigate]);

  // Reopen the script this window had open when the app last ran.
  //
  // The recovery snapshot returns unsaved *changes*; this returns the document
  // they belong to. Without it a crash dropped the writer into a blank Untitled
  // even when their script was safe in the library, which is indistinguishable
  // from having lost the lot (issue #68).
  //
  // Mount-time only, and it defers to everything more specific: a URL that names
  // a script, a script already open, a document restored from the in-memory
  // stash. It only ever navigates to a library script — an unsaved document has
  // no identity to reopen, and a file opened from disk needs a bookmark this
  // cannot re-acquire on the writer's behalf.
  const lastSessionRestoreRef = useRef(false);
  useEffect(() => {
    if (!editor || collabMode || isHistoryMode) return;
    if (lastSessionRestoreRef.current) return;
    lastSessionRestoreRef.current = true;
    if (urlScriptId || urlCommitHash || currentScriptId || sampleParam || sessionRestoredRef.current) return;
    // A project with no script is a new screenplay being started in it
    // (Project ▸ New Document). The store starts empty on launch, so this never
    // holds there; reopening the last script here would put the blank page the
    // format prompt is about to create on top of that script, and the first
    // auto-save would write it over the script.
    if (currentProject) return;
    if (useEditorStore.getState().documentOrigin) return;

    const last = readLastSession(useSettingsStore.getState().collabAuth.user?.id ?? null);
    if (!last) return;
    setShowWelcome(false);
    navigate(`/project/${last.projectId}/edit/${last.scriptId}`, { replace: true });
  }, [editor, collabMode, isHistoryMode, urlScriptId, urlCommitHash, currentScriptId, currentProject, navigate]);

  // Keep that record current. Cleared for anything without a library identity,
  // so closing a script or starting a blank one does not leave the last script
  // queued to reappear on the next launch.
  //
  // The clear waits until this window has actually had a script open. On mount
  // there is none yet — the restore above has only just asked for one — and
  // erasing the record there would throw away the very thing being restored if
  // the app died before the load finished.
  const hasOpenedScriptRef = useRef(false);
  useEffect(() => {
    if (collabMode || isHistoryMode) return;
    if (currentProject && currentScriptId) {
      hasOpenedScriptRef.current = true;
      // On the web every script is on the server, and so is a cloud script in
      // the apps: both belong to the signed-in account. A script on this
      // device belongs to nobody in particular.
      const onServer = !isTauri() || isCloudScript(currentProject.id, currentScriptId);
      const owner = onServer ? useSettingsStore.getState().collabAuth.user?.id ?? null : null;
      rememberLastSession(currentProject.id, currentScriptId, owner);
      return;
    }
    if (hasOpenedScriptRef.current) rememberLastSession(null, null);
  }, [currentProject, currentScriptId, collabMode, isHistoryMode, isCloudScript]);

  // --- Load script from URL params ---
  // Reset the guard when the editor instance changes so we reload
  // content if TipTap recreates the editor.
  const loadedScriptRef = useRef<string | null>(null);
  const [historyVersionLabel, setHistoryVersionLabel] = useState('');
  useEffect(() => {
    // Allow re-load for new editor instance, but NOT during collab —
    // switchCollabDocument already handles content seeding via collabInitialContent.
    // Resetting the guard during collab caused the normal load path to run and
    // create duplicate setupCollab calls with different nonces.
    if (editor && !collabMode) {
      loadedScriptRef.current = null;
    }
  }, [editor, collabMode]);
  // Reset load guard when a version is restored so the editor refetches the content
  useEffect(() => {
    if (scriptReloadKey > 0) {
      loadedScriptRef.current = null;
    }
  }, [scriptReloadKey]);
  useEffect(() => {
    if (!editor || !urlProjectId || !urlScriptId) return;
    if (signingOutRef.current) return;
    const loadKey = `${urlProjectId}/${urlScriptId}${urlCommitHash ? `@${urlCommitHash}` : ''}`;
    // Avoid reloading the same script
    if (loadedScriptRef.current === loadKey) return;

    // Host switching documents during collab — redirect through switchCollabDocument
    if (collabMode && isCollabHost && !isHistoryMode) {
      const isNewScript = currentScriptId && currentScriptId !== urlScriptId;
      if (isNewScript) {
        loadedScriptRef.current = loadKey;
        switchCollabDocument(urlProjectId, urlScriptId);
        return;
      }
    }

    // Capture the previous load key BEFORE overwriting it. A null value here
    // means this is the first load in this mount — there is nothing to flush
    // (the editor only holds its default empty content, which would overwrite
    // the stored script if saved).
    const prevLoadKey = loadedScriptRef.current;
    loadedScriptRef.current = loadKey;
    clearTrackChanges();
    scriptSwitchingRef.current = true;
    spellChecker.beginDocument();
    // The route still names a cloud screenplay of the account that was just
    // signed out of (the editor was not open when the account changed). It
    // cannot be opened under this account, so close it plainly rather than
    // failing with "not found". Nothing is saved: it is not this account's.
    if (!isHistoryMode && belongsToPreviousAccount(urlProjectId, urlScriptId)) {
      loadedScriptRef.current = null;
      // As on sign-out: a blank document, with nothing of that account's
      // offered to this one. Its saves stay on the device for that account.
      try {
        resetToBlankDocumentRef.current();
      } finally {
        scriptSwitchingRef.current = false;
      }
      showToast(tg('editor:toast.cloudOtherAccount'), 'info');
      return;
    }
    (async () => {
      // Which half of the open failed: a missing project leaves nothing to go
      // back to, a missing script still has its project view.
      let projectLoaded = false;
      try {
        // Flush unsaved changes to the CURRENT script before switching so
        // metadata (character profiles, relationships, etc.) is not lost.
        // Only do this if we actually loaded a prior script in this mount —
        // otherwise the "pending" content is just the editor's default empty
        // state and would clobber a stored screenplay.
        // With auto-save off the writer was already asked on the way here,
        // and "Discard" has to mean discard.
        if (prevLoadKey && currentProject && currentScriptId && autoSaveAppliesToOpenDocument(useSettingsStore.getState(), false)) {
          const pendingContent = buildSaveContent();
          if (pendingContent) {
            const pendingJson = JSON.stringify(pendingContent);
            if (pendingJson !== lastSavedJsonRef.current) {
              lastSavedJsonRef.current = pendingJson;
              try {
                await scriptApi.saveScript(currentProject.id, currentScriptId, { content: pendingContent });
              } catch (err) {
                // The script went live since it was opened: keep these edits
                // beside it rather than lose them on the way out.
                if (isScriptLiveError(err)) {
                  await keepEditsBeside(currentProject.id, useEditorStore.getState().documentTitle, pendingContent);
                } else {
                  console.warn('[load] Could not save the previous script before switching:', err);
                }
              }
            }
          }
        }

        forgetLiveMoves();
        // A project someone shared with you opens its scripts live only.
        if (!isHistoryMode && isSharedProjectId(urlProjectId)) {
          if (!await openLiveScript(urlProjectId, urlScriptId, navigate, { replace: true })) {
            navigate(`/project/${encodeURIComponent(urlProjectId)}`, { replace: true });
          }
          return;
        }
        const project = await projectApi.getProject(urlProjectId);
        projectLoaded = true;
        setCurrentProject(project);
        setCurrentScriptId(isHistoryMode ? null : urlScriptId);
        // Loading a project-backed script means we're no longer editing an
        // imported standalone file — drop the source-file notice.
        useEditorStore.getState().setImportedSource(null);

        let scriptResp;
        if (isHistoryMode && urlCommitHash) {
          scriptResp = await api.getScriptAtVersion(urlProjectId, urlCommitHash, urlScriptId);
          setHistoryVersionLabel(urlCommitHash.slice(0, 7));
        } else {
          const linkedPath = await syncLinkedFileBeforeOpen(urlProjectId, urlScriptId);
          useLinkedFileStore.getState().setOpenScriptFile(
            linkedPath ? { scriptId: urlScriptId, path: linkedPath } : null,
          );
          scriptResp = await scriptApi.getScript(urlProjectId, urlScriptId);
          // A shared script is edited in its live session, never saved from
          // here directly: hand over to the live-session join.
          if (opensLive(urlProjectId, scriptResp)) {
            if (!await openLiveScript(urlProjectId, urlScriptId, navigate, { replace: true })) {
              navigate(`/project/${encodeURIComponent(urlProjectId)}`, { replace: true });
            }
            return;
          }
        }
        if (signingOutRef.current) {
          console.warn(`[load] ${loadKey} arrived during sign-out; not showing it`);
          return;
        }
        const content = scriptResp.content as Record<string, unknown> | null;

        // Strip app metadata keys before feeding to ProseMirror
        let pmDoc: Record<string, unknown> | null = null;
        if (content && typeof content === 'object' && 'type' in content && content.type === 'doc') {
          pmDoc = stripSaveMetadata(content).pmDoc;
        }
        // Before setContent: the load must not be marked as a revision by the
        // document that was open before it still being in Revision Mode.
        restoreRevisionState(isHistoryMode ? null : content);

        try {
          if (pmDoc && Array.isArray(pmDoc.content) && pmDoc.content.length > 0) {
            editor.commands.setContent(pmDoc);
          } else if (content && typeof content === 'object' && Object.keys(content).length > 0) {
            editor.commands.setContent(content);
          } else {
            editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] });
          }
        } catch (setErr) {
          console.error('setContent failed:', setErr);
          showToast(tg('editor:toast.renderFailed', { error: setErr instanceof Error ? setErr.message : String(setErr) }), 'error');
          editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] });
        }
        clearEditorHistory(editor);

        // Record whether this script holds real content, so a later editor reset
        // to an empty body cannot silently overwrite it (data-loss guard).
        lastSavedNonEmptyRef.current = docHasAnyText(pmDoc ?? content);

        // Restore metadata from top-level content keys (skip in history mode)
        if (!isHistoryMode) {
          const store = useEditorStore.getState();
          // Clear per-screenplay metadata so we don't carry over from a previously opened screenplay
          store.setCharacterProfiles([]);
          store.setCharacterRelationships([]);
          restoreSceneNumbering(content as Record<string, unknown> | null);
          store.setNotes([]);
          store.setGeneralNotes([]);
          store.setTags([]);
          store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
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
          store.setVisualBoards([]);
          store.setProductionContacts([]);
          store.setHouseStyle(null);
          store.setSceneFieldSetup(null);
          store.setDismissedTagSuggestions([]);
          store.setDraftTree(readDraftTree(content));
          store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT });
          // Pacing and genres; a script without them opens as Standard.
          store.setScriptProfile(normalizeScriptProfile((content as Record<string, unknown> | null | undefined)?._scriptProfile));
          usePluginDataStore.getState().setAll(normalizePluginData((content as Record<string, unknown> | null | undefined)?._pluginData));
          const parseAttr = (val: unknown): unknown[] => {
            if (typeof val === 'string') { try { const p = JSON.parse(val); return Array.isArray(p) ? p : []; } catch { return []; } }
            if (Array.isArray(val)) return val;
            return [];
          };
          if (content) {
            const c = content as Record<string, unknown>;
            const notes = parseAttr(c._notes);
            if (notes.length > 0) store.setNotes(notes as import('../stores/editorStore').NoteInfo[]);
            const gNotes = parseAttr(c._generalNotes);
            if (gNotes.length > 0) store.setGeneralNotes(gNotes as import('../stores/editorStore').GeneralNote[]);
            const tagsArr = parseAttr(c._tags);
            if (tagsArr.length > 0) store.setTags(tagsArr as import('../stores/editorStore').TagItem[]);
            const tagCats = parseAttr(c._tagCategories);
            if (tagCats.length > 0) store.setTagCategories(tagCats as import('../stores/editorStore').TagCategory[]);
            const profiles = parseAttr(c._characterProfiles);
            if (profiles.length > 0) {
              for (const prof of profiles as Record<string, unknown>[]) {
                if (prof.name && typeof prof.name === 'string') {
                  store.upsertCharacterProfile(prof.name, savedProfileFields(prof));
                }
              }
            }
            const rels = parseAttr(c._characterRelationships);
            if (rels.length > 0) {
              store.setCharacterRelationships(rels as import('../stores/editorStore').CharacterRelationship[]);
            }
            const beatsArr = parseAttr(c._beats);
            store.setBeats(beatsArr as import('../stores/editorStore').BeatInfo[]);
            const beatColsArr = parseAttr(c._beatColumns);
            store.setBeatColumns(beatColsArr as import('../stores/editorStore').BeatColumn[]);
            store.setPlotlines(parseAttr(c._plotlines) as import('../utils/plotlines').Plotline[]);
            store.setShootingSchedule(parseAttr(c._shootingSchedule));
            store.setScheduleBaseline(c._scheduleBaseline);
            store.setBudget(c._budget);
            store.setShootLog(c._shootLog);
            store.setMusicCueSheet(c._musicCueSheet);
            store.setPromptBook(c._promptBook);
            store.setDistribution(c._distribution);
            store.setRights(c._rights);
            store.setLineNotes(c._lineNotes);
            store.setSelfCheck(c._selfCheck);
            store.setVisualBoards(parseAttr(c._visualBoards));
            store.setProductionContacts(parseAttr(c._productionContacts));
            store.setSceneFieldSetup(c._sceneFields ?? null);
            store.setSavedSceneFilters(c._sceneFilters);
            store.setDismissedTagSuggestions(c._dismissedTagSuggestions);
            store.setHouseStyle(c._houseStyle);
            if (c._beatArrangeMode === 'auto' || c._beatArrangeMode === 'custom') {
              store.setBeatArrangeMode(c._beatArrangeMode);
            }
            // Restore per-document formatting template
            useFormattingTemplateStore.getState().restoreDocumentTemplate(c._templateId, c._templateSnapshot);
            useEditorStore.setState({ sourceFidelity: readSourceFidelity(c._sourceFidelity) });
            // Restore per-document ignored words for spell check
            const ignoredArr = parseAttr(c._ignoredWords);
            spellChecker.setIgnoredWords(ignoredArr as string[]);
            const ignoredOnceArr = parseAttr(c._ignoredOnce);
            spellChecker.setIgnoredOnce(ignoredOnceArr as string[]);
            // Project dictionary: words live on the Project entity. Merge with
            // any legacy per-script `_customDictWords` so we don't lose words
            // saved by older clients (the script copy is dropped on next save).
            const scriptDictWords = (parseAttr(c._customDictWords) as string[]).map((s) => String(s));
            const projDictWords = ((project.properties?.dictionary_words ?? []) as string[]).map((s) => String(s));
            const mergedSet = new Set<string>();
            for (const w of projDictWords) if (typeof w === 'string') mergedSet.add(w.toLowerCase());
            for (const w of scriptDictWords) if (typeof w === 'string') mergedSet.add(w.toLowerCase());
            const merged = [...mergedSet].sort();
            spellChecker.setProjectWords(merged);
            // If the script carried words the project didn't have, write the
            // merged set back to the project so the migration sticks.
            const needsMigration =
              scriptDictWords.length > 0 &&
              JSON.stringify(merged) !== JSON.stringify([...projDictWords].sort());
            if (needsMigration) {
              try {
                const updated = await projectApi.updateProject(project.id, {
                  properties: { ...project.properties, dictionary_words: merged } as any,
                });
                setCurrentProject(updated);
              } catch (err) {
                console.warn('Project dictionary migration save failed', err);
              }
            }
            if (c._enabledGlobalDicts === undefined) {
              // Legacy script (saved before this feature) — auto-enable "Personal"
              // if it exists, so users who had the old global custom dictionary keep
              // those words recognized.
              const lib = useEditorStore.getState().customDictionaries;
              spellChecker.setEnabledGlobalDicts(lib['Personal'] ? ['Personal'] : []);
            } else {
              const enabledGlobals = parseAttr(c._enabledGlobalDicts);
              spellChecker.setEnabledGlobalDicts(enabledGlobals as string[]);
            }
            // Per-script project-dictionary toggle. Default to enabled (back-compat).
            spellChecker.setProjectDictionaryEnabled(
              typeof c._projectDictEnabled === 'boolean' ? c._projectDictEnabled : true,
            );
            // Per-script enabled-languages. Default to built-in only.
            const langs = parseAttr(c._enabledLanguages);
            spellChecker.beginDocument(
              langs.length > 0 ? (langs as string[]) : [BUILTIN_LANGUAGE],
            );
            // Restore per-document ignored grammar rules / occurrences
            const grammarRules = parseAttr(c._ignoredGrammarRules);
            grammarIgnore.setIgnoredRules(grammarRules as string[]);
            const grammarOnce = parseAttr(c._ignoredGrammarOnce);
            grammarIgnore.setIgnoredOnce(grammarOnce as string[]);
            // Restore per-document spell/grammar check toggles (default off)
            store.setSpellCheckEnabled(c._spellCheckEnabled === true);
            store.setGrammarCheckEnabled(c._grammarCheckEnabled === true);
            // Restore per-document page layout (header/footer, margins)
            if (c._pageLayout && typeof c._pageLayout === 'object') {
              store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT, ...(c._pageLayout as Record<string, unknown>) });
            }
            // Scene-heading spacing: a script written before the two-line
            // standard opens on the spacing it was composed against, and is
            // offered the change once (issue #76).
            store.setSceneHeadingSpaceBefore(resolveSceneHeadingSpaceBefore(c));
            setSceneSpacingPrompt(predatesStandardSceneSpacing(c));
          }
        }

        setDocumentTitle(scriptResp.meta.title);
        useEditorStore.getState().setSaveStatus('idle');
        lastSavedJsonRef.current = '';
        requestAnimationFrame(() => updateScenes());
        if (!isHistoryMode) useProjectFindStore.getState().scriptLoaded(urlScriptId);
        // What was just opened is what is saved. Take that as the baseline once
        // the editor has settled (plugins may still adjust the document this
        // frame), so opening, reloading or restoring a script with no edits
        // neither writes it back on the next auto-save — bumping its modified
        // date — nor makes the browser ask "Leave site?" on the way out.
        if (!isHistoryMode) {
          requestAnimationFrame(() => {
            try {
              if (editor.isDestroyed || scriptSwitchingRef.current) return;
              if (loadedScriptRef.current !== loadKey) return;
              if (hasEditsSinceLoad(editor)) return;
              if (useEditorStore.getState().saveStatus !== 'idle') return;
              const settled = buildSaveContent();
              if (settled) lastSavedJsonRef.current = JSON.stringify(settled);
            } catch (baselineErr) {
              // Without a baseline the next auto-save simply writes once more.
              console.warn('[load] could not record the saved baseline:', baselineErr);
            }
          });
        }
        // Snapshot the script we just opened; see handleOpenFile. History mode
        // is read-only and must never write a backup of an old version.
        if (!isHistoryMode) useBackupStatusStore.getState().noteDocumentOpened();
      } catch (err) {
        console.error('Failed to load script:', err);
        if (urlScriptId) useProjectFindStore.getState().dropLanding(urlScriptId);
        const errMsg = err instanceof Error ? err.message : String(err);
        // From the error's status or its library's "not found", never a "404"
        // somewhere in the message — see utils/notFound.
        const missing = isNotFoundError(err);
        // It is gone (deleted here or on another device): stop offering it as
        // the script to reopen, or the start screen sends us straight back.
        // An old version that is missing says nothing about the script itself.
        if (missing && urlProjectId && urlScriptId && !(isHistoryMode && projectLoaded)) {
          forgetLastSessionFor(urlProjectId, urlScriptId);
        }
        if (missing) {
          // Say so plainly rather than showing the internal id, and leave the
          // dead route: for the project view when only the script is gone.
          showToast(tg('editor:toast.scriptNotFound'), 'error');
          navigate(projectLoaded && urlProjectId ? `/project/${urlProjectId}` : '/', { replace: true });
        } else {
          showToast(tg('editor:toast.loadScriptFailed', { error: errMsg }), 'error');
        }
      } finally {
        scriptSwitchingRef.current = false;
      }
    })();
  }, [editor, urlProjectId, urlScriptId, urlCommitHash, isHistoryMode, collabMode, collabUserName, currentScriptId, switchCollabDocument, setCurrentProject, setCurrentScriptId, setDocumentTitle, updateScenes, scriptReloadKey, navigate, buildSaveContent]);

  const handleCloudConflict = async (choice: 'cloud' | 'device' | 'merged', merged?: Record<string, unknown>,
    confirmed = false): Promise<boolean> => {
    if (!editor || !currentProject || !currentScriptId || scriptSwitchingRef.current) return false;
    const key = choice === 'cloud' ? 'toolbar:status.save.cloudUseConfirm' : 'toolbar:status.save.cloudUploadConfirm';
    if (!confirmed && !(await confirmAction(tg(key)))) return false;

    const content = choice === 'merged' ? merged : buildSaveContent();
    if (choice !== 'cloud' && !content) return false;
    const projectId = currentProject.id;
    const scriptId = currentScriptId;
    const wasEditable = editor.isEditable;
    scriptSwitchingRef.current = true;
    setResolvingCloudConflict(true);
    editor.setEditable(false, false);
    let reloading = false;
    try {
      const outcome = await resolveOfflineCloudConflict(projectId, scriptId, choice, content);
      const current = useProjectStore.getState();
      if (current.currentProject?.id !== projectId || current.currentScriptId !== scriptId) return true;
      if (choice === 'device') {
        lastSavedJsonRef.current = JSON.stringify(content);
        lastSavedNonEmptyRef.current = docHasAnyText(content);
        useEditorStore.getState().setSaveStatus('saved');
      } else if (outcome === 'removed') {
        // Discard was explicitly confirmed. Suppress the outgoing save of this copy,
        // and drop the crash-recovery copy, or the discarded text is offered back
        // as "unsaved changes" the next time a screenplay opens.
        lastSavedJsonRef.current = JSON.stringify(content);
        clearSessionDoc();
        clearRecoverySnapshot();
        setCurrentScriptId(null);
        setCurrentProject(null);
        navigate('/projects', { replace: true });
      } else {
        // The cloud version, or the merge just queued: load it into the editor.
        // The editor's own copy must not be autosaved over it on the way out.
        if (choice === 'merged') lastSavedJsonRef.current = JSON.stringify(buildSaveContent());
        reloading = true;
        current.triggerScriptReload();
        if (choice === 'merged') showToast(tg('projects:merge.mergedToast'), 'success');
      }
      return true;
    } catch (error) {
      console.warn('[cloud] could not settle the conflict:', error);
      if (confirmed) throw error;
      showToast(error instanceof Error ? error.message : tg('toolbar:status.save.cloudProblem'), 'error');
      return false;
    } finally {
      if (!reloading) scriptSwitchingRef.current = false;
      if (!editor.isDestroyed && wasEditable) editor.setEditable(true, false);
      setResolvingCloudConflict(false);
    }
  };

  /** Open the merge dialog: this editor's text against the cloud's newer copy. */
  const openCloudMerge = async () => {
    if (!editor || !currentProject || !currentScriptId || scriptSwitchingRef.current) return;
    const projectId = currentProject.id;
    const scriptId = currentScriptId;
    setResolvingCloudConflict(true);
    try {
      const copies = await readOfflineCloudMerge(projectId, scriptId);
      const device = buildSaveContent() ?? copies.device;
      const current = useProjectStore.getState();
      if (current.currentProject?.id !== projectId || current.currentScriptId !== scriptId) return;
      setCloudMerge({ ...copies, device, projectId, scriptId });
    } catch (error) {
      console.error('[cloud] could not open the merge:', error);
      showToast(error instanceof Error ? error.message : tg('projects:merge.loadFailed'), 'error');
    } finally {
      setResolvingCloudConflict(false);
    }
  };

  const settleCloudMerge = async (outcome: MergeOutcome) => {
    const done = await handleCloudConflict(outcome.kind, outcome.kind === 'merged' ? outcome.content : undefined, true);
    if (done) setCloudMerge(null);
  };

  // --- Sync orphaned marks: runs ONCE after editor is ready, not on every doc change ---
  const orphanSyncDone = useRef(false);
  useEffect(() => {
    if (!editor || orphanSyncDone.current) return;
    const timer = setTimeout(() => {
      orphanSyncDone.current = true;
      const store = useEditorStore.getState();
      const noteMarkType = editor.schema.marks.scriptNote;
      const tagMarkType = editor.schema.marks.productionTag;
      const noteIds = new Set(store.notes.map((n) => n.id));
      const tagIds = new Set(store.tags.map((t) => t.id));
      const orphanedNotes: { noteId: string; text: string; elementType: string }[] = [];
      const orphanedTags: { tagId: string; categoryId: string; color: string; text: string; elementType: string }[] = [];

      editor.state.doc.descendants((node) => {
        if (!node.isText) return;
        for (const mark of node.marks) {
          if (noteMarkType && mark.type === noteMarkType) {
            const id = mark.attrs.noteId as string;
            if (id && !noteIds.has(id)) {
              orphanedNotes.push({ noteId: id, text: node.textContent.slice(0, 80), elementType: 'action' });
              noteIds.add(id);
            }
          }
          if (tagMarkType && mark.type === tagMarkType) {
            const id = mark.attrs.tagId as string;
            if (id && !tagIds.has(id)) {
              orphanedTags.push({
                tagId: id,
                categoryId: (mark.attrs.categoryId as string) || 'props',
                color: (mark.attrs.color as string) || '#9370DB',
                text: node.textContent.slice(0, 80),
                elementType: 'action',
              });
              tagIds.add(id);
            }
          }
        }
      });

      if (orphanedNotes.length > 0) {
        store.setNotes([...store.notes, ...orphanedNotes.map((o) => ({
          id: o.noteId, content: '', anchorText: o.text, elementType: o.elementType,
          contextLabel: '', color: 'Yellow' as const, createdAt: new Date().toISOString(), sceneId: null,
        }))]);
      }
      // Clear highlights an older bug left on top of notes and tags. Done here
      // because this already runs once, after the document has settled.
      const swept = sweepStrayNoteHighlights(editor);
      if (swept > 0) {
        console.info(`[notes] cleared ${swept} stray highlight(s) left over an annotation`);
      }

      if (orphanedTags.length > 0) {
        store.setTags([...store.tags, ...orphanedTags.map((o) => ({
          id: o.tagId, categoryId: o.categoryId, name: o.text, text: o.text, notes: '',
          sceneId: null, elementType: o.elementType, createdAt: new Date().toISOString(),
        }))]);
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [editor]);

  // --- Scroll → current page tracking ---
  // ov.top is in the page's unscaled coordinate system; pageRect/containerRect
  // are in viewport (scaled) space, so ov.top must be multiplied by the zoom
  // scale before mixing with rect deltas.
  const handleScroll = useCallback(() => {
    if (!editorMainRef.current || !pageRef.current) return;
    if (pendingCurrentPageRef.current !== null) {
      setCurrentPage(pendingCurrentPageRef.current);
      pendingCurrentPageRef.current = null;
      return;
    }
    const containerTop = editorMainRef.current.getBoundingClientRect().top;
    const pageTop = pageRef.current.getBoundingClientRect().top;
    const scale = (zoomLevelRef.current || 100) / 100;
    let page = 1;
    for (const ov of overlays) {
      if (pageTop + ov.top * scale - containerTop < 50) page = ov.pageNumber;
    }
    // At the end of the document the last page is on screen even when its
    // break cannot reach the top: Speed has no page gap to scroll through, so
    // a short last page can stay 30-60px below the top at the maximum scroll.
    const el = editorMainRef.current;
    if (overlays.length > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
      page = overlays[overlays.length - 1].pageNumber;
    }
    setCurrentPage(page);
  }, [overlays, setCurrentPage]);

  useEffect(() => {
    const el = editorMainRef.current;
    if (!el) return;
    el.addEventListener('scroll', handleScroll, { passive: true });
    // Re-read the page whenever the breaks are remeasured, not only on the next
    // scroll. In the phone view a zoom reflows the text: the scroll that keeps
    // the writer's place fires while the breaks are still where the old zoom
    // put them, so the status bar showed a page the screen was not on (#156).
    handleScroll();
    return () => el.removeEventListener('scroll', handleScroll);
  }, [handleScroll]);

  // --- Go to page ---
  // Jump instantly: smooth-scrolling thousands of pixels on a long screenplay
  // takes seconds. ov.top is unscaled, so multiply by zoom scale to land on
  // the correct page when zoom != 100%. ov.top sits at the top of the page
  // separator block (previous page's bottom margin + gap + new page's top
  // margin). Skip past the previous-page bottom margin and the 40px visual
  // gap so the new page (with its header line at the top) lands flush with
  // the viewport top — not flush with the start of the body content, which
  // would hide the page header and look like we'd overshot.
  const handleGoToPage = useCallback((page: number) => {
    if (!editorMainRef.current || !pageRef.current) return;
    if (page <= 1) {
      pendingCurrentPageRef.current = null;
      setCurrentPage(1);
      editorMainRef.current.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    const ov = overlays.find(o => o.pageNumber === page);
    if (ov) {
      // Name the page now, and let the first scroll event consume the request
      // instead of recomputing it from the 50px threshold.
      pendingCurrentPageRef.current = page;
      setCurrentPage(page);
      const pageRect = pageRef.current.getBoundingClientRect();
      const containerRect = editorMainRef.current.getBoundingClientRect();
      const scale = (zoomLevelRef.current || 100) / 100;
      // Speed view has no page gap to step over: the break's element is
      // already a point in the one continuous sheet.
      if (speedView) {
        const scrollTo = editorMainRef.current.scrollTop + (pageRect.top + ov.top * scale - containerRect.top);
        editorMainRef.current.scrollTo({ top: Math.max(0, scrollTo), behavior: 'auto' });
        return;
      }
      const layout = pageLayoutRef.current;
      const bottomMarginPx = (layout.bottomMargin / 72) * 96;
      const pageTopOffset = ov.top + bottomMarginPx + PAGE_GAP_PX;
      const scrollTo = editorMainRef.current.scrollTop + (pageRect.top + pageTopOffset * scale - containerRect.top);
      editorMainRef.current.scrollTo({ top: scrollTo, behavior: 'auto' });
    }
  }, [overlays, speedView, setCurrentPage]);

  // Wire up the picker trigger
  showPickerRef.current = useCallback((defaultType: ElementType, availableTypes?: ElementType[]) => {
    if (!editor) return;
    // Use requestAnimationFrame so the DOM has settled after the split
    requestAnimationFrame(() => {
      if (!editor.view) return;
      const { from, $from } = editor.state.selection;
      const coords = editor.view.coordsAtPos(from);
      setPickerState({
        visible: true,
        position: { top: coords.bottom + 4, left: coords.left },
        defaultType,
        availableTypes,
        blankLine: isBlankBlock($from.parent),
        avCell: isInAvCell(editor.state),
      });
    });
  }, [editor]);

  // Open the handwriting panel when the Edit menu or the touch context menu
  // asks for it. Asking again while it is open is a no-op rather than a reset:
  // the panel already follows the selection, so there is nothing to re-capture.
  React.useEffect(() => {
    if (!editor) return;
    const onRequest = () => {
      setScribbleOpen(true);
      setScribbleActivation(value => value + 1);
    };
    window.addEventListener(HANDWRITING_EVENT, onRequest);
    return () => window.removeEventListener(HANDWRITING_EVENT, onRequest);
  }, [editor]);

  // The "menu was refused here" marker only holds for the line it was refused
  // on: step away and Enter offers the menu again, exactly as it did before.
  React.useEffect(() => {
    if (!editor) return;
    const onSelection = () => {
      if (pickerDismissedAtRef.current === null) return;
      const { $from } = editor.state.selection;
      if ($from.depth === 0 || $from.before($from.depth) !== pickerDismissedAtRef.current) {
        pickerDismissedAtRef.current = null;
      }
    };
    editor.on('selectionUpdate', onSelection);
    return () => { editor.off('selectionUpdate', onSelection); };
  }, [editor]);

  // Adds one blank line at the caret. With no argument it keeps the element
  // type the writer already has, except where a plain Action is the right
  // neutral spacer; `typeId` is the writer naming the type outright, which the
  // element menu does when the row picked is the one the line is already on.
  insertBlankLineRef.current = useCallback((typeId?: string) => {
    if (!editor) return;
    pickerDismissedAtRef.current = null;
    const node = editor.state.selection.$from.parent;
    const blankType = typeId ?? blankLineTypeFor(node.type.name, isInAvCell(editor.state));
    // setNode is not optional. `splitBlock` gives the new node the schema's
    // default block type whenever the caret sits at the end of a block — always
    // true on a blank one — and this document's default is `sceneHeading`.
    const chain = editor.chain().focus().splitBlock();
    if (editor.schema.nodes[blankType]) {
      // A customElement carries its identity in attrs, which the split drops.
      chain.setNode(blankType, blankType === 'customElement' ? { ...node.attrs } : undefined);
    } else {
      // An id that exists only as a template rule — same wrapper the menu uses.
      const rule = useFormattingTemplateStore.getState().getActiveTemplate().rules[blankType];
      if (!rule) return;
      chain.setNode('customElement', { customTypeId: blankType, customLabel: rule.label });
    }
    chain.run();
  }, [editor]);

  // The element menu, asked for from outside the editor. Opening it on a line
  // with text is allowed — it is then an ordinary type chooser.
  openElementMenuRef.current = useCallback(() => {
    if (!editor || pickerVisibleRef.current) return;
    const node = editor.state.selection.$from.parent;
    if (!node.isTextblock) return;
    const type = node.type.name === 'customElement'
      ? (node.attrs?.customTypeId || node.type.name)
      : node.type.name;
    showPickerRef.current(type as ElementType);
  }, [editor]);

  React.useEffect(() => {
    const onRequest = () => openElementMenuRef.current();
    const onKey = (e: KeyboardEvent) => {
      const spec = useSettingsStore.getState().elementMenuShortcut;
      if (!spec || !matchesShortcut(e, spec)) return;
      // Only when the writer is actually in the script — the same keys may
      // mean something else in a dialog or a side panel.
      if (!editor?.isFocused) return;
      e.preventDefault();
      openElementMenuRef.current();
    };
    window.addEventListener(ELEMENT_MENU_EVENT, onRequest);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(ELEMENT_MENU_EVENT, onRequest);
      document.removeEventListener('keydown', onKey);
    };
  }, [editor]);

  // Macro shortcuts (Settings → Macros). Same rules as the element menu
  // shortcut above, and a key the editor has already handled — bold, an
  // element shortcut — keeps its own meaning.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !editor?.isFocused || !editor.isEditable) return;
      const macro = macroForEvent(e, useSettingsStore.getState().macros);
      if (!macro) return;
      e.preventDefault();
      insertMacro(editor, macro);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editor]);

  // Bridge: let the AvKeymap extension surface the same element picker,
  // restricted to what this column accepts. The keymap knows the side; the
  // template — which only exists out here — decides what that means.
  React.useEffect(() => {
    registerAvCellPicker((defaultType, side) => {
      const template = useFormattingTemplateStore.getState().getActiveTemplate();
      const types = avCellElementRules(template, side, defaultType).map(r => r.id as ElementType);
      showPickerRef.current(defaultType as ElementType, types);
    });
    return () => registerAvCellPicker(null);
  }, []);

  const handlePickerSelect = useCallback((type: ElementType) => {
    if (!editor) return;
    pickerDismissedAtRef.current = null;
    setPickerState(s => ({ ...s, visible: false }));

    // "AV Columns" is not a paragraph type — it inserts a two-column body.
    // It rides in the element menu because that is where a writer goes to ask
    // "what is this line?", and a template that offers it has said the format
    // may contain one. `insertAvRow` places it: beside the current line, never
    // through it, and joined to an adjacent body rather than stacked on it.
    if (type === AV_BLOCK_RULE_ID) {
      editor.chain().focus().insertAvRow('below').run();
      return;
    }

    // On a blank line, picking the type that line already has cannot mean
    // "convert it" — it would be a no-op, and it is the row a writer lands on
    // most, since the list is ordered current-type first. Read it the only way
    // it makes sense: one more line of this element (issue #100). On a line
    // with text, the same pick really is a no-op, and is left as one.
    const node = editor.state.selection.$from.parent;
    const currentId = node.type.name === 'customElement'
      ? ((node.attrs?.customTypeId as string) || 'customElement')
      : node.type.name;
    if (type === currentId && isBlankBlock(node)) {
      insertBlankLineRef.current(type);
      return;
    }

    // setNode works for any real schema node (built-in screenplay elements as
    // well as the AV inner types avPara/avShot/avDirection). Custom-id elements
    // declared only in template rules go through the customElement wrapper.
    if (editor.schema.nodes[type]) {
      editor.chain().focus().setNode(type).run();
    } else {
      const tpl = useFormattingTemplateStore.getState().getActiveTemplate();
      const rule = tpl.rules[type];
      if (rule) {
        editor.chain().focus().setNode('customElement', {
          customTypeId: type,
          customLabel: rule.label,
        }).run();
      }
    }
  }, [editor]);

  const handlePickerInsertLine = useCallback(() => {
    setPickerState(s => ({ ...s, visible: false }));
    insertBlankLineRef.current();
  }, []);

  const handlePickerInsertAvRow = useCallback(() => {
    setPickerState(s => ({ ...s, visible: false }));
    editor?.chain().focus().insertAvRow('below').run();
  }, [editor]);

  const handlePickerDismiss = useCallback(() => {
    setPickerState(s => ({ ...s, visible: false }));
    if (editor) {
      const { $from } = editor.state.selection;
      pickerDismissedAtRef.current = $from.depth === 0 ? null : $from.before($from.depth);
    }
    // Re-focus editor
    editor?.commands.focus();
  }, [editor]);

  /** Loads a stored script into this window. Guarded by handleOpenFile. */
  const openScriptInThisWindow = useCallback(
    async (
      projectId: string,
      project: import('../services/api').ProjectInfo,
      scriptId: string,
      scriptTitle: string,
      source: OpenSource = 'local',
    ) => {
      if (!editor) {
        console.error('Editor not available');
        return;
      }
      // Cloud files must be tagged before the load so scriptApi routes reads
      // and subsequent saves to cloudApi rather than the local SQLite.
      if (source === 'cloud') markCloudScript(projectId, scriptId);

      // Host switching documents during collab
      if (collabMode && isCollabHost) {
        await switchCollabDocument(projectId, scriptId);
        return;
      }

      clearTrackChanges();
      scriptSwitchingRef.current = true;
      spellChecker.beginDocument();
      try {
        // Flush unsaved changes to the CURRENT script before switching —
        // unless auto-save is off, in which case File → Open has already
        // asked, and "Discard" has to mean discard.
        if (currentProject && currentScriptId && autoSaveAppliesToOpenDocument(useSettingsStore.getState(), false)) {
          const pendingContent = buildSaveContent();
          if (pendingContent) {
            const pendingJson = JSON.stringify(pendingContent);
            if (pendingJson !== lastSavedJsonRef.current) {
              lastSavedJsonRef.current = pendingJson;
              try {
                await scriptApi.saveScript(currentProject.id, currentScriptId, { content: pendingContent });
              } catch (err) {
                // The script went live since it was opened: keep these edits
                // beside it rather than lose them on the way out.
                if (isScriptLiveError(err)) {
                  await keepEditsBeside(currentProject.id, useEditorStore.getState().documentTitle, pendingContent);
                } else {
                  console.warn('[load] Could not save the previous script before switching:', err);
                }
              }
            }
          }
        }

        const linkedPath = await syncLinkedFileBeforeOpen(projectId, scriptId, scriptTitle);
        useLinkedFileStore.getState().setOpenScriptFile(linkedPath ? { scriptId, path: linkedPath } : null);
        const scriptResp = await scriptApi.getScript(projectId, scriptId);
        const content = scriptResp.content as Record<string, unknown> | null;

        // Switch the project context first so the dictionary-words save effect
        // sees the new project before any spellChecker.setProjectWords() fires.
        setCurrentProject(project);
        setCurrentScriptId(scriptId);
        // Opening a project script clears any prior "imported file" notice.
        useEditorStore.getState().setImportedSource(null);
        // Before setContent, so the load is not marked as a revision.
        restoreRevisionState(content);

        try {
          if (content && typeof content === 'object' && 'type' in content && content.type === 'doc') {
                  editor.commands.setContent(stripSaveMetadata(content).pmDoc);
          } else if (content && typeof content === 'object' && Object.keys(content).length > 0) {
                  editor.commands.setContent(content);
          } else {
                  editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] });
          }
        } catch (setErr) {
          console.error('setContent failed, using blank doc:', setErr);
          showToast(tg('editor:toast.renderFailed', { error: setErr instanceof Error ? setErr.message : String(setErr) }), 'error');
              editor.commands.setContent({ type: 'doc', content: [{ type: 'action', content: [] }] });
        }
        clearEditorHistory(editor);

        // Restore metadata from top-level content keys
        const store = useEditorStore.getState();
        // Clear all per-file metadata first
        store.setCharacterProfiles([]);
        store.setCharacterRelationships([]);
        restoreSceneNumbering(content as Record<string, unknown> | null);
        store.setNotes([]);
        store.setGeneralNotes([]);
        store.setTags([]);
        store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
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
        store.setVisualBoards([]);
        store.setProductionContacts([]);
        store.setHouseStyle(null);
        store.setSceneFieldSetup(null);
        store.setDismissedTagSuggestions([]);
        store.setDraftTree(readDraftTree(content));
        store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT });
        store.setScriptProfile(normalizeScriptProfile((content as Record<string, unknown> | null | undefined)?._scriptProfile));
        usePluginDataStore.getState().setAll(normalizePluginData((content as Record<string, unknown> | null | undefined)?._pluginData));
        // Default per-doc spell/grammar to off; the block below overrides
        // from the loaded content if the user had enabled them previously.
        store.setSpellCheckEnabled(false);
        store.setGrammarCheckEnabled(false);
        const parseAttr2 = (val: unknown): unknown[] => {
          if (typeof val === 'string') { try { const p = JSON.parse(val); return Array.isArray(p) ? p : []; } catch { return []; } }
          if (Array.isArray(val)) return val;
          return [];
        };
        if (content) {
          const c = content as Record<string, unknown>;
          const notes2 = parseAttr2(c._notes);
          if (notes2.length > 0) store.setNotes(notes2 as import('../stores/editorStore').NoteInfo[]);
          const gNotes2 = parseAttr2(c._generalNotes);
          if (gNotes2.length > 0) store.setGeneralNotes(gNotes2 as import('../stores/editorStore').GeneralNote[]);
          const tags2 = parseAttr2(c._tags);
          if (tags2.length > 0) store.setTags(tags2 as import('../stores/editorStore').TagItem[]);
          const tagCats2 = parseAttr2(c._tagCategories);
          if (tagCats2.length > 0) store.setTagCategories(tagCats2 as import('../stores/editorStore').TagCategory[]);
          const profiles2 = parseAttr2(c._characterProfiles);
          if (profiles2.length > 0) {
            for (const prof of profiles2 as Record<string, unknown>[]) {
              if (prof.name && typeof prof.name === 'string') {
                store.upsertCharacterProfile(prof.name, savedProfileFields(prof));
              }
            }
          }
          const rels2 = parseAttr2(c._characterRelationships);
          if (rels2.length > 0) {
            store.setCharacterRelationships(rels2 as import('../stores/editorStore').CharacterRelationship[]);
          }
          const beatsArr2 = parseAttr2(c._beats);
          store.setBeats(beatsArr2 as import('../stores/editorStore').BeatInfo[]);
          const beatCols2 = parseAttr2(c._beatColumns);
          store.setBeatColumns(beatCols2 as import('../stores/editorStore').BeatColumn[]);
          store.setPlotlines(parseAttr2(c._plotlines) as import('../utils/plotlines').Plotline[]);
          store.setShootingSchedule(parseAttr2(c._shootingSchedule));
          store.setScheduleBaseline(c._scheduleBaseline);
          store.setBudget(c._budget);
          store.setShootLog(c._shootLog);
          store.setMusicCueSheet(c._musicCueSheet);
          store.setPromptBook(c._promptBook);
          store.setDistribution(c._distribution);
          store.setRights(c._rights);
          store.setLineNotes(c._lineNotes);
          store.setSelfCheck(c._selfCheck);
          store.setVisualBoards(parseAttr2(c._visualBoards));
          store.setProductionContacts(parseAttr2(c._productionContacts));
          store.setHouseStyle(c._houseStyle);
          store.setSceneFieldSetup(c._sceneFields ?? null);
          store.setSavedSceneFilters(c._sceneFilters);
          store.setDismissedTagSuggestions(c._dismissedTagSuggestions);
          // Restore per-document template
          useFormattingTemplateStore.getState().restoreDocumentTemplate(c._templateId, c._templateSnapshot);
          useEditorStore.setState({ sourceFidelity: readSourceFidelity(c._sourceFidelity) });
          // Restore per-document page layout (header/footer, margins)
          if (c._pageLayout && typeof c._pageLayout === 'object') {
            store.setPageLayout({ ...DEFAULT_PAGE_LAYOUT, ...(c._pageLayout as Record<string, unknown>) });
          }
          // Scene-heading spacing: a script written before the two-line
          // standard opens on the spacing it was composed against, and is
          // offered the change once (issue #76).
          store.setSceneHeadingSpaceBefore(resolveSceneHeadingSpaceBefore(c));
          setSceneSpacingPrompt(predatesStandardSceneSpacing(c));
          // Restore per-document spell/grammar check toggles
          store.setSpellCheckEnabled(c._spellCheckEnabled === true);
          store.setGrammarCheckEnabled(c._grammarCheckEnabled === true);
          // Per-script project-dictionary toggle (default on).
          spellChecker.setProjectDictionaryEnabled(
            typeof c._projectDictEnabled === 'boolean' ? c._projectDictEnabled : true,
          );
          // Per-script enabled-languages (default: built-in only).
          const langs2 = parseAttr2(c._enabledLanguages);
          spellChecker.beginDocument(
            langs2.length > 0 ? (langs2 as string[]) : [BUILTIN_LANGUAGE],
          );
          // Enabled global dictionaries.
          if (c._enabledGlobalDicts === undefined) {
            const lib = useEditorStore.getState().customDictionaries;
            spellChecker.setEnabledGlobalDicts(lib['Personal'] ? ['Personal'] : []);
          } else {
            const enabledGlobals2 = parseAttr2(c._enabledGlobalDicts);
            spellChecker.setEnabledGlobalDicts(enabledGlobals2 as string[]);
          }
          // Ignored-words / ignored-once carry per document.
          spellChecker.setIgnoredWords(parseAttr2(c._ignoredWords) as string[]);
          spellChecker.setIgnoredOnce(parseAttr2(c._ignoredOnce) as string[]);
          // Project dictionary: project entity is source of truth; merge with
          // legacy per-script `_customDictWords` for back-compat.
          const scriptDict2 = (parseAttr2(c._customDictWords) as string[]).map(String);
          const projDict2 = ((project.properties?.dictionary_words ?? []) as string[]).map(String);
          const merged2 = new Set<string>();
          for (const w of projDict2) if (typeof w === 'string') merged2.add(w.toLowerCase());
          for (const w of scriptDict2) if (typeof w === 'string') merged2.add(w.toLowerCase());
          const mergedArr2 = [...merged2].sort();
          spellChecker.setProjectWords(mergedArr2);
          const needsMigration2 =
            scriptDict2.length > 0 &&
            JSON.stringify(mergedArr2) !== JSON.stringify([...projDict2].sort());
          if (needsMigration2) {
            try {
              const updated = await projectApi.updateProject(project.id, {
                properties: { ...project.properties, dictionary_words: mergedArr2 } as any,
              });
              setCurrentProject(updated);
            } catch (err) {
              console.warn('Project dictionary migration save failed (open-file path)', err);
            }
          }
        }
        setDocumentTitle(scriptTitle);
        requestAnimationFrame(() => updateScenes());
        useProjectFindStore.getState().scriptLoaded(scriptId);
        // Back the newly opened script up right away rather than leaving it
        // unprotected until the next interval tick.
        useBackupStatusStore.getState().noteDocumentOpened();
      } catch (err) {
        console.error('Failed to open script:', err);
        showToast(tg('editor:toast.openScriptFailed'), 'error');
      } finally {
        scriptSwitchingRef.current = false;
      }
    },
    [editor, collabMode, collabUserName, switchCollabDocument, setCurrentProject, setCurrentScriptId, setDocumentTitle, updateScenes, currentProject, currentScriptId, buildSaveContent, markCloudScript],
  );

  /**
   * Open a stored script, unless another window already has it.
   *
   * The check happens before the load rather than after, so a duplicate is
   * never put on screen and then taken away again — being shown a screenplay
   * and immediately asked whether you meant to open it reads as if opening it
   * caused the problem.
   */
  const handleOpenFile = useCallback(
    async (
      projectId: string,
      project: import('../services/api').ProjectInfo,
      scriptId: string,
      scriptTitle: string,
      source: OpenSource = 'local',
    ) => {
      setOpenFileOpen(false);
      await guardOpen(documentKey(projectId, scriptId, null), scriptTitle, () =>
        openScriptInThisWindow(projectId, project, scriptId, scriptTitle, source),
      );
    },
    [guardOpen, openScriptInThisWindow, setOpenFileOpen],
  );

  // Find in Every Script, over the open script: a hit in it is gone to as it
  // is; one in another script opens that script first, as File › Open does.
  const projectFindOpen = useProjectFindStore((s) => s.open);
  const canFindInProject = !isHistoryMode && !isCollabGuest && !!currentProject && !!currentScriptId;
  const handleOpenFoundScript = (script: import('../services/api').ScriptMeta, landing: FindLanding) => {
    if (!currentProject) return;
    if (script.id === currentScriptId) {
      useProjectFindStore.getState().setLanding({ ...landing, ready: true });
      return;
    }
    const { setLanding, dropLanding } = useProjectFindStore.getState();
    const project = currentProject;
    void leaveEditorScreen(() => {
      if (!collabMode && opensLive(project.id, script)) {
        setLanding(landing);
        void openLiveScript(project.id, script.id, navigate).then((joined) => { if (!joined) dropLanding(script.id); });
        return;
      }
      // The hit waits only once the script is on its way: Cancel, there or in
      // the question about another window, leaves none behind.
      void guardOpen(documentKey(project.id, script.id, null), script.title, async () => {
        setLanding(landing);
        await openScriptInThisWindow(project.id, project, script.id, script.title, isCloudScript(project.id, script.id) ? 'cloud' : 'local');
        if (useProjectStore.getState().currentScriptId !== script.id) dropLanding(script.id);
      });
    });
  };
  // Leaving the script by any other way (Back, another script) closes the
  // dialog, which would otherwise come up again over the next one.
  useEffect(() => () => useProjectFindStore.getState().setOpen(false), [urlScriptId, currentScriptId]);
  // A live script's text comes with its session, not from the loads above.
  useEffect(() => {
    if (collabMode && currentScriptId && collabConnectionState === 'synced') useProjectFindStore.getState().scriptLoaded(currentScriptId);
  }, [collabMode, collabConnectionState, currentScriptId]);

  // File › Open's links to Manage Projects. Through the leave guard, like the
  // menu's own Manage Projects…, so unsaved work is saved or asked about first.
  const handleOpenFileManageProjects = useCallback((source: OpenSource) => {
    setOpenFileOpen(false);
    // Land on the tab the writer was browsing, not whichever one was last used.
    try { localStorage.setItem('opendraft:projectSource', source); } catch { /* private mode */ }
    void leaveEditorScreen(() => navigate('/projects'));
  }, [navigate, setOpenFileOpen]);

  const handleOpenFileManageProject = useCallback(
    (project: import('../services/api').ProjectInfo, source: OpenSource) => {
      setOpenFileOpen(false);
      // ProjectView routes its reads by this marker; a cloud project reached
      // from here, without the Projects list having listed it, needs it set.
      if (source === 'cloud') useProjectStore.getState().markCloudProject(project.id);
      try { localStorage.setItem('opendraft:projectSource', source); } catch { /* private mode */ }
      // No `from`: the entry behind is the editor, not the Projects list, so
      // the project's back control must replace to /projects, not pop.
      void leaveEditorScreen(() => navigate(`/project/${project.id}`));
    },
    [navigate, setOpenFileOpen],
  );

  const handleWelcomeChoice = useCallback(async (choice: WelcomeChoice) => {
    setShowWelcome(false);
    localStorage.setItem('opendraft:welcomed', 'true');

    if (choice === 'sample') {
      const sample = getSampleScript('thriller');
      applySampleMetadataToStores(sample);
      editor?.commands.setContent(sample.doc, true);
      if (editor) {
        clearEditorHistory(editor);
        updateScenes();
      }
    } else if (choice === 'import') {
      if (!editor) return;
      try {
        const { openTextOrBinaryFile } = await import('../utils/fileOps');
        const result = await openTextOrBinaryFile(importFilters(), binaryImportExtensions());
        if (!result) return;

        const { name } = result;
        const imported = await parseScreenplayImport(name, result.bytes ?? result.text ?? '');

  
        editor.commands.setContent(imported.doc, true);
        clearEditorHistory(editor);
        const scriptTitle = imported.title || name.replace(/\.\w+$/, '') || 'Untitled';
        useEditorStore.getState().setDocumentTitle(scriptTitle);
        useEditorStore.getState().setImportedSource({ name, format: imported.formatLabel });
        for (const w of imported.warnings) console.warn('[Import]', w);
      } catch (err) {
        if (isImportCancelled(err)) return;
        console.error('Import failed:', err);
        showToast(tg('editor:toast.importFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
      }
    }
    // 'blank' — editor already has empty content, nothing to do
  }, [editor]);

  // ── File association: open files passed by the OS ──────────────────────
  const handleExternalFile = useCallback(async (filePath: string) => {
    if (!editor) {
      console.warn('[file-assoc] editor not ready, ignoring:', filePath);
      showToast(tg('editor:toast.editorNotReady'), 'error');
      return;
    }
    console.log('[file-assoc] opening:', filePath);
    try {
      const { invoke } = await import('@tauri-apps/api/core');

      let text: string | null = null;
      let bytes: ArrayBuffer | null = null;
      let filename: string;

      if (filePath.startsWith('content://')) {
        // Android content URI — read via ContentResolver (JNI), as bytes.
        // Reading as text would decode the file through UTF-8 and destroy an
        // archive, which is why opening a .fadein from a file manager used to
        // fail. The extension is only known once the provider reports the
        // display name, so decode to text afterwards for the text formats.
        console.log('[file-assoc] reading content URI via JNI...');
        const { readContentUriBytes } = await import('../utils/fileOps');
        const result = await readContentUriBytes(filePath);
        filename = result.name;
        const buffer = result.bytes;
        if (isBinaryImportExtension(extensionOf(filename))) {
          bytes = buffer;
          console.log('[file-assoc] content URI read', buffer.byteLength, 'bytes:', filename);
        } else {
          text = new TextDecoder('utf-8').decode(buffer);
          console.log('[file-assoc] content URI read', text.length, 'chars:', filename);
        }
      } else {
        filename = filePath.replace(/^.*[\\/]/, '') || 'Untitled';
        if (isBinaryImportExtension(extensionOf(filename))) {
          console.log('[file-assoc] reading archive via read_binary_file...');
          const { readBinaryPath } = await import('../utils/fileOps');
          bytes = await readBinaryPath(filePath);
          console.log('[file-assoc] read', bytes.byteLength, 'bytes from', filePath);
        } else {
          console.log('[file-assoc] reading file path via read_text_file...');
          text = await invoke<string>('read_text_file', { path: filePath });
          console.log('[file-assoc] read', text.length, 'chars from', filePath);
        }
      }

      const title = filename.replace(/\.\w+$/, '');
      const imported = await parseScreenplayImport(filename, bytes ?? text ?? '');


      editor.commands.setContent(imported.doc, true);
      clearEditorHistory(editor);
      setDocumentTitle(imported.title || title);
      setShowWelcome(false);
      // Clear project context — this is a standalone opened file
      setCurrentProject(null);
      setCurrentScriptId(null);

      // Opened *from* a file, so it stays attached to that file where the
      // platform allows it: double-clicking a screenplay and pressing Save
      // should update the screenplay, not file a copy into the library.
      //
      // Desktop only for now. A path is a durable handle there; on iOS the
      // system hands over a copy in the sandbox (the original is reachable
      // only through a security-scoped bookmark taken at the picker), and on
      // Android a VIEW intent's content URI carries a grant that dies with the
      // task. Claiming an origin OpenDraft cannot write back to would fail at
      // Save, which is later and worse than importing a copy.
      const inPlace =
        isDesktopTauri() &&
        !filePath.startsWith('content://') &&
        IN_PLACE_ORIGIN_EXTENSIONS.includes(extensionOf(filename));

      if (inPlace) {
        const format = extensionOf(filename);
        useEditorStore.getState().setImportedSource(null);
        useEditorStore.getState().setDocumentOrigin({
          bookmark: filePath,
          name: filename,
          format,
        });
        if (format === 'odraft') {
          showToast(tg('editor:toast.editingFile', { name: filename }), 'success');
        } else {
          // Same explanation the menu's own open gives: this file is in another
          // application's format, Save rewrites it, and the library is where
          // the whole screenplay can live.
          useEditorStore.getState().setForeignFormatNotice({ name: filename, extension: format });
        }
      } else {
        // Mark as imported so Save As shows the "saved to OpenDraft library" notice.
        useEditorStore.getState().setImportedSource({ name: filename, format: imported.formatLabel });
      }
      for (const w of imported.warnings) console.warn('[Import]', w);
      // A file opened from disk has no library copy at all, so it is the one
      // that most needs an immediate snapshot.
      useBackupStatusStore.getState().noteDocumentOpened();
    } catch (err) {
      if (isImportCancelled(err)) return;
      const detail = err instanceof Error ? err.message : String(err);
      console.error('Failed to open external file:', filePath, detail, err);
      showToast(tg('editor:toast.openFileFailed', { error: detail }), 'error');
    }
  }, [editor, setDocumentTitle, setCurrentProject, setCurrentScriptId]);

  useEffect(() => {
    if (!editor) return;

    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    let handledPath: string | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let invokeRef: ((cmd: string) => Promise<string | null>) | null = null;

    (async () => {
      const { isTauri } = await import('../services/platform');
      if (!isTauri() || cancelled) return;

      const { invoke } = await import('@tauri-apps/api/core');
      invokeRef = (cmd: string) => invoke<string | null>(cmd);

      // Set up event listener FIRST to catch re-emitted events from Rust.
      // Use window-scoped listener so emit_to(label) only reaches THIS window
      // and doesn't replace content in other open windows.
      try {
        const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const currentWindow = getCurrentWebviewWindow();
        const unlisten = await currentWindow.listen<string>('open-file', (event) => {
          if (!cancelled && event.payload !== handledPath) {
            console.log('[file-assoc] open-file event:', event.payload);
            handledPath = event.payload;
            handleExternalFile(event.payload);
          }
        });
        if (cancelled) {
          unlisten();
        } else {
          unlistenFn = unlisten;
        }
      } catch (err) {
        console.error('Failed to listen for open-file events:', err);
      }

      // Check for a file passed at launch — poll a few times because
      // on cold start RunEvent::Opened may fire after the WebView loads
      const pollPending = async (attempt: number) => {
        if (cancelled || handledPath) return;
        try {
          const pending = await invoke<string | null>('get_opened_file');
          if (pending && !cancelled && pending !== handledPath) {
            console.log(`[file-assoc] pending file (attempt ${attempt}):`, pending);
            handledPath = pending;
            handleExternalFile(pending);
            return;
          }
        } catch (err) {
          console.error('get_opened_file failed:', err);
        }
        // Retry up to 5 times over ~3 seconds for cold-start timing
        if (attempt < 5 && !cancelled && !handledPath) {
          pollTimer = setTimeout(() => pollPending(attempt + 1), 600);
        }
      };
      pollPending(1);
    })();

    // On iOS/Android warm start, RunEvent::Opened fires in Rust but the
    // Tauri JS event may not reach the listener reliably. When the app
    // returns to foreground, re-check the pending file state.
    const onVisibilityChange = async () => {
      if (document.visibilityState !== 'visible' || cancelled || !invokeRef) return;
      try {
        // On Android, check for warm-start "Open with" intents first.
        // onNewIntent() stores the URI in a companion-object field.
        const { getOS } = await import('../services/platform');
        if (getOS() === 'android') {
          try {
            const newIntent = await invokeRef('android_check_new_intent');
            if (newIntent && newIntent !== handledPath) {
              console.log('[file-assoc] Android new intent:', newIntent);
              handledPath = newIntent;
              handleExternalFile(newIntent);
              return;
            }
          } catch (err) {
            console.error('[file-assoc] android_check_new_intent failed:', err);
            showToast(tg('editor:toast.openWithFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
          }
        }
        // Fallback: check pending file state (works on all platforms)
        const pending = await invokeRef('get_opened_file');
        if (pending && pending !== handledPath) {
          console.log('[file-assoc] foreground check found pending file:', pending);
          handledPath = pending;
          handleExternalFile(pending);
        }
      } catch (err) {
        console.error('[file-assoc] foreground check failed:', err);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      unlistenFn?.();
      if (pollTimer) clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [editor, handleExternalFile]);

  // ── Drag-and-drop file import ─────────────────────────────────────────

  const hasUnsavedChanges = useCallback((): boolean => {
    if (!editor || !currentProject || !currentScriptId) return false;
    const content = buildSaveContent();
    if (!content) return false;
    const json = JSON.stringify(content);
    return json !== lastSavedJsonRef.current && lastSavedJsonRef.current !== '';
  }, [editor, currentProject, currentScriptId, buildSaveContent]);

  useEffect(() => setUpdateGuard(() => {
    if (!editor || editor.isDestroyed || collabMode || isHistoryMode || hasUnsavedChanges()) return false;
    return Boolean(currentProject && currentScriptId) || Boolean(useEditorStore.getState().documentOrigin)
      || !editor.state.doc.textContent.trim();
  }), [editor, collabMode, isHistoryMode, hasUnsavedChanges, currentProject, currentScriptId]);

  const importDroppedFile = useCallback(async (file: File) => {
    if (!editor) return;
    try {
      const ext = extensionOf(file.name);
      const data = isBinaryImportExtension(ext) ? await file.arrayBuffer() : await file.text();
      const title = file.name.replace(/\.\w+$/, '') || 'Untitled';

      const imported = await parseScreenplayImport(file.name, data);


      editor.commands.setContent(imported.doc, true);
      clearEditorHistory(editor);
      setDocumentTitle(imported.title || title);
      setCurrentProject(null);
      setCurrentScriptId(null);
      setShowWelcome(false);
      useEditorStore.getState().setImportedSource({ name: file.name, format: imported.formatLabel });
      useBackupStatusStore.getState().noteDocumentOpened();
      for (const w of imported.warnings) console.warn('[Import]', w);
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('Failed to import dropped file:', err);
      showToast(tg('editor:toast.importFileFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [editor, setDocumentTitle, setCurrentProject, setCurrentScriptId]);

  const handleEditorDragOver = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragOverEditor(true);
  }, []);

  const handleEditorDragLeave = useCallback((e: React.DragEvent) => {
    // Only close if leaving the editor-main container itself
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDragOverEditor(false);
  }, []);

  /** A file dropped on the window: import it, asking first when there are unsaved changes. */
  const acceptDroppedFile = useCallback((file: File | undefined) => {
    if (!file) return;

    if (!isImportableExtension(extensionOf(file.name))) {
      showToast(
        tg('editor:toast.unsupportedType', { types: importExtensions().map((e) => `.${e}`).join(', ') }),
        'error',
      );
      return;
    }

    if (hasUnsavedChanges()) {
      setPendingDropFile(file);
      setDropConfirmOpen(true);
    } else {
      importDroppedFile(file);
    }
  }, [hasUnsavedChanges, importDroppedFile, tg]);

  const handleEditorDrop = useCallback((e: React.DragEvent) => {
    // Text dragged inside the script is ProseMirror's; only files are ours.
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setDragOverEditor(false);
    acceptDroppedFile(e.dataTransfer.files[0]);
  }, [acceptDroppedFile]);

  const handleDropConfirmSave = useCallback(async () => {
    // Save current content first, then import
    if (editor && currentProject && currentScriptId) {
      const content = buildSaveContent();
      if (content) {
        try {
          await scriptApi.saveScript(currentProject.id, currentScriptId, { content });
          lastSavedJsonRef.current = JSON.stringify(content);
        } catch (err) {
          if (!(err as any)?.handled) {
            showToast(tg('editor:toast.saveFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
          }
        }
      }
    }
    setDropConfirmOpen(false);
    if (pendingDropFile) {
      importDroppedFile(pendingDropFile);
      setPendingDropFile(null);
    }
  }, [editor, currentProject, currentScriptId, buildSaveContent, pendingDropFile, importDroppedFile]);

  const handleDropConfirmDiscard = useCallback(() => {
    setDropConfirmOpen(false);
    if (pendingDropFile) {
      importDroppedFile(pendingDropFile);
      setPendingDropFile(null);
    }
  }, [pendingDropFile, importDroppedFile]);

  const handleDropConfirmCancel = useCallback(() => {
    setDropConfirmOpen(false);
    setPendingDropFile(null);
  }, []);

  // ── Files dropped anywhere in the window ──
  // HTML5 on every platform (desktop windows have Tauri's native drag-drop
  // handler off — see desktop_windows::with_panel_windows). A file dropped
  // outside the editor is imported too, as the native handler did, unless a
  // drop zone of its own (Fonts, the Asset Manager) took it. Text and other
  // drags are left alone: the script and plugin panels handle those.
  //
  // On `document`, not `window`: App's file-drop guard (utils/fileDropGuard)
  // is on `window` and cancels any file drop still uncancelled when it gets
  // there, on every screen. Bubbling reaches document first, so the import
  // here always runs before the guard, whatever order the two mounted in.
  useEffect(() => {
    if (!editor) return;
    const carriesFiles = dragCarriesFiles;
    const onDragOver = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setDragOverEditor(true);
    };
    const onDragLeave = (e: DragEvent) => {
      // Leaving the window itself, not moving between elements.
      if (!e.relatedTarget) setDragOverEditor(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      setDragOverEditor(false);
      if (e.defaultPrevented) return; // the editor or a drop zone took it
      e.preventDefault();
      try {
        acceptDroppedFile(e.dataTransfer?.files?.[0]);
      } catch (err) {
        console.error('Failed to import dropped file:', err);
        showToast(tg('editor:toast.importFileFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
      }
    };
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
    };
  }, [editor, acceptDroppedFile, tg]);

  /**
   * Move images that live outside a project into the one being saved to.
   *
   * Runs before the document is serialized (see SaveAsDialog.onProjectReady),
   * so the first stored copy already references real assets rather than this
   * machine's scratch store.
   */
  const handlePromoteImagesInto = useCallback(
    async (projectId: string, destination: 'local' | 'cloud') => {
      const result = await promoteScratchImages(
        editor,
        projectId,
        destination === 'cloud' ? cloudApi : api,
      );
      if (result.failed > 0) {
        showToast(
          tg('editor:toast.imagesNotMoved', { count: result.failed }),
          'error',
        );
      }
    },
    [editor],
  );

  const handleSaveAsComplete = useCallback(
    async (
      projectId: string,
      _projectName: string,
      scriptId: string,
      scriptTitle: string,
      destination: 'local' | 'cloud',
    ) => {
      setSaveAsOpen(false);
      // Check if there's a deferred action (e.g. "New Screenplay") waiting
      const store = useEditorStore.getState();
      const hasDeferredAction = !!store.postSaveAction;

      // Use the same backend the SaveAsDialog wrote to. Without this branch
      // a cloud-saved script would 404 against the local SQLite getProject
      // and the editor would never finish wiring up to the new file.
      const client = destination === 'cloud' ? cloudApi : api;

      try {
        const project = await client.getProject(projectId);
        if (destination === 'cloud') {
          // Mark BOTH the project and the script as cloud-routed. The script
          // marker keeps subsequent saves dispatching to cloudApi; the
          // project marker makes the project show up under the "Cloud" tab
          // of the project list and routes ProjectView's reads correctly.
          const ps = useProjectStore.getState();
          ps.markCloudProject(projectId);
          ps.markCloudScript(projectId, scriptId);
        }
        setCurrentProject(project);
        setCurrentScriptId(scriptId);
        setDocumentTitle(scriptTitle);
        // In a project kept in a folder the new script already has a file of
        // its own (issue #135), which every library save also writes.
        if (destination !== 'cloud') {
          try {
            const lf = await import('../services/linkedFiles');
            const link = await lf.getLink(scriptId);
            useLinkedFileStore.getState().setOpenScriptFile(link ? { scriptId, path: link.path } : null);
          } catch (err) {
            console.warn('[linked-files] could not look up the new script\'s file', err);
          }
        }
        // Save-as resolved an imported document into a real project script —
        // the "imported file" notice is no longer relevant.
        store.setImportedSource(null);
        const scripts = await client.listScripts(projectId);
        useProjectStore.getState().setScripts(scripts);
        // Only navigate to the project route if there's no deferred action
        // that will reset the editor state (e.g. New Screenplay)
        if (!hasDeferredAction) {
          navigate(`/project/${projectId}/edit/${scriptId}`, { replace: true });
        }
        showToast(destination === 'cloud' ? tg('editor:toast.savedToCloud') : tg('editor:toast.saved'), 'success');
        // Save As is how a recovered or imported document becomes a real
        // script, so it is the point at which there is nothing left to recover.
        clearRecoverySnapshot();
      } catch (err) {
        console.error('Failed to finalize save:', err);
      }
      // Run deferred action (e.g. New Screenplay, Import) that was waiting for save-as
      if (hasDeferredAction) {
        const action = store.postSaveAction;
        store.setPostSaveAction(null);
        if (action) action();
      }
    },
    [editor, setSaveAsOpen, setCurrentProject, setCurrentScriptId, setDocumentTitle, navigate],
  );


  // ── Compare with Version picker callback ──
  const handleCompareVersionSelect = useCallback(
    async (version: VersionInfo) => {
      if (!editor || !currentProject || !currentScriptId) return;
      setCompareVersionOpen(false);
      try {
        const scriptResp = await api.getScriptAtVersion(
          currentProject.id,
          version.hash,
          currentScriptId,
        );
        setTrackChangesEnabled(true);
        setTrackChangesLabel(version.short_hash);
        const { tr } = editor.state;
        tr.setMeta(trackChangesPluginKey, {
          enabled: true,
          baseline: scriptResp.content,
        });
        editor.view.dispatch(tr);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('404')) {
          showToast(tg('editor:toast.versionMissing'), 'info');
        } else {
          showToast(tg('editor:toast.versionLoadFailed'), 'error');
        }
      }
    },
    [editor, currentProject, currentScriptId, setCompareVersionOpen, setTrackChangesEnabled, setTrackChangesLabel],
  );

  const handleSmartTypeSelect = useCallback((item: string) => {
    if (!editor) return;
    // Replace from the offset SmartType decided on (a character's extension,
    // the location after the prefix, the time after the dash) to the end of
    // the block. Character names start at 0, which is the whole cue.
    const { $from } = editor.state.selection;
    const start = $from.start() + smartTypeState.from;
    const end = $from.end();
    // The text this produces, so the popup stays closed until the next
    // keystroke instead of reopening on the word just accepted.
    smartTypeHiddenForRef.current = $from.parent.textContent.slice(0, smartTypeState.from) + item;
    editor.chain().focus()
      .command(({ tr }) => {
        tr.insertText(item, start, end);
        return true;
      })
      .run();
    setSmartTypeState(s => ({ ...s, visible: false }));
  }, [editor, smartTypeState.from]);

  const handleSmartTypeDismiss = useCallback(() => {
    if (editor) {
      const { $from } = editor.state.selection;
      smartTypeHiddenForRef.current = $from.parent.textContent;
    }
    setSmartTypeState(s => ({ ...s, visible: false }));
  }, [editor]);

  // Open the panel for the nearest visible annotation when its highlight is tapped.
  useEffect(() => {
    if (!editor) return;
    const editorEl = editor.view.dom;
    const handleClick = (e: MouseEvent) => {
      const store = useEditorStore.getState();
      if (!store.notesVisible && !store.tagsVisible) return;
      if (!(e.target instanceof Element)) return;
      const selection = editorEl.ownerDocument.getSelection();
      if (selection?.anchorNode && !selection.isCollapsed && editorEl.contains(selection.anchorNode)) return;
      const selector = [
        store.notesVisible ? '.script-note-highlight[data-note-id]' : '',
        store.tagsVisible ? '.production-tag-highlight[data-tag-id]' : '',
      ].filter(Boolean).join(', ');
      const highlight = e.target.closest(selector);
      if (!highlight || !editorEl.contains(highlight)) return;

      const noteId = highlight.getAttribute('data-note-id');
      if (noteId && store.notes.some(note => note.id === noteId)) {
        store.setNoteFilter({ elementType: null, contextLabel: null, color: null, noteId });
        if (!store.scriptNotesOpen) store.toggleScriptNotes();
      }
      const tagId = highlight.getAttribute('data-tag-id');
      if (tagId && store.tags.some(tag => tag.id === tagId)) {
        store.setTagPanelTarget({ id: tagId, edit: false });
        if (!store.tagsPanelOpen) store.toggleTagsPanel();
      }
    };

    editorEl.addEventListener('click', handleClick);
    return () => editorEl.removeEventListener('click', handleClick);
  }, [editor]);

  // --- Click on character element → expand in character panel ---
  useEffect(() => {
    if (!editor) return;
    const handleCharClick = (e: MouseEvent) => {
      const store = useEditorStore.getState();
      if (!store.characterProfilesOpen) return;

      const pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (!pos) return;

      const resolved = editor.state.doc.resolve(pos.pos);
      const node = resolved.parent;

      if (node.type.name === 'character') {
        const base = characterKey(node.textContent);
        if (base) {
          store.setSelectedCharacter(base);
        }
      }
    };

    const editorEl = editor.view.dom;
    editorEl.addEventListener('click', handleCharClick);
    return () => editorEl.removeEventListener('click', handleCharClick);
  }, [editor]);

  // --- Script context menu (right-click) ---
  useEffect(() => {
    if (!editor) return;
    const isTouchDevice = navigator.maxTouchPoints > 0;
    const handleContextMenu = (e: MouseEvent) => {
      const editorDom = editor.view.dom;
      if (!editorDom.contains(e.target as Node)) return;
      // No context menu on touch devices — three fingers opens it instead —
      // and nothing prevented either. On iPadOS the long press that fires this
      // event is the same gesture that selects a word and puts the selection
      // UI on screen, so preventing it here took the selection handles with it
      // (issue #108). This used to run before the check, which meant that on a
      // touch device the handler did nothing *but* cancel the gesture.
      if (isTouchDevice) return;
      e.preventDefault();

      // Move cursor to click position only if no text is selected,
      // or if the click is outside the current selection
      const pos = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (pos) {
        const { from, to } = editor.state.selection;
        const clickInSelection = pos.pos >= from && pos.pos <= to && from !== to;
        if (!clickInSelection) {
          editor.commands.setTextSelection(pos.pos);
        }
      }

      // Check if clicked on a misspelled word
      let spellInfo: { word: string; from: number; to: number; suggestions: string[] } | null = null;
      const target = e.target as HTMLElement;
      if (target.classList.contains('spell-error') || target.closest('.spell-error')) {
        const spellEl = target.classList.contains('spell-error') ? target : target.closest('.spell-error');
        if (spellEl && pos) {
          // Find the decoration range by examining the spell error text
          const pluginState = spellCheckPluginKey.getState(editor.state) as { decorations: import('@tiptap/pm/view').DecorationSet; enabled: boolean } | undefined;
          if (pluginState?.enabled) {
            const decos = pluginState.decorations.find(pos.pos, pos.pos);
            if (decos.length > 0) {
              const deco = decos[0];
              const word = editor.state.doc.textBetween(deco.from, deco.to);
              spellInfo = {
                word,
                from: deco.from,
                to: deco.to,
                suggestions: spellChecker.suggest(word),
              };
            }
          }
        }
      }

      // Check if clicked on a grammar issue.
      let grammarInfo:
        | { from: number; to: number; ruleId: string; message: string; severity: 'style' | 'grammar'; suggestions: string[] }
        | null = null;
      if (pos && (target.classList.contains('grammar-issue') || target.closest('.grammar-issue'))) {
        const ps = grammarPluginKey.getState(editor.state) as { enabled: boolean; issues: import('../plugins/registry').GrammarIssue[] } | undefined;
        if (ps?.enabled && Array.isArray(ps.issues)) {
          const hit = ps.issues.find((i) => pos.pos >= i.from && pos.pos <= i.to);
          if (hit) {
            grammarInfo = {
              from: hit.from,
              to: hit.to,
              ruleId: hit.ruleId,
              message: hit.message,
              severity: hit.severity,
              suggestions: hit.suggestions ?? [],
            };
          }
        }
      }

      setCtxMenuState({
        visible: true,
        position: { x: e.clientX, y: e.clientY },
        spellInfo,
        grammarInfo,
      });
    };

    // On the document, not the element holding the editor: opening a side
    // panel (Notes, the Dialogue Tuner…) moves the editor into a new holder,
    // and a listener on the old one heard nothing more — every right-click in
    // the script got the system menu until the script was reopened. The check
    // at the top keeps it to right-clicks in the script.
    document.addEventListener('contextmenu', handleContextMenu);
    return () => document.removeEventListener('contextmenu', handleContextMenu);
  }, [editor]);

  const handleCtxMenuClose = useCallback(() => {
    setCtxMenuState(s => ({ ...s, visible: false }));
  }, []);

  // --- Spell check: open modal when toggled on (or from menu) ---
  // The modal is opened via the Tools menu or spellCheckEnabled toggle.

  const zoomScale = zoomLevel / 100;

  // What each page owes at its foot. Empty whenever nothing prints, so the
  // lookups below cost nothing in the overwhelmingly common case.
  const footnotesByPage = useMemo(() => {
    const map = new Map<number, FootnotePageAssignment>();
    for (const fp of footnotePages) map.set(fp.pageNumber, fp);
    return map;
  }, [footnotePages]);

  // Script pages, excluding the NOTES sheets those endnotes will be drawn on.
  const scriptPageCount = Math.max(1, (hfPageCount || 1) - endnotePages.length);
  const endnoteExtraHeight = useMemo(() => {
    if (endnotePages.length === 0) return 0;
    const m = getPageMetrics(pageLayout);
    return endnotePages.length * (m.sepHeightPx + m.pageContentPx);
  }, [endnotePages, pageLayout]);

  const renderFootnotes = useCallback((pageNumber: number) => {
    // Not gated on the document's Location: a note can be sent to the foot of
    // its page on its own, and only the notes that actually go there reach
    // `footnotesByPage` in the first place.
    if (!footnotePlan) return null;
    const owed = footnotesByPage.get(pageNumber);
    if (!owed || owed.slices.length === 0) return null;
    return (
      <FootnoteBlock
        plan={footnotePlan}
        slices={owed.slices}
        noteIds={owed.noteIds}
        pageNumber={pageNumber}
      />
    );
  }, [footnotePlan, footnotesByPage]);

  // Compute last-page footer position so the last page shows its full extent
  const lastPageEnd = useMemo(() => {
    const m = getPageMetrics(pageLayout);
    if (overlays.length > 0) {
      const lastOverlay = overlays[overlays.length - 1];
      return lastOverlay.top + m.sepHeightPx + m.pageContentPx;
    }
    // Single page: content starts after top padding
    const topMarginPx = (pageLayout.topMargin / 72) * 96;
    return topMarginPx + m.pageContentPx;
  }, [overlays, pageLayout]);

  // MenuBar, Toolbar and SceneNavigator are memoised: this screen re-renders on
  // most edits, and rendering the menu bar with it made typing lag (#229).
  // Their props have to keep their identity for that to hold.
  const openShareDialog = useCallback(async () => {
    if (cowriteHost) {
      setInviteCodeOpen(true);
      return;
    }
    // Check the user is signed in, renewing an expired access token first.
    // A session that just could not be renewed right now is still a
    // session — say so instead of showing the sign-in form.
    const authStatus = await ensureCollabAuthenticated();
    if (authStatus === 'unavailable') {
      showToast(collabAuthUnavailableMessage(), 'error');
      return;
    }
    if (authStatus === 'signed-out') {
      setCollabLoginOpen(true);
      return;
    }
    setShareDialogOpen(true);
  }, [cowriteHost]);
  const offerInviteCode = useCallback(() => {
    setShareDialogOpen(false);
    setCollabLoginOpen(false);
    setInviteCodeOpen(true);
  }, []);
  const handleCollaborate = useCallback(async () => {
    // Only the host can add people to a live session; a guest's invite
    // would open a different, empty room.
    if (collabMode && !isCollabHost) {
      showToast(tg('editor:toast.onlyHostInvites'), 'info');
      return;
    }
    if (!currentProject || !currentScriptId) {
      showToast(tg('editor:toast.saveAsFirst'), 'info');
      useEditorStore.getState().setSaveAsOpen(true);
      return;
    }
    await openShareDialog();
  }, [collabMode, isCollabHost, currentProject, currentScriptId, openShareDialog]);
  const handleDocumentSaved = useCallback((json: string) => { lastSavedJsonRef.current = json; }, []);
  const openJoinCollab = useCallback(() => setJoinCollabOpen(true), []);
  const navStyle = useMemo(() => ({ width: effectiveNavWidth, minWidth: effectiveNavWidth }), [effectiveNavWidth]);
  // ── Workspace docks (Layout › Panels) ──
  // Each panel's open switch and how it draws in a dock. The Navigator's five
  // panels share navigatorOpen (each can be closed on its own) and draw through renderDockNavigator.
  const panelWidthStyle = (w: number | undefined): React.CSSProperties =>
    (w === undefined ? { width: '100%', minWidth: 0 } : { width: w, minWidth: w });
  const openFlags = {
    navigatorOpen, navigatorClosed, panelDocksShown: dockLayout, scriptNotesOpen, characterProfilesOpen, tagsPanelOpen, locationDatabaseOpen, sceneDetailsOpen,
    dialogueTunerOpen, suggestions: suggestionsPanelOpen, tableRead: tableReadOpen && !statisticsOpen && (!beatBoardOpen || companionDocked),
  };
  useOnePanel(!!workspaceLayout.onePanel && (dockLayout || sideBarShown), sideBarPanels(workspaceLayout), (panel) => panelOpenIn(panel, openFlags), foldPlugin?.id ?? null);
  const closeStoryTimeline = () => useEditorStore.getState().setStoryTimelineOpen(false);
  const closeVisualBoards = () => useEditorStore.getState().setVisualBoardsOpen(false);
  const dockPanels: Record<string, DockPanelDef> = {};
  if (dockLayout) {
    for (const panel of BUILT_IN_PANELS) dockPanels[panel] = { open: panelOpenIn(panel, openFlags), render: () => null };
    dockPanels.notes.render = (w) => <ScriptNotes editor={editor} isCollabGuest={isCollabGuest} style={panelWidthStyle(w)} />;
    dockPanels.characters.render = (w) => <CharacterProfiles editor={editor} projectId={currentProject?.id || ''} style={panelWidthStyle(w)} />;
    dockPanels.tags.render = (w) => <TagsPanel editor={editor} style={panelWidthStyle(w)} />;
    dockPanels['location-db'].render = (w) => <LocationDatabase editor={editor} style={panelWidthStyle(w)} />;
    dockPanels['scene-details'].render = (w) => <SceneDetailsPanel editor={editor} projectId={currentProject?.id || ''} isCollabGuest={isCollabGuest} style={panelWidthStyle(w)} />;
    dockPanels.tuner.render = (w) => <DialogueTuner editor={editor} style={panelWidthStyle(w)} />;
    dockPanels.suggestions.render = (w) => <SuggestionsPanel editor={editor} style={panelWidthStyle(w)} />;
    dockPanels['add-ons'] = {
      // The strip collapses to its tabs on its own; it shows when an add-on has a panel.
      open: addOnPanels > 0,
      render: (w) => <PluginPanelTabs editor={editor} strip={!sideBarShown} width={w ?? rightPanelWidth} onResizeKeyboard={setRightPanelWidth}
        onActiveChange={setFoldPlugin} onResizePointerDown={(e) => handleResizePointerDown('right', e)} />,
    };
    dockPanels['table-read'].render = () => (editor ? <TableReadPanel editor={editor} /> : null);
    // Not dock panels: dialogs that can pop out into a window of their own.
    // They are in no layout, so they are only ever drawn in a dock as nothing.
    dockPanels[STORY_TIMELINE_PANEL] = {
      open: storyTimelineOpen && !!editor,
      render: () => (editor ? <StoryTimeline editor={editor} isCollabGuest={isCollabGuest} windowed onClose={closeStoryTimeline} /> : null),
    };
    dockPanels[VISUAL_BOARDS_PANEL] = {
      open: visualBoardsOpen,
      render: () => <VisualBoardsDialog windowed onClose={closeVisualBoards} />,
    };
  }
  const renderDockNavigator = ({ tabs, activeTab, onTabChange, bare, width }: NavigatorRender) => (
    <SceneNavigator editor={editor} scrollContainer={editorMainEl} tabs={tabs} activeTab={activeTab}
      onTabChange={onTabChange} bare={bare}
      style={width === undefined ? { width: '100%', minWidth: 0 } : { width, minWidth: width }} />
  );
  // A panel popped out into its own window (PanelPopout.tsx) is drawn there,
  // full width, and not in its dock. `isOpen` is whether it is open at all.
  const panelWindowOpen = (panel: string) => !!dockPanels[panel]?.open;
  const renderPanelWindow = (panel: string) => (isNavigatorPanel(panel)
    ? renderDockNavigator({ tabs: [panel], width: undefined })
    : dockPanels[panel]?.render(undefined) ?? null);
  // Without a dock (fold layout, history, a narrow window) panels go back.
  const panelWindows = <PanelWindows enabled={dockLayout} isOpen={panelWindowOpen} render={renderPanelWindow}
    renderNavigator={renderDockNavigator} />;
  const dockedPanels: Record<string, DockPanelDef> = {};
  for (const [panel, def] of Object.entries(dockPanels)) {
    dockedPanels[panel] = poppedOut[panel] ? { ...def, open: false } : def;
  }
  // A panel left out of the layout but opened anyway shows at the end of the
  // right dock; a Navigator tab left out stays out (layoutWithStrayPanels).
  const renderLayout = dockLayout
    ? layoutWithStrayPanels(workspaceLayout, (panel) => !!dockedPanels[panel]?.open)
    : workspaceLayout;
  // The add-on strip shows whenever an add-on has a panel, so it alone does
  // not count as an open dock (it brings its own resize handle).
  const dockHasContent = (dock: 'start' | 'end' | 'bottom') =>
    dockLayout && visibleGroups(renderLayout, dock, (panel) => panel !== 'add-ons' && !!dockedPanels[panel]?.open).length > 0;
  const startDockVisible = dockHasContent('start');
  const endDockVisible = dockHasContent('end');
  const bottomDockVisible = dockHasContent('bottom')
    // Table Read alone sizes itself, as it always has.
    && renderLayout.docks.bottom.some((id) => renderLayout.groups[id]?.panels.some((p) => p !== 'table-read' && dockedPanels[p]?.open));


  // Show loading screen while collab session is being set up
  if (collabLoading) {
    return (
      <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>
        <div style={{ textAlign: 'center', color: 'var(--fd-text-secondary, #888)' }}>
          <div style={{ fontSize: 18, marginBottom: 8 }}>{tl('collab.joining')}</div>
          <div style={{ fontSize: 13 }}>{tl('collab.loadingDocument')}</div>
        </div>
      </div>
    );
  }

  const closeCompanion = () => {
    const state = useEditorStore.getState();
    if (!companion.main) state.toggleSplitScreen();
    else if (companion.pane === 'outline') state.toggleOutline();
    else if (companion.pane === 'beat-board') state.toggleBeatBoard();
    else state.toggleIndexCards();
    if (!companionDocked) requestAnimationFrame(() => {
      if (document.activeElement === document.body && editorMainRef.current?.clientHeight && editor && !editor.isDestroyed) editor.view.focus();
    });
  };
  const companionPanel: FoldablePanel = {
    id: 'companion',
    label: companion.pane === 'page-view' ? tl('story:splitScreen.pageView')
      : companion.pane === 'research' ? tl('story:splitScreen.research')
      : companion.pane === 'outline' ? tg('menu:view.outline')
      : companion.pane === 'beat-board' ? tg('menu:view.beatBoard') : tg('menu:view.indexCards'),
    open: !!companion.pane && !!editor,
    activationKey: `${companion.pane ?? ''}:${splitScreenActivation}`,
    home: companionMain ? companionMainHome : companionSplitHome,
    keepHomeWhenClosed: true,
    content: companion.pane && editor ? <CompanionPane editor={editor} pane={companion.pane}
      embedded={!companionMain} onClose={closeCompanion} /> : null,
  };

  return (
    <div className={`app-container${isHistoryMode ? ' history-mode' : ''}${phoneBars ? ' has-phone-bars' : ''}${tabletWriting ? ' is-tablet-writing' : ''}${focusActive ? ` focus-mode${focusTypewriter ? ' focus-typewriter' : ''}${focusDim !== 'off' ? ' focus-dim' : ''}${focusPlainActive ? ' focus-plain' : ''}` : ''}`}>
      {panelWindows}
      {visualBoardsOpen && !isHistoryMode && !(dockLayout && poppedOut[VISUAL_BOARDS_PANEL]) && (
        <VisualBoardsDialog canPopOut={dockLayout} onClose={closeVisualBoards} />
      )}
      {isHistoryMode && (
        <div className="history-banner">
          <span className="history-banner-icon">&#128337;</span>
          <span className="history-banner-text">
            <Trans i18nKey="history.viewingVersion" ns="editor" values={{ version: historyVersionLabel }} components={{ strong: <strong /> }} />
          </span>
          <button
            className="history-banner-back"
            onClick={urlProjectId && urlScriptId ? leaveHistoryMode : goBack}
          >
            {tl('history.backToCurrent')}
          </button>
        </div>
      )}
      {collabMode && (
        <div className="collab-banner">
          <span className={`collab-dot${collabConnectionState === 'disconnected' ? ' collab-dot-disconnected' : collabConnectionState === 'connecting' || collabConnectionState === 'connected' ? ' collab-dot-connecting' : ''}`} />
          <span className="collab-banner-text">
            {collabConnectionState !== 'synced'
              ? (collabConnectionState === 'disconnected' ? tl('collab.bannerReconnecting') : tl('collab.bannerConnecting'))
              : collabUsers.length > 0
                ? <Trans i18nKey="collab.bannerSyncedUsers" ns="editor" count={collabUsers.length} values={{ role: collabRole === 'viewer' ? tl('collab.roleViewer') : collabRole === 'suggester' ? tl('collab.roleSuggester') : tl('collab.roleEditor'), name: collabUserName }} components={{ strong: <strong /> }} />
                : <Trans i18nKey="collab.bannerSynced" ns="editor" values={{ role: collabRole === 'viewer' ? tl('collab.roleViewer') : collabRole === 'suggester' ? tl('collab.roleSuggester') : tl('collab.roleEditor'), name: collabUserName }} components={{ strong: <strong /> }} />}
          </span>
          {cowrite && <span className="collab-encrypted" title={tl('collab:cowrite.encryptedTitle')}>{tl('collab:cowrite.encrypted')}</span>}
          <div className="collab-avatars">
            {collabUsers.map((u, i) => (
              <span
                key={i}
                className="collab-avatar"
                style={{ backgroundColor: u.color, cursor: 'pointer' }}
                title={tl('collab.jumpToCursor', { name: u.name })}
                onClick={() => {
                  // Find the collaboration cursor label matching this user and scroll to it
                  const labels = document.querySelectorAll('.collaboration-cursor__label');
                  for (const label of labels) {
                    if (label.textContent === u.name) {
                      const caret = label.closest('.collaboration-cursor__caret');
                      if (caret) {
                        caret.scrollIntoView({ behavior: 'auto', block: 'center' });
                      }
                      return;
                    }
                  }
                }}
              >
                {u.name.charAt(0).toUpperCase()}
              </span>
            ))}
          </div>
          {isCollabHost && (
            <button className="collab-banner-btn" onClick={() => {
              // Close any stale login dialog before reopening share dialog
              setCollabLoginOpen(false);
              void openShareDialog();
            }}>
              {tl('collab.invite')}
            </button>
          )}
          <div className="collab-activity-wrapper">
            <button className="collab-banner-btn collab-activity-btn" onClick={() => setCollabActivityOpen((v) => !v)} title={tl('collab.activityLog')}>
              <span className="collab-activity-label">{tl('collab.activity')}</span>
              <svg className="collab-activity-icon" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </button>
            {collabActivityOpen && (
              <div className="collab-activity-dropdown">
                <div className="collab-activity-header">
                  <strong>{tl('collab.activityLog')}</strong>
                  <button className="collab-activity-close" onClick={() => setCollabActivityOpen(false)}>&times;</button>
                </div>
                <div className="collab-activity-list">
                  {collabActivityLog.length === 0 && <div className="collab-activity-empty">{tl('collab.noEvents')}</div>}
                  {[...collabActivityLog].reverse().map((entry, i) => (
                    <div key={i} className="collab-activity-item">
                      <span className="collab-activity-time">{entry.time.toLocaleTimeString()}</span>
                      <span className="collab-activity-msg">{entry.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <button className="collab-banner-btn collab-banner-btn-stop" onClick={handleStopCollab}>
            {isCollabHost ? tl('collab.endSession') : tl('collab.disconnect')}
          </button>
        </div>
      )}
      {!collabMode && !isHistoryMode && <DeviceSyncEditorNotice projectId={urlProjectId} scriptId={urlScriptId} />}
      {(cloudSync?.state === 'conflict' || cloudSync?.state === 'problem') && (
        <div className="save-failure-banner cloud-sync-banner" role="status">
          <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
          <span className="save-failure-text">
            {tg(cloudSync.state === 'conflict' ? 'toolbar:status.save.cloudConflict' : 'toolbar:status.save.cloudProblem')}
          </span>
          {!collabMode && !isHistoryMode && (
            <>
              {cloudSync.state === 'conflict' && (
                <button type="button" className="save-failure-btn" disabled={resolvingCloudConflict}
                  onClick={() => void openCloudMerge()}>{tg('projects:merge.reviewMerge')}</button>
              )}
              <button type="button" className="save-failure-btn" disabled={resolvingCloudConflict}
                onClick={() => void handleCloudConflict('cloud')}>{tg('toolbar:status.save.cloudUseVersion')}</button>
              <button type="button" className="save-failure-btn" disabled={resolvingCloudConflict}
                onClick={() => void handleCloudConflict('device')}>{tg('toolbar:status.save.cloudUploadVersion')}</button>
            </>
          )}
        </div>
      )}
      {cloudMerge && cloudMerge.projectId === currentProject?.id && cloudMerge.scriptId === currentScriptId && (
        <MergeConflictDialog title={cloudMerge.title} base={cloudMerge.base} device={cloudMerge.device}
          cloud={cloudMerge.cloud} onResolve={settleCloudMerge} onClose={() => setCloudMerge(null)} />
      )}
      {saveStatus === 'error' && currentProject && currentScriptId && (
        <div className="save-failure-banner">
          <span className="save-failure-icon">&#9888;</span>
          <span className="save-failure-text">
            {tl('saveFailure.message', { detail: saveError ? `: ${saveError}` : '' })}
          </span>
          <button className="save-failure-btn" onClick={() => {
            const content = buildSaveContent();
            if (!content || !currentProject || !currentScriptId) return;
            setSaveStatus('saving');
            const writingSaved = captureWritingSave();
            scriptApi.saveScript(currentProject.id, currentScriptId, { content }).then(() => {
              writingSaved?.();
              lastSavedJsonRef.current = JSON.stringify(content);
              setSaveStatus('saved');
              showToast(tg('editor:toast.savedSuccessfully'), 'success');
            }).catch((err) => {
              const msg = err instanceof Error ? err.message : String(err);
              setSaveStatus('error', msg);
            });
          }}>
            {tl('common:retry')}
          </button>
          <button className="save-failure-btn" onClick={() => {
            useEditorStore.getState().setSaveAsOpen(true);
          }}>
            {tl('saveFailure.saveAs')}
          </button>
          <button className="save-failure-btn" onClick={() => {
            // Goes through downloadOdraft so the file gets the .odraft envelope
            // and OpenDraft can actually reopen it. The previous version wrote a
            // bare payload via a raw anchor, which parseOdraft rejected — the
            // emergency backup could not be imported — and which on desktop
            // dropped silently into Downloads with no dialog.
            const content = buildSaveContent();
            if (!content) return;
            const store = useEditorStore.getState();
            const title = store.documentTitle || 'Untitled';
            downloadOdraft(
              {
                id: '', title, author: '', format: 'json',
                created_at: '', updated_at: '', page_count: store.pageCount,
                size_bytes: 0, color: '', pinned: false, sort_order: 0, preview: '',
              },
              content,
              {
                backupKind: 'crash',
                projectId: currentProject?.id ?? null,
                scriptId: currentScriptId ?? null,
              },
            ).then(() => showToast(tg('editor:toast.backupExported'), 'success'))
              .catch((err) => showToast(
                tg('editor:toast.backupFailed', { error: err instanceof Error ? err.message : String(err) }),
                'error',
              ));
          }}>
            {tl('saveFailure.exportBackup')}
          </button>
          <button className="save-failure-dismiss" onClick={() => setSaveStatus('unsaved')}>
            &times;
          </button>
        </div>
      )}
      {/* Attach the floating home before PanelSlot mounts, outside Focus Mode hiding. */}
      <div className="fold-panel-home" ref={scribbleHome} />
      {!isHistoryMode && <MenuBar editor={editor} onDocumentSaved={handleDocumentSaved} captureWritingSave={captureWritingSave} onCollaborate={handleCollaborate} onJoinCollab={openJoinCollab} isCollabActive={collabMode} isCollabGuest={collabMode && !isCollabHost} canEditDocumentFormat={!collabMode || collabRole === 'editor'} />}
      {!isHistoryMode && !phoneBars && <Toolbar editor={editor} />}
      {!isHistoryMode && <LayoutDialog />}
      <div className={`editor-layout${foldDock ? ' fold-layout' : ''}${foldNavigationClass}${companionDocked && foldState.fold === 'flat' ? ` fold-companion-${companionPlacement}` : ''}`} style={{ '--fold-nav-width': `${FOLD_NAV_WIDTH}px` } as React.CSSProperties}>
        {dockLayout ? (
          <>
            <WorkspaceDock dock="start" layout={renderLayout} panels={dockedPanels} renderNavigator={renderDockNavigator} width={navWidth} />
            {startDockVisible && (
              <div className="panel-resize-handle" role="separator" aria-orientation="vertical" tabIndex={0}
                aria-label={tg('menu:pluginPanels.resize')} aria-valuenow={Math.round(navWidth)} aria-valuemin={160} aria-valuemax={500}
                onKeyDown={event => {
                  const next = panelResize(navWidth, event.key, 'left', getComputedStyle(event.currentTarget).direction === 'rtl');
                  if (next !== null) { event.preventDefault(); setNavWidth(Math.max(160, Math.min(500, next))); }
                }}
                onPointerDown={(e) => handleResizePointerDown('left', e)} style={{ touchAction: 'none' }} />
            )}
          </>
        ) : (
          <>
            {!isHistoryMode && <SceneNavigator editor={editor} scrollContainer={editorMainEl} style={navStyle} />}
            {!isHistoryMode && navigatorOpen && (
              <div className="panel-resize-handle" role="separator" aria-orientation="vertical" tabIndex={0}
                aria-label={tg('menu:pluginPanels.resize')} aria-valuenow={Math.round(navWidth)} aria-valuemin={160} aria-valuemax={500}
                onKeyDown={event => {
                  const next = panelResize(navWidth, event.key, 'left', getComputedStyle(event.currentTarget).direction === 'rtl');
                  if (next !== null) { event.preventDefault(); setNavWidth(next); }
                }}
                onPointerDown={(e) => handleResizePointerDown('left', e)} style={{ touchAction: 'none' }} />
            )}
          </>
        )}
        <div className="editor-center">
          {authorsVisible && !isHistoryMode && !companionMain && !statisticsMain && <AuthorLegend editor={editor} />}
          <div className={`editor-main-area${companionSplit ? ` split-screen split-${splitScreenMode}` : ''}`}>
          <div className="companion-main-home" ref={companionMainHome} hidden={!companionMain} />
          {statisticsMain && editor && <ScriptStatistics editor={editor} />}
            <div className={`editor-main${phoneView ? ' phone-layout' : ''}`} hidden={companionMain || statisticsMain} ref={attachEditorMain} onDragOver={handleEditorDragOver} onDragLeave={handleEditorDragLeave} onDrop={handleEditorDrop}>
              <div
                className="page-sizer"
                style={phoneView ? {
                  // The screen's width, not the sheet's.
                  width: '100%',
                } : {
                  width: `calc(${pageLayout.pageWidth}in * ${zoomScale})`,
                  minWidth: `calc(${pageLayout.pageWidth}in * ${zoomScale})`,
                }}
              >
              <div
                className="page-container"
                style={{
                  // No transform at 1:1. WebKit does not paint the caret inside
                  // a transformed contenteditable — selection and typing work,
                  // the caret is simply invisible — and an identity scale is
                  // enough to trigger it. Since scale(1) changes nothing but
                  // costs the writer their cursor, it is left off entirely at
                  // the default zoom, which is where nearly everyone writes.
                  ...(zoomScale === 1
                    ? {}
                    : { transform: `scale(${zoomScale})` }),
                  transformOrigin: 'top left',
                  // Phone view: zoom makes the text bigger and the line
                  // shorter, rather than the sheet wider than the screen —
                  // the column is laid out at 1/scale of the screen and
                  // scaled back up to fill it exactly.
                  ...(phoneView ? {
                    width: `calc(100% / ${zoomScale})`,
                    minWidth: 0,
                    maxWidth: 'none',
                  } : {
                    width: `${pageLayout.pageWidth}in`,
                    minWidth: `${pageLayout.pageWidth}in`,
                    maxWidth: `${pageLayout.pageWidth}in`,
                  }),
                }}
              >
                {resolvedNoteCss && <style>{resolvedNoteCss}</style>}
                {/* The page keeps its own language, whatever the interface speaks: the app
                    sets <html lang> to the interface language, and CSS `text-transform:
                    uppercase` follows `lang` — in Turkish it turns an English "i" into "İ".
                    A paragraph in another language carries its own `lang`, as it always has. */}
                <div
                  lang="en"
                  className={`page${phoneView ? ' phone-view' : ''}${speedView ? ' speed-view' : ''}${!tagsVisible ? ' tags-hidden' : ''}${!notesVisible ? ' notes-hidden' : ''}${authorsVisible && !isHistoryMode ? ' show-authors' : ''}${isHistoryMode ? ' history-readonly' : ''}${sceneNumbersVisible ? ' show-scene-numbers' : ''}${elementNumbersVisible ? ' show-element-numbers' : ''}${includeTitlePageInOutput ? '' : ' print-skip-title-page'}${showRevisionColors ? ' show-revision-colors' : ''}`}
                  ref={pageRef}
                  style={{
                    fontFamily: fontStack(fontFamily),
                    fontSize: `${fontSize}pt`,
                    // Phone view: margins and size come from .page.phone-view
                    // in screenplay.css. The --pl/--pr/--pw variables below
                    // stay the document's, because every element's indent is
                    // measured from them.
                    ...(phoneView ? {} : {
                      width: `${pageLayout.pageWidth}in`,
                      // Speed view is one continuous sheet: its height is the
                      // script's, not a page's, or it would end in a blank
                      // page-sized tail below the last line.
                      minHeight: speedView ? 0 : `${lastPageEnd + endnoteExtraHeight + (pageLayout.bottomMargin / 72) * 96}px`,
                      paddingTop: `${pageLayout.topMargin}pt`,
                      paddingBottom: `${pageLayout.bottomMargin}pt`,
                      paddingLeft: `${pageLayout.leftMargin}in`,
                      paddingRight: `${pageLayout.rightMargin}in`,
                    }),
                    // CSS variables for element padding calculations
                    ...{ '--pl': `${pageLayout.leftMargin}in` } as React.CSSProperties,
                    ...{ '--pr': `${pageLayout.rightMargin}in` } as React.CSSProperties,
                    ...{ '--pw': `${pageLayout.pageWidth}in` } as React.CSSProperties,
                    // The document's typeface.  .screenplay-content sets its own
                    // font-family from --screenplay-font, so the inline
                    // fontFamily above never reaches the script text; the
                    // variable has to be overridden here for the page to
                    // actually render in the font the document is set in.
                    ...{
                      '--screenplay-font': fontStack(fontFamily),
                      '--screenplay-font-size': `${pageLayout.fontSize ?? fontSize}pt`,
                      '--script-scale': String(fontScaleOf(pageLayout)),
                    } as React.CSSProperties,
                  }}
                >
                  {/* Phone view: one divider per page break, numbered with the
                      page it opens. No headers, footers or footnotes — those
                      belong to the sheet, which this view does not draw. */}
                  {phoneView && overlays.map((ov) => (
                    <div
                      key={ov.pageNumber}
                      className="phone-page-break"
                      style={{ top: `${ov.top}px` }}
                    >
                      <span className="phone-page-break-label">
                        {/* Counted as the status bar counts — script pages,
                            the title page aside — or a locked page's label. */}
                        {tl('phonePage', { page: lockedLabel(ov.pageNumber) ?? ov.pageNumber })}
                      </span>
                    </div>
                  ))}

                  {/* Act and sequence colours in the left margin, under the page separators. */}
                  {structureBandsVisible && !phoneView && editor && <StructureBandsOverlay editor={editor} />}

                  {/* Page break separators — absolutely positioned, full page width */}
                  {!phoneView && !speedView && overlays.map((ov) => {
                    // `ov.pageNumber` counts script pages, ignoring the title page;
                    // the band shows the PRINTED number, which the starting-number
                    // offset can shift.
                    const headerPrinted = printedPageNumber(ov.pageNumber, headerFooter.startingPageNumber);
                    // The footer belongs to the page BEFORE this break. At the
                    // title-page break that previous page IS the title page, which
                    // is unnumbered and carries no header or footer.
                    const footerPrinted = printedPageNumber(ov.pageNumber - 1, headerFooter.startingPageNumber);
                    const showHeader = headerPrinted >= headerFooter.headerStartPage;
                    const showFooterForPrev = !ov.isTitlePage && footerPrinted >= headerFooter.footerStartPage;
                    return (
                    <div
                      key={ov.pageNumber}
                      className="page-sep"
                      style={{ top: `${ov.top}px` }}
                    >
                      <div className="page-sep-bottom" style={{ height: `${pageLayout.bottomMargin}pt`, position: 'relative' }}>
                        {ov.isDialogueSplit && moresContds.dialogueBreakContd && (
                          <div
                            className="page-sep-more"
                            // Beside-the-name formats print it in the name's column, as the PDF does.
                            style={ov.contdBeside ? { paddingLeft: `${ov.contdBeside[0]}in`, paddingRight: 0, textAlign: 'left' } : undefined}
                          >{moresContds.moreText}</div>
                        )}
                        {showFooterForPrev && renderHFBand('footer', footerPrinted, lockedLabel(ov.pageNumber - 1), actSceneOf(ov.pageNumber - 1))}
                        {/* The bottom band belongs to the page above this
                            break, which is the page whose footnotes these are —
                            the same off-by-one `footerPrinted` accounts for. */}
                        {!ov.isTitlePage && renderFootnotes(ov.pageNumber - 1)}
                      </div>
                      <div className="page-sep-gap" />
                      <div className="page-sep-top" style={{ height: `${pageLayout.topMargin}pt` }}>
                        {showHeader && renderHFBand('header', headerPrinted, lockedLabel(ov.pageNumber), actSceneOf(ov.pageNumber))}
                      </div>
                      {ov.isDialogueSplit && ov.characterName && moresContds.dialogueBreakContd && (
                        <div
                          className={`page-sep-contd${ov.contdBeside ? ' page-sep-contd-beside' : ''}`}
                          // In the name's column, on the first line of the speech it continues.
                          style={ov.contdBeside ? { paddingLeft: `${ov.contdBeside[0]}in` } : undefined}
                        >
                          {ov.characterName} <span style={{ textTransform: 'none' }}>{moresContds.contdText}</span>
                        </div>
                      )}

                    </div>
                    );
                  })}

                  {/* First script page header. Every other page's header hangs off
                      the page break above it; page 1 has no break above it unless a
                      title page precedes it, so without this the very first header
                      would have nowhere to render — invisible on screen even though
                      it printed. */}
                  {!phoneView && !speedView && (() => {
                    if (overlays.some((o) => o.isTitlePage)) return null; // the title-page break carries it
                    const printed = printedPageNumber(1, headerFooter.startingPageNumber);
                    if (printed < headerFooter.headerStartPage) return null;
                    return (
                      <div className="page-sep page-sep-first" style={{ top: 0 }}>
                        <div className="page-sep-top" style={{ height: `${pageLayout.topMargin}pt` }}>
                          {renderHFBand('header', printed, lockedLabel(1), actSceneOf(1))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Last page footer — no page break follows the last page, so render its footer separately */}
                  {!phoneView && !speedView && (() => {
                    const lastPage = overlays.length > 0
                      ? overlays[overlays.length - 1].pageNumber
                      : 1;
                    const printed = printedPageNumber(lastPage, headerFooter.startingPageNumber);
                    const showFooter = printed >= headerFooter.footerStartPage;
                    const footnotes = renderFootnotes(lastPage);
                    // Footnotes belong to the page whether or not it carries a
                    // footer — the two are unrelated, and a script whose footer
                    // starts on page 2 still cites sources on page 1.
                    if (!showFooter && !footnotes) return null;
                    return (
                      <div
                        className="page-sep"
                        style={{ top: `${lastPageEnd}px` }}
                      >
                        <div className="page-sep-bottom" style={{ height: `${pageLayout.bottomMargin}pt`, position: 'relative' }}>
                          {showFooter && renderHFBand('footer', printed, lockedLabel(lastPage), actSceneOf(lastPage))}
                          {footnotes}
                        </div>
                      </div>
                    );
                  })()}

                  {!phoneView && !speedView && footnotePlan && endnotePages.length > 0 && (
                    <EndnotePages
                      plan={footnotePlan}
                      pages={endnotePages}
                      layout={pageLayout}
                      lastPageEnd={lastPageEnd}
                      scriptPageCount={scriptPageCount}
                      renderBands={(pageNumber) => {
                        const printed = printedPageNumber(pageNumber, headerFooter.startingPageNumber);
                        return {
                          header: printed >= headerFooter.headerStartPage
                            ? renderHFBand('header', printed, lockedLabel(pageNumber), actSceneOf(pageNumber)) : null,
                          footer: printed >= headerFooter.footerStartPage
                            ? renderHFBand('footer', printed - 1, lockedLabel(pageNumber - 1), actSceneOf(pageNumber - 1)) : null,
                        };
                      }}
                    />
                  )}

                  <EditorContent editor={editor} />
                  {/* iPadOS paints no caret in a web view while the soft
                      keyboard is down, which is how the Pencil is used, so the
                      app draws one. A sibling of the editor, never inside it —
                      ProseMirror replaces its own children. */}
                  <PencilCaret
                    editor={editor}
                    enabled={isTouch && !isHistoryMode}
                    // While the handwriting panel is up the editor does not hold
                    // focus — the writing field does — but the writer still has
                    // to see which line the next insert lands on, and iPadOS
                    // draws nothing for an unfocused view.
                    showUnfocused={scribbleOpen}
                  />
                  {/* And no selection handles either, so the app draws those
                      too — see SelectionHandles.tsx. Same reason it is a
                      sibling and not a child of the editor. */}
                  <SelectionHandles
                    editor={editor}
                    enabled={needsSelectionHandles() && !isHistoryMode}
                  />
                </div>
              </div>
              </div>
              {parallelOutlineOpen && dockLayout && !phoneView && !scriptHidden && editor && (
                <ParallelOutline editor={editor} pageBreaks={overlays} onClose={toggleParallelOutline}
                  sheetOffset={speedView ? 0 : (pageLayout.bottomMargin / 72) * 96 + PAGE_GAP_PX} />
              )}
            </div>
          <div className="split-pane-home" ref={companionSplitHome} hidden={!companionSplit} />
          </div>
          {/* The scenes as one strip under the script; the same component is
              the timeline inside the Index Cards view. */}
          {!isHistoryMode && storyMapOpen && editor && !outlineOpen && !statisticsOpen && !beatBoardOpen && !indexCardsOpen && (
            <StoryMap editor={editor} onRequestClose={toggleStoryMap} scrollContainer={editorMainRef.current} />
          )}
          {/* Table Read docks over the bottom of the script it is reading. */}
          {storyTimelineOpen && editor && !(dockLayout && poppedOut[STORY_TIMELINE_PANEL]) && (
            <StoryTimeline editor={editor} isCollabGuest={isCollabGuest} docked={foldDock} canPopOut={dockLayout} onClose={closeStoryTimeline} />
          )}
          <div className="fold-panel-home" ref={tableReadHome} />
          {dockLayout && bottomDockVisible && (
            <div className="panel-resize-handle panel-resize-handle-row" role="separator" aria-orientation="horizontal" tabIndex={0}
              aria-label={tg('menu:pluginPanels.resize')} aria-valuenow={bottomDockHeight} aria-valuemin={MIN_BOTTOM_HEIGHT}
              onKeyDown={event => {
                const step = event.key === 'ArrowUp' ? 20 : event.key === 'ArrowDown' ? -20 : 0;
                if (!step) return;
                event.preventDefault();
                setBottomDockHeight((h) => clampBottomHeight(clampBottomHeight(h, window.innerHeight) + step, window.innerHeight));
              }}
              onPointerDown={handleBottomResizePointerDown} style={{ touchAction: 'none' }} />
          )}
          {dockLayout && <WorkspaceDock dock="bottom" layout={renderLayout} panels={dockedPanels} renderNavigator={renderDockNavigator} height={bottomDockHeight} />}
        </div>
        {dockLayout ? (
          <>
            {endDockVisible && (
              <div className="panel-resize-handle" role="separator" aria-orientation="vertical" tabIndex={0}
                aria-label={tg('menu:pluginPanels.resize')} aria-valuenow={Math.round(rightPanelWidth)} aria-valuemin={200} aria-valuemax={600}
                onKeyDown={event => {
                  const next = panelResize(rightPanelWidth, event.key, 'right', getComputedStyle(event.currentTarget).direction === 'rtl');
                  if (next !== null) { event.preventDefault(); setRightPanelWidth(Math.max(200, Math.min(600, next))); }
                }}
                onPointerDown={(e) => handleResizePointerDown('right', e)} style={{ touchAction: 'none' }} />
            )}
            <WorkspaceDock dock="end" layout={renderLayout} panels={dockedPanels} renderNavigator={renderDockNavigator} width={rightPanelWidth} />
            {/* The writing pad floats; it is not a dock panel. The same key as the
                overlay branch's dock below keeps the pad mounted, with its draft,
                when a resize crosses the 1100px line between the two. */}
            <FoldablePanelDock key="fold-panels" active={false} panels={[companionPanel,
          { id: 'handwriting', label: tg('editor:scribble.title'), open: scribbleOpen, dock: scribbleDocked, activationKey: scribbleActivation,
            home: scribbleHome, keepHomeWhenClosed: true,
            content: scribbleOpen && editor ? <ScribbleInput editor={editor} docked={scribbleDocked} viewportConstrained={padPosture && !padCanDock} onClose={() => setScribbleOpen(false)} /> : null },
            ]} />
          </>
        ) : (
          <>
          {!isHistoryMode && rightPanelVisible && (
            <div className="panel-resize-handle" role="separator" aria-orientation="vertical" tabIndex={0}
              aria-label={tg('menu:pluginPanels.resize')} aria-valuenow={Math.round(rightPanelWidth)} aria-valuemin={200} aria-valuemax={600}
              onKeyDown={event => {
                const next = panelResize(rightPanelWidth, event.key, 'right', getComputedStyle(event.currentTarget).direction === 'rtl');
                if (next !== null) { event.preventDefault(); setRightPanelWidth(Math.max(200, Math.min(600, next))); }
              }}
              onPointerDown={(e) => handleResizePointerDown('right', e)} style={{ touchAction: 'none' }} />
          )}
          <FoldablePanelDock key="fold-panels" active={!isHistoryMode && foldDock} panels={[
            companionPanel,
            ...(!isHistoryMode ? [
              { id: 'notes', label: tg('menu:view.notesPanel'), open: scriptNotesOpen, content: <ScriptNotes editor={editor} isCollabGuest={isCollabGuest} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'characters', label: tg('menu:view.characters'), open: characterProfilesOpen, content: <CharacterProfiles editor={editor} projectId={currentProject?.id || ''} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'tags', label: tg('menu:view.tags'), open: tagsPanelOpen, content: <TagsPanel editor={editor} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'locations', label: tg('menu:view.locations'), open: locationDatabaseOpen, content: <LocationDatabase editor={editor} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'scene-details', label: tg('menu:view.sceneDetails'), open: sceneDetailsOpen, content: <SceneDetailsPanel editor={editor} projectId={currentProject?.id || ''} isCollabGuest={isCollabGuest} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'tuner', label: tg('menu:view.dialogueTuner'), open: dialogueTunerOpen, content: <DialogueTuner editor={editor} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'suggestions', label: tg('menu:view.suggestions'), open: suggestionsPanelOpen, content: <SuggestionsPanel editor={editor} style={{ width: rightPanelWidth, minWidth: rightPanelWidth }} /> },
              { id: 'plugin', label: foldPlugin?.label ?? tg('menu:pluginPanels.tabs'), open: !!foldPlugin, activationKey: foldPlugin?.activation, keepHomeWhenClosed: true,
                content: <PluginPanelTabs editor={editor} strip={!sideBarShown} width={rightPanelWidth} onResizeKeyboard={setRightPanelWidth} onActiveChange={setFoldPlugin} onResizePointerDown={(e) => handleResizePointerDown('right', e)} /> },
              { id: 'table-read', label: tg('menu:tools.tableRead'), open: tableReadOpen && !statisticsOpen && (!beatBoardOpen || companionDocked), home: tableReadHome,
                content: tableReadOpen && editor && !statisticsOpen && (!beatBoardOpen || companionDocked) ? <TableReadPanel editor={editor} /> : null },
            ] : []),
            { id: 'handwriting', label: tg('editor:scribble.title'), open: scribbleOpen, dock: scribbleDocked, activationKey: scribbleActivation,
              home: scribbleHome, keepHomeWhenClosed: true,
              content: scribbleOpen && editor ? <ScribbleInput editor={editor} docked={scribbleDocked} viewportConstrained={padPosture && !padCanDock} onClose={() => setScribbleOpen(false)} /> : null },
          ]} />
          </>
        )}
        {sideBarShown && typingSideBar !== 'away' && <SideBar openAddOn={foldPlugin?.id ?? null} customisable={dockLayout} />}
      </div>
      {!isHistoryMode && <PluginBottomPanels editor={editor} />}
      {!isHistoryMode && !phoneWriting && !(tabletWriting && shortWhileWriting) && (
        <div className="status-bar-row" style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
          <StatusBar editor={editor} editorMain={editorMainEl} />
          <PluginStatusBarItems editor={editor} />
        </div>
      )}
      {!isHistoryMode && phoneBars && (phoneWriting ? <PhoneElements editor={editor} /> : <PhoneTabBar editor={editor} editorMain={editorMainEl} />)}
      {tabletWriting && <PhoneElements editor={editor} />}
      {focusActive && focusStrip && (
        <div className="focus-strip">
          {FOCUS_STRIP_ITEMS.map((id) => <StatusItem key={id} id={id} editor={editor} lead={false} />)}
        </div>
      )}
      {!isHistoryMode && (
        <SearchReplace
          editor={editor}
          onFindInProject={canFindInProject ? (query) => {
            const find = useProjectFindStore.getState();
            if (query.term) find.setQuery(currentProject.id, query);
            find.setOpen(true);
          } : undefined}
        />
      )}
      {canFindInProject && projectFindOpen && editor && (
        <ProjectFindDialog
          projectId={currentProject.id}
          listScripts={() => projectApi.listScripts(currentProject.id)}
          readScript={(id) => scriptApi.getScript(currentProject.id, id, { checkLive: false })}
          openScript={{ id: currentScriptId, read: () => editor.getJSON() }}
          movesEveryone={collabMode && isCollabHost}
          onOpen={handleOpenFoundScript}
          onClose={() => useProjectFindStore.getState().setOpen(false)}
        />
      )}
      {!isHistoryMode && <FormattingBubble editor={editor} />}
      {!isHistoryMode && <WhatMovedCard />}
      {!isHistoryMode && <GoToPage editor={editor} onGoToPage={handleGoToPage} />}
      <ZoomPanel />
      {!isHistoryMode && pickerState.visible && (
        <ElementPicker
          position={pickerState.position}
          defaultType={pickerState.defaultType}
          availableTypes={pickerState.availableTypes}
          onSelect={handlePickerSelect}
          onInsertBlankLine={pickerState.blankLine ? handlePickerInsertLine : undefined}
          onInsertAvRow={pickerState.avCell ? handlePickerInsertAvRow : undefined}
          onDismiss={handlePickerDismiss}
        />
      )}
      {!isHistoryMode && smartTypeState.visible && !pickerState.visible && (
        <SmartTypePopup
          key={`${smartTypeState.requireNavigation ? 'nav' : 'cue'}:${smartTypeState.suggestions.join('\u0000')}:${Math.round(smartTypeState.position.top)}:${Math.round(smartTypeState.position.left)}`}
          position={smartTypeState.position}
          suggestions={smartTypeState.suggestions}
          requireNavigation={smartTypeState.requireNavigation}
          onSelect={handleSmartTypeSelect}
          onDismiss={handleSmartTypeDismiss}
        />
      )}
      {/* Context menu on mobile: 3-finger touch only */}
      {!isHistoryMode && ctxMenuState.visible && editor && (
        <ScriptContextMenu
          editor={editor}
          position={ctxMenuState.position}
          spellInfo={ctxMenuState.spellInfo}
          grammarInfo={ctxMenuState.grammarInfo}
          onClose={handleCtxMenuClose}
          onOpenFormatPanel={() => {
            // Block opening if element disallows all format overrides
            if (editor) {
              const tpl = useFormattingTemplateStore.getState().getActiveTemplate();
              if (tpl.mode === 'enforce') {
                const rule = getCurrentElementRule(editor, tpl);
                if (rule && !rule.allowFormatOverride) return;
              }
            }
            setFormatPanelOpen(true);
          }}
          overrideSelection={ctxMenuState.savedSelection}
          isCollabGuest={isCollabGuest}
        />
      )}
      {!isHistoryMode && editor && <StoryLinks editor={editor} isCollabGuest={isCollabGuest} />}
      {!isHistoryMode && writingGoalsOpen && <WritingGoalsDialog editor={editor} />}
      {!isHistoryMode && thesaurusOpen && editor && <ThesaurusDialog editor={editor} onClose={closeThesaurus} />}
      {!isHistoryMode && formatPanelOpen && editor && (
        <FormatPanel editor={editor} onClose={() => setFormatPanelOpen(false)} />
      )}
      {!isHistoryMode && renamingCharacter && editor && (
        <RenameCharacterDialog
          key={renamingCharacter}
          editor={editor}
          name={renamingCharacter}
          onClose={() => setRenamingCharacter(null)}
        />
      )}
      {!isHistoryMode && bookmarkEditing && editor && (
        <BookmarkDialog
          key={`${bookmarkEditing.pos}:${bookmarkEditing.name}`}
          editor={editor}
          pos={bookmarkEditing.pos}
          initialName={bookmarkEditing.name}
          isNew={bookmarkEditing.isNew}
          onClose={() => setBookmarkEditing(null)}
        />
      )}
      {!isHistoryMode && spellModalOpen && editor && (
        <SpellCheckModal
          editor={editor}
          onClose={() => setSpellModalOpen(false)}
        />
      )}
      {!isHistoryMode && grammarModalOpen && editor && (
        <WritingSuggestionsModal
          editor={editor}
          onClose={() => setGrammarModalOpen(false)}
        />
      )}
      {!isHistoryMode && grammarRulesPanelOpen && (
        <GrammarRulesPanel onClose={() => setGrammarRulesPanelOpen(false)} />
      )}
      {!isHistoryMode && <VersionHistory />}
      {!isHistoryMode && paragraphHistoryOpen && editor && (
        <ParagraphHistoryDialog editor={editor} onClose={() => setParagraphHistoryOpen(false)} />
      )}
      {!isHistoryMode && currentProject && <AssetManager projectId={currentProject.id} onOpenBeside={(asset) => {
        useAssetStore.getState().setAssetManagerOpen(false);
        useEditorStore.getState().openResearch(asset.id);
      }} />}
      {!isHistoryMode && openFileOpen && (
        <OpenFile
          onOpen={handleOpenFile}
          onClose={() => setOpenFileOpen(false)}
          onManageProjects={handleOpenFileManageProjects}
          onManageProject={handleOpenFileManageProject}
        />
      )}
      {!isHistoryMode && <VoiceProviderDialog />}
      {!isHistoryMode && showWelcome && !recoveryPending && <WelcomeDialog onChoice={handleWelcomeChoice} />}
      {/* After the recovery prompt, never alongside it — two launch dialogs at
          once is what #68 warned about. */}
      {!isHistoryMode && !collabMode && sceneSpacingPrompt
        && !recoveryPending && !recoveryPromptOpen && (
        <SceneSpacingPromptDialog onAnswer={handleSceneSpacingAnswer} />
      )}
      {!isHistoryMode && !collabMode && (
        <RecoveryPromptDialog
          editorReady={!!editor}
          currentProjectId={currentProject?.id ?? null}
          currentScriptId={currentScriptId}
          onRestore={handleRecoveryRestore}
          onOpenChange={handleRecoveryOpenChange}
          onChecked={handleRecoveryChecked}
        />
      )}
      {openElsewhere && (
        <DocumentOpenElsewhereDialog
          other={openElsewhere}
          documentTitle={openElsewhereTitle || backupDocumentTitle}
          onSwitch={switchToOtherWindow}
          onOpenAnyway={openDuplicateAnyway}
        />
      )}
      {!isHistoryMode && saveAsOpen && (
        <SaveAsDialog
          defaultProjectName={currentProject?.name || 'My Project'}
          defaultFileName={useEditorStore.getState().documentTitle || 'First Draft'}
          defaultDestination={
            currentProject && useProjectStore.getState().isCloudProject(currentProject.id)
              ? 'cloud'
              : 'local'
          }
          onSaved={handleSaveAsComplete}
          onProjectReady={handlePromoteImagesInto}
          onClose={() => setSaveAsOpen(false)}
          buildContent={buildSaveContent}
          captureWritingSave={captureWritingSave}
        />
      )}
      {!isHistoryMode && compareVersionOpen && (
        <CompareVersionPicker
          onSelect={handleCompareVersionSelect}
          onClose={() => setCompareVersionOpen(false)}
        />
      )}
      {!isHistoryMode && titlePageEditorOpen && editor && (
        <TitlePageEditor
          editor={editor}
          onClose={() => setTitlePageEditorOpen(false)}
        />
      )}
      {fontsDialogOpen && (
        <FontsDialog onClose={() => setFontsDialogOpen(false)} />
      )}

      {!isHistoryMode && moresContdsOpen && (
        <MoresContdsDialog onClose={() => setMoresContdsOpen(false)} />
      )}
      {!isHistoryMode && footnoteDialogOpen && (
        <FootnoteDialog onClose={() => setFootnoteDialogOpen(false)} />
      )}
      {!isHistoryMode && notesRoundsView && editor && (
        <NotesRoundsDialog editor={editor} view={notesRoundsView} onView={setNotesRoundsView} />
      )}
      {!isHistoryMode && headerFooterOpen && (
        <HeaderFooterDialog
          focusBand={headerFooterFocus}
          // Clear the focus hint on the way out: the menu opens this dialog
          // without one, and a stale band would steal the caret next time.
          onClose={() => { setHeaderFooterOpen(false); setHeaderFooterFocus(undefined); }}
        />
      )}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleImageFileChange}
      />
      {!isHistoryMode && shareDialogOpen && currentProject && currentScriptId && (
        <ShareDialog
          projectId={currentProject.id}
          scriptId={currentScriptId}
          scriptTitle={useEditorStore.getState().documentTitle}
          isCollabActive={collabMode}
          onStartCollab={handleStartCollab}
          onClose={() => setShareDialogOpen(false)}
          onUseInviteCode={offerInviteCode}
        />
      )}
      {!isHistoryMode && inviteCodeOpen && currentProject && currentScriptId && (
        <InviteCodeDialog
          scriptTitle={useEditorStore.getState().documentTitle}
          host={cowriteHost}
          onStart={handleStartCowrite}
          onClose={() => setInviteCodeOpen(false)}
        />
      )}
      {collabLoginOpen && (
        <CollabLoginDialog
          onClose={() => setCollabLoginOpen(false)}
          onUseInviteCode={offerInviteCode}
          onSuccess={() => {
            setCollabLoginOpen(false);
            setShareDialogOpen(true);
          }}
        />
      )}
      {joinCollabOpen && (
        <JoinCollabDialog
          onJoin={handleJoinCollab}
          onJoinByCode={handleJoinByCode}
          onClose={() => setJoinCollabOpen(false)}
        />
      )}
      {dragOverEditor && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(37,99,235,.15)',
          border: '3px dashed var(--fd-accent, #2563eb)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          pointerEvents: 'none',
        }}>
          <div style={{
            background: 'var(--fd-bg)', padding: '20px 32px', borderRadius: 12,
            boxShadow: '0 8px 32px rgba(0,0,0,.3)', fontSize: 16, fontWeight: 600,
            color: 'var(--fd-text)',
          }}>
            {tl('drop.title')}
          </div>
        </div>
      )}
      {dropConfirmOpen && (
        <ModalOverlay className="dialog-overlay" onClick={handleDropConfirmCancel}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{tl('drop.unsavedTitle')}</div>
            <div className="dialog-body">
              <p style={{ margin: 0, fontSize: 14, color: 'var(--fd-text)' }}>
                {tl('drop.unsavedBody')}
              </p>
            </div>
            <div className="dialog-actions">
              <button onClick={handleDropConfirmCancel}>{tl('common:cancel')}</button>
              <button onClick={handleDropConfirmDiscard}>{tl('drop.discard')}</button>
              <button className="dialog-primary" onClick={handleDropConfirmSave}>{tl('drop.saveAndOpen')}</button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};

export default ScreenplayEditor;
