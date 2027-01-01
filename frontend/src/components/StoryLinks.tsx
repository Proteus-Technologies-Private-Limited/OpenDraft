/**
 * Story links in the script (View → Highlights → Story Links): resting the
 * pointer on the name of a character, a location or a Story Bible entry
 * shows what it is and every scene that names it.
 *
 * The same card opens for the name at the cursor from the right-click menu
 * or a shortcut the writer sets, whether or not the view is on.
 *
 * Pointer moves only restart a timer; the script is looked at once the
 * pointer rests. The names are found by utils/storyLinks and underlined by
 * editor/extensions/StoryLinks.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import type { EditorView } from '@tiptap/pm/view';
import { useTranslation } from 'react-i18next';
import { storyLinksPluginKey } from '../editor/extensions/StoryLinks';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useStoryLinksStore } from '../stores/storyLinksStore';
import { showPanel } from '../utils/panelActions';
import { sceneHeadingPositions } from '../utils/sceneHeadingPositions';
import {
  NO_STORY_NAMES, richTextToPlain, scenesNamingElement, storyElementByKey, storyNameAt, storyNamesSignature,
  type StoryRef,
} from '../utils/storyLinks';
import { currentStoryNames, loadStoryNames, watchStoryNames } from '../utils/storyNames';
import { goToPosition } from '../utils/storyPanels';
import AssetImage from './AssetImage';
import { characterRoleLabel } from './RelationshipMap';
import { showToast } from './Toast';

/** How long the pointer rests on a name before its card opens. */
const OPEN_MS = 400;
/** How long the pointer may be off both the name and the card before it closes. */
const CLOSE_MS = 250;
/** How long the names must sit still before the script is underlined again. */
const RESCAN_MS = 400;
const GAP = 6;
const EDGE = 8;

interface Box { left: number; top: number; right: number; bottom: number }

interface OpenCard {
  key: string;
  /** Where the name is in the document, and the line of it the card hangs off. */
  pos: number;
  anchor: Box;
  /** Opened from the keyboard or a menu, so the card takes the focus. */
  focused: boolean;
}

/** The lines a stretch of the document is drawn on. */
function boxesOf(view: EditorView, from: number, to: number): Box[] {
  const start = view.domAtPos(from, 1);
  const end = view.domAtPos(to, -1);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return [...range.getClientRects()].filter((r) => r.width > 0);
}

const inside = (box: Box, x: number, y: number, slack = 2) =>
  x >= box.left - slack && x <= box.right + slack && y >= box.top - slack && y <= box.bottom + slack;

/** The card for the name under the pointer, or null when it is not on one. */
function cardAtPointer(view: EditorView, x: number, y: number): OpenCard | null {
  const found = view.posAtCoords({ left: x, top: y });
  if (!found) return null;
  const hit = storyNameAt(view.state.doc, found.pos, currentStoryNames());
  if (!hit) return null;
  // posAtCoords answers with the nearest text, however far off it is.
  const anchor = boxesOf(view, hit.from, hit.to).find((box) => inside(box, x, y));
  return anchor ? { key: hit.element.key, pos: hit.from, anchor, focused: false } : null;
}

const StoryLinks: React.FC<{ editor: Editor; isCollabGuest?: boolean }> = ({ editor, isCollabGuest = false }) => {
  const { t } = useTranslation('story');
  const visible = useEditorStore((s) => s.storyLinksVisible);
  const projectId = useProjectStore((s) => s.currentProject?.id ?? null);
  const asked = useStoryLinksStore((s) => s.asked);
  const [card, setCard] = useState<OpenCard | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<OpenCard | null>(null);
  openRef.current = card;

  // Before the names are read: a guest's own project has nothing to do with the script they joined.
  useEffect(() => { useStoryLinksStore.getState().setGuest(isCollabGuest); }, [isCollabGuest]);

  useEffect(() => {
    if (visible && projectId) void loadStoryNames();
  }, [visible, projectId, isCollabGuest]);

  // Keep the underlines on the names the story has now.
  useEffect(() => {
    if (!visible) return;
    let shown = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = () => {
      if (editor.isDestroyed) return;
      const names = currentStoryNames();
      const signature = storyNamesSignature(names);
      if (signature === shown) return;
      shown = signature;
      editor.view.dispatch(editor.state.tr.setMeta(storyLinksPluginKey, names).setMeta('addToHistory', false));
    };
    apply();
    const stop = watchStoryNames(() => {
      clearTimeout(timer);
      timer = setTimeout(apply, RESCAN_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(storyLinksPluginKey, NO_STORY_NAMES).setMeta('addToHistory', false));
      }
    };
  }, [editor, visible]);

  // Open under a resting pointer, and close once it has left both the name and the card.
  useEffect(() => {
    if (!visible) return;
    const dom = editor.view.dom;
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const keepOpen = () => { clearTimeout(closeTimer); closeTimer = undefined; };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(openTimer);
      const open = openRef.current;
      if (open?.focused) return;
      const { clientX: x, clientY: y } = e;
      if (open) {
        const onCard = e.target instanceof Node && cardRef.current?.contains(e.target);
        if (onCard || inside(open.anchor, x, y)) { keepOpen(); return; }
        closeTimer ??= setTimeout(() => { closeTimer = undefined; setCard(null); }, CLOSE_MS);
      }
      // A button held down is a selection being dragged.
      if (e.buttons || !(e.target instanceof Node) || !dom.contains(e.target)) return;
      openTimer = setTimeout(() => {
        if (editor.isDestroyed) return;
        try {
          const next = cardAtPointer(editor.view, x, y);
          if (next) { keepOpen(); setCard(next); }
        } catch (err) {
          console.warn('[story links] could not read the name under the pointer', err);
        }
      }, OPEN_MS);
    };
    const cancel = () => clearTimeout(openTimer);
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerdown', cancel, true);
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('scroll', cancel, true);
    return () => {
      cancel();
      clearTimeout(closeTimer);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerdown', cancel, true);
      document.removeEventListener('keydown', cancel, true);
      document.removeEventListener('scroll', cancel, true);
    };
  }, [editor, visible]);

  // Asked for from the right-click menu or the keyboard.
  useEffect(() => {
    if (!asked) return;
    useStoryLinksStore.getState().clear();
    const { doc } = editor.state;
    void loadStoryNames().then((names) => {
      // Edited while the locations were read: the writer has moved on, and the position with them.
      if (editor.isDestroyed || editor.state.doc !== doc) return;
      const hit = storyNameAt(doc, asked.pos, names);
      const anchor = hit && boxesOf(editor.view, hit.from, hit.to)[0];
      if (hit && anchor) setCard({ key: hit.element.key, pos: hit.from, anchor, focused: true });
      else showToast(t('storyLinks.noneHere'), 'info');
    }).catch((err) => console.warn('[story links] could not show the name at the cursor', err));
  }, [asked, editor, t]);

  const close = useCallback((refocus = false) => {
    if (refocus && openRef.current?.focused && !editor.isDestroyed) editor.commands.focus();
    setCard(null);
  }, [editor]);

  useEffect(() => {
    if (!card) return;
    const outside = (e: Event) => !(e.target instanceof Node && cardRef.current?.contains(e.target));
    // The key that opened the card is still on its way up to the document.
    const openedAt = performance.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.timeStamp < openedAt) return;
      if (e.key === 'Escape') close(true);
      else if (outside(e)) close();
    };
    const onOutside = (e: Event) => { if (outside(e)) close(); };
    const onUpdate = () => close();
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('scroll', onOutside, true);
    window.addEventListener('resize', onUpdate);
    editor.on('update', onUpdate);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('scroll', onOutside, true);
      window.removeEventListener('resize', onUpdate);
      editor.off('update', onUpdate);
    };
  }, [card, close, editor]);

  if (!card) return null;
  return createPortal(
    <StoryLinkCard key={`${card.key}:${card.pos}`} ref={cardRef} editor={editor} card={card} projectId={projectId} onClose={close} />,
    document.body,
  );
};

interface CardProps {
  editor: Editor;
  card: OpenCard;
  projectId: string | null;
  onClose: (refocus?: boolean) => void;
  ref: React.RefObject<HTMLDivElement | null>;
}

const StoryLinkCard: React.FC<CardProps> = ({ editor, card, projectId, onClose, ref }) => {
  const { t } = useTranslation(['story', 'menu']);
  // The locations can arrive, or a collaborator change a profile, while the card is open.
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => watchStoryNames(refresh), []);
  const names = currentStoryNames();
  const element = storyElementByKey(names, card.key);
  const doc = editor.state.doc;
  const scenes = useMemo(() => (element ? scenesNamingElement(doc, element, names) : []), [doc, element, names]);
  const here = useMemo(() => sceneHeadingPositions(doc).filter((pos) => pos <= card.pos).length - 1, [doc, card.pos]);

  const [place, setPlace] = useState<React.CSSProperties>({ left: 0, top: 0, visibility: 'hidden' });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: width, offsetHeight: height } = el;
    const { anchor } = card;
    const below = anchor.bottom + GAP;
    const above = anchor.top - GAP - height;
    const top = below + height <= window.innerHeight - EDGE || above < EDGE ? below : above;
    setPlace({
      left: Math.max(EDGE, Math.min(anchor.left, window.innerWidth - EDGE - width)),
      top: Math.max(EDGE, Math.min(top, window.innerHeight - EDGE - height)),
    });
  }, [card, ref, element, scenes.length]);

  const { focused } = card;
  const placed = place.visibility !== 'hidden';
  useEffect(() => {
    if (focused && placed) ref.current?.focus();
  }, [focused, placed, ref]);

  if (!element) return null;

  const open = (item: StoryRef) => {
    const { setProfileFocus } = useEditorStore.getState();
    onClose();
    if (item.kind === 'bible') {
      setProfileFocus({ panel: 'story-bible', name: item.entry.id });
    } else if (item.kind === 'character') {
      setProfileFocus({ panel: 'characters', name: item.name });
      showPanel('characters');
    } else {
      setProfileFocus({ panel: 'locations', name: item.name });
      showPanel('location-db');
    }
  };

  const describe = (item: StoryRef) => {
    if (item.kind === 'character') {
      const p = item.profile;
      return {
        id: 'character', kind: t('storyLinks.character'), openLabel: t('menu:view.characters'),
        facts: p ? [p.role && characterRoleLabel(t, p.role), p.age, p.gender].filter(Boolean) : [],
        text: richTextToPlain(p?.description ?? ''), image: p?.images?.[0],
      };
    }
    if (item.kind === 'location') {
      const l = item.record;
      return {
        id: 'location', kind: t('storyLinks.location'),
        // Location Profiles has nothing to select for a place known only from its headings.
        openLabel: l ? t('menu:view.locations') : null,
        facts: l ? [t(`locations.type.${l.type}`)] : [],
        text: l?.description.trim() ?? '', image: l?.imageAssetIds?.[0],
      };
    }
    return {
      id: item.entry.id, kind: item.entry.category ?? t(`storyBible.kinds.${item.entry.kind}`), openLabel: t('storyBible.title'),
      facts: [], text: item.entry.description.trim(), image: undefined,
    };
  };

  return (
    <div
      ref={ref}
      className="story-link-card"
      style={place}
      role="dialog"
      aria-labelledby="story-link-card-name"
      tabIndex={-1}
      onBlur={(e) => {
        // Tabbing past the last button leaves the card; the window losing focus does not.
        if (focused && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) onClose();
      }}
    >
      <div className="story-link-card-name" id="story-link-card-name" dir="auto">{element.name}</div>
      {element.refs.map((item) => {
        const d = describe(item);
        return (
          <section key={d.id} className="story-link-card-ref">
            <div className="story-link-card-head">
              {d.image && projectId && <AssetImage className="sp-avatar" projectId={projectId} assetId={d.image} alt="" />}
              <span className="story-link-card-kind">{[d.kind, ...d.facts].join(' · ')}</span>
              {d.openLabel && <button type="button" className="sp-link-btn" onClick={() => open(item)}>{d.openLabel}</button>}
            </div>
            {d.text
              ? <p className="story-link-card-text" dir="auto">{d.text}</p>
              : <p className="story-link-card-text is-empty">{t('storyLinks.noDescription')}</p>}
          </section>
        );
      })}
      <h3>{t('storyBible.appearsIn')} <span className="sp-sec-count">{scenes.length}</span></h3>
      {scenes.length === 0 ? <p className="story-link-card-text is-empty">{t('storyBible.notNamed')}</p> : (
        <ul className="story-bible-scenes story-link-card-scenes">
          {scenes.map((s) => (
            <li key={s.index}>
              <button
                type="button"
                aria-current={s.index === here ? 'location' : undefined}
                onClick={() => { onClose(); goToPosition(editor, s.pos); }}
              >
                <span className="character-arcs-num">{s.number}</span> {s.heading}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default StoryLinks;
