import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatDate as formatLocalDate } from '../i18n/format';
import type { Editor } from '@tiptap/react';
import { panelCloseDelay, useDelayedUnmount, useSwipeDismiss } from '../hooks/useTouch';
import {
  useEditorStore,
  NOTE_COLORS,
  noteColorHex,
  type NoteColor,
  type NoteFilter,
} from '../stores/editorStore';
import { useAssetStore, type Asset } from '../stores/assetStore';
import { useProjectStore } from '../stores/projectStore';
import { api } from '../services/api';
import { isTauri, openExternal } from '../services/platform';
import { FaCrosshairs, FaTrash } from 'react-icons/fa';
import {
  removeScriptNoteMarks,
  recolorScriptNoteMarks,
  findScriptNotePos,
} from '../editor/scriptNoteMarks';
import { showToast } from './Toast';
import { useFootnotePlan } from '../hooks/useFootnotePlan';
import { resolveFootnotes, type NotePlacement } from '../stores/editorStore';
import { noteEntryLabel } from '../utils/noteNumbering';
import {
  isNoteResolved,
  noteOutcome,
  isReaderNote,
  knownPeople,
  noteIsForPerson,
  samePerson,
  splitMention,
  type NoteThreadUpdate,
} from '../utils/noteThreads';
import { useSettingsStore } from '../stores/settingsStore';
import { CONTENT_MARKS, contentMarkLabel, readContentMarks, type ContentMark } from '../utils/contentNotes';
import { isUnpaid, outsideSetupValue, storyLinkLabel, storyLinks, storyLinkUpdate, storyLinkValue } from '../utils/setupPayoff';
import { useStorySeries } from '../hooks/useStorySeries';
import { formatList } from '../i18n/format';
import { takeCharacters } from '../utils/textSegmentation';
import Select from './Select';
import NoteThread, { MentionDropdown, ReaderBadge } from './NoteThread';
import {
  buildMentionSuggestions,
  insertSuggestion,
  mentionQueryAt,
  type MentionSuggestion,
} from '../utils/noteMentions';
import { elementLabel } from '../editor/elementLabels';
import { PanelPopoutButton } from './PanelPopout';
import { useEditorSelector } from '../hooks/useEditorTransactions';
import { readAnnotationSelection } from '../utils/annotationSelection';
import AssetImage from './AssetImage';
import { addScriptNoteAtSelection } from '../utils/addScriptNote';
import { linkableScenes } from '../utils/beatScenes';

/** Open a URL in the default browser. Uses Tauri invoke on desktop, window.open on web. */
const openInBrowser = (url: string) => {
  // Same path on every platform — see openExternal. The `open_url` command
  // this used to invoke has no mobile implementation behind it.
  void openExternal(url).catch((err: unknown) => console.error('Failed to open URL:', err));
};

/** The colour name is the stored value ('Yellow'); only its label is translated. */
const colorLabel = (name: NoteColor, t: TFunction<'collab'>): string => {
  switch (name) {
    case 'Yellow': return t('notes.color.Yellow');
    case 'Red': return t('notes.color.Red');
    case 'Blue': return t('notes.color.Blue');
    case 'Green': return t('notes.color.Green');
    case 'Orange': return t('notes.color.Orange');
    case 'Purple': return t('notes.color.Purple');
    default: return name;
  }
};

interface ScriptNotesProps {
  editor: Editor | null;
  isCollabGuest?: boolean;
  style?: React.CSSProperties;
}

/** Check if a string looks like an image URL */
const isImageUrl = (url: string) =>
  /\.(png|jpe?g|gif|webp|svg|bmp|ico)(\?.*)?$/i.test(url);

/** Check if a string looks like a video URL */
const isVideoUrl = (url: string) =>
  /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url) ||
  /youtube\.com\/watch|youtu\.be\/|vimeo\.com\//i.test(url);

/** Convert YouTube/Vimeo URL to embeddable URL */
const toEmbedUrl = (url: string): string | null => {
  // YouTube
  let m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]+)/);
  if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  // Vimeo
  m = url.match(/vimeo\.com\/(\d+)/);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
};


/**
 * Render note content with media embeds, @asset references and @mentions.
 * - URLs on their own line that look like images render as <img>
 * - URLs that look like videos render as <video> or iframe embed
 * - @AssetName references render as clickable asset links
 * - @Person_Name mentions of a known collaborator render as a name chip
 * With `plain` it is all text: anyone with a reader copy's link can write that.
 */
export const NoteContentDisplay: React.FC<{
  content: string;
  assets: Asset[];
  projectId: string | null;
  people?: string[];
  me?: string;
  plain?: boolean;
}> = ({ content, assets, projectId, people = [], me = '', plain = false }) => {
  const { t } = useTranslation('collab');
  if (!content) return null;
  if (plain) {
    return (
      <div className="note-content-rendered">
        {content.split('\n').map((line, i) => <div key={i} className="note-content-line">{line}</div>)}
      </div>
    );
  }

  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Image URL on its own line
    if (isImageUrl(line) && /^https?:\/\//.test(line)) {
      elements.push(
        <div key={i} className="note-media-embed">
          <img src={line} alt="" loading="lazy" />
        </div>,
      );
      continue;
    }

    // Video URL on its own line
    if (isVideoUrl(line) && /^https?:\/\//.test(line)) {
      const embedUrl = toEmbedUrl(line);
      if (embedUrl) {
        if (isTauri()) {
          // In Tauri, YouTube/Vimeo iframes don't work (origin restriction).
          // Show as a clickable link that opens in the default browser.
          elements.push(
            <div key={i} className="note-media-embed note-media-video">
              <a
                href={line}
                target="_blank"
                rel="noreferrer"
                className="note-video-link"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); openInBrowser(line); }}
              >
                {line}
              </a>
            </div>,
          );
        } else {
          elements.push(
            <div key={i} className="note-media-embed note-media-video">
              <iframe src={embedUrl} allowFullScreen title={t('notes.videoTitle')} />
            </div>,
          );
        }
      } else {
        elements.push(
          <div key={i} className="note-media-embed">
            <video src={line} controls preload="metadata" />
          </div>,
        );
      }
      continue;
    }

    // Parse @asset references inline
    const parts = line.split(/(@\S+)/g);
    const lineElements: React.ReactNode[] = [];
    for (let j = 0; j < parts.length; j++) {
      const part = parts[j];
      if (part.startsWith('@')) {
        const assetName = part.slice(1);
        const asset = assets.find(
          (a) => a.original_name.toLowerCase() === assetName.toLowerCase() ||
                 a.original_name.replace(/\s+/g, '_').toLowerCase() === assetName.toLowerCase(),
        );
        if (asset) {
          const isImg = asset.mime_type.startsWith('image/');
          const url = projectId
            ? api.getAssetUrl(projectId, asset.id)
            : '#';
          if (isImg && projectId) {
            lineElements.push(
              <span key={j} className="note-asset-ref">
                <AssetImage projectId={projectId} assetId={asset.id} alt={asset.original_name} className="note-asset-thumb" loading="lazy" />
                <span className="note-asset-name">{part}</span>
              </span>,
            );
          } else {
            lineElements.push(
              <a key={j} className="note-asset-ref note-asset-link" href={url} target="_blank" rel="noreferrer">
                {part}
              </a>,
            );
          }
        } else {
          // An asset wins over a person of the same name: asset references
          // came first, and an existing note must keep meaning what it meant.
          const mention = splitMention(part, people);
          if (mention) {
            const { person, trail } = mention;
            lineElements.push(
              <span
                key={j}
                className={`note-mention${samePerson(person, me) ? ' note-mention-me' : ''}`}
                title={samePerson(person, me) ? t('notes.mentionsYou') : t('notes.mentionsPerson', { name: person })}
              >
                @{person}
              </span>,
            );
            // Keep what trailed the name — "@Jane_Doe," keeps its comma.
            if (trail) lineElements.push(<span key={`${j}-t`}>{trail}</span>);
          } else {
            lineElements.push(
              <span key={j} className="note-asset-ref note-asset-unresolved">{part}</span>,
            );
          }
        }
      } else {
        // Detect URLs in plain text and render as clickable links
        const urlRegex = /(https?:\/\/[^\s]+)/g;
        const textParts = part.split(urlRegex);
        for (let k = 0; k < textParts.length; k++) {
          const tp = textParts[k];
          if (urlRegex.test(tp)) {
            const handleClick = (e: React.MouseEvent) => {
              e.stopPropagation();
              e.preventDefault();
              openInBrowser(tp);
            };
            lineElements.push(
              <a key={`${j}-${k}`} href={tp} target="_blank" rel="noreferrer" className="note-inline-link" onClick={handleClick}>
                {tp}
              </a>,
            );
          } else if (tp) {
            lineElements.push(<span key={`${j}-${k}`}>{tp}</span>);
          }
          // Reset regex lastIndex since we reuse it
          urlRegex.lastIndex = 0;
        }
      }
    }

    elements.push(
      <div key={i} className="note-content-line">
        {lineElements}
      </div>,
    );
  }

  return <div className="note-content-rendered">{elements}</div>;
};

const ScriptNotes: React.FC<ScriptNotesProps> = ({ editor, isCollabGuest = false, style }) => {
  const { t } = useTranslation(['collab', 'common', 'editor', 'menu', 'dialogs']);
  const {
    notes,
    scriptNotesOpen,
    scenes,
    updateNote,
    deleteNote,
    toggleScriptNotes,
    noteFilter,
    setNoteFilter,
    generalNotes,
    addGeneralNote,
    updateGeneralNote,
    deleteGeneralNote,
    notesActiveTab: activeTab,
    setNotesActiveTab: setActiveTab,
  } = useEditorStore();
  const selectedText = useEditorSelector(scriptNotesOpen ? editor : null, readAnnotationSelection, null, 'the note selection');

  const { assets } = useAssetStore();
  const { currentProject, currentScriptId } = useProjectStore();
  const projectId = currentProject?.id ?? null;

  // ── Who notes are from and for ──
  const showResolved = useEditorStore((st) => st.notesShowResolved);
  const setShowResolved = useEditorStore((st) => st.setNotesShowResolved);
  const collabSelfName = useEditorStore((st) => st.collabSelfName);
  const collabPeerNames = useEditorStore((st) => st.collabPeerNames);
  const accountName = useSettingsStore((st) => st.collabAuth.user?.displayName ?? '');
  const signedIn = useSettingsStore((st) => !!st.collabAuth.accessToken);
  const me = (collabSelfName || accountName).trim();

  // The people invited to collaborate on this script, from the collaboration
  // server, so a note can be assigned to someone who is not online right now.
  // Only the account that sent the invites can list them; for anyone else
  // this quietly finds nobody and the panel falls back to who is connected.
  const [invitedNames, setInvitedNames] = useState<string[]>([]);
  useEffect(() => {
    setInvitedNames([]);
    if (!scriptNotesOpen || !signedIn || !projectId || !currentScriptId) return;
    let cancelled = false;
    api.listCollabSessions(projectId, currentScriptId)
      .then((sessions) => {
        if (!cancelled) setInvitedNames(sessions.map((x) => x.collaborator_name).filter(Boolean));
      })
      .catch(() => { /* offline, or no server: who is connected is enough */ });
    return () => { cancelled = true; };
  }, [scriptNotesOpen, signedIn, projectId, currentScriptId]);

  const people = useMemo(
    () => knownPeople([...notes, ...generalNotes], [me, ...collabPeerNames, ...invitedNames]),
    [notes, generalNotes, me, collabPeerNames, invitedNames],
  );

  /** Only notes waiting on the writer: assigned to them or mentioning them. */
  const [forMeOnly, setForMeOnly] = useState(false);

  // Which notes print, and what number each will carry. Null while nothing
  // prints, which is what keeps the panel exactly as it was for everyone who
  // never turns this on.
  const footnotePlan = useFootnotePlan(editor);
  const pageLayout = useEditorStore((st) => st.pageLayout);
  const setPageLayout = useEditorStore((st) => st.setPageLayout);
  const setFootnoteDialogOpen = useEditorStore((st) => st.setFootnoteDialogOpen);
  const setNotesRoundsView = useEditorStore((st) => st.setNotesRoundsView);
  const footnoteSettings = resolveFootnotes(pageLayout);
  /** Where a note goes: its own choice, or the document's if it has none. */
  const notePlacementOf = useCallback(
    (note: { printPlacement?: NotePlacement }): NotePlacement =>
      note.printPlacement ?? footnoteSettings.placement,
    [footnoteSettings.placement],
  );

  /**
   * The number this note will carry, or null if it will not print.
   *
   * Read from the plan rather than from the note's own position, because the
   * numbering is by document order and a note inserted earlier renumbers every
   * note after it — which the writer should be able to see happen.
   */
  const markerFor = useCallback((noteId: string): string | null => {
    if (!footnotePlan) return null;
    const entry = footnotePlan.entryById.get(noteId);
    if (!entry) return null;
    return noteEntryLabel(entry.number, footnotePlan.settings.numberFormat);
  }, [footnotePlan]);

  /** The paginator has to be told: none of this lives in the document. */
  const nudgePagination = useCallback(() => {
    if (!editor) return;
    editor.view.dispatch(
      editor.state.tr.setMeta('forceRepaginate', true).setMeta('addToHistory', false),
    );
  }, [editor]);

  /** Turning the first note on while the document switch is off would look like
   *  a dead control, so switch the document on too and say so. */
  const ensureEnabled = useCallback(() => {
    const fn = resolveFootnotes(useEditorStore.getState().pageLayout);
    if (fn.enabled) return;
    setPageLayout({ ...useEditorStore.getState().pageLayout, footnotes: { ...fn, enabled: true } });
    showToast(t('notes.printEnabled'), 'info');
  }, [setPageLayout, t]);

  /**
   * Where one note prints. `''` means it does not.
   *
   * A choice matching the document's own Location is stored as no choice at
   * all, so the note keeps following the document — change the Location later
   * and every note that was never given one of its own moves with it.
   */
  const handlePlacementChange = useCallback((id: string, value: string) => {
    if (!value) {
      updateNote(id, { printInScript: false });
      nudgePagination();
      return;
    }
    const placement = value as NotePlacement;
    const fn = resolveFootnotes(useEditorStore.getState().pageLayout);
    updateNote(id, {
      printInScript: true,
      printPlacement: placement === fn.placement ? undefined : placement,
    });
    ensureEnabled();
    nudgePagination();
  }, [updateNote, ensureEnabled, nudgePagination]);

  /**
   * A general note belongs to the file, not to a line of it, so there is
   * nowhere in the script to put a reference and no page that is its own. It
   * always prints at the end, whatever the document's placement setting says.
   */
  const handleGeneralPrintToggle = useCallback((id: string, next: boolean) => {
    updateGeneralNote(id, { printInScript: next });
    if (next) ensureEnabled();
    nudgePagination();
  }, [updateGeneralNote, ensureEnabled, nudgePagination]);

  // The other scripts are read once a note here is a setup or payoff, or its menu is reached for.
  // Only that note's menu lists every setup; a series can have a great many.
  const [linkMenuOf, setLinkMenuOf] = useState<string | null>(null);
  const series = useStorySeries(isCollabGuest, linkMenuOf !== null || notes.some((n) => n.storyRole));
  const links = useMemo(() => storyLinks(notes, series), [notes, series]);
  const setupsElsewhere = useMemo(() => (series?.scripts ?? []).filter((s) => s.id !== series?.openId).flatMap((s) => {
    const setups = (s.notes ?? []).filter((n) => n.storyRole === 'setup');
    return setups.length ? [{ id: s.id, title: s.title, setups }] : [];
  }), [series]);
  /** The setups in other scripts a note's menu lists: until it is used, only the one the note names. */
  const setupsFor = (note: Parameters<typeof storyLinkValue>[0]) => {
    if (linkMenuOf === note.id) return setupsElsewhere;
    const setup = links.setupElsewhere.get(note.id);
    return setup ? [{ id: setup.scriptId, title: setup.title, setups: [setup.note] }] : [];
  };
  const setupOption = (setup: Parameters<typeof storyLinkLabel>[0]) =>
    t('notes.storyLinkPaysOff', { setup: takeCharacters(storyLinkLabel(setup), 60) || t('notes.storyLinkUntitled') });
  const storyLinkChoice = (note: Parameters<typeof storyLinkValue>[0]) => {
    if (links.orphanPayoffs.some((n) => n.id === note.id)) return 'payoff';
    const setup = links.setupElsewhere.get(note.id);
    return setup ? outsideSetupValue(setup.scriptId, setup.note.id) : storyLinkValue(note);
  };
  const storyLinkBadge = (note: Parameters<typeof storyLinkValue>[0]) => {
    if (note.storyRole === 'setup') {
      const scripts = links.payoffsElsewhere.get(note.id)?.map((p) => p.title);
      if (scripts) return t('notes.setupElsewhereBadge', { scripts: formatList([...new Set(scripts)]) });
      return t(isUnpaid(links, note.id, series) ? 'notes.unpaidSetupBadge' : 'notes.setupBadge');
    }
    const setup = links.setupElsewhere.get(note.id);
    if (setup !== undefined) {
      const script = setup?.title ?? note.setupScript;
      return script ? t('notes.payoffElsewhereBadge', { script }) : t('notes.payoffBadge');
    }
    return t(links.orphanPayoffs.some((n) => n.id === note.id) ? 'notes.payoffNoSetupBadge' : 'notes.payoffBadge');
  };
  const storyLinkOpen = (note: Parameters<typeof storyLinkValue>[0]) =>
    (note.storyRole === 'setup' ? isUnpaid(links, note.id, series) : links.orphanPayoffs.some((n) => n.id === note.id));
  const handleStoryLinkChange = useCallback((id: string, value: string) => {
    updateNote(id, storyLinkUpdate(value, series?.scripts));
  }, [updateNote, series]);

  const setContentMark = useCallback((id: string, mark: ContentMark, on: boolean) => {
    const current = useEditorStore.getState().notes.find((n) => n.id === id);
    if (!current) return;
    const others = readContentMarks(current.contentMarks).filter((m) => m !== mark);
    updateNote(id, { contentMarks: on ? readContentMarks([...others, mark]) : others });
  }, [updateNote]);
  const removeContentMark = (id: string, mark: ContentMark) => {
    setContentMark(id, mark, false);
    showToast(t('notes.contentRemoved', { warning: contentMarkLabel(mark) }), 'info',
      { label: t('menu:edit.undo'), run: () => setContentMark(id, mark, true) });
  };

  // Track which note is being edited (shows textarea), null = preview mode for all
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  // Track which general note is being edited
  const [editingGeneralNoteId, setEditingGeneralNoteId] = useState<string | null>(null);

  // @ autocomplete state: collaborators and assets
  const [assetQuery, setAssetQuery] = useState<string | null>(null);
  const [assetSuggestions, setAssetSuggestions] = useState<MentionSuggestion[]>([]);
  const [assetSugIdx, setAssetSugIdx] = useState(0);
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  // Sync external filter changes (from context menu) to panel
  const [localFilter, setLocalFilter] = useState<NoteFilter>(noteFilter);
  useEffect(() => {
    setLocalFilter(noteFilter);
  }, [noteFilter]);

  // Unique context labels and element types from notes for filter chips
  const filterOptions = useMemo(() => {
    const types = new Set<string>();
    const contexts = new Set<string>();
    for (const n of notes) {
      types.add(n.elementType);
      if (n.contextLabel) contexts.add(n.contextLabel);
    }
    return {
      types: Array.from(types).sort(),
      contexts: Array.from(contexts).sort(),
    };
  }, [notes]);

  /** The thread filters both tabs share: resolved notes, and notes for me. */
  const passesThreadFilters = useCallback(
    (n: Parameters<typeof noteIsForPerson>[0]) => {
      if (!showResolved && isNoteResolved(n)) return false;
      if (forMeOnly && me && !noteIsForPerson(n, me)) return false;
      return true;
    },
    [showResolved, forMeOnly, me],
  );

  const filteredNotes = useMemo(() => {
    return notes.filter((n) => {
      // If filtering to a specific note by ID, only show that one — resolved
      // or not, since it was asked for by name.
      if (localFilter.noteId) return n.id === localFilter.noteId;
      if (localFilter.elementType && n.elementType !== localFilter.elementType) return false;
      if (localFilter.contextLabel && n.contextLabel !== localFilter.contextLabel) return false;
      if (localFilter.color && n.color !== localFilter.color) return false;
      return passesThreadFilters(n);
    });
  }, [notes, localFilter, passesThreadFilters]);

  const visibleGeneralNotes = useMemo(
    () => generalNotes.filter(passesThreadFilters),
    [generalNotes, passesThreadFilters],
  );

  const resolvedCount = useMemo(
    () => notes.filter(isNoteResolved).length + generalNotes.filter(isNoteResolved).length,
    [notes, generalNotes],
  );
  const forMeCount = useMemo(
    () => (me ? [...notes, ...generalNotes].filter((n) => !isNoteResolved(n) && noteIsForPerson(n, me)).length : 0),
    [notes, generalNotes, me],
  );

  const isFiltered = localFilter.elementType || localFilter.contextLabel || localFilter.color || localFilter.noteId;
  /** Fewer notes are listed than exist — said in the tab count. */
  const scriptCountFiltered = filteredNotes.length !== notes.length;

  const getSceneName = useCallback(
    (sceneId: string | null) => {
      if (!sceneId) return null;
      // A note's sceneId counts scenes from 0 (`scene-0` is the first),
      // while the navigator's scene ids count
      // from 1 — so look the scene up by position, not by id.
      const index = Number(/^scene-(\d+)$/.exec(sceneId)?.[1]);
      const scene = Number.isInteger(index) ? scenes[index] : undefined;
      return scene ? scene.heading : null;
    },
    [scenes],
  );

  const handleClearFilter = useCallback(() => {
    const cleared: NoteFilter = { elementType: null, contextLabel: null, color: null, noteId: null };
    setLocalFilter(cleared);
    setNoteFilter(cleared);
  }, [setNoteFilter]);

  const toggleTypeFilter = useCallback(
    (type: string) => {
      const next: NoteFilter = {
        ...localFilter,
        elementType: localFilter.elementType === type ? null : type,
      };
      setLocalFilter(next);
      setNoteFilter(next);
    },
    [localFilter, setNoteFilter],
  );

  const toggleContextFilter = useCallback(
    (ctx: string) => {
      const next: NoteFilter = {
        ...localFilter,
        contextLabel: localFilter.contextLabel === ctx ? null : ctx,
      };
      setLocalFilter(next);
      setNoteFilter(next);
    },
    [localFilter, setNoteFilter],
  );

  const toggleColorFilter = useCallback(
    (color: NoteColor) => {
      const next: NoteFilter = {
        ...localFilter,
        color: localFilter.color === color ? null : color,
      };
      setLocalFilter(next);
      setNoteFilter(next);
    },
    [localFilter, setNoteFilter],
  );

  const [pendingDeleteNoteId, setPendingDeleteNoteId] = useState<string | null>(null);
  const [pendingDeleteGeneralNoteId, setPendingDeleteGeneralNoteId] = useState<string | null>(null);

  const handleDeleteRequest = useCallback((id: string) => {
    setPendingDeleteNoteId(id);
  }, []);

  const handleDeleteConfirm = useCallback(() => {
    const id = pendingDeleteNoteId;
    if (!id) return;
    setPendingDeleteNoteId(null);
    // The highlight goes with the note. Both halves have to happen, so this
    // does not run through a chain that could abandon them together.
    removeScriptNoteMarks(editor, id);
    deleteNote(id);
    // Then check it actually went. A transaction can be lost if something else
    // dispatches one built from the state just before it — repagination, a
    // collaborator's edit, an autosave. Sweeping again on the next frame costs
    // nothing when the first attempt worked, and this is not a place to leave a
    // highlight behind: the note it belonged to no longer exists to remove it.
    requestAnimationFrame(() => {
      if (findScriptNotePos(editor, id) !== null) {
        console.warn('[notes] the highlight outlived its note; removing it again', id);
        removeScriptNoteMarks(editor, id);
      }
    });
    // A filter pinned to this note now points at nothing, which empties the
    // panel and reads as "every note was deleted" while the other notes are
    // still highlighted in the script. Let go of it.
    if (useEditorStore.getState().noteFilter.noteId === id) {
      setNoteFilter({ elementType: null, contextLabel: null, color: null, noteId: null });
    }
  }, [editor, deleteNote, pendingDeleteNoteId, setNoteFilter]);

  const handleColorChange = useCallback(
    (id: string, color: NoteColor) => {
      updateNote(id, { color });
      recolorScriptNoteMarks(editor, id, noteColorHex(color));
    },
    [editor, updateNote],
  );

  const handleNavigateToNote = useCallback(
    (noteId: string) => {
      if (!editor) return;

      const targetPos = findScriptNotePos(editor, noteId);
      if (targetPos === null) return;

      editor.chain().focus().setTextSelection(targetPos).run();
      const coords = editor.view.coordsAtPos(targetPos);
      const editorMain = document.querySelector('.editor-main');
      if (editorMain && coords) {
        const rect = editorMain.getBoundingClientRect();
        const scrollTo = editorMain.scrollTop + (coords.top - rect.top) - rect.height / 3;
        editorMain.scrollTo({ top: scrollTo, behavior: 'smooth' });
      }

      // Land visibly. Scrolling alone leaves the writer hunting for which words
      // the note was about, especially when highlights are turned off.
      const marked = editor.view.dom.querySelectorAll(`[data-note-id="${CSS.escape(noteId)}"]`);
      marked.forEach((el) => {
        el.classList.remove('script-note-flash');
        // Force a reflow so re-adding the class restarts the animation when the
        // same note is jumped to twice.
        void (el as HTMLElement).offsetWidth;
        el.classList.add('script-note-flash');
      });
      window.setTimeout(() => {
        marked.forEach((el) => el.classList.remove('script-note-flash'));
      }, 1400);
    },
    [editor],
  );

  // ── General notes handlers ──
  const handleAddGeneralNote = useCallback(() => {
    const id = addGeneralNote({ title: '', content: '', color: 'Yellow' as NoteColor });
    setEditingGeneralNoteId(id);
  }, [addGeneralNote]);

  const handleDeleteGeneralNoteConfirm = useCallback(() => {
    if (!pendingDeleteGeneralNoteId) return;
    deleteGeneralNote(pendingDeleteGeneralNoteId);
    setPendingDeleteGeneralNoteId(null);
    if (editingGeneralNoteId === pendingDeleteGeneralNoteId) setEditingGeneralNoteId(null);
  }, [deleteGeneralNote, pendingDeleteGeneralNoteId, editingGeneralNoteId]);

  /** Handle @asset autocomplete inside textarea */
  const handleTextareaChange = useCallback(
    (noteId: string, value: string) => {
      updateNote(noteId, { content: value });

      // Check for @mention trigger
      const textarea = textareaRefs.current.get(noteId);
      if (!textarea) return;
      const query = mentionQueryAt(value, textarea.selectionStart);
      if (query !== null) {
        setAssetQuery(query.toLowerCase());
        setAssetSuggestions(buildMentionSuggestions(query, people, assets));
        setAssetSugIdx(0);
      } else {
        setAssetQuery(null);
        setAssetSuggestions([]);
      }
    },
    [updateNote, assets, people],
  );

  const insertAssetRef = useCallback(
    (noteId: string, suggestion: MentionSuggestion) => {
      const note = notes.find((n) => n.id === noteId);
      if (!note) return;
      const textarea = textareaRefs.current.get(noteId);
      if (!textarea) return;

      const next = insertSuggestion(note.content, textarea.selectionStart, suggestion);
      if (next.value === note.content) return;
      updateNote(noteId, { content: next.value });

      setAssetQuery(null);
      setAssetSuggestions([]);

      // Restore cursor position after insert
      requestAnimationFrame(() => {
        textarea.setSelectionRange(next.caret, next.caret);
        textarea.focus();
      });
    },
    [notes, updateNote],
  );

  const handleTextareaKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>, noteId: string) => {
      if (assetSuggestions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setAssetSugIdx((i) => Math.min(i + 1, assetSuggestions.length - 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setAssetSugIdx((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          insertAssetRef(noteId, assetSuggestions[assetSugIdx]);
        } else if (e.key === 'Escape') {
          setAssetQuery(null);
          setAssetSuggestions([]);
        }
      }
    },
    [assetSuggestions, assetSugIdx, insertAssetRef],
  );

  const formatDate = (iso: string) => formatLocalDate(iso, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const renderThreadContent = (text: string, plain: boolean) => (
    <NoteContentDisplay content={text} assets={assets} projectId={projectId} people={people} me={me} plain={plain} />
  );

  const { shouldRender, animationState } = useDelayedUnmount(scriptNotesOpen, panelCloseDelay());
  const panelRef = useRef<HTMLDivElement>(null);
  useSwipeDismiss(panelRef, { direction: 'right', onDismiss: toggleScriptNotes, enabled: shouldRender });

  if (!shouldRender) return null;

  /** The round a note came in with, and how it was answered when not simply done. */
  const roundBadges = (note: NoteThreadUpdate) => {
    const outcome = noteOutcome(note);
    return (
      <>
        {note.round && <span className="note-item-fn-badge">{note.round}</span>}
        {(outcome === 'partly' || outcome === 'declined') && (
          <span className="note-item-fn-badge muted">{t(`dialogs:notesRounds.outcome.${outcome}`)}</span>
        )}
      </>
    );
  };
  // General notes from a letter name their scene by its stable id.
  const headings = new Map(
    editor && activeTab === 'general' && generalNotes.some((n) => n.sceneUid)
      ? linkableScenes(editor.state.doc).map((s) => [s.uid, `${s.number}. ${s.heading}`]) : [],
  );

  const panelClass = animationState === 'entered'
    ? 'panel-open' : animationState === 'exiting' ? 'panel-closing' : '';

  return (
    <div ref={panelRef} className={`script-notes-panel ${panelClass}`} style={style}>
      <div className="script-notes-header">
        <span className="script-notes-title">{t('notes.title')}</span>
        {/* Right where the writer is when they set a note to print. */}
        <button
          className="script-notes-settings"
          onClick={() => setFootnoteDialogOpen(true)}
          title={t('notes.footnoteSettings')}
        >
          &#9881;
        </button>
        <button className="note-link-btn" onClick={() => setNotesRoundsView('checklist')}>
          {t('dialogs:notesRounds.open')}
        </button>
        <PanelPopoutButton panel="notes" className="script-notes-close" />
        <button className="script-notes-close" onClick={toggleScriptNotes} title={t('common:close')}>
          &times;
        </button>
      </div>

      {editor && selectedText && (
        <div className="annotation-panel-actions">
          <button type="button" className="dialog-btn" onMouseDown={event => event.preventDefault()} onClick={() => {
            const noteId = addScriptNoteAtSelection(editor, selectedText);
            if (noteId) setEditingNoteId(noteId);
          }}>
            {t('editor:contextMenu.addScriptNote')}
          </button>
        </div>
      )}
      {editor?.isEditable && !selectedText && (
        <p className="annotation-panel-actions annotation-panel-hint">{t('notes.selectText')}</p>
      )}

      {/* ── Tab switcher ── */}
      <div className="sn-tabs">
        <button
          className={`sn-tab${activeTab === 'general' ? ' active' : ''}`}
          onClick={() => setActiveTab('general')}
        >
          {generalNotes.length === 0
            ? t('notes.tabGeneral')
            : visibleGeneralNotes.length !== generalNotes.length
              ? t('notes.tabGeneralFiltered', { shown: visibleGeneralNotes.length, total: generalNotes.length })
              : t('notes.tabGeneralCount', { total: generalNotes.length })}
        </button>
        <button
          className={`sn-tab${activeTab === 'script' ? ' active' : ''}`}
          onClick={() => setActiveTab('script')}
        >
          {notes.length === 0
            ? t('notes.tabScript')
            : scriptCountFiltered
              ? t('notes.tabScriptFiltered', { shown: filteredNotes.length, total: notes.length })
              : t('notes.tabScriptCount', { total: notes.length })}
        </button>
      </div>

      {/* ── Thread filters, shared by both tabs ── */}
      {(resolvedCount > 0 || me) && (
        <div className="sn-thread-filters">
          {me && (
            <button
              className={`sn-chip${forMeOnly ? ' active' : ''}`}
              onClick={() => setForMeOnly((v) => !v)}
              title={t('notes.forMeTitle')}
              aria-pressed={forMeOnly}
            >
              {forMeCount > 0 ? t('notes.forMeCount', { n: forMeCount }) : t('notes.forMe')}
            </button>
          )}
          {resolvedCount > 0 && (
            <label className="sn-show-resolved">
              <input
                type="checkbox"
                checked={showResolved}
                onChange={(e) => setShowResolved(e.target.checked)}
              />
              {t('notes.showResolved', { n: resolvedCount })}
            </label>
          )}
        </div>
      )}

      {activeTab === 'script' && <>
      {/* ── Multi-dimensional filter bar ── */}
      <div className="script-notes-filters">
        {/* Active filter summary + clear */}
        {isFiltered && (
          <div className="sn-filter-active">
            {localFilter.noteId && (
              <span className="sn-filter-chip" onClick={handleClearFilter}>
                {t('notes.selectedNote')}
                <span className="sn-chip-x">&times;</span>
              </span>
            )}
            {localFilter.elementType && (
              <span
                className="sn-filter-chip"
                onClick={() => toggleTypeFilter(localFilter.elementType!)}
              >
                {elementLabel(localFilter.elementType)}
                <span className="sn-chip-x">&times;</span>
              </span>
            )}
            {localFilter.contextLabel && (
              <span
                className="sn-filter-chip sn-chip-context"
                onClick={() => toggleContextFilter(localFilter.contextLabel!)}
              >
                {localFilter.contextLabel}
                <span className="sn-chip-x">&times;</span>
              </span>
            )}
            {localFilter.color && (
              <span
                className="sn-filter-chip"
                onClick={() => toggleColorFilter(localFilter.color!)}
                style={{ borderColor: noteColorHex(localFilter.color) }}
              >
                {colorLabel(localFilter.color, t)}
                <span className="sn-chip-x">&times;</span>
              </span>
            )}
            <button className="sn-filter-clear" onClick={handleClearFilter}>
              {t('notes.showAll')}
            </button>
          </div>
        )}

        {/* Type filter row */}
        {filterOptions.types.length > 1 && (
          <div className="sn-filter-row">
            <span className="sn-filter-label">{t('notes.filterType')}</span>
            <div className="sn-filter-chips">
              {filterOptions.types.map((type) => (
                <button
                  key={type}
                  className={`sn-chip${localFilter.elementType === type ? ' active' : ''}`}
                  onClick={() => toggleTypeFilter(type)}
                >
                  {elementLabel(type)}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Context filter row */}
        {filterOptions.contexts.length > 0 && (
          <div className="sn-filter-row">
            <span className="sn-filter-label">{t('notes.filterContext')}</span>
            <div className="sn-filter-chips">
              {filterOptions.contexts.map((c) => (
                <button
                  key={c}
                  className={`sn-chip sn-chip-ctx${localFilter.contextLabel === c ? ' active' : ''}`}
                  onClick={() => toggleContextFilter(c)}
                >
                  {c.length > 25 ? c.slice(0, 25) + '...' : c}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Color filter */}
        <div className="sn-filter-row sn-filter-colors">
          {NOTE_COLORS.map((c) => {
            const count = notes.filter((n) => n.color === c.name).length;
            if (count === 0) return null;
            return (
              <button
                key={c.name}
                className={`sn-color-btn${localFilter.color === c.name ? ' active' : ''}`}
                onClick={() => toggleColorFilter(c.name)}
                title={t('notes.colorCount', { color: colorLabel(c.name, t), n: count })}
                style={{ '--swatch-color': c.hex } as React.CSSProperties}
              >
                <span className="swatch" />
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Notes list ── */}
      <div className="script-notes-list">
        {filteredNotes.length === 0 ? (
          <div className="script-notes-empty">
            {notes.length === 0
              ? t('notes.emptyNone')
              : !isFiltered && !forMeOnly && !showResolved && notes.every(isNoteResolved)
                ? t('notes.emptyResolved')
                : t('notes.emptyFilter')}
          </div>
        ) : (
          filteredNotes.map((note) => {
            const hex = noteColorHex(note.color);
            const sceneName = getSceneName(note.sceneId);
            const elemLabel = elementLabel(note.elementType);
            const isEditing = editingNoteId === note.id;
            const marker = markerFor(note.id);
            const resolved = isNoteResolved(note);
            const contentMarks = readContentMarks(note.contentMarks);

            return (
              <div
                key={note.id}
                className={`note-item${resolved ? ' note-item-resolved' : ''}`}
                style={{ borderLeftColor: hex }}
              >
                <div className="note-item-header">
                  <div className="note-item-context">
                    <span className="note-item-element">{elemLabel}</span>
                    {note.contextLabel && (
                      <span
                        className="note-item-ctx-label"
                        onClick={() => toggleContextFilter(note.contextLabel)}
                        title={t('notes.filterByContext', { label: note.contextLabel })}
                      >
                        {note.contextLabel}
                      </span>
                    )}
                    {sceneName && (
                      <span className="note-item-scene">{sceneName}</span>
                    )}
                    {marker && (
                      <span className="note-item-fn-badge">
                        {notePlacementOf(note) === 'endnote' ? t('notes.endnoteBadge', { marker }) : t('notes.footnoteBadge', { marker })}
                      </span>
                    )}
                    {!marker && note.printInScript && (
                      <span className="note-item-fn-badge muted">{t('notes.notPrinted')}</span>
                    )}
                    {note.storyRole && (
                      <span className={`note-item-fn-badge${storyLinkOpen(note) ? ' muted' : ''}`}>{storyLinkBadge(note)}</span>
                    )}
                    {contentMarks.map((mark) => {
                      const remove = t('notes.contentRemove', { warning: contentMarkLabel(mark) });
                      return (
                        <button
                          key={mark}
                          className="note-item-fn-badge note-item-content-mark"
                          onClick={() => removeContentMark(note.id, mark)}
                          title={remove}
                          aria-label={remove}
                        >
                          {contentMarkLabel(mark)} <span aria-hidden="true">&times;</span>
                        </button>
                      );
                    })}
                    {roundBadges(note)}
                  </div>
                  <span className="note-item-date">
                    {isReaderNote(note) && <ReaderBadge />}
                    {note.author && <span className="note-item-author">{note.author} &middot; </span>}
                    {formatDate(note.createdAt)}
                  </span>
                </div>

                {note.anchorText && (
                  <div
                    className="note-item-anchor"
                    onClick={() => handleNavigateToNote(note.id)}
                    title={t('notes.goToText')}
                  >
                    &ldquo;{note.anchorText}&rdquo;
                  </div>
                )}

                {/* Note content: edit mode or rendered preview */}
                {isEditing ? (
                  <div className="note-edit-area">
                    <textarea
                      ref={(el) => {
                        if (el) textareaRefs.current.set(note.id, el);
                      }}
                      className="note-item-content"
                      value={note.content}
                      onChange={(e) => handleTextareaChange(note.id, e.target.value)}
                      onKeyDown={(e) => handleTextareaKeyDown(e, note.id)}
                      onBlur={() => {
                        // Delay to allow suggestion click
                        setTimeout(() => {
                          setEditingNoteId(null);
                          setAssetQuery(null);
                          setAssetSuggestions([]);
                        }, 200);
                      }}
                      placeholder={t('notes.placeholder')}
                      rows={3}
                      autoFocus
                    />
                    {assetSuggestions.length > 0 && assetQuery !== null && (
                      <MentionDropdown
                        suggestions={assetSuggestions}
                        selected={assetSugIdx}
                        onPick={(sug) => insertAssetRef(note.id, sug)}
                      />
                    )}
                  </div>
                ) : (
                  <div
                    className="note-item-preview"
                    onClick={() => setEditingNoteId(note.id)}
                    title={t('notes.clickToEdit')}
                  >
                    {note.content ? (
                      <NoteContentDisplay
                        content={note.content}
                        assets={assets}
                        projectId={projectId}
                        people={people}
                        me={me}
                        plain={isReaderNote(note)}
                      />
                    ) : (
                      <span className="note-item-placeholder">{t('notes.clickToAdd')}</span>
                    )}
                  </div>
                )}

                <NoteThread
                  note={note}
                  me={me}
                  people={people}
                  assets={assets}
                  onUpdate={(updates: NoteThreadUpdate) => updateNote(note.id, updates)}
                  renderContent={renderThreadContent}
                  formatDate={formatDate}
                />

                <div className="note-item-actions">
                  <div className="note-item-colors">
                    {NOTE_COLORS.map((c) => (
                      <button
                        key={c.name}
                        className={`note-color-dot${note.color === c.name ? ' active' : ''}`}
                        style={{ background: c.hex }}
                        onClick={() => handleColorChange(note.id, c.name)}
                        title={colorLabel(c.name, t)}
                      />
                    ))}
                  </div>
                  <div className="note-item-controls">
                    <Select
                      className={`note-print-select${marker ? ' active' : ''}`}
                      disabled={!note.content.trim()}
                      value={note.printInScript ? notePlacementOf(note) : ''}
                      onChange={(e) => handlePlacementChange(note.id, e.target.value)}
                      title={
                        note.content.trim()
                          ? t('notes.printWhere')
                          : t('notes.addTextFirst')
                      }
                    >
                      <option value="">{t('notes.doNotPrint')}</option>
                      <option value="footnote">{t('notes.pageFooter')}</option>
                      <option value="endnote">{t('notes.endNote')}</option>
                    </Select>
                    <button
                      className="note-icon-btn"
                      onClick={() => handleNavigateToNote(note.id)}
                      title={t('notes.scrollTitle')}
                      aria-label={t('notes.scrollAria')}
                    >
                      <FaCrosshairs />
                    </button>
                    <button
                      className="note-icon-btn note-icon-danger"
                      onClick={() => handleDeleteRequest(note.id)}
                      title={t('notes.deleteNote')}
                      aria-label={t('notes.deleteNote')}
                    >
                      <FaTrash />
                    </button>
                  </div>
                  <div className="note-item-controls">
                    <Select
                      className={`note-print-select${note.storyRole ? ' active' : ''}`}
                      value={storyLinkChoice(note)}
                      onFocus={() => setLinkMenuOf(note.id)}
                      onPointerDown={() => setLinkMenuOf(note.id)}
                      onChange={(e) => { if (e.target.value !== storyLinkChoice(note)) handleStoryLinkChange(note.id, e.target.value); }}
                      title={t('notes.storyLinkTitle')}
                      aria-label={t('notes.storyLinkTitle')}
                    >
                      <option value="">{t('notes.storyLinkNone')}</option>
                      <option value="setup">{t('notes.storyLinkSetup')}</option>
                      <option value="payoff">{t('notes.storyLinkPayoff')}</option>
                      {links.setups.filter((setup) => setup.id !== note.id && (linkMenuOf === note.id || setup.id === note.setupId)).map((setup) => (
                        <option key={setup.id} value={`payoff:${setup.id}`}>
                          {setupOption(setup)}
                        </option>
                      ))}
                      {links.setupElsewhere.get(note.id) === null && (
                        <option value={storyLinkValue(note)}>
                          {t('notes.storyLinkElsewhere', { script: note.setupScript || t('notes.storyLinkUntitled') })}
                        </option>
                      )}
                      {setupsFor(note).map((script) => (
                        <optgroup key={script.id} label={script.title}>
                          {script.setups.map((setup) => (
                            <option key={setup.id} value={outsideSetupValue(script.id, setup.id)}>{setupOption(setup)}</option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </div>
                  <div className="note-item-controls">
                    <Select
                      className="note-print-select"
                      value=""
                      disabled={contentMarks.length === CONTENT_MARKS.length}
                      onChange={(e) => setContentMark(note.id, e.target.value as ContentMark, true)}
                      title={t('notes.contentAdd')}
                      aria-label={t('notes.contentAdd')}
                    >
                      <option value="">{t('notes.contentAdd')}</option>
                      {CONTENT_MARKS.filter((mark) => !contentMarks.includes(mark)).map((mark) => (
                        <option key={mark} value={mark}>{contentMarkLabel(mark)}</option>
                      ))}
                    </Select>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
      {pendingDeleteNoteId && (
        <ModalOverlay className="dialog-overlay" onClick={() => setPendingDeleteNoteId(null)}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('notes.deleteDialogTitle')}</div>
            <div className="dialog-body">
              <p style={{ margin: 0 }}>{t('notes.deleteConfirm')}</p>
            </div>
            <div className="dialog-actions">
              <button onClick={() => setPendingDeleteNoteId(null)}>{t('common:cancel')}</button>
              <button className="dialog-primary" style={{ background: '#c0392b' }} onClick={handleDeleteConfirm}>
                {t('common:delete')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
      </>}

      {/* ── General Notes tab ── */}
      {activeTab === 'general' && (
        <>
          <div className="general-notes-toolbar">
            <button className="general-notes-add-btn" onClick={handleAddGeneralNote}>{t('notes.addNote')}</button>
          </div>
          <div className="script-notes-list">
            {visibleGeneralNotes.length === 0 ? (
              <div className="script-notes-empty">
                {generalNotes.length === 0
                  ? t('notes.emptyGeneral')
                  : t('notes.emptyGeneralFilter')}
              </div>
            ) : (
              visibleGeneralNotes.map((gn) => {
                const hex = noteColorHex(gn.color);
                const isEditing = editingGeneralNoteId === gn.id;
                const gnMarker = markerFor(gn.id);
                const resolved = isNoteResolved(gn);
                return (
                  <div key={gn.id} className={`note-item${resolved ? ' note-item-resolved' : ''}`} style={{ borderLeftColor: hex }}>
                    <div className="note-item-header">
                      {gnMarker && (
                        <span className="note-item-fn-badge">{t('notes.endnoteBadge', { marker: gnMarker })}</span>
                      )}
                      {!gnMarker && gn.printInScript && (
                        <span className="note-item-fn-badge muted">{t('notes.notPrinted')}</span>
                      )}
                      {(gn.round || gn.sceneUid || gn.outcome) && (
                        <div className="note-item-context">
                          {gn.sceneUid && headings.has(gn.sceneUid) && (
                            <span className="note-item-scene">{headings.get(gn.sceneUid)}</span>
                          )}
                          {roundBadges(gn)}
                        </div>
                      )}
                      <span className="note-item-date">
                        {isReaderNote(gn) && <ReaderBadge />}
                        {gn.author && <span className="note-item-author">{gn.author} &middot; </span>}
                        {formatDate(gn.createdAt)}
                      </span>
                    </div>
                    {isEditing ? (
                      <>
                        <input
                          className="general-note-title-input"
                          value={gn.title}
                          onChange={(e) => updateGeneralNote(gn.id, { title: e.target.value })}
                          placeholder={t('notes.titlePlaceholder')}
                          autoFocus
                        />
                        <textarea
                          className="note-item-content"
                          value={gn.content}
                          onChange={(e) => updateGeneralNote(gn.id, { content: e.target.value })}
                          onBlur={() => setTimeout(() => setEditingGeneralNoteId(null), 200)}
                          placeholder={t('notes.generalPlaceholder')}
                          rows={4}
                        />
                      </>
                    ) : (
                      <div
                        className="note-item-preview"
                        onClick={() => setEditingGeneralNoteId(gn.id)}
                        title={t('notes.clickToEdit')}
                      >
                        {gn.title && <div className="general-note-title">{gn.title}</div>}
                        {gn.content ? (
                          <NoteContentDisplay content={gn.content} assets={assets} projectId={projectId} people={people} me={me} plain={isReaderNote(gn)} />
                        ) : (
                          <span className="note-item-placeholder">
                            {gn.title ? '' : t('notes.clickToAdd')}
                          </span>
                        )}
                      </div>
                    )}
                    <NoteThread
                      note={gn}
                      me={me}
                      people={people}
                      assets={assets}
                      onUpdate={(updates: NoteThreadUpdate) => updateGeneralNote(gn.id, updates)}
                      renderContent={renderThreadContent}
                      formatDate={formatDate}
                    />
                    <div className="note-item-actions">
                      <div className="note-item-colors">
                        {NOTE_COLORS.map((c) => (
                          <button
                            key={c.name}
                            className={`note-color-dot${gn.color === c.name ? ' active' : ''}`}
                            style={{ background: c.hex }}
                            onClick={() => updateGeneralNote(gn.id, { color: c.name })}
                            title={colorLabel(c.name, t)}
                          />
                        ))}
                      </div>
                      <div className="note-item-controls">
                        <Select
                          className={`note-print-select${gnMarker ? ' active' : ''}`}
                          disabled={!gn.content.trim()}
                          value={gn.printInScript ? 'endnote' : ''}
                          onChange={(e) => handleGeneralPrintToggle(gn.id, e.target.value === 'endnote')}
                          title={
                            gn.content.trim()
                              // A general note is attached to the file, not to a
                              // line of it, so there is no page it could sit at
                              // the foot of.
                              ? t('notes.generalPrintTitle')
                              : t('notes.addTextFirst')
                          }
                        >
                          <option value="">{t('notes.doNotPrint')}</option>
                          <option value="endnote">{t('notes.endNote')}</option>
                        </Select>
                        <button
                          className="note-icon-btn note-icon-danger"
                          onClick={() => setPendingDeleteGeneralNoteId(gn.id)}
                          title={t('notes.deleteNote')}
                          aria-label={t('notes.deleteNote')}
                        >
                          <FaTrash />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {pendingDeleteGeneralNoteId && (
            <ModalOverlay className="dialog-overlay" onClick={() => setPendingDeleteGeneralNoteId(null)}>
              <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
                <div className="dialog-header">{t('notes.deleteDialogTitle')}</div>
                <div className="dialog-body">
                  <p style={{ margin: 0 }}>{t('notes.deleteGeneralConfirm')}</p>
                </div>
                <div className="dialog-actions">
                  <button onClick={() => setPendingDeleteGeneralNoteId(null)}>{t('common:cancel')}</button>
                  <button className="dialog-primary" style={{ background: '#c0392b' }} onClick={handleDeleteGeneralNoteConfirm}>
                    {t('common:delete')}
                  </button>
                </div>
              </div>
            </ModalOverlay>
          )}
        </>
      )}
    </div>
  );
};

export default ScriptNotes;
