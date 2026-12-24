/**
 * The outline beside the script (View → Panels → Outline Beside Script): a
 * card for each scene, drawn level with the part of the script it covers and
 * as tall as it, with the page numbers down the edge.
 *
 * It sits inside the script's own scroll area, so the browser scrolls page and
 * cards together. Nothing here listens to scrolling: the cards are laid out
 * again only when the script, its page breaks or the zoom change.
 */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { FaTimes } from 'react-icons/fa';
import { useEditorStore } from '../stores/editorStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { useScriptLayoutChange } from '../hooks/useScriptLayoutChange';
import { outlineBlocks, pagesCovered, type OutlineBlock, type PageStart } from '../utils/parallelOutline';
import { topLevelSceneHeadingPositions, topLevelSceneOrdinals } from '../utils/sceneHeadingPositions';
import { offsetWithin, topLevelElements } from '../utils/scriptLayout';
import { goToPosition } from '../utils/storyPanels';
import SynopsisInput from './SynopsisInput';
import { showToast } from './Toast';

interface Props {
  editor: Editor;
  /** Where each page break sits, as the script draws it. */
  pageBreaks: readonly PageStart[];
  /** From a page break's top to the top edge of the sheet it opens. */
  sheetOffset: number;
  onClose: () => void;
}

interface Card extends OutlineBlock {
  top: number;
  /** Where the script it covers ends, which decides its pages. */
  bottom: number;
  /** Its height drawn, which takes in the space above the next card's heading. */
  height: number;
}

interface Layout {
  cards: Card[];
  pageHeight: number;
}

const NO_LAYOUT: Layout = { cards: [], pageHeight: 0 };
const CARD_GAP_PX = 6;

/** Below this height on screen a card has room for its heading only. */
const COMPACT_PX = 36;

const sameCard = (a: Card, b: Card) => (Object.keys(a) as (keyof Card)[])
  // Which nodes it covers says nothing about how it looks, and changes on every new line above.
  .every((key) => key === 'firstNode' || key === 'lastNode' || a[key] === b[key]);

/** The new layout, keeping the old object for each card that looks the same. */
function reuseCards(before: Layout, after: Layout): Layout {
  const cards = after.cards.map((card, i) => (before.cards[i] && sameCard(before.cards[i], card) ? before.cards[i] : card));
  const same = after.pageHeight === before.pageHeight
    && cards.length === before.cards.length && cards.every((card, i) => card === before.cards[i]);
  return same ? before : { ...after, cards };
}

function measureCards(editor: Editor): Layout {
  const page = editor.view.dom.closest<HTMLElement>('.page');
  if (!page || page.offsetParent === null) return NO_LAYOUT;
  const elements = topLevelElements(editor.view.dom);
  const cards: Card[] = [];
  for (const block of outlineBlocks(editor.state.doc)) {
    const first = elements[block.firstNode];
    if (!first || first.offsetParent === null) continue;
    // A collapsed scene's text is hidden: its card ends at the last line showing.
    let lastNode = block.lastNode;
    while (lastNode > block.firstNode && (elements[lastNode]?.offsetParent ?? null) === null) lastNode--;
    const last = elements[lastNode];
    const top = offsetWithin(first, page);
    const bottom = offsetWithin(last, page) + last.offsetHeight;
    const above = cards[cards.length - 1];
    // Never across the gap between two sheets, where there is no script to cover.
    if (above && !first.classList.contains('sp-page-start')) above.height = Math.max(above.height, top - CARD_GAP_PX - above.top);
    cards.push({ ...block, top, bottom, height: bottom - top });
  }
  return { cards, pageHeight: page.offsetHeight };
}

/** The scene the caret is in, or -1. */
function caretScene(editor: Editor): number {
  const { from } = editor.state.selection;
  return topLevelSceneHeadingPositions(editor.state.doc).findLastIndex((pos) => pos < from);
}

interface SceneCardProps {
  card: Card;
  number: string;
  pages: string;
  zoom: number;
  active: boolean;
  editing: boolean;
  canEdit: boolean;
  onOpen: (sceneIndex: number) => void;
  onEdit: (sceneIndex: number) => void;
  onEdited: (synopsis: string | null) => void;
}

const SceneCard = memo(function SceneCard({
  card, number, pages, zoom, active, editing, canEdit, onOpen, onEdit, onEdited,
}: SceneCardProps) {
  const { t } = useTranslation('story');
  const height = card.height * zoom;
  const compact = height < COMPACT_PX;
  return (
    <div
      role="listitem"
      className={`parallel-outline-card${active ? ' active' : ''}${compact ? ' compact' : ''}${editing ? ' editing' : ''}`}
      style={{ top: card.top * zoom, height, borderInlineStartColor: card.color || card.sequenceColor || undefined }}
    >
      {/* Stays in view while a scene longer than the window scrolls past. */}
      <div className="parallel-outline-card-body">
        <button
          type="button"
          className="parallel-outline-heading"
          aria-current={active || undefined}
          title={card.synopsis ? `${card.label}\n${card.synopsis}` : card.label}
          onClick={() => onOpen(card.index)}
        >
          <span className="parallel-outline-num">{number}</span>
          <span className="parallel-outline-label">{card.label || t('sceneDetails.untitled')}</span>
          <span className="parallel-outline-pages">{pages}</span>
        </button>
        {card.sequenceName && !compact && <div className="parallel-outline-sequence">{card.sequenceName}</div>}
        {editing ? (
          <SynopsisInput heading={card.label} synopsis={card.synopsis} onDone={onEdited} />
        ) : compact ? null : canEdit ? (
          <button
            type="button"
            className={card.synopsis ? 'scene-synopsis-text' : 'scene-synopsis-empty'}
            title={card.synopsis ? t('navigator.clickToEditSynopsis') : undefined}
            onClick={() => onEdit(card.index)}
          >
            {card.synopsis || t('navigator.clickToAddSynopsis')}
          </button>
        ) : card.synopsis ? <div className="parallel-outline-synopsis">{card.synopsis}</div> : null}
      </div>
    </div>
  );
});

function ParallelOutline({ editor, pageBreaks, sheetOffset, onClose }: Props) {
  const { t } = useTranslation(['story', 'tools']);
  const scenes = useEditorStore((s) => s.scenes);
  const pageLabels = useEditorStore((s) => s.pageLabels);
  const zoom = useEditorStore((s) => s.zoomLevel) / 100;
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const [{ cards, pageHeight }, setLayout] = useState(NO_LAYOUT);
  const [active, setActive] = useState(() => caretScene(editor));
  const [editing, setEditing] = useState<number | null>(null);
  // The heading being edited, followed through edits made meanwhile by others.
  const editingPos = useRef<number | null>(null);

  useScriptLayoutChange(editor, () => {
    const next = measureCards(editor);
    setLayout((before) => reuseCards(before, next));
  });

  useEffect(() => {
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && editingPos.current !== null) {
        editingPos.current = transaction.mapping.map(editingPos.current);
      }
      setActive(caretScene(editor));
    };
    editor.on('transaction', onTransaction);
    return () => { editor.off('transaction', onTransaction); };
  }, [editor]);

  // The document's order is the cards' order, but the store also lists headings in AV cells.
  const ordinals = useMemo(() => topLevelSceneOrdinals(editor.state.doc), [editor, scenes]); // eslint-disable-line react-hooks/exhaustive-deps -- the store's list changes with the document's headings

  const openScene = useCallback((sceneIndex: number) => {
    const pos = topLevelSceneHeadingPositions(editor.state.doc)[sceneIndex];
    if (pos !== undefined) goToPosition(editor, pos + 1);
  }, [editor]);

  const editSynopsis = useCallback((sceneIndex: number) => {
    editingPos.current = topLevelSceneHeadingPositions(editor.state.doc)[sceneIndex] ?? null;
    setEditing(sceneIndex);
  }, [editor]);

  const saveSynopsis = useCallback((synopsis: string | null) => {
    const pos = editingPos.current;
    editingPos.current = null;
    setEditing(null);
    if (synopsis === null) return;
    try {
      if (pos === null || editor.state.doc.nodeAt(pos)?.type.name !== 'sceneHeading') {
        showToast(t('navigator.sceneNotFound'), 'error');
        return;
      }
      // Outside the undo history, as the Navigator writes it.
      editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'synopsis', synopsis).setMeta('addToHistory', false));
    } catch (err) {
      console.error('[parallel outline] could not save the synopsis', err);
      showToast(t('navigator.sceneSaveFailed'), 'error');
    }
  }, [editor, t]);

  const pageLabel = (page: number) => pageLabels?.[page - 1] ?? String(page);
  const pagesOf = (card: Card) => {
    const [first, last] = pagesCovered(card.top, card.bottom, pageBreaks);
    const range = first === last ? pageLabel(first) : `${pageLabel(first)}–${pageLabel(last)}`;
    return t('tools:pdfImport.pageShort', { page: range });
  };
  const canEdit = editor.isEditable && !suggesting;

  return (
    <aside
      className="parallel-outline"
      aria-label={t('outline.title')}
      // The scaled page is taller than its layout box when zoomed in; the column has to reach its end.
      style={{ '--page-height': `${pageHeight * zoom}px` } as React.CSSProperties}
    >
      <div className="parallel-outline-header">
        <span className="outline-title">{t('outline.title')}</span>
        <button type="button" className="outline-close" onClick={onClose} title={t('outline.close')} aria-label={t('outline.close')}><FaTimes /></button>
      </div>
      {cards.length === 0 && <p className="outline-empty">{t('outline.empty')}</p>}
      <div className="parallel-outline-ruler" aria-hidden="true">
        {!pageBreaks.some((start) => start.pageNumber === 1) && <span className="parallel-outline-page first">{pageLabel(1)}</span>}
        {pageBreaks.map((start) => (
          <span key={start.pageNumber} className="parallel-outline-page" style={{ top: (start.top + sheetOffset) * zoom }}>
            {pageLabel(start.pageNumber)}
          </span>
        ))}
      </div>
      <div role="list">
        {cards.map((card) => (card.kind === 'scene' ? (
          <SceneCard
            key={`scene-${card.index}`}
            card={card}
            number={scenes[ordinals[card.index]]?.sceneNumber ?? String(card.index + 1)}
            pages={pagesOf(card)}
            zoom={zoom}
            active={active === card.index}
            editing={editing === card.index}
            canEdit={canEdit}
            onOpen={openScene}
            onEdit={editSynopsis}
            onEdited={saveSynopsis}
          />
        ) : (
          <div key={`${card.kind}-${card.index}`} role="listitem" className={`parallel-outline-${card.kind}`}
            style={{ top: card.top * zoom, height: card.height * zoom }} title={card.synopsis ? `${card.label}\n${card.synopsis}` : card.label}>
            {card.label || t('outline.untitledSection')}
          </div>
        )))}
      </div>
    </aside>
  );
}

export default memo(ParallelOutline);
