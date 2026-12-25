/**
 * File → Export → Book → Audiobook Narration Script: who reads the book, the
 * credits at each end, and what to put in front for the narrator (see
 * utils/narrationScript), saved as Word or PDF.
 *
 * Who reads belongs to the book's details, so Book Details shows the same two
 * fields. Credits follow the details until the writer rewords them; reworded
 * ones are kept in the script. Whatever was typed is kept however the dialog
 * is closed.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import NarrationFields from './NarrationFields';
import { showToast } from './Toast';
import { formatList } from '../i18n/format';
import { pluginRegistry } from '../plugins/registry';
import { useEditorStore } from '../stores/editorStore';
import { useLocationStore } from '../stores/locationStore';
import { useProjectStore } from '../stores/projectStore';
import { BOOK_DETAILS_KEY, bookDetailProblems, readBookDetails, type BookDetails } from '../utils/bookDetails';
import { bookMetadata } from '../utils/bookMetadata';
import { readBookMatter } from '../utils/bookMatter';
import { scriptToBook } from '../utils/bookModel';
import {
  NARRATION_KEY, defaultCredits, lengthLine, narrationDocument, narrationNames, normalizeCredits, recordings,
  type Credits, type NarrationChoices,
} from '../utils/narrationScript';
import { summaryLayout } from '../utils/submissionPackage';

interface Props {
  /** The script as it exports, suggestions left out. */
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const CREDITS = ['opening', 'closing'] as const;

const NarrationScriptDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t } = useTranslation(['tools', 'dialogs', 'common']);
  const id = useId();
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const loadLocations = useLocationStore((s) => s.load);
  useEffect(() => { if (projectId) void loadLocations(projectId); }, [projectId, loadLocations]);
  const places = useLocationStore((s) => s.locations);
  const placesOf = useLocationStore((s) => s.projectId);
  const characters = useEditorStore((s) => s.characterProfiles);

  const book = useMemo(() => scriptToBook(doc, documentTitle), [doc, documentTitle]);
  const [matter] = useState(readBookMatter);
  const [opened] = useState<BookDetails>(readBookDetails);
  const [details, setDetails] = useState<BookDetails>(opened);
  const [credits, setCredits] = useState<Partial<Credits>>(() => normalizeCredits(pluginRegistry.getDocumentData(NARRATION_KEY)));
  const [choices, setChoices] = useState<NarrationChoices & { matter: boolean }>({ pronunciations: true, unsaid: true, characters: true, matter: false });
  const [busy, setBusy] = useState(false);

  const problems = bookDetailProblems(details);
  const metadata = useMemo(() => bookMetadata(doc, book, details), [doc, book, details]);
  const standard = useMemo(() => defaultCredits(metadata, book), [metadata, book]);
  const list = useMemo(
    () => recordings(book, { ...standard, ...credits }, choices.matter ? matter : null),
    [book, standard, credits, choices.matter, matter],
  );
  const names = useMemo(
    () => narrationNames(list, { characters, locations: placesOf === projectId ? places : [] }, metadata.language),
    [list, characters, places, placesOf, projectId, metadata.language],
  );
  const long = list.filter((r) => r.long).map((r) => r.heading[r.heading.length - 1] || r.label || book.title);
  const hasMatter = !!(matter.dedication?.trim() || matter.aboutAuthor?.trim());

  /** Keep the answers in the script, which is only touched when they changed. */
  const keep = () => {
    // Only the fields changed here, over the details as they are now, so a
    // co-writer's change to anything else while the dialog was open is kept.
    const saved = readBookDetails();
    const next = { ...saved };
    if (details.narration !== opened.narration) next.narration = details.narration;
    if (details.narratorName !== opened.narratorName) next.narratorName = details.narratorName;
    if (JSON.stringify(next) !== JSON.stringify(saved)) pluginRegistry.setDocumentData(BOOK_DETAILS_KEY, next);
    if (JSON.stringify(credits) !== JSON.stringify(normalizeCredits(pluginRegistry.getDocumentData(NARRATION_KEY)))) {
      pluginRegistry.setDocumentData(NARRATION_KEY, Object.keys(credits).length ? credits : undefined);
    }
  };
  const failed = (err: unknown) => {
    console.error('[narration script] failed:', err);
    showToast(t('narration.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
  };
  const close = () => {
    if (busy) return;
    try { keep(); } catch (err) { failed(err); return; }
    onClose();
  };

  const save = async (format: 'docx' | 'pdf') => {
    setBusy(true);
    try {
      keep();
      const { fontFamily, pageLayout } = useEditorStore.getState();
      const script = narrationDocument(metadata, list, names, choices);
      const name = `${book.title || documentTitle} - ${t('narration.title')}`;
      const layout = {
        ...summaryLayout(pageLayout),
        footerContent: { left: '', center: '{page}', right: '' },
      };
      const options = { documentFont: fontFamily, documentTitle: name, includeTitlePage: false, showRevisionMarks: false };
      if (format === 'docx') {
        const { exportDocx } = await import('../utils/docxExporter');
        await exportDocx(script, name, layout, options);
      } else {
        const { exportPDF } = await import('../utils/pdfExporter');
        const warning = await exportPDF(script, name, layout, { ...options, textColors: false });
        if (warning) showToast(warning, 'error');
      }
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  const setCredit = (key: keyof Credits, value: string | null) => setCredits((prev) => {
    const next = { ...prev };
    if (value === null || value === standard[key]) delete next[key];
    else next[key] = value;
    return next;
  });
  const check = (key: keyof typeof choices, label: string) => (
    <label className="pdf-export-check">
      <input type="checkbox" checked={choices[key]} onChange={(e) => setChoices((c) => ({ ...c, [key]: e.target.checked }))} />
      <span>{label}</span>
    </label>
  );

  const ready = book.sections.length > 0 && !busy;
  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('narration.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('narration.intro')}{book.author ? '' : ` ${t('bookExport.noAuthor')}`}</p>
          {book.sections.length > 0
            ? <p className="pdf-export-hint">{lengthLine(list)}</p>
            : <p className="dialog-error">{t('narration.empty')}</p>}
          {long.length > 0 && <p className="dialog-error">{t('narration.tooLong', { titles: formatList(long) })}</p>}

          <NarrationFields
            details={details}
            onChange={(key, value) => setDetails((d) => ({ ...d, [key]: value }))}
            problemText={(field) => (problems[field] ? t(`bookDetails.problems.${problems[field]}`) : '')}
          />

          {CREDITS.map((key) => (
            <div key={key}>
              <label className="book-export-text">
                <span>{t(`narration.${key}`)}</span>
                <textarea rows={4} dir="auto" value={credits[key] ?? standard[key]} onChange={(e) => setCredit(key, e.target.value)} />
              </label>
              {credits[key] !== undefined && (
                <div className="book-details-links narration-rewrite">
                  <button type="button" onClick={() => setCredit(key, null)}>{t('dialogs:submission.rewrite')}</button>
                </div>
              )}
            </div>
          ))}

          <div className="pdf-export-checks" role="group" aria-label={t('dialogs:submission.include')}>
            {check('pronunciations', t('narration.pronunciations'))}
            {check('unsaid', t('narration.unsaid'))}
            {check('characters', t('narration.characters'))}
            {hasMatter && check('matter', t('narration.matter'))}
          </div>
          <p className="pdf-export-hint">{t('narration.namesHint')}</p>
        </div>
        <div className="dialog-actions book-details-actions">
          <button onClick={close} disabled={busy}>{t('common:close')}</button>
          <button onClick={() => { void save('pdf'); }} disabled={!ready}>{t('dialogs:pitch.save')}</button>
          <button className="dialog-primary" onClick={() => { void save('docx'); }} disabled={!ready}>{t('dialogs:coverage.saveWord')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default NarrationScriptDialog;
