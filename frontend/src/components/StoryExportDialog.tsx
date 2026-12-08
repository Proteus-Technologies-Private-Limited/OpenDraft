/**
 * File → Export → Outline…, Beat Board… and Index Cards… (also Print… on the
 * Index Cards view).
 *
 * The outline (by act, by section, or as one list of scenes) or the Beat
 * Board (column by column), previewed as the Markdown it exports, with the
 * parts to include chosen first — the writer shares only what is under
 * discussion. Saved as Markdown, or as a PDF printed by the script's own
 * exporter (utils/storyExport). The Index Cards are the outline's scenes, one
 * to a card (utils/indexCardPrint), saved as a PDF or sent to the printer.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { docJSON } from '../hooks/useEditorTransactions';
import { useSettingsStore } from '../stores/settingsStore';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { activeTimingOptions } from '../utils/scriptTiming';
import { isDesktopTauri, printRoute } from '../services/platform';
import { cardLayout, cardSheet, indexCardDocument, indexCards, sheetPaperFallback, type CardPaper } from '../utils/indexCardPrint';
import {
  beatBoardParts, numberedScenes, outlineGroupings, outlineParts, storyDocument, storyMarkdown,
  type OutlineGrouping, type StoryPart,
} from '../utils/storyExport';

export type StoryExportKind = 'outline' | 'beatBoard' | 'indexCards';

interface Props {
  editor: Editor | null;
  kind: StoryExportKind;
  onClose: () => void;
}

const StoryExportDialog: React.FC<Props> = ({ editor, kind, onClose }) => {
  const { t } = useTranslation(['story', 'common', 'tools', 'menu']);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const beats = useEditorStore((s) => s.beats);
  const beatColumns = useEditorStore((s) => s.beatColumns);
  // i18n-ignore: the script's own name when it has none, as every export names it
  const scriptTitle = documentTitle || 'Untitled';

  const doc = useMemo(() => (editor ? docJSON(editor.state.doc) : { type: 'doc', content: [] }), [editor]);
  const groupings = useMemo(() => outlineGroupings(doc), [doc]);
  const [grouping, setGrouping] = useState<OutlineGrouping>(groupings[0]);

  const parts = useMemo<StoryPart[]>(
    () => (kind === 'beatBoard' ? beatBoardParts(beatColumns, beats, numberedScenes(doc)) : outlineParts(doc, grouping)),
    [kind, doc, grouping, beatColumns, beats],
  );
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(parts.map((p) => p.key)));
  useEffect(() => { setChosen(new Set(parts.map((p) => p.key))); }, [parts]);

  const title = kind === 'beatBoard'
    ? t('export.beatBoardDocument', { title: scriptTitle })
    : t('export.outlineDocument', { title: scriptTitle });
  const included = parts.filter((p) => chosen.has(p.key));
  const markdown = storyMarkdown(title, included);
  const [busy, setBusy] = useState(false);

  const allCards = useMemo(() => (kind === 'indexCards' ? indexCards(doc, activeTimingOptions()) : []), [kind, doc]);
  const [paper, setPaper] = useState<CardPaper>('cards');
  const [lengths, setLengths] = useState(true);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const fallback = sheetPaperFallback(pageLayout);
  // i18n-ignore: paper sizes are named as Page Setup names them
  const fallbackPaper = fallback === 'A4' ? 'A4' : fallback === 'Letter' ? 'US Letter' : null;

  /** The chosen parts' scenes as cards, rendered as a PDF. */
  const renderCards = async () => {
    // By place, not by number: two scenes can share a number, and an empty heading shifts the count.
    const places = new Set(included.flatMap((p) => p.blocks.flatMap((b) => (b.type === 'scene' ? [b.sceneIndex] : []))));
    const store = useEditorStore.getState();
    const { renderPDF } = await import('../utils/pdfExporter');
    // i18n-ignore: the file name is written to disk, in the form the other exports use
    const name = `${sanitizeExportFilename(scriptTitle)} - Index Cards`;
    return renderPDF(indexCardDocument(allCards.filter((c) => places.has(c.sceneIndex)), { lengths, paper }), name, cardLayout(store.pageLayout, paper), {
      documentTitle: scriptTitle,
      documentFont: store.fontFamily,
      includeTitlePage: false,
      showRevisionMarks: false,
      // The scene colours, on the card numbers — unless the writer prints in black and white.
      textColors: useSettingsStore.getState().pdfTextColors,
      sheet: cardSheet(store.pageLayout, paper),
    });
  };

  const printCards = async () => {
    setBusy(true);
    try {
      const route = printRoute();
      showToast(route === 'ios-share-sheet' ? t('menu:toasts.preparingPagesShare') : t('menu:toasts.preparingPages'));
      const { bytes, filename, warning } = await renderCards();
      const { printPDFOnRoute } = await import('../utils/printPdf');
      const outcome = await printPDFOnRoute(bytes, filename, route, isDesktopTauri());
      if (warning) showToast(warning, 'error');
      else if (outcome === 'opened-externally') showToast(t('menu:toasts.openedPagesAsPdf'));
    } catch (err) {
      console.error('[story export] print failed', err);
      showToast(t('tools:sides.printFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (key: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const exportAs = async (format: 'markdown' | 'pdf') => {
    setBusy(true);
    try {
      // i18n-ignore: the file name is written to disk, in the form the other exports use
      const base = `${sanitizeExportFilename(scriptTitle)} - ${kind === 'beatBoard' ? 'Beat Board' : 'Outline'}`;
      if (kind === 'indexCards') {
        const { bytes, filename, warning } = await renderCards();
        const { saveFile } = await import('../utils/fileOps');
        await saveFile(bytes, filename, [{ name: 'PDF', extensions: ['pdf'] }]);
        if (warning) showToast(warning, 'error');
      } else if (format === 'markdown') {
        const { saveFile } = await import('../utils/fileOps');
        const saved = await saveFile(markdown, `${base}.md`, [{ name: 'Markdown', extensions: ['md'] }]);
        if (saved) showToast(t('export.exported', { name: `${base}.md` }), 'success');
      } else {
        const store = useEditorStore.getState();
        const { exportPDF } = await import('../utils/pdfExporter');
        const warning = await exportPDF(storyDocument(title, included), base, store.pageLayout, {
          documentTitle: scriptTitle,
          documentFont: store.fontFamily,
          includeTitlePage: false,
          showRevisionMarks: false,
          textColors: false,
        });
        if (warning) showToast(warning, 'error');
      }
    } catch (err) {
      console.error('[story export] export failed', err);
      showToast(t('export.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const empty = kind === 'beatBoard'
    ? parts.length === 0
    : !parts.some((p) => p.blocks.some((b) => b.type === 'scene'));
  const groupLabel: Record<OutlineGrouping, string> = {
    acts: t('export.groupActs'),
    sections: t('export.groupSections'),
    scenes: t('export.groupScenes'),
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box reports-dialog story-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-export-title"
      >
        <div className="dialog-header" id="story-export-title">
          {{ outline: t('export.outlineTitle'), beatBoard: t('export.beatBoardTitle'), indexCards: t('cards.title') }[kind]}
        </div>
        <div className="dialog-body reports-body">
          <div className="story-export-options">
            {kind === 'indexCards' && !empty && (
              <>
                <p className="story-export-note">{t('cards.intro')}</p>
                <fieldset className="story-export-parts">
                  <legend>{t('cards.paper')}</legend>
                  {(['cards', 'a6', 'sheet'] as const).map((option) => (
                    <label key={option}>
                      <input type="radio" name="index-card-paper" checked={paper === option} disabled={busy} onChange={() => setPaper(option)} />
                      {{ cards: t('cards.paperCards'), a6: t('cards.paperA6'), sheet: t('cards.paperSheet') }[option]}
                    </label>
                  ))}
                  {paper === 'sheet' && fallbackPaper && (
                    <p className="story-export-note">{t('cards.sheetFallback', { paper: fallbackPaper })}</p>
                  )}
                </fieldset>
                <label className="story-export-check">
                  <input type="checkbox" checked={lengths} disabled={busy} onChange={(e) => setLengths(e.target.checked)} />
                  {t('cards.showLengths')}
                </label>
              </>
            )}
            {kind !== 'beatBoard' && groupings.length > 1 && (
              <label className="story-export-grouping">
                {t('export.groupBy')}
                <select className="dialog-input" value={grouping} onChange={(e) => setGrouping(e.target.value as OutlineGrouping)}>
                  {groupings.map((g) => <option key={g} value={g}>{groupLabel[g]}</option>)}
                </select>
              </label>
            )}
            {parts.length > 1 && (
              <fieldset className="story-export-parts">
                <legend>{t('export.partsLabel')}</legend>
                <div className="story-export-all">
                  <button type="button" onClick={() => setChosen(new Set(parts.map((p) => p.key)))}>{t('export.selectAll')}</button>
                  <button type="button" onClick={() => setChosen(new Set())}>{t('export.selectNone')}</button>
                </div>
                {parts.map((part) => (
                  <label key={part.key}>
                    <input type="checkbox" checked={chosen.has(part.key)} onChange={() => toggle(part.key)} />
                    {part.label}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <div className="reports-preview">
            {empty ? (
              <p className="reports-empty">{kind === 'beatBoard' ? t('export.emptyBoard') : t('export.emptyOutline')}</p>
            ) : included.length === 0 ? (
              <p className="reports-empty">{t('export.nothingChosen')}</p>
            ) : (
              <pre className="story-export-preview" aria-label={t('export.preview')} tabIndex={0}>{markdown}</pre>
            )}
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          {kind === 'indexCards' ? (
            <button onClick={() => { void printCards(); }} disabled={empty || included.length === 0 || busy}>{t('tools:sides.print')}</button>
          ) : (
            <button onClick={() => { void exportAs('markdown'); }} disabled={empty || included.length === 0 || busy}>{t('export.exportMarkdown')}</button>
          )}
          <button className="dialog-primary" onClick={() => { void exportAs('pdf'); }} disabled={empty || included.length === 0 || busy}>{t('export.exportPdf')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default StoryExportDialog;
