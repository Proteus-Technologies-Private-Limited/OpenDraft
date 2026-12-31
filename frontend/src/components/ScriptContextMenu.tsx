import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { Transaction } from '@tiptap/pm/state';
import {
  addAlternateTransaction,
  alternateTargetAt,
  alternatesOf,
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
  sceneAlternatesOf,
} from '../editor/sceneAlternates';
import type { Editor } from '@tiptap/react';
import { isOwn, resolveSuggestionTransaction, suggestionAt } from '../editor/suggestions';
import { useSuggestModeStore, suggestionAuthor } from '../stores/suggestModeStore';
import { NOTE_COLORS, type ElementType } from '../stores/editorStore';
import { elementLabel, revisionColorLabel } from '../editor/elementLabels';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { characterKey, singleLine } from '../utils/nodeText';
import { spellChecker, PROJECT_DICT_TARGET } from '../editor/spellchecker';
import { spellCheckPluginKey } from '../editor/extensions/SpellCheck';
import { grammarPluginKey } from '../editor/extensions/Grammar';
import { grammarIgnore, GrammarIgnore } from '../editor/grammar/grammarIgnore';
import { RETEXT_CATEGORY_META } from '../editor/grammar/retextProvider';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { getCurrentElementRule, getLockedFormatting } from '../utils/effectiveFormatting';
import { pasteAsFountain } from '../utils/pasteFountain';
import { supportsApplePencil } from '../services/platform';
import { requestHandwriting } from '../utils/handwriting';
import { elementShortcutSpec } from '../utils/keyboardShortcuts';
import { formatShortcut } from '../utils/shortcuts';
import { useSettingsStore } from '../stores/settingsStore';
import {
  copySelection, cutSelection, pasteIntoEditor, pasteWithoutFormatting,
  type ClipboardResult,
} from '../utils/clipboardCommands';
import { showToast } from './Toast';
import { removeScriptNoteMarks } from '../editor/scriptNoteMarks';
import { pendingTagForRange } from '../utils/annotationSelection';
import { applyCaseToSelection, type CaseTransform } from '../editor/caseTransform';
import { formattingPresent } from '../editor/removeFormatting';
import { TextSelection } from '@tiptap/pm/state';
import { isAvCellPos } from '../editor/extensions/AvBlock';
import { pickerColors, revisionSequenceFor } from '../editor/revisionColors';
import { bookmarkTargetAt } from '../utils/bookmarks';
import { branchLineAt } from '../utils/branches';
import { useBranchesStore } from '../stores/branchesStore';
import { hookTargetAt, isEpisodeFormat, listEpisodeMarkers, paywallTargetAt, toggleHook, togglePaywall } from '../utils/episodeMarkers';
import { editBookmarkAtSelection, removeBookmark } from './bookmarkActions';
import { speakerAt } from '../utils/dialogueTuner';
import { useEditorTransactions } from '../hooks/useEditorTransactions';
import { loadThesaurus, lookUp, matchCase, thesaurusFits, topSynonyms, wordAtSelection } from '../utils/thesaurus';
import { useThesaurusStore } from '../stores/thesaurusStore';
import { useStoryLinksStore } from '../stores/storyLinksStore';
import { storyNameAt } from '../utils/storyLinks';
import { currentStoryNames, loadStoryNames } from '../utils/storyNames';
import { shortcutForCommand } from '../utils/keyboardShortcuts';

const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl+';
const shift = isMac ? '⇧' : 'Shift+';

/**
 * A submenu that stays on screen.
 *
 * The natural place for one is flush to the right of its row and aligned with
 * it, which is all CSS could say. Near an edge that place is off screen: a long
 * Element list opened low on the page ran past the bottom of the window with no
 * way to reach the rest of it, and the same for Revision Color.
 *
 * So the panel is placed against the row it belongs to: flipped to the left of
 * the menu when there is no room to the right, lifted when it would run off the
 * bottom, and capped to the window with its own scrollbar when it is taller
 * than the screen. `position: fixed` rather than absolute, so the parent menu
 * can scroll when it is itself too tall without clipping its own submenus.
 */
const CtxSubmenu: React.FC<{
  anchorRef: React.RefObject<HTMLElement | null>;
  className?: string;
  children: React.ReactNode;
}> = ({ anchorRef, className = '', children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ style: React.CSSProperties; flipped: boolean }>(
    { style: { left: 0, top: 0, visibility: 'hidden' }, flipped: false },
  );

  // Layout effect, not effect: this runs after the panel is measurable but
  // before the browser paints, so it is never seen in the wrong place.
  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    const GAP = 8;
    const a = anchor.getBoundingClientRect();
    const width = el.offsetWidth;
    const natural = el.scrollHeight;
    const maxHeight = window.innerHeight - GAP * 2;
    const height = Math.min(natural, maxHeight);

    let flipped = false;
    let left = a.right;
    if (left + width > window.innerWidth - GAP) {
      left = a.left - width;
      flipped = true;
      // Wider than the space either side: give up on flipping and just fit.
      if (left < GAP) {
        left = Math.max(GAP, window.innerWidth - GAP - width);
        flipped = false;
      }
    }
    let top = a.top - 4;
    if (top + height > window.innerHeight - GAP) top = window.innerHeight - GAP - height;
    if (top < GAP) top = GAP;

    setPlaced({
      style: { left, top, maxHeight: natural > maxHeight ? maxHeight : undefined },
      flipped,
    });
  }, [anchorRef]);

  return (
    <div
      ref={ref}
      className={`ctx-submenu${placed.flipped ? ' is-flipped' : ''}${className ? ` ${className}` : ''}`}
      style={placed.style}
    >
      {children}
    </div>
  );
};

// Element types shown in the submenu; the first eight have shortcuts (utils/keyboardShortcuts).
const ELEMENT_MENU_ITEMS: ElementType[] = [
  'sceneHeading', 'action', 'character', 'dialogue', 'parenthetical', 'transition', 'general', 'shot',
  'newAct', 'endOfAct', 'lyrics', 'showEpisode', 'castList',
];


interface SpellInfo {
  word: string;
  from: number;
  to: number;
  suggestions: string[];
}

interface GrammarInfo {
  from: number;
  to: number;
  ruleId: string;
  message: string;
  severity: 'style' | 'grammar';
  suggestions: string[];
}

interface ScriptContextMenuProps {
  editor: Editor;
  position: { x: number; y: number };
  spellInfo: SpellInfo | null;
  grammarInfo: GrammarInfo | null;
  onClose: () => void;
  onOpenFormatPanel: () => void;
  /** Pre-captured selection from long-press (touch devices blur the editor before mounting). */
  overrideSelection?: { from: number; to: number };
  /** A guest in someone else's session: the script's checkpoints are not theirs to read. */
  isCollabGuest?: boolean;
}

const ScriptContextMenu: React.FC<ScriptContextMenuProps> = ({
  editor,
  position,
  spellInfo,
  grammarInfo,
  onClose,
  onOpenFormatPanel,
  overrideSelection,
  isCollabGuest = false,
}) => {
  const { t } = useTranslation(['editor', 'common', 'tools', 'menu', 'story']);
  useEditorTransactions(editor);
  const setGrammarRuleEnabled = useEditorStore((s) => s.setGrammarRuleEnabled);
  const menuRef = useRef<HTMLDivElement>(null);
  const pictureType = (editor.state.selection as { node?: { type: { name: string } } }).node?.type.name;
  const pictureSelected = pictureType === 'screenplayImage' || pictureType === 'avImage';
  // Only one submenu is open at a time.
  const [openSub, setOpenSub] = useState<'element' | 'style' | 'revision' | 'character' | 'alternates' | 'synonyms' | null>(null);
  // Each submenu is placed against the row it hangs off, so each row needs a ref.
  const elementMenuShortcut = useSettingsStore((st) => st.elementMenuShortcut);
  const shortcutOverrides = useSettingsStore((st) => st.shortcutOverrides);
  const elementSubAnchor = useRef<HTMLDivElement>(null);
  const styleSubAnchor = useRef<HTMLDivElement>(null);
  const revisionSubAnchor = useRef<HTMLDivElement>(null);
  const characterSubAnchor = useRef<HTMLDivElement>(null);
  const alternatesSubAnchor = useRef<HTMLDivElement>(null);
  const synonymsSubAnchor = useRef<HTMLDivElement>(null);
  // The word right-clicked, for Synonyms: one word, in an English script the
  // writer can edit. A misspelling gets suggestions instead. A long-press
  // passes its own selection, read here before it is put back in the editor.
  const pressedWord = () => {
    const { state } = editor;
    if (!overrideSelection) return wordAtSelection(state);
    const size = state.doc.content.size;
    try {
      return wordAtSelection({ doc: state.doc, selection: TextSelection.create(state.doc, Math.min(overrideSelection.from, size), Math.min(overrideSelection.to, size)) });
    } catch {
      return null;
    }
  };
  const [synonymTarget] = useState(() => {
    if (spellInfo || !editor.isEditable || !thesaurusFits(spellChecker.getEnabledLanguages())) return null;
    const found = pressedWord();
    return found && !/\s/.test(found.word) ? found : null;
  });
  // The entry found (its word may be the base form, "walk" for "walked"), or the load failing.
  const [synonyms, setSynonyms] = useState<{ word: string; list: string[] } | 'failed' | null>(null);
  // The thesaurus is loaded when the submenu is first opened, not on every right-click.
  const wantSynonyms = openSub === 'synonyms';
  useEffect(() => {
    if (!synonymTarget || !wantSynonyms || synonyms !== null) return;
    let live = true;
    loadThesaurus()
      .then((thesaurus) => {
        const found = lookUp(thesaurus, synonymTarget.word);
        if (live) setSynonyms({ word: found?.word ?? synonymTarget.word, list: found ? topSynonyms(found, 8, synonymTarget.word) : [] });
      })
      .catch((err) => {
        console.error('[thesaurus] could not load', err);
        if (live) setSynonyms('failed');
      });
    return () => { live = false; };
  }, [synonymTarget, wantSynonyms, synonyms]);
  const addDictAnchor = useRef<HTMLDivElement>(null);
  const [addDictSubOpen, setAddDictSubOpen] = useState(false);
  const appendWordToGlobalDictionary = useEditorStore((s) => s.appendWordToGlobalDictionary);
  const setRenamingCharacter = useEditorStore((s) => s.setRenamingCharacter);
  const revisionHistory = useEditorStore((s) => s.revisionHistory);
  const revisionSequence = useEditorStore((s) => revisionSequenceFor(s.revisionSettings, s.revisionColor, s.revisionHistory));

  const {
    revisionMode, setRevisionMode, revisionColor, setRevisionColor,
    toggleScriptNotes, scriptNotesOpen, addNote, deleteNote, setNoteFilter,
    toggleCharacterProfiles, characterProfilesOpen,
    deleteTag, tagsPanelOpen, toggleTagsPanel, setPendingTagSelection, setTagPanelTarget,
  } = useEditorStore();

  // Per-attribute locking for the current element
  const activeTemplate = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const isEnforceMode = activeTemplate.mode === 'enforce';
  const rule = getCurrentElementRule(editor, activeTemplate);
  const locked = getLockedFormatting(rule, isEnforceMode);

  // Use overrideSelection (from long-press on touch) if available,
  // otherwise capture from editor state (desktop right-click).
  const selFrom = overrideSelection?.from ?? editor.state.selection.from;
  const selTo = overrideSelection?.to ?? editor.state.selection.to;
  const savedSelection = useRef({ from: selFrom, to: selTo, empty: selFrom === selTo });

  // Restore ProseMirror selection so editor commands work correctly.
  // Wrapped in try/catch — positions may be stale if the document changed.
  useEffect(() => {
    if (overrideSelection && overrideSelection.from !== overrideSelection.to) {
      try {
        const docSize = editor.state.doc.content.size;
        const from = Math.min(overrideSelection.from, docSize);
        const to = Math.min(overrideSelection.to, docSize);
        if (from < to) {
          const { TextSelection } = require('@tiptap/pm/state');
          const { tr } = editor.state;
          tr.setSelection(TextSelection.create(editor.state.doc, from, to));
          editor.view.dispatch(tr);
        }
      } catch (e) {
        console.warn('ScriptContextMenu: failed to restore selection', e);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const safeSelFrom = Math.min(selFrom, editor.state.doc.content.size);
  const $from = editor.state.doc.resolve(safeSelFrom);
  const currentNodeType = $from.parent.type.name as ElementType;
  const hasSelection = !savedSelection.current.empty;

  // Context-sensitive: show dual dialogue for character/dialogue/parenthetical
  const showDualDialogue = ['character', 'dialogue', 'parenthetical', 'lyrics'].includes(currentNodeType);
  // Context-sensitive: show scene properties for scene headings
  const showSceneProps = currentNodeType === 'sceneHeading';
  // Context-sensitive: show character profile for character/dialogue/parenthetical
  const showCharProfile = ['character', 'dialogue', 'parenthetical'].includes(currentNodeType);
  const canRenameCharacter = currentNodeType === 'character' && !!characterKey($from.parent.textContent);
  const tunerSpeaker = showCharProfile ? speakerAt(editor.state.doc, safeSelFrom) : null;
  // Context-sensitive: AV row actions inside a two-column AV body. On iPhone and
  // iPad this menu opens on a three-finger tap, so it is one of the row controls
  // that needs no hardware keyboard — issue #116.
  const showAvRow = isAvCellPos($from);
  // The character, location or Story Bible entry named where the click was.
  const [storyName, setStoryName] = useState(() => storyNameAt(editor.state.doc, safeSelFrom, currentStoryNames()));
  useEffect(() => {
    if (storyName) return;
    let closed = false;
    void loadStoryNames().then((names) => {
      if (!closed && !editor.isDestroyed) setStoryName(storyNameAt(editor.state.doc, safeSelFrom, names));
    });
    return () => { closed = true; };
    // Once, for the place the menu was opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const storyShortcut = shortcutForCommand('story-element', shortcutOverrides);
  const bookmarkTarget = bookmarkTargetAt(editor.state.doc, safeSelFrom);
  // Vertical Series only, or a script that already carries the markers. A
  // marker is formatting, which Suggest mode can't propose, so not while suggesting.
  const showEpisodeMarkers = editor.isEditable && !useSuggestModeStore.getState().suggesting
    && (isEpisodeFormat(activeTemplate) || listEpisodeMarkers(editor.state.doc).length > 0);
  const hookTarget = showEpisodeMarkers ? hookTargetAt(editor.state.doc, safeSelFrom) : null;
  const branchLine = editor.isEditable ? branchLineAt(editor.state.doc, safeSelFrom) : null;
  const paywallTarget = showEpisodeMarkers ? paywallTargetAt(editor.state.doc, safeSelFrom) : null;

  // Detect if cursor is on an existing script note
  const existingNoteId = (() => {
    const markType = editor.schema.marks.scriptNote;
    if (!markType) return null;
    const pos = editor.state.selection.$from;
    const storedMarks = pos.marks();
    let noteMark = storedMarks.find((m) => m.type === markType);
    if (!noteMark) {
      const node = pos.nodeAfter || pos.nodeBefore;
      if (node?.marks) {
        noteMark = node.marks.find((m) => m.type === markType);
      }
    }
    return noteMark ? (noteMark.attrs.noteId as string) : null;
  })();

  // Detect if cursor is on an existing production tag
  const existingTagInfo = (() => {
    const markType = editor.schema.marks.productionTag;
    if (!markType) return null;
    const pos = editor.state.selection.$from;
    // Check storedMarks first, then marks on the text node at this position
    const storedMarks = pos.marks();
    let tagMark = storedMarks.find((m) => m.type === markType);
    if (!tagMark) {
      // Check the text node at this position directly
      const node = pos.nodeAfter || pos.nodeBefore;
      if (node?.marks) {
        tagMark = node.marks.find((m) => m.type === markType);
      }
    }
    return tagMark ? { tagId: tagMark.attrs.tagId as string, categoryId: tagMark.attrs.categoryId as string } : null;
  })();

  // Close on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Adjust position to keep menu in viewport
  const [adjustedPos, setAdjustedPos] = useState(position);
  useEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    let x = position.x;
    let y = position.y;
    if (x + rect.width > window.innerWidth - 8) {
      x = window.innerWidth - rect.width - 8;
    }
    if (y + rect.height > window.innerHeight - 8) {
      y = window.innerHeight - rect.height - 8;
    }
    if (x < 8) x = 8;
    if (y < 8) y = 8;
    setAdjustedPos({ x, y });
  }, [position]);

  const triggerSpellRecheck = useCallback(() => {
    const { tr } = editor.state;
    tr.setMeta(spellCheckPluginKey, { toggle: false });
    editor.view.dispatch(tr);
    requestAnimationFrame(() => {
      const tr2 = editor.state.tr;
      tr2.setMeta(spellCheckPluginKey, { toggle: true });
      editor.view.dispatch(tr2);
    });
  }, [editor]);

  // ── Action handlers ──

  const handleUndo = () => { editor.chain().focus().undo().run(); onClose(); };
  const handleRedo = () => { editor.chain().focus().redo().run(); onClose(); };

  // Shared with the Edit menu: ProseMirror's selection rather than the DOM's,
  // which is what survives this menu taking focus. See utils/clipboardCommands.
  const runClipboard = async (command: () => Promise<ClipboardResult>) => {
    const result = await command();
    if (!result.ok && result.error) showToast(result.error, 'error');
    onClose();
  };
  const handleCut = () => runClipboard(() => cutSelection(editor));
  const handleCopy = () => runClipboard(() => copySelection(editor));
  const handlePaste = () => runClipboard(() => pasteIntoEditor(editor));
  const handlePasteWithoutFormatting = () => runClipboard(() => pasteWithoutFormatting(editor));
  const handlePasteAsFountain = async () => {
    const result = await pasteAsFountain(editor);
    if (!result.ok && result.error) showToast(result.error, 'error');
    onClose();
  };

  const handleSelectAll = () => { editor.chain().focus().selectAll().run(); onClose(); };
  const handleDelete = () => {
    if (hasSelection) {
      editor.chain().focus().deleteSelection().run();
    }
    onClose();
  };

  const handleSetElement = (type: ElementType) => {
    editor.chain().focus().setNode(type).run();
    onClose();
  };

  const handleInsertAvRowAbove = () => { editor.chain().focus().insertAvRow('above').run(); onClose(); };
  const handleInsertAvRowBelow = () => { editor.chain().focus().insertAvRow('below').run(); onClose(); };
  const handleDeleteAvRow = () => { editor.chain().focus().deleteAvRow().run(); onClose(); };

  const handleBold = () => { editor.chain().focus().toggleBold().run(); onClose(); };
  const handleItalic = () => { editor.chain().focus().toggleItalic().run(); onClose(); };
  const handleUnderline = () => { editor.chain().focus().toggleUnderline().run(); onClose(); };
  const handleStrike = () => { editor.chain().focus().toggleStrike().run(); onClose(); };
  const handleSubscript = () => { editor.chain().focus().toggleSubscript().run(); onClose(); };
  const handleSuperscript = () => { editor.chain().focus().toggleSuperscript().run(); onClose(); };
  /** Choose which styles come off the selection (RemoveFormattingDialog, drawn by the menu bar). */
  const handleRemoveFormatting = () => {
    if (!editor.isEditable) { onClose(); return; }
    // A long-press passes its own selection; the dialog reads the editor's.
    const { from, to, empty } = savedSelection.current;
    if (overrideSelection && !empty) editor.commands.setTextSelection({ from, to });
    if (formattingPresent(editor.state).size > 0) useEditorStore.getState().setRemoveFormattingOpen(true);
    else showToast(t('menu:toasts.noFormattingToRemove'), 'info');
    onClose();
  };
  const caseDisabled = !hasSelection || locked.textTransform || !editor.isEditable;
  const handleCase = (mode: CaseTransform | 'toggle') => {
    if (caseDisabled) { onClose(); return; }
    const { from, to } = editor.state.selection;
    editor.chain().focus().command(({ tr }) => applyCaseToSelection(tr, from, to, mode)).run();
    onClose();
  };

  /** Derive a meaningful context label from the element under cursor */
  const deriveContextLabel = (): string => {
    const text = singleLine($from.parent.textContent);
    switch (currentNodeType) {
      case 'character':
        // Strip extensions like (CONT'D), (V.O.) etc.
        return text.replace(/\s*\([^)]*\)\s*/g, '').trim();
      case 'sceneHeading':
        return text;
      case 'dialogue':
      case 'parenthetical': {
        // Walk backwards to find the owning character name
        let charName = '';
        const doc = editor.state.doc;
        const pos = $from.before($from.depth);
        doc.nodesBetween(0, pos, (node) => {
          if (node.type.name === 'character') {
            charName = singleLine(node.textContent).replace(/\s*\([^)]*\)\s*/g, '').trim();
          }
          return true;
        });
        return charName || text.slice(0, 40);
      }
      default:
        return text.slice(0, 60);
    }
  };

  const handleAddScriptNote = () => {
    const { from, to } = savedSelection.current;
    const anchorText = hasSelection
      ? editor.state.doc.textBetween(from, to, ' ')
      : editor.state.doc.textBetween(
          $from.start(),
          $from.end(),
          ' ',
        );

    // Determine which scene this text belongs to (find nearest sceneHeading above)
    let sceneId: string | null = null;
    let sceneIdx = 0;
    editor.state.doc.nodesBetween(0, from, (node) => {
      if (node.type.name === 'sceneHeading') {
        sceneId = `scene-${sceneIdx}`;
        sceneIdx++;
      }
      return true;
    });

    const contextLabel = deriveContextLabel();
    const defaultColor = NOTE_COLORS[0];
    const noteId = addNote({
      content: '',
      anchorText: anchorText.slice(0, 120),
      elementType: currentNodeType,
      contextLabel,
      color: defaultColor.name,
      sceneId,
    });

    // Apply the note highlight mark using chain (editor should still have valid state
    // since context menu is open and editor hasn't been blurred by a panel)
    const markFrom = hasSelection ? from : $from.start();
    const markTo = hasSelection ? to : $from.end();
    editor.chain().focus()
      .setTextSelection({ from: markFrom, to: markTo })
      .setMark('scriptNote', { noteId, color: defaultColor.hex })
      .run();

    // Filter to the newly created note
    setNoteFilter({ elementType: null, contextLabel: null, color: null, noteId });

    // Open the notes panel
    if (!scriptNotesOpen) toggleScriptNotes();
    onClose();
  };

  // ── A suggested change under the cursor (editor/suggestions) ──
  const suggestion = suggestionAt(editor.state.doc, savedSelection.current.from);
  const suggestLocked = useSuggestModeStore.getState().locked;
  const runSuggestion = (accept: boolean) => {
    if (!suggestion) return;
    const tr = resolveSuggestionTransaction(editor.state, suggestion.id, accept);
    if (tr) editor.view.dispatch(tr);
    editor.commands.focus();
    onClose();
  };


  // ── Alternates: other versions of this line (editor/alternates) or of
  // the scene it is in (editor/sceneAlternates) ──
  const alternateTarget = alternateTargetAt(editor.state, savedSelection.current.from);
  const alternateCount = alternateTarget ? alternatesOf(alternateTarget.node).length + 1 : 0;
  const sceneAlternateTarget = sceneAlternateTargetAt(editor.state, savedSelection.current.from);
  const sceneAlternateCount = sceneAlternateTarget ? sceneAlternatesOf(sceneAlternateTarget.heading).length + 1 : 0;
  // The count beside the submenu is the line's on a line, else the scene's.
  const alternatesMenuCount = alternateTarget ? alternateCount : sceneAlternateCount;
  const runAlternate = (build: (state: typeof editor.state, pos: number) => Transaction | null) => {
    const tr = build(editor.state, savedSelection.current.from);
    if (tr) editor.view.dispatch(tr);
    else console.warn('[alternates] the version could not be changed here');
    editor.commands.focus();
    onClose();
  };

  const handleEditScriptNote = () => {
    if (existingNoteId) {
      setNoteFilter({
        elementType: null,
        contextLabel: null,
        color: null,
        noteId: existingNoteId,
      });
    }
    if (!scriptNotesOpen) toggleScriptNotes();
    onClose();
  };

  const handleDeleteScriptNote = () => {
    if (!existingNoteId) return;
    // The highlight goes with the note — see editor/scriptNoteMarks.
    removeScriptNoteMarks(editor, existingNoteId);
    deleteNote(existingNoteId);
    // Adding a note filters the panel to it; deleting it must let that go, or
    // the panel shows nothing and looks as though every note had gone.
    if (useEditorStore.getState().noteFilter.noteId === existingNoteId) {
      setNoteFilter({ elementType: null, contextLabel: null, color: null, noteId: null });
    }
    onClose();
  };

  const handleSpellSuggestion = (suggestion: string) => {
    if (!spellInfo) return;
    editor.chain().focus().command(({ tr }) => {
      tr.insertText(suggestion, spellInfo.from, spellInfo.to);
      return true;
    }).run();
    onClose();
    setTimeout(triggerSpellRecheck, 200);
  };

  const handleSynonym = (synonym: string) => {
    if (!synonymTarget || !editor.isEditable) return;
    // Read again now: a collaborator's edit since the right-click moves the word.
    const now = pressedWord();
    if (now && now.word === synonymTarget.word) {
      editor.chain().focus().command(({ tr }) => {
        tr.insertText(matchCase(synonym, now.word), now.from, now.to);
        return true;
      }).run();
    } else {
      showToast(t('tools:thesaurus.wordChanged', { word: synonymTarget.word }), 'info');
    }
    onClose();
  };

  const handleOpenThesaurus = () => {
    useThesaurusStore.getState().setOpen(true);
    onClose();
  };

  const handleSpellIgnore = () => {
    if (!spellInfo) return;
    spellChecker.ignoreWord(spellInfo.word);
    onClose();
    triggerSpellRecheck();
  };

  const handleSpellAddDictTo = useCallback((target: string) => {
    if (!spellInfo) return;
    if (target === PROJECT_DICT_TARGET) {
      spellChecker.addToProjectDictionary(spellInfo.word);
    } else {
      appendWordToGlobalDictionary(target, spellInfo.word);
    }
    onClose();
    triggerSpellRecheck();
  }, [spellInfo, onClose, triggerSpellRecheck]);

  const handleSpellAddDict = () => {
    if (!spellInfo) return;
    const targets = spellChecker.getActiveAddTargets();
    if (targets.length === 0) {
      // Fallback: project. Stores even if currently disabled — re-enabling later restores.
      spellChecker.addToProjectDictionary(spellInfo.word);
      onClose();
      triggerSpellRecheck();
      return;
    }
    if (targets.length === 1) {
      handleSpellAddDictTo(targets[0]);
      return;
    }
    setAddDictSubOpen((v) => !v);
  };

  // ── Grammar (writing-suggestion) handlers ──

  const triggerGrammarRecheck = useCallback(() => {
    const tr = editor.state.tr.setMeta(grammarPluginKey, { rescanAll: true });
    editor.view.dispatch(tr);
  }, [editor]);

  const handleGrammarSuggestion = (suggestion: string) => {
    if (!grammarInfo) return;
    editor.chain().focus().command(({ tr }) => {
      tr.insertText(suggestion, grammarInfo.from, grammarInfo.to);
      return true;
    }).run();
    onClose();
  };

  const handleGrammarIgnoreOnce = () => {
    if (!grammarInfo) return;
    const start = Math.max(0, grammarInfo.from - 30);
    const end = Math.min(editor.state.doc.content.size, grammarInfo.to + 30);
    const text = editor.state.doc.textBetween(start, end, ' ');
    const localIdx = grammarInfo.from - start;
    const len = grammarInfo.to - grammarInfo.from;
    const ctxKey = GrammarIgnore.buildContextKey(text, localIdx, len);
    grammarIgnore.ignoreOnce(grammarInfo.ruleId, ctxKey);
    onClose();
    triggerGrammarRecheck();
  };

  const handleGrammarIgnoreRuleForDoc = () => {
    if (!grammarInfo) return;
    grammarIgnore.ignoreRuleForDoc(grammarInfo.ruleId);
    onClose();
    triggerGrammarRecheck();
  };

  const handleGrammarDisableRule = () => {
    if (!grammarInfo) return;
    setGrammarRuleEnabled(grammarInfo.ruleId, false);
    onClose();
    // Store subscriber inside Grammar extension triggers a rescan automatically.
  };

  // ── Tag handlers ──
  const handleTagAs = () => {
    const { from, to, empty } = savedSelection.current;
    const range = pendingTagForRange(editor.state.doc, {
      from: empty ? $from.start() : from,
      to: empty ? $from.end() : to,
    });
    if (range) {
      setPendingTagSelection(range);
      if (!tagsPanelOpen) toggleTagsPanel();
    }
    onClose();
  };



  const handleRemoveTag = () => {
    if (!existingTagInfo) return;
    const { doc, schema } = editor.state;
    const markType = schema.marks.productionTag;
    if (!markType) { onClose(); return; }

    // Find and remove only the mark at the cursor position
    const cursorPos = editor.state.selection.$from.pos;
    editor.chain().focus().command(({ tr }) => {
      doc.descendants((node, pos) => {
        if (!node.isText) return;
        const mark = node.marks.find(
          (m) => m.type === markType && m.attrs.tagId === existingTagInfo.tagId,
        );
        if (mark && pos <= cursorPos && pos + node.nodeSize >= cursorPos) {
          tr.removeMark(pos, pos + node.nodeSize, mark);
        }
      });
      return true;
    }).run();

    // Count remaining occurrences; if none left, delete the entity
    let remaining = 0;
    editor.state.doc.descendants((node) => {
      if (!node.isText) return;
      if (node.marks.some((m) => m.type === markType && m.attrs.tagId === existingTagInfo.tagId)) {
        remaining++;
      }
    });
    if (remaining === 0) {
      deleteTag(existingTagInfo.tagId);
    }
    onClose();
  };

  const handleRevisionColor = (color: string) => {
    setRevisionColor(color);
    setOpenSub(null);
    onClose();
  };

  // The menu is dismissed first: it is drawn over the page, and the sheet that
  // replaces it needs the screen.
  const handleHandwriting = useCallback(() => {
    onClose();
    requestHandwriting();
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      className="script-context-menu"
      style={{ top: adjustedPos.y, left: adjustedPos.x }}
    >
      {/* Spelling suggestions at top (if misspelled word) */}
      {spellInfo && (
        <>
          {spellInfo.suggestions.length > 0 ? (
            spellInfo.suggestions.slice(0, 5).map((s) => (
              <div
                key={s}
                className="ctx-item ctx-spell-suggestion"
                onClick={() => handleSpellSuggestion(s)}
              >
                {s}
              </div>
            ))
          ) : (
            <div className="ctx-item ctx-disabled">{t('contextMenu.noSuggestions')}</div>
          )}
          <div className="ctx-separator" />
        </>
      )}

      {/* Grammar / writing suggestions */}
      {grammarInfo && (
        <>
          <div className="ctx-item ctx-disabled" style={{ fontSize: 11, opacity: 0.7 }}>
            {RETEXT_CATEGORY_META[grammarInfo.ruleId as keyof typeof RETEXT_CATEGORY_META]?.label ?? grammarInfo.ruleId}: {grammarInfo.message}
          </div>
          {grammarInfo.suggestions.length > 0 ? (
            grammarInfo.suggestions.slice(0, 5).map((s) => (
              <div
                key={s}
                className="ctx-item ctx-spell-suggestion"
                onClick={() => handleGrammarSuggestion(s)}
              >
                {s}
              </div>
            ))
          ) : (
            <div className="ctx-item ctx-disabled">{t('contextMenu.noReplacement')}</div>
          )}
          <div className="ctx-item" onClick={handleGrammarIgnoreOnce}>{t('contextMenu.ignoreOnce')}</div>
          <div className="ctx-item" onClick={handleGrammarIgnoreRuleForDoc}>{t('contextMenu.ignoreInDocument')}</div>
          <div className="ctx-item" onClick={handleGrammarDisableRule}>{t('contextMenu.disableRule')}</div>
          <div className="ctx-separator" />
        </>
      )}

      {synonymTarget && (
        <>
          <div
            className="ctx-has-sub-wrap"
            ref={synonymsSubAnchor}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('synonyms'); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
          >
            <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('synonyms')}>
              <span>{t('contextMenu.synonyms')}</span>
              <span className="ctx-arrow">&#9656;</span>
            </div>
            {openSub === 'synonyms' && (
              <CtxSubmenu anchorRef={synonymsSubAnchor}>
                <div className="ctx-item ctx-disabled ctx-heading" dir="auto">{t('contextMenu.synonymsOf', { word: synonyms && synonyms !== 'failed' ? synonyms.word : synonymTarget.word })}</div>
                {synonyms === null ? (
                  <div className="ctx-item ctx-disabled">{t('contextMenu.synonymsLoading')}</div>
                ) : synonyms === 'failed' ? (
                  <div className="ctx-item ctx-disabled" role="alert">{t('tools:thesaurus.loadFailed')}</div>
                ) : synonyms.list.length === 0 ? (
                  <div className="ctx-item ctx-disabled">{t('contextMenu.noSynonyms')}</div>
                ) : (
                  synonyms.list.map((s) => (
                    <div
                      key={s}
                      className={`ctx-item${editor.isEditable ? '' : ' ctx-disabled'}`}
                      onClick={() => handleSynonym(s)}
                    >
                      {matchCase(s, synonymTarget.word)}
                    </div>
                  ))
                )}
                <div className="ctx-separator" />
                <div className="ctx-item" onClick={handleOpenThesaurus}>{t('contextMenu.thesaurus')}</div>
              </CtxSubmenu>
            )}
          </div>
          <div className="ctx-separator" />
        </>
      )}

      {/* A suggestion here: an editor accepts or rejects it; a suggester can withdraw their own */}
      {suggestion && (!suggestLocked || isOwn(suggestion, suggestionAuthor())) && (
        <>
          <div className="ctx-item ctx-disabled" style={{ fontSize: 11, opacity: 0.7 }}>{t('contextMenu.suggestedBy', { name: suggestion.by })}</div>
          {!suggestLocked && (
            <div className="ctx-item" onClick={() => runSuggestion(true)}><span>{t('contextMenu.acceptSuggestion')}</span></div>
          )}
          <div className="ctx-item" onClick={() => runSuggestion(false)}>
            <span>{suggestLocked ? t('contextMenu.withdrawMySuggestion') : t('contextMenu.rejectSuggestion')}</span>
          </div>
          <div className="ctx-item" onClick={() => { useSuggestModeStore.getState().setPanelOpen(true); onClose(); }}>
            <span>{t('contextMenu.allSuggestions')}</span>
          </div>
          <div className="ctx-separator" />
        </>
      )}

      {/* Undo / Redo */}
      <div className="ctx-item" onClick={handleUndo}>
        <span>{t('contextMenu.undo')}</span>
        <span className="ctx-shortcut">{mod}Z</span>
      </div>
      <div className="ctx-item" onClick={handleRedo}>
        <span>{t('contextMenu.redo')}</span>
        <span className="ctx-shortcut">{shift}{mod}Z</span>
      </div>
      <div className="ctx-separator" />

      {/* Clipboard */}
      <div className={`ctx-item${!hasSelection ? ' ctx-disabled' : ''}`} onClick={handleCut}>
        <span>{t('common:cut')}</span>
        <span className="ctx-shortcut">{mod}X</span>
      </div>
      <div className={`ctx-item${!hasSelection ? ' ctx-disabled' : ''}`} onClick={handleCopy}>
        <span>{t('common:copy')}</span>
        <span className="ctx-shortcut">{mod}C</span>
      </div>
      <div className="ctx-item" onClick={handlePaste}>
        <span>{t('common:paste')}</span>
        <span className="ctx-shortcut">{mod}V</span>
      </div>
      <div className="ctx-item" onClick={handlePasteWithoutFormatting}>
        <span>{t('contextMenu.pasteWithoutFormatting')}</span>
      </div>
      <div className="ctx-item" onClick={handlePasteAsFountain}>
        <span>{t('contextMenu.pasteAsFountain')}</span>
        <span className="ctx-shortcut">{shift}{mod}V</span>
      </div>
      {/* Handwriting — on an iPad this menu is opened with three fingers, which
          is the one gesture that works whether or not a keyboard is showing. */}
      {supportsApplePencil() && (
        <div className="ctx-item" onClick={handleHandwriting}>
          <span>{t('contextMenu.handwriting')}</span>
        </div>
      )}
      <div className="ctx-separator" />

      {/* Selection */}
      <div className="ctx-item" onClick={handleSelectAll}>
        <span>{t('common:selectAll')}</span>
        <span className="ctx-shortcut">{mod}A</span>
      </div>
      <div className={`ctx-item${!hasSelection ? ' ctx-disabled' : ''}`} onClick={handleDelete}>
        <span>{t('common:delete')}</span>
      </div>
      <div className="ctx-separator" />

      {/* Element submenu */}
      <div
        className="ctx-has-sub-wrap"
        ref={elementSubAnchor}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('element'); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
      >
        <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('element')}>
          <span>{t('contextMenu.element')}</span>
          {elementMenuShortcut && <span className="ctx-shortcut">{formatShortcut(elementMenuShortcut)}</span>}
          <span className="ctx-arrow">&#9656;</span>
        </div>
        {openSub === 'element' && (
          <CtxSubmenu anchorRef={elementSubAnchor}>
            {ELEMENT_MENU_ITEMS
              .filter((type) => {
                const rule = activeTemplate.rules[type];
                return !rule || rule.enabled;
              })
              .map((type) => {
              const shortcut = elementShortcutSpec(type, shortcutOverrides);
              return (
              <div
                key={type}
                className={`ctx-item${currentNodeType === type ? ' ctx-active' : ''}`}
                onClick={() => handleSetElement(type)}
              >
                <span>{elementLabel(type)}</span>
                {shortcut && <span className="ctx-shortcut">{formatShortcut(shortcut)}</span>}
              </div>
              );
            })}
          </CtxSubmenu>
        )}
      </div>

      {/* Style submenu */}
      <div
        className="ctx-has-sub-wrap"
        ref={styleSubAnchor}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('style'); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
      >
        <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('style')}>
          <span>{t('contextMenu.style')}</span>
          <span className="ctx-arrow">&#9656;</span>
        </div>
        {openSub === 'style' && (
          <CtxSubmenu anchorRef={styleSubAnchor}>
            <div className={`ctx-item${locked.bold ? ' ctx-disabled' : ''}${editor.isActive('bold') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.bold) handleBold(); }}>
              <span>{t('contextMenu.bold')}</span>
              <span className="ctx-shortcut">{mod}B</span>
            </div>
            <div className={`ctx-item${locked.italic ? ' ctx-disabled' : ''}${editor.isActive('italic') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.italic) handleItalic(); }}>
              <span>{t('contextMenu.italic')}</span>
              <span className="ctx-shortcut">{mod}I</span>
            </div>
            <div className={`ctx-item${locked.underline ? ' ctx-disabled' : ''}${editor.isActive('underline') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.underline) handleUnderline(); }}>
              <span>{t('contextMenu.underline')}</span>
              <span className="ctx-shortcut">{mod}U</span>
            </div>
            <div className={`ctx-item${locked.strikethrough ? ' ctx-disabled' : ''}${editor.isActive('strike') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.strikethrough) handleStrike(); }}>
              <span>{t('contextMenu.strikethrough')}</span>
            </div>
            <div className="ctx-separator" />
            <div className={`ctx-item${locked.subscript ? ' ctx-disabled' : ''}${editor.isActive('subscript') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.subscript) handleSubscript(); }}>
              <span>{t('contextMenu.subscript')}</span>
            </div>
            <div className={`ctx-item${locked.superscript ? ' ctx-disabled' : ''}${editor.isActive('superscript') ? ' ctx-active' : ''}`} onClick={() => { if (!locked.superscript) handleSuperscript(); }}>
              <span>{t('contextMenu.superscript')}</span>
            </div>
            <div className="ctx-separator" />
            <div className={`ctx-item${caseDisabled ? ' ctx-disabled' : ''}`} onClick={() => { if (!caseDisabled) handleCase('toggle'); }}>
              <span>{t('contextMenu.allCaps')}</span>
            </div>
            <div className={`ctx-item${caseDisabled ? ' ctx-disabled' : ''}`} onClick={() => { if (!caseDisabled) handleCase('lower'); }}>
              <span>{t('contextMenu.lowercase')}</span>
            </div>
            <div className={`ctx-item${caseDisabled ? ' ctx-disabled' : ''}`} onClick={() => { if (!caseDisabled) handleCase('capitalize'); }}>
              <span>{t('contextMenu.capitalizeWords')}</span>
            </div>
            <div className="ctx-separator" />
            <div className={`ctx-item${editor.isEditable ? '' : ' ctx-disabled'}`} onClick={handleRemoveFormatting}>
              <span>{t('menu:format.removeFormattingMenu')}</span>
            </div>
          </CtxSubmenu>
        )}
      </div>

      {/* A picture's alt text, in the panel that holds its size and alignment. */}
      {pictureSelected && (
        <div className="ctx-item" onClick={() => { onOpenFormatPanel(); onClose(); }}>
          <span>{t('common:altText.menu')}</span>
        </div>
      )}
      {/* Font & Formatting */}
      <div className={`ctx-item${locked.fontFamily ? ' ctx-disabled' : ''}`} onClick={() => { if (!locked.fontFamily) { onOpenFormatPanel(); onClose(); } }}>
        <span>{t('contextMenu.font')}</span>
      </div>
      <div className="ctx-separator" />

      {/* Context-sensitive items */}
      {showSceneProps && (
        <div className="ctx-item ctx-disabled">
          <span>{t('contextMenu.sceneProperties')}</span>
        </div>
      )}
      {storyName && (
        <div className="ctx-item" onClick={() => { useStoryLinksStore.getState().ask(storyName.from); onClose(); }}>
          <span>{t('contextMenu.aboutStoryElement', { name: storyName.element.name })}</span>
          {storyShortcut && <span className="ctx-shortcut">{formatShortcut(storyShortcut)}</span>}
        </div>
      )}
      {/* Character submenu: profile, rename (on a cue) and the Dialogue Tuner */}
      {(showCharProfile || canRenameCharacter || tunerSpeaker) && (
        <div
          className="ctx-has-sub-wrap"
          ref={characterSubAnchor}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('character'); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
        >
          <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('character')}>
            <span>{t('contextMenu.character')}</span>
            <span className="ctx-arrow">&#9656;</span>
          </div>
          {openSub === 'character' && (
            <CtxSubmenu anchorRef={characterSubAnchor}>
              {showCharProfile && (
                <div className="ctx-item" onClick={() => {
                  if (!characterProfilesOpen) toggleCharacterProfiles();
                  onClose();
                }}>
                  <span>{t('contextMenu.characterProfile')}</span>
                </div>
              )}
              {canRenameCharacter && (
                <div className="ctx-item" onClick={() => {
                  setRenamingCharacter($from.parent.textContent);
                  onClose();
                }}>
                  <span>{t('contextMenu.renameCharacter')}</span>
                </div>
              )}
              {tunerSpeaker && (
                <div className="ctx-item" onClick={() => {
                  useEditorStore.getState().openDialogueTuner(tunerSpeaker);
                  onClose();
                }}>
                  <span>{t('contextMenu.dialogueTuner')}</span>
                </div>
              )}
            </CtxSubmenu>
          )}
        </div>
      )}
      {bookmarkTarget && (bookmarkTarget.node.attrs.bookmark ? (
        <>
          <div className="ctx-item" onClick={() => { editBookmarkAtSelection(editor); onClose(); }}>
            <span>{t('contextMenu.renameBookmark')}</span>
          </div>
          <div className="ctx-item" onClick={() => { removeBookmark(editor, bookmarkTarget.pos); onClose(); }}>
            <span>{t('contextMenu.removeBookmark')}</span>
          </div>
        </>
      ) : (
        <div className="ctx-item" onClick={() => { editBookmarkAtSelection(editor); onClose(); }}>
          <span>{t('contextMenu.addBookmark')}</span>
        </div>
      ))}
      {hookTarget && (
        <div className="ctx-item" onClick={() => { editor.view.dispatch(toggleHook(editor.state.tr, hookTarget)); onClose(); }}>
          <span>{hookTarget.marked ? t('story:episodeMarkers.removeHook') : t('story:episodeMarkers.markHook')}</span>
        </div>
      )}
      {branchLine !== null && (
        <div className="ctx-item" onClick={() => { useBranchesStore.getState().edit(branchLine); onClose(); }}>
          <span>{t('menu:edit.choiceSettings')}</span>
        </div>
      )}
      {paywallTarget && (
        <div className="ctx-item" onClick={() => { editor.view.dispatch(togglePaywall(editor.state.tr, paywallTarget)); onClose(); }}>
          <span>{paywallTarget.marked ? t('story:episodeMarkers.removePaywall') : t('story:episodeMarkers.addPaywall')}</span>
        </div>
      )}
      {!isCollabGuest && (
        <div className="ctx-item" onClick={() => {
          editor.commands.setTextSelection(savedSelection.current.from);
          useProjectStore.getState().setParagraphHistoryOpen(true);
          onClose();
        }}>
          <span>{t('contextMenu.paragraphHistory')}</span>
        </div>
      )}
      {showDualDialogue && (
        <div className="ctx-item" onClick={() => { editor.commands.toggleDualDialogue(); onClose(); }}>
          <span>{t('contextMenu.dualDialogue')}</span>
          <span className="ctx-shortcut">{mod}D</span>
        </div>
      )}
      {showAvRow && (
        <>
          <div className="ctx-item" onClick={handleInsertAvRowBelow}>
            <span>{t('contextMenu.insertAvRowBelow')}</span>
            <span className="ctx-shortcut">{mod}↵</span>
          </div>
          <div className="ctx-item" onClick={handleInsertAvRowAbove}>
            <span>{t('contextMenu.insertAvRowAbove')}</span>
          </div>
          <div className="ctx-item" onClick={handleDeleteAvRow}>
            <span>{t('contextMenu.deleteAvRow')}</span>
          </div>
        </>
      )}
      {(showSceneProps || showDualDialogue || showCharProfile || showAvRow || bookmarkTarget) && <div className="ctx-separator" />}

      {/* Revision */}
      <div className="ctx-item" onClick={() => { setRevisionMode(!revisionMode); onClose(); }}>
        <span>{revisionMode ? '\u2713 ' : ''}{t('contextMenu.revisionMode')}</span>
      </div>
      <div
        className="ctx-has-sub-wrap"
        ref={revisionSubAnchor}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('revision'); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
      >
        <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('revision')}>
          <span>{t('contextMenu.revisionColor')}</span>
          <span className="ctx-arrow">&#9656;</span>
        </div>
        {openSub === 'revision' && (
          <CtxSubmenu anchorRef={revisionSubAnchor} className="ctx-submenu-colors">
            {pickerColors(revisionSequence, [revisionColor, ...revisionHistory.map((h) => h.color)]).map(({ name, slug }) => (
              <div
                key={name}
                className={`ctx-item${revisionColor === name ? ' ctx-active' : ''}`}
                onClick={() => handleRevisionColor(name)}
              >
                <span className="ctx-color-swatch" data-color={slug} />
                <span>{revisionColorLabel(name)}</span>
              </div>
            ))}
          </CtxSubmenu>
        )}
      </div>
      <div className="ctx-separator" />

      {/* Script Notes — context-sensitive */}
      {existingNoteId ? (
        <>
          <div className="ctx-item" onClick={handleEditScriptNote}>
            <span>{t('contextMenu.editScriptNote')}</span>
          </div>
          <div className="ctx-item" onClick={handleDeleteScriptNote}>
            <span>{t('contextMenu.deleteScriptNote')}</span>
          </div>
        </>
      ) : (
        <div className="ctx-item" onClick={handleAddScriptNote}>
          <span>{t('contextMenu.addScriptNote')}</span>
          <span className="ctx-shortcut">{shift}{mod}N</span>
        </div>
      )}
      <div className="ctx-separator" />

      {/* Alternates submenu — line entries on dialogue and action, scene
          entries anywhere in a scene */}
      {(alternateTarget || sceneAlternateTarget) && (
        <>
          <div
            className="ctx-has-sub-wrap"
            ref={alternatesSubAnchor}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOpenSub('alternates'); }}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setOpenSub(null); }}
          >
            <div className="ctx-item ctx-has-sub" onClick={() => setOpenSub('alternates')}>
              <span>{t('contextMenu.alternates')}{alternatesMenuCount > 1 ? ` (${alternatesMenuCount})` : ''}</span>
              <span className="ctx-arrow">&#9656;</span>
            </div>
            {openSub === 'alternates' && (
              <CtxSubmenu anchorRef={alternatesSubAnchor}>
                {alternateTarget && (
                <div className="ctx-item" onClick={() => runAlternate(addAlternateTransaction)}>
                  <span>{t('contextMenu.addAlternate')}</span>
                </div>
                )}
                {alternateCount > 1 && (
                  <>
                    <div className="ctx-item" onClick={() => runAlternate((st, p) => cycleAlternateTransaction(st, p, 1))}>
                      <span>{t('contextMenu.nextAlternate')}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate((st, p) => cycleAlternateTransaction(st, p, -1))}>
                      <span>{t('contextMenu.previousAlternate')}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate(deleteShownAlternateTransaction)}>
                      <span>{t('contextMenu.deleteThisVersion')}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate(keepOnlyShownTransaction)}>
                      <span>{t('contextMenu.keepOnlyThisVersion')}</span>
                    </div>
                  </>
                )}
                {alternateTarget && sceneAlternateTarget && <div className="ctx-separator" />}
                {sceneAlternateTarget && (
                  <div className="ctx-item" onClick={() => runAlternate(addSceneAlternateTransaction)}>
                    <span>{t('contextMenu.addSceneAlternate')}</span>
                  </div>
                )}
                {sceneAlternateCount > 1 && (
                  <>
                    <div className="ctx-item" onClick={() => runAlternate((st, p) => cycleSceneAlternateTransaction(st, p, 1))}>
                      <span>{t('contextMenu.nextSceneAlternate')}</span>
                      <span className="ctx-shortcut">{sceneAlternateTarget ? t('contextMenu.versions', { count: sceneAlternateCount }) : ''}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate((st, p) => cycleSceneAlternateTransaction(st, p, -1))}>
                      <span>{t('contextMenu.previousSceneAlternate')}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate(deleteShownSceneAlternateTransaction)}>
                      <span>{t('contextMenu.deleteThisSceneVersion')}</span>
                    </div>
                    <div className="ctx-item" onClick={() => runAlternate(keepOnlyShownSceneTransaction)}>
                      <span>{t('contextMenu.keepOnlyThisSceneVersion')}</span>
                    </div>
                  </>
                )}
              </CtxSubmenu>
            )}
          </div>
          <div className="ctx-separator" />
        </>
      )}

      {/* Production Tags */}
      {existingTagInfo ? (
        <>
          <div className="ctx-item" onClick={() => {
            if (existingTagInfo) {
              setTagPanelTarget({ id: existingTagInfo.tagId, edit: true });
            }
            if (!tagsPanelOpen) toggleTagsPanel();
            onClose();
          }}>
            <span>{t('contextMenu.editTag')}</span>
          </div>
          <div className="ctx-item" onClick={handleRemoveTag}>
            <span>{t('contextMenu.removeTag')}</span>
          </div>
        </>
      ) : (
        <div className="ctx-item" onClick={handleTagAs}>
          <span>{t('contextMenu.tagAs')}</span>
        </div>
      )}
      <div className="ctx-separator" />

      {/* Spelling tools */}
      {spellInfo && (() => {
        const activeAddTargets = spellChecker.getActiveAddTargets();
        const multipleTargets = activeAddTargets.length > 1;
        return (
          <>
            <div className="ctx-item" onClick={handleSpellIgnore}>
              <span>{t('contextMenu.ignoreSpelling')}</span>
            </div>
            <div
              className="ctx-item"
              ref={addDictAnchor}
              onMouseEnter={() => multipleTargets && setAddDictSubOpen(true)}
              onMouseLeave={() => multipleTargets && setAddDictSubOpen(false)}
              onClick={handleSpellAddDict}
            >
              <span>{multipleTargets ? t('contextMenu.addToDictionaryMore') : t('contextMenu.addToDictionary')}</span>
              {multipleTargets && (
                <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--fd-text-muted)' }}>▸</span>
              )}
              {multipleTargets && addDictSubOpen && (
                <CtxSubmenu anchorRef={addDictAnchor}>
                  {activeAddTargets.map((target) => {
                    const label = target === PROJECT_DICT_TARGET ? t('contextMenu.projectDictionary') : target;
                    return (
                      <div
                        key={target}
                        className="ctx-item"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSpellAddDictTo(target);
                        }}
                      >
                        <span>{label}</span>
                      </div>
                    );
                  })}
                </CtxSubmenu>
              )}
            </div>
          </>
        );
      })()}
    </div>
  );
};

export default ScriptContextMenu;
