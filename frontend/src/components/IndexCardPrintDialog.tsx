/**
 * File → Export → Index Cards…, and Print… on the Index Cards view: every
 * scene on a card (utils/indexCardPrint), printed on 3 × 5 card stock or four
 * to a sheet of plain paper to cut out, as a PDF.
 */
import React, { useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { docJSON } from '../hooks/useEditorTransactions';
import { sanitizeExportFilename } from '../utils/exportFilename';
import { activeTimingOptions } from '../utils/scriptTiming';
import { cardLayout, cardSheet, indexCardDocument, indexCards, type CardPaper } from '../utils/indexCardPrint';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

const IndexCardPrintDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  // i18n-ignore: the script's own name when it has none, as every export names it
  const scriptTitle = documentTitle || 'Untitled';
  const cards = useMemo(
    () => (editor ? indexCards(docJSON(editor.state.doc), activeTimingOptions()) : []),
    [editor],
  );
  const [paper, setPaper] = useState<CardPaper>('cards');
  const [lengths, setLengths] = useState(true);
  const [busy, setBusy] = useState(false);

  const exportPdf = async () => {
    setBusy(true);
    try {
      const store = useEditorStore.getState();
      const { exportPDF } = await import('../utils/pdfExporter');
      // i18n-ignore: the file name is written to disk, in the form the other exports use
      const name = `${sanitizeExportFilename(scriptTitle)} - Index Cards`;
      const warning = await exportPDF(indexCardDocument(cards, { lengths }), name, cardLayout(store.pageLayout), {
        documentTitle: scriptTitle,
        documentFont: store.fontFamily,
        includeTitlePage: false,
        showRevisionMarks: false,
        // The scene colours, on the card numbers; nothing else on a card has one.
        textColors: true,
        sheet: cardSheet(store.pageLayout, paper),
      });
      if (warning) showToast(warning, 'error');
      else onClose();
    } catch (err) {
      console.error('[index cards] print failed', err);
      showToast(t('export.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div
        className="dialog-box index-card-print-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="index-card-print-title"
      >
        <div className="dialog-header" id="index-card-print-title">{t('cards.title')}</div>
        <div className="dialog-body index-card-print-body">
          {cards.length === 0 ? (
            <p className="index-card-print-note">{t('export.emptyOutline')}</p>
          ) : (
            <>
              <p className="index-card-print-note">{t('cards.intro', { count: cards.length })}</p>
              <fieldset className="index-card-print-paper">
                <legend>{t('cards.paper')}</legend>
                <label>
                  <input type="radio" name="index-card-paper" checked={paper === 'cards'} disabled={busy} onChange={() => setPaper('cards')} />
                  {t('cards.paperCards')}
                </label>
                <label>
                  <input type="radio" name="index-card-paper" checked={paper === 'sheet'} disabled={busy} onChange={() => setPaper('sheet')} />
                  {t('cards.paperSheet')}
                </label>
              </fieldset>
              <label className="index-card-print-option">
                <input type="checkbox" checked={lengths} disabled={busy} onChange={(e) => setLengths(e.target.checked)} />
                {t('cards.showLengths')}
              </label>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose} disabled={busy}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void exportPdf(); }} disabled={busy || cards.length === 0}>
            {t('export.exportPdf')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default IndexCardPrintDialog;
