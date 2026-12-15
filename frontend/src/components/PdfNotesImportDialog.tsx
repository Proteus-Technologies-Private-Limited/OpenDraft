/**
 * File → Import → Notes from a Marked-up PDF…
 *
 * Reads the highlights and comments on a PDF (or an FDF / XFDF export of
 * them), finds the words each one marks in the open script, and lets the
 * writer choose which to add as Script Notes. Matching and the notes
 * themselves are utils/pdfAnnotationNotes.
 */
import React, { useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { pickFile } from '../plugins/host';
import { useEditorStore } from '../stores/editorStore';
import {
  addMarkupNotes, buildMarkup, matchMarkup, parseFdf, parseXfdf, readPdfMarkup,
  type MarkupKind, type MarkupMatch, type PdfMarkup, type RawAnnotation,
} from '../utils/pdfAnnotationNotes';
import '../styles/pdfNotesImport.css';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

type KindKey = 'highlight' | 'underline' | 'strikeout' | 'comment' | 'other';
const KIND_KEY: Record<MarkupKind, KindKey> = {
  highlight: 'highlight', underline: 'underline', squiggly: 'underline',
  strikeout: 'strikeout', note: 'comment', freetext: 'comment', other: 'other',
};

const PdfNotesImportDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t, i18n } = useTranslation(['dialogs', 'common']);
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<MarkupMatch[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  /** Annotations from an FDF/XFDF file still waiting for their PDF. */
  const [pending, setPending] = useState<RawAnnotation[] | null>(null);

  const kindLabel = (m: PdfMarkup) => t(`pdfNotes.kind.${KIND_KEY[m.kind]}`);

  const show = (markups: PdfMarkup[], pageCount: number) => {
    if (!editor) return;
    const found = matchMarkup(editor.state.doc, markups, pageCount);
    setMatches(found);
    setChosen(new Set(found.map((m) => m.markup.id)));
  };

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (err) {
      console.error('[PdfNotesImport] could not read the file', err);
      const message = err instanceof Error && !/^not-x?fdf$/.test(err.message) ? err.message : t('pdfNotes.unreadable');
      showToast(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const chooseFile = () => run(async () => {
    const file = await pickFile([{ name: 'PDF / FDF / XFDF', extensions: ['pdf', 'fdf', 'xfdf'] }]); // i18n-ignore: format names
    if (!file) return;
    const head = new TextDecoder('latin1').decode(new Uint8Array(file.bytes.slice(0, 1024)));
    if (head.startsWith('%PDF')) {
      const { annotations, pages } = await readPdfMarkup(file.bytes);
      setPending(null);
      show(buildMarkup(annotations, pages), pages.length);
      return;
    }
    const annotations = head.startsWith('%FDF')
      ? parseFdf(file.bytes)
      : parseXfdf(new TextDecoder('utf-8').decode(new Uint8Array(file.bytes)));
    const needsPdf = annotations.some((a) => a.boxes.length > 0 || a.rect);
    setPending(needsPdf ? annotations : null);
    const pageCount = Math.max(1, ...annotations.map((a) => a.page + 1));
    show(buildMarkup(annotations, null), pageCount);
  });

  const chooseSourcePdf = () => run(async () => {
    if (!pending) return;
    const file = await pickFile([{ name: 'PDF', extensions: ['pdf'] }]);
    if (!file) return;
    const { pages } = await readPdfMarkup(file.bytes);
    show(buildMarkup(pending, pages), pages.length);
    setPending(null);
  });

  const formatDate = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
    return (iso?: string) => (iso ? fmt.format(new Date(iso)) : '');
  }, [i18n.language]);

  const toggle = (id: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const handleAdd = () => {
    if (!editor || !matches) return;
    const picked = matches.filter((m) => chosen.has(m.markup.id));
    const { anchored, general } = addMarkupNotes(
      editor,
      picked,
      (m) => m.comment || t('pdfNotes.emptyBody', { kind: kindLabel(m) }),
      (m) => t('pdfNotes.generalTitle', { page: m.page + 1 }),
    );
    showToast(t('pdfNotes.added', { anchored, general }), 'success');
    const { scriptNotesOpen, toggleScriptNotes } = useEditorStore.getState();
    if (anchored > 0 && !scriptNotesOpen) toggleScriptNotes();
    onClose();
  };

  const allChosen = !!matches && matches.length > 0 && chosen.size === matches.length;

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="tp-editor-dialog pdf-notes-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-notes-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header" id="pdf-notes-title">{t('pdfNotes.title')}</div>
        <div className="pdf-notes-body">
          <p className="pdf-notes-help">{t('pdfNotes.help')}</p>
          {busy && <p className="pdf-notes-help">{t('pdfNotes.reading')}</p>}
          {pending && !busy && (
            <div className="pdf-notes-needs-pdf">
              <p>{t('pdfNotes.needsPdf')}</p>
              <button onClick={chooseSourcePdf}>{t('pdfNotes.choosePdf')}</button>
            </div>
          )}
          {matches && matches.length === 0 && !busy && <p className="pdf-notes-help">{t('pdfNotes.none')}</p>}
          {matches && matches.length > 0 && (
            <>
              <label className="pdf-notes-all">
                <input
                  type="checkbox"
                  checked={allChosen}
                  onChange={() => setChosen(allChosen ? new Set() : new Set(matches.map((m) => m.markup.id)))}
                />
                {t('pdfNotes.selectAll')}
              </label>
              <ul className="pdf-notes-list">
                {matches.map(({ markup, range, scriptText }) => (
                  <li key={markup.id} className={range ? '' : 'unmatched'}>
                    <label>
                      <input type="checkbox" checked={chosen.has(markup.id)} onChange={() => toggle(markup.id)} />
                      <span className="pdf-notes-item">
                        <span className="pdf-notes-meta">
                          {[kindLabel(markup), t('pdfNotes.page', { page: markup.page + 1 }), markup.author, formatDate(markup.date)]
                            .filter(Boolean).join(' · ')}
                          {markup.replies.length > 0 && ` · ${t('pdfNotes.replies', { count: markup.replies.length })}`}
                        </span>
                        {markup.comment && <span className="pdf-notes-comment">{markup.comment}</span>}
                        <span className="pdf-notes-anchor">
                          {range ? t('pdfNotes.on', { text: scriptText.slice(0, 140) }) : t('pdfNotes.notFound')}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={chooseFile} disabled={busy} style={{ marginInlineEnd: 'auto' }}>{t('pdfNotes.choose')}</button>
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={handleAdd} disabled={busy || !editor || chosen.size === 0}>
            {t('pdfNotes.add', { count: chosen.size })}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PdfNotesImportDialog;
