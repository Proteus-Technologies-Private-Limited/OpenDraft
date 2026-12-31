import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { useEditorStore } from '../stores/editorStore';
import { findAllMatches, scriptElements, scriptSpeakers, type MatchResult, type ScriptElement, type SearchScope } from '../editor/searchMap';
import { elementLabel } from '../editor/elementLabels';
import { SPEECH_TYPES } from '../utils/dialogueTuner';
import { hitIndex } from '../utils/projectFind';
import { isSmallScreen } from '../utils/storyPanels';
import { useProjectFindStore, type FindLanding } from '../stores/projectFindStore';
import Select from './Select';

/** How long the script must rest before the "In" and "Spoken by" lists are read again. */
const CHOICES_DELAY_MS = 300;

const searchPluginKey = new PluginKey('searchHighlight');

/** Create the search-highlight ProseMirror plugin (once). */
export function createSearchPlugin() {
  return new Plugin({
    key: searchPluginKey,
    state: {
      init() {
        return DecorationSet.empty;
      },
      apply(tr, old) {
        const meta = tr.getMeta(searchPluginKey);
        if (meta !== undefined) return meta;
        // Map existing decorations through document changes
        if (tr.docChanged) return old.map(tr.mapping, tr.doc);
        return old;
      },
    },
    props: {
      decorations(state) {
        return searchPluginKey.getState(state);
      },
    },
  });
}

interface SearchReplaceProps {
  editor: Editor | null;
  /** Search the project's other scripts too; absent where the script is in no project of the writer's. */
  onFindInProject?: (query: { term: string; matchCase: boolean; wholeWord: boolean }) => void;
}

const SearchReplace: React.FC<SearchReplaceProps> = ({ editor, onFindInProject }) => {
  const { t } = useTranslation(['tools', 'common', 'menu']);
  const { searchOpen, setSearchOpen } = useEditorStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [replaceTerm, setReplaceTerm] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [element, setElement] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [matches, setMatches] = useState<MatchResult[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  // The hit chosen in Find in Every Script, until this script's text shows it.
  const target = useRef<FindLanding | null>(null);
  // The hit landed on, until the writer moves on from it.
  const shown = useRef<FindLanding | null>(null);

  // ── Drag-to-move ──
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const dragState = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const handleDragStart = useCallback((e: React.MouseEvent) => {
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
    };

    const handleMove = (ev: MouseEvent) => {
      if (!dragState.current) return;
      const dx = ev.clientX - dragState.current.startX;
      const dy = ev.clientY - dragState.current.startY;
      setPanelPos({
        x: dragState.current.origX + dx,
        y: dragState.current.origY + dy,
      });
    };

    const handleUp = () => {
      dragState.current = null;
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
    };

    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
  }, []);

  // Reset position when panel opens
  useEffect(() => {
    if (searchOpen) setPanelPos(null);
  }, [searchOpen]);

  // Focus input when panel opens
  useEffect(() => {
    // A hit from another script is there to be read: no on-screen keyboard over it.
    if (searchOpen && inputRef.current && !(target.current && isSmallScreen())) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
    }
  }, [searchOpen]);

  // Clear highlights when panel closes
  useEffect(() => {
    if (!searchOpen && editor) {
      target.current = null;
      shown.current = null;
      clearDecorations();
      setSearchTerm('');
      setReplaceTerm('');
      setElement(null);
      setSpeaker(null);
      setMatches([]);
      setCurrentIndex(-1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen]);

  // A hit chosen in Find in Every Script, once its script is loaded here: the
  // panel opens on the same search, at that match.
  const landing = useProjectFindStore((s) => (s.landing?.ready ? s.landing : null));
  const [landed, setLanded] = useState(0);
  useEffect(() => {
    if (!editor || !landing) return;
    target.current = landing;
    setSearchTerm(landing.term);
    setMatchCase(landing.matchCase);
    setWholeWord(landing.wholeWord);
    setElement(null);
    setSpeaker(null);
    setLanded((n) => n + 1);
    setSearchOpen(true);
    useProjectFindStore.getState().setLanding(null);
  }, [editor, landing, setSearchOpen]);

  // Opening a script can load it a second time (a check of its cloud copy or
  // of its file), which drops the highlights and the place.
  const loads = useProjectFindStore((s) => s.loads);
  useEffect(() => {
    // Another script with the panel left open: the hit is not in it.
    const { loaded } = useProjectFindStore.getState();
    if (target.current?.scriptId !== loaded) target.current = null;
    if (shown.current?.scriptId !== loaded) shown.current = null;
    if (!shown.current || target.current) return;
    target.current = shown.current;
    setLanded((n) => n + 1);
  }, [loads]);

  const clearDecorations = useCallback(() => {
    if (!editor) return;
    const { tr } = editor.state;
    tr.setMeta(searchPluginKey, DecorationSet.empty);
    editor.view.dispatch(tr);
  }, [editor]);

  const updateDecorations = useCallback(
    (found: MatchResult[], activeIdx: number) => {
      if (!editor) return;
      const decorations = found.map((m, i) =>
        Decoration.inline(m.from, m.to, {
          class: i === activeIdx ? 'search-highlight-current' : 'search-highlight',
        }),
      );
      const { tr } = editor.state;
      tr.setMeta(
        searchPluginKey,
        DecorationSet.create(editor.state.doc, decorations),
      );
      editor.view.dispatch(tr);
    },
    [editor],
  );

  // The script's elements and speakers, for the "In" and "Spoken by" menus:
  // read when the panel opens, and again once the script rests after a change
  // (a Replace All that renames a character, a new element), so they never
  // offer what is gone. A choice that is gone goes back to anywhere.
  const [choices, setChoices] = useState<{ elements: ScriptElement[]; speakers: string[] }>({ elements: [], speakers: [] });
  const readChoices = useCallback(() => {
    if (!editor) return;
    const next = { elements: scriptElements(editor.state.doc), speakers: scriptSpeakers(editor.state.doc) };
    setChoices(next);
    setElement((e) => (e && !next.elements.some((el) => el.id === e) ? null : e));
    setSpeaker((s) => (s && !next.speakers.includes(s) ? null : s));
  }, [editor]);
  useEffect(() => {
    if (!editor || !searchOpen) return;
    readChoices();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUpdate = () => {
      clearTimeout(timer);
      timer = setTimeout(readChoices, CHOICES_DELAY_MS);
    };
    editor.on('update', onUpdate);
    return () => {
      clearTimeout(timer);
      editor.off('update', onUpdate);
    };
  }, [editor, searchOpen, readChoices]);
  const scope = useMemo<SearchScope>(() => ({
    element,
    speaker: !element || SPEECH_TYPES.has(element) ? speaker : null,
  }), [element, speaker]);

  /** Every match of the term, with the options and scope chosen, in the script as it is now. */
  const search = useCallback(
    () => (editor ? findAllMatches(editor.state.doc, searchTerm, matchCase, wholeWord, scope) : []),
    [editor, searchTerm, matchCase, wholeWord, scope],
  );

  /** The match the writer chose in Find in Every Script, once `found` has it; null when none is waited for. */
  const landOn = useCallback((found: MatchResult[]): number | null => {
    const hit = target.current;
    if (!hit || !editor || !searchTerm) return null;
    const asked = hit.term === searchTerm && hit.matchCase === matchCase && hit.wholeWord === wholeWord && !scope.element && !scope.speaker;
    if (asked && !found.length) return null;
    target.current = null;
    shown.current = asked ? hit : null;
    return asked ? hitIndex(editor.state.doc, found, hit) : null;
  }, [editor, searchTerm, matchCase, wholeWord, scope]);

  // Re-run search whenever term/options change
  useEffect(() => {
    if (!editor || !searchOpen) return;
    const found = search();
    setMatches(found);
    const idx = landOn(found) ?? (found.length > 0 ? 0 : -1);
    setCurrentIndex(idx);
    updateDecorations(found, idx);
    if (idx >= 0) scrollToMatch(found[idx]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, editor, searchOpen, landed]);

  // Also refresh when editor content changes
  useEffect(() => {
    if (!editor || !searchOpen || !searchTerm) return;
    const onUpdate = () => {
      shown.current = null;
      const found = search();
      setMatches(found);
      // A live script's text can arrive after the panel has opened.
      const land = landOn(found);
      if (land !== null) {
        setCurrentIndex(land);
        updateDecorations(found, land);
        scrollToMatch(found[land]);
        return;
      }
      setCurrentIndex((prev) => {
        const next = Math.min(prev, found.length - 1);
        const idx = next >= 0 ? next : found.length > 0 ? 0 : -1;
        updateDecorations(found, idx);
        return idx;
      });
    };
    editor.on('update', onUpdate);
    return () => { editor.off('update', onUpdate); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, searchOpen, searchTerm, search, updateDecorations, landOn]);

  const scrollToMatch = useCallback(
    (match: MatchResult) => {
      if (!editor) return;
      // Select the match text so the user sees it
      editor.chain().setTextSelection({ from: match.from, to: match.to }).run();
      // Jump directly to the match. Smooth scrolling animates through every
      // intermediate frame, which is slow on long paginated documents because
      // the editor repaints on each frame. Instant jump renders once.
      requestAnimationFrame(() => {
        const coords = editor.view.coordsAtPos(match.from);
        const scrollEl = editor.view.dom.closest('.editor-main');
        if (scrollEl) {
          const rect = scrollEl.getBoundingClientRect();
          const target = scrollEl.scrollTop + (coords.top - rect.top) - rect.height / 3;
          scrollEl.scrollTo({ top: target, behavior: 'auto' });
        }
      });
    },
    [editor],
  );

  const findNext = useCallback(() => {
    shown.current = null;
    if (matches.length === 0) return;
    const next = currentIndex < matches.length - 1 ? currentIndex + 1 : 0;
    setCurrentIndex(next);
    updateDecorations(matches, next);
    scrollToMatch(matches[next]);
  }, [matches, currentIndex, updateDecorations, scrollToMatch]);

  const findPrev = useCallback(() => {
    shown.current = null;
    if (matches.length === 0) return;
    const prev = currentIndex > 0 ? currentIndex - 1 : matches.length - 1;
    setCurrentIndex(prev);
    updateDecorations(matches, prev);
    scrollToMatch(matches[prev]);
  }, [matches, currentIndex, updateDecorations, scrollToMatch]);

  const replaceOne = useCallback(() => {
    if (!editor || matches.length === 0 || currentIndex < 0) return;
    const match = matches[currentIndex];

    // Replace the current match
    editor
      .chain()
      .setTextSelection({ from: match.from, to: match.to })
      .deleteSelection()
      .insertContent(replaceTerm)
      .run();

    // Re-search after replacement
    const found = search();
    setMatches(found);
    const nextIdx = found.length > 0 ? Math.min(currentIndex, found.length - 1) : -1;
    setCurrentIndex(nextIdx);
    updateDecorations(found, nextIdx);
    if (nextIdx >= 0) scrollToMatch(found[nextIdx]);
  }, [editor, matches, currentIndex, replaceTerm, search, updateDecorations, scrollToMatch]);

  const replaceAll = useCallback(() => {
    if (!editor || matches.length === 0) return;

    // Apply replacements in reverse order to keep positions valid
    const { tr } = editor.state;
    for (let i = matches.length - 1; i >= 0; i--) {
      const { from, to } = matches[i];
      if (replaceTerm) {
        tr.replaceWith(from, to, editor.state.schema.text(replaceTerm));
      } else {
        tr.delete(from, to);
      }
    }
    editor.view.dispatch(tr);

    // Clear results
    const found = search();
    setMatches(found);
    setCurrentIndex(found.length > 0 ? 0 : -1);
    updateDecorations(found, found.length > 0 ? 0 : -1);
  }, [editor, matches, replaceTerm, search, updateDecorations]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl+F to open. Not with Shift: Cmd+Shift+F is Focus Mode, and on a
      // Mac that still arrives as a lowercase 'f'.
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (!searchOpen) return;
      // Escape to close
      if (e.key === 'Escape') {
        e.preventDefault();
        setSearchOpen(false);
        editor?.commands.focus();
        return;
      }
      // Cmd/Ctrl+G or F3 — Find Next
      if (e.key === 'F3' || ((e.metaKey || e.ctrlKey) && e.key === 'g' && !e.shiftKey)) {
        e.preventDefault();
        findNext();
        return;
      }
      // Shift+F3 or Cmd/Ctrl+Shift+G — Find Previous
      if ((e.key === 'F3' && e.shiftKey) || ((e.metaKey || e.ctrlKey) && e.key === 'g' && e.shiftKey)) {
        e.preventDefault();
        findPrev();
        return;
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [searchOpen, setSearchOpen, editor, findNext, findPrev]);

  if (!searchOpen) return null;

  const panelStyle: React.CSSProperties = panelPos
    ? { position: 'fixed', left: panelPos.x, top: panelPos.y, right: 'auto' }
    : {};

  return (
    <div
      ref={panelRef}
      className="search-replace-panel"
      style={panelStyle}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="search-replace-header"
        onMouseDown={handleDragStart}
        style={{ cursor: 'grab' }}
      >
        <span>{t('search.title')}</span>
        <button
          className="search-close-btn"
          onClick={() => setSearchOpen(false)}
          aria-label={t('search.close')}
        >
          ✕
        </button>
      </div>
      <div className="search-replace-body">
        <div className="search-row">
          <label>{t('search.find')}</label>
          <input
            ref={inputRef}
            type="text"
            value={searchTerm}
            onChange={(e) => { shown.current = null; setSearchTerm(e.target.value); }}
            aria-label={t('search.findText')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.shiftKey) {
                e.preventDefault();
                findPrev();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                findNext();
              }
            }}
            placeholder={t('search.findPlaceholder')}
          />
          <span className="match-info">
            {searchTerm
              ? `${matches.length > 0 ? currentIndex + 1 : 0} / ${matches.length}`
              : ''}
          </span>
        </div>
        <div className="search-row">
          <label>{t('search.replace')}</label>
          <input
            type="text"
            value={replaceTerm}
            onChange={(e) => setReplaceTerm(e.target.value)}
            aria-label={t('search.replaceText')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                replaceOne();
              }
            }}
            placeholder={t('search.replacePlaceholder')}
          />
        </div>
        <div className="search-options">
          <label className="search-checkbox">
            <input
              type="checkbox"
              checked={matchCase}
              onChange={(e) => setMatchCase(e.target.checked)}
            />
            {t('search.matchCase')}
          </label>
          <label className="search-checkbox">
            <input
              type="checkbox"
              checked={wholeWord}
              onChange={(e) => setWholeWord(e.target.checked)}
            />
            {t('search.wholeWord')}
          </label>
        </div>
        <div className="search-scope">
          <label>
            {t('search.lookIn')}
            <Select className="search-scope-select" value={element ?? ''} onChange={(e) => setElement(e.target.value || null)}>
              <option value="">{t('search.everywhere')}</option>
              {choices.elements.map((el) => <option key={el.id} value={el.id}>{el.customLabel ?? elementLabel(el.id)}</option>)}
            </Select>
          </label>
          {(!element || SPEECH_TYPES.has(element)) && choices.speakers.length > 0 && (
            <label>
              {t('search.spokenBy')}
              <Select className="search-scope-select" value={speaker ?? ''} onChange={(e) => setSpeaker(e.target.value || null)}>
                <option value="">{t('search.anyone')}</option>
                {choices.speakers.map((name) => <option key={name} value={name}>{name}</option>)}
              </Select>
            </label>
          )}
        </div>
        <div className="search-actions">
          <button
            onClick={findPrev}
            disabled={!searchTerm || matches.length === 0}
            aria-label={t('search.findPrevious')}
          >
            {t('search.prev')}
          </button>
          <button
            onClick={findNext}
            disabled={!searchTerm || matches.length === 0}
            aria-label={t('search.findNext')}
          >
            {t('search.next')}
          </button>
          <button
            onClick={replaceOne}
            disabled={!searchTerm || matches.length === 0}
            aria-label={t('search.replaceCurrent')}
          >
            {t('common:replace')}
          </button>
          <button
            onClick={replaceAll}
            disabled={!searchTerm || matches.length === 0}
            aria-label={t('search.replaceAllMatches')}
          >
            {t('search.replaceAll')}
          </button>
        </div>
        {onFindInProject && (
          <button
            type="button"
            className="search-every-script"
            onClick={() => {
              setSearchOpen(false);
              onFindInProject({ term: searchTerm, matchCase, wholeWord });
            }}
          >
            {t('menu:edit.findInEveryScript')}
          </button>
        )}
      </div>
    </div>
  );
};

export default SearchReplace;
