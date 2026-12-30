/**
 * Book Details: the ISBNs, series, subjects, keywords, description, ages and
 * content warnings a book is listed and found by (utils/bookDetails). They go
 * into the EPUB, and export from here as ONIX 3 for distributors and shops or
 * as Schema.org JSON-LD for a website (utils/bookMetadata).
 *
 * Opened from File → Export, and from Publish as a Book. Like that dialog, it
 * keeps whatever was typed however it is closed; a value that needs correcting
 * is kept and marked, and never exported. The language is the script's own
 * (Format → Genre & Pacing), so there is one setting for every export.
 */
import React, { useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import NarrationFields from './NarrationFields';
import { showToast } from './Toast';
import { openExternal } from '../services/platform';
import { pluginRegistry } from '../plugins/registry';
import { useEditorStore } from '../stores/editorStore';
import {
  BOOK_DETAILS_KEY, CONTENT_ADVICE, ISBN_FIELDS, SUBJECT_SCHEMES, bookDetailProblems, readBookDetails,
  type BookDetails, type BookField, type BookSubject, type BookTextField, type ContentAdvice, type SubjectScheme,
} from '../utils/bookDetails';
import { markedAdvice } from '../utils/contentNotes';
import { bookLanguage, scriptToBook } from '../utils/bookModel';
import { writerLanguage } from '../utils/documentLanguage';
import { languageName } from '../utils/languageNames';
import { SCRIPT_LANGUAGES } from '../utils/scriptLanguages';

const SUBJECT_LISTS: Record<SubjectScheme, { name: string; url: string }> = {
  bisac: { name: 'BISAC', url: 'https://www.bisg.org/complete-bisac-subject-headings-list' }, // i18n-ignore: name of a standard
  thema: { name: 'Thema', url: 'https://ns.editeur.org/thema/en' }, // i18n-ignore: name of a standard
};

interface Props {
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const BookDetailsDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const id = useId();
  const book = useMemo(() => scriptToBook(doc, documentTitle), [doc, documentTitle]);
  const [details, setDetails] = useState<BookDetails>(readBookDetails);
  const [language, setLanguage] = useState(() => writerLanguage(doc) ?? '');
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState('');
  const problems = bookDetailProblems(details);
  // A field is marked once the writer has left it, not while they are typing in it.
  const [checked, setChecked] = useState<Set<string>>(() => new Set(Object.keys(problems)));
  const check = () => setChecked(new Set(Object.keys(problems)));
  const problemText = (field: BookField) => {
    const problem = checked.has(field) ? problems[field] : undefined;
    return problem ? t(`bookDetails.problems.${problem}`) : '';
  };

  const languages = useMemo(() => {
    const codes = SCRIPT_LANGUAGES.flatMap((l) => (l.code ? [l.code] : []));
    if (language && !codes.includes(language)) codes.push(language);
    return codes.map((code) => ({ code, name: languageName(code, i18n.language) }))
      .sort((a, b) => a.name.localeCompare(b.name, i18n.language));
  }, [language, i18n.language]);
  const detected = useMemo(() => bookLanguage(book), [book]);

  const set = <K extends keyof BookDetails>(key: K, value: BookDetails[K]) => {
    setExportError('');
    setDetails((d) => ({ ...d, [key]: value }));
  };
  const setSubject = (index: number, change: Partial<BookSubject>) =>
    set('subjects', details.subjects.map((s, i) => (i === index ? { ...s, ...change } : s)));
  const toggleAdvice = (advice: ContentAdvice, on: boolean) =>
    set('advice', CONTENT_ADVICE.filter((a) => (a === advice ? on : details.advice.includes(a))));

  // Warnings marked on the text itself, in Script Notes, that the book does not list yet.
  const notes = useEditorStore((s) => s.notes);
  const marked = useMemo(() => markedAdvice(doc, notes), [doc, notes]);
  const unlisted = marked.filter((a) => !details.advice.includes(a));

  /** Keep the details in the script, which is only touched when they changed. */
  const keep = () => {
    const kept: BookDetails = { ...details, subjects: details.subjects.filter((s) => s.code.trim() || s.heading.trim()) };
    if (JSON.stringify(kept) !== JSON.stringify(readBookDetails())) pluginRegistry.setDocumentData(BOOK_DETAILS_KEY, kept);
    if (language !== (writerLanguage(doc) ?? '')) useEditorStore.getState().updateScriptProfile({ language: language || undefined });
  };
  const close = () => {
    if (busy) return;
    try {
      keep();
    } catch (err) {
      console.error('[book details] not kept:', err);
      setExportError(t('bookDetails.saveFailed', { message: err instanceof Error ? err.message : String(err) }));
      return;
    }
    onClose();
  };

  const exportAs = async (format: 'onix' | 'jsonld') => {
    check();
    if (Object.keys(problems).length) {
      setExportError(t('bookDetails.correctFirst'));
      return;
    }
    setBusy(true);
    try {
      keep();
      const [{ bookToJsonLd, bookToOnix, onixMissing, readBookMetadata }, { saveFile }, { sanitizeExportFilename }] = await Promise.all([
        import('../utils/bookMetadata'), import('../utils/fileOps'), import('../utils/exportFilename'),
      ]);
      const metadata = readBookMetadata(doc, book);
      const name = sanitizeExportFilename(book.title || documentTitle);
      if (format === 'jsonld') {
        await saveFile(bookToJsonLd(metadata), `${name}.jsonld`, [{ name: 'JSON-LD', extensions: ['jsonld', 'json'] }]);
      } else if (onixMissing(metadata).length) {
        setExportError(t('bookDetails.onixNeeds'));
      } else {
        await saveFile(bookToOnix(metadata), `${name}-onix.xml`, [{ name: 'ONIX', extensions: ['xml'] }]);
      }
    } catch (err) {
      console.error('[book details] export failed:', err);
      showToast(t('bookDetails.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const errorId = (field: BookField) => `${id}-${field}-error`;
  const invalid = (field: BookField) => (problemText(field) ? { 'aria-invalid': true, 'aria-describedby': errorId(field) } : {});
  const error = (field: BookField) => problemText(field) && <p className="dialog-error" id={errorId(field)}>{problemText(field)}</p>;

  const input = (field: BookTextField, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="pdf-export-field">
        <span>{t(`bookDetails.${field}`)}</span>
        <input type="text" autoComplete="off" {...props} {...invalid(field)} value={details[field]} onChange={(e) => set(field, e.target.value)} />
      </label>
      {error(field)}
    </div>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('bookDetails.title')}</div>
        <div className="dialog-body pdf-export-body" onBlur={check}>
          <p className="pdf-export-hint">
            {t('bookDetails.intro')}
            {book.author ? '' : ` ${t('bookExport.noAuthor')}`}
          </p>

          {ISBN_FIELDS.map(({ field }) => <React.Fragment key={field}>{input(field, { inputMode: 'text', dir: 'ltr' })}</React.Fragment>)}
          <p className="pdf-export-hint">{t('bookDetails.isbnHint')}</p>
          <NarrationFields details={details} onChange={set} problemText={problemText} />
          <label className="pdf-export-check">
            <input type="checkbox" checked={details.abridged} onChange={(e) => set('abridged', e.target.checked)} />
            <span>{t('bookDetails.abridged')}</span>
          </label>
          {input('publisher', { placeholder: t('bookDetails.publisherPlaceholder') })}
          {input('publishedOn', { type: 'date' })}
          <label className="pdf-export-field">
            <span>{t('bookDetails.language')}</span>
            <Select aria-label={t('bookDetails.language')} value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">
                {detected ? t('bookDetails.languageDetected', { language: languageName(detected, i18n.language) }) : t('bookDetails.languageUnset')}
              </option>
              {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </Select>
          </label>
          {input('seriesName')}
          {input('seriesNumber', { inputMode: 'decimal' })}

          <div className="book-details-group" role="group" aria-labelledby={`${id}-subjects`}>
            <span className="book-details-label" id={`${id}-subjects`}>{t('bookDetails.subjects')}</span>
            {details.subjects.map((s, i) => (
              <div key={i}>
                <div className="book-details-subject">
                  <Select aria-label={t('bookDetails.subjectList')} value={s.scheme} onChange={(e) => setSubject(i, { scheme: e.target.value as SubjectScheme })}>
                    {SUBJECT_SCHEMES.map((scheme) => <option key={scheme} value={scheme}>{SUBJECT_LISTS[scheme].name}</option>)}
                  </Select>
                  <input
                    className="book-details-code" type="text" dir="ltr" autoComplete="off" spellCheck={false}
                    aria-label={t('bookDetails.subjectCode')} placeholder={s.scheme === 'bisac' ? 'FIC019000' : 'FBA'}
                    {...invalid(`subject.${i}`)}
                    value={s.code} onChange={(e) => setSubject(i, { code: e.target.value })}
                  />
                  <input
                    type="text" autoComplete="off" aria-label={t('bookDetails.subjectHeading')} placeholder={t('bookDetails.subjectHeading')}
                    value={s.heading} onChange={(e) => setSubject(i, { heading: e.target.value })}
                  />
                  <button
                    type="button" aria-label={t('bookDetails.removeSubject', { number: i + 1 })} title={t('common:remove')}
                    onClick={() => set('subjects', details.subjects.filter((_, n) => n !== i))}
                  >×</button>
                </div>
                {error(`subject.${i}`)}
              </div>
            ))}
            <div className="book-details-links">
              <button
                type="button"
                onClick={() => set('subjects', [...details.subjects, { scheme: details.subjects[details.subjects.length - 1]?.scheme ?? 'bisac', code: '', heading: '' }])}
              >{t('bookDetails.addSubject')}</button>
              {SUBJECT_SCHEMES.map((scheme) => (
                <a
                  key={scheme} href={SUBJECT_LISTS[scheme].url}
                  onClick={(e) => {
                    e.preventDefault();
                    openExternal(SUBJECT_LISTS[scheme].url).catch((err) => console.error('[book details] link failed:', err));
                  }}
                >{t('bookDetails.findCodes', { list: SUBJECT_LISTS[scheme].name })}</a>
              ))}
            </div>
            <p className="pdf-export-hint">{t('bookDetails.subjectsHint')}</p>
          </div>

          <label className="book-export-text">
            <span>{t('bookDetails.keywords')}</span>
            <textarea rows={2} value={details.keywords} placeholder={t('bookDetails.keywordsPlaceholder')} onChange={(e) => set('keywords', e.target.value)} />
          </label>
          <label className="book-export-text">
            <span>{t('bookDetails.description')}</span>
            <textarea rows={5} value={details.description} placeholder={t('bookDetails.descriptionPlaceholder')} onChange={(e) => set('description', e.target.value)} />
          </label>

          {input('ageFrom', { inputMode: 'numeric', maxLength: 2 })}
          {input('ageTo', { inputMode: 'numeric', maxLength: 2 })}

          <div className="book-details-group" role="group" aria-labelledby={`${id}-advice`}>
            <span className="book-details-label" id={`${id}-advice`}>{t('bookDetails.adviceTitle')}</span>
            <div className="pdf-export-checks">
              {CONTENT_ADVICE.map((a) => (
                <label className="pdf-export-check" key={a}>
                  <input type="checkbox" checked={details.advice.includes(a)} onChange={(e) => toggleAdvice(a, e.target.checked)} />
                  <span>{t(`bookDetails.advice.${a}`)}</span>
                </label>
              ))}
            </div>
            {unlisted.length > 0 && (
              <div className="book-details-links">
                <span className="pdf-export-hint">
                  {t('bookDetails.adviceMarked', { warnings: unlisted.map((a) => t(`bookDetails.advice.${a}`)).join('; ') })}
                </span>
                <button type="button" onClick={() => set('advice', CONTENT_ADVICE.filter((a) => details.advice.includes(a) || unlisted.includes(a)))}>
                  {t('bookDetails.adviceTick')}
                </button>
              </div>
            )}
          </div>
          {input('adviceNote')}
          <p className="pdf-export-hint">{t('bookDetails.exportHint')}</p>
        </div>
        {exportError && <p className="dialog-error book-details-error" role="alert">{exportError}</p>}
        <div className="dialog-actions book-details-actions">
          <button onClick={() => { void exportAs('onix'); }} disabled={busy}>{t('bookDetails.exportOnix')}</button>
          <button onClick={() => { void exportAs('jsonld'); }} disabled={busy}>{t('bookDetails.exportJsonLd')}</button>
          <button className="dialog-primary" onClick={close} disabled={busy}>{t('common:done')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default BookDetailsDialog;
