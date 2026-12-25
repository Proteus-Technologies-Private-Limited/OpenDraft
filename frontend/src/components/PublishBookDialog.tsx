/**
 * File → Export → Book: a Manuscript-format script as an EPUB e-book or a
 * print-ready PDF at a trade trim size (utils/bookModel, bookEpub, bookPdf).
 *
 * The title and author come from the title page. The layout choices are
 * remembered on this device for every book; the copyright page, dedication and
 * About the Author belong to one book, so they are kept in the script itself
 * (its document data, under `book`) and travel with it to other devices and
 * collaborators. Whatever was typed is kept however the dialog is closed.
 */
import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import BookDetailsDialog from './BookDetailsDialog';
import ContentCredentialsOption from './ContentCredentialsOption';
import PrintCheckDialog, { type PrintCheckFile } from './PrintCheckDialog';
import { showToast } from './Toast';
import {
  CHAPTER_STYLES, bookLanguage, SCENE_ORNAMENTS, scriptToBook, type BookLayout, type BookMatter, type ChapterStyle, type SceneOrnament,
} from '../utils/bookModel';
import { BOOK_MATTER_KEY, readBookMatter } from '../utils/bookMatter';
import { KDP_MAX_PAGES, KDP_MIN_PAGES, LARGE_PRINT_BOOK_PT, TRIM_SIZES, type TrimSize } from '../utils/bookPdf';
import { pluginRegistry } from '../plugins/registry';
import { titlePageEntries } from '../utils/fountainExporter';
import { bookDetailProblems, readBookDetails } from '../utils/bookDetails';
import { writerLanguage } from '../utils/documentLanguage';
import { signEpub, signedOrPlain, type AiStatement } from '../utils/contentCredentials';

type Format = 'epub' | 'pdf';

interface Remembered extends BookLayout { format: Format; trim: string; rectoChapters: boolean; largePrint: boolean; checkPrint: boolean }

const LAYOUT_KEY = 'opendraft-book-export';
const DEFAULTS: Remembered = {
  format: 'pdf', trim: '5.5x8.5', rectoChapters: true, largePrint: false, checkPrint: true,
  chapterStyle: 'classic', ornament: 'asterisks', dropCaps: true, contents: true,
};

function read<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

interface Props {
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const PublishBookDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common', 'story']);
  const book = useMemo(() => scriptToBook(doc, documentTitle), [doc, documentTitle]);
  const [opts, setOpts] = useState<Remembered>(() => read(LAYOUT_KEY, DEFAULTS));
  const [initialMatter] = useState<BookMatter>(() => ({
    copyright: titlePageEntries(doc.content ?? []).Copyright ?? '', dedication: '', aboutAuthor: '', ...readBookMatter(),
  }));
  const [matter, setMatter] = useState<BookMatter>(initialMatter);
  const [busy, setBusy] = useState(false);
  const [credentials, setCredentials] = useState<AiStatement | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** The book just exported, on its way to the print checks. */
  const [exported, setExported] = useState<PrintCheckFile | null>(null);
  const detailsNeedFixing = Object.keys(bookDetailProblems(readBookDetails())).length > 0;
  const set = <K extends keyof Remembered>(key: K, value: Remembered[K]) => setOpts((o) => ({ ...o, [key]: value }));
  const chapters = book.sections.filter((s) => s.kind === 'chapter' && s.title).length;

  /** Remember the layout here and the matter in the script; the script is only touched when the matter changed. */
  const keep = () => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(opts)); } catch { /* a full quota keeps the defaults */ }
    const changed = (['copyright', 'dedication', 'aboutAuthor'] as const).some((k) => matter[k] !== initialMatter[k]);
    if (changed) {
      try { pluginRegistry.setDocumentData(BOOK_MATTER_KEY, matter); } catch (err) { console.warn('[book export] matter not kept:', err); }
    }
  };
  const close = () => {
    if (busy) return;
    keep();
    onClose();
  };

  const exportNow = async () => {
    setBusy(true);
    try {
      keep();
      const layout: BookLayout = { chapterStyle: opts.chapterStyle, ornament: opts.ornament, dropCaps: opts.dropCaps, contents: opts.contents };
      const labels = {
        contents: t('bookExport.contentsHeading'),
        aboutAuthor: t('bookExport.aboutAuthorHeading'),
        accessibilitySummary: t('story:treatment.epubAccessibilitySummary'),
      };
      const [{ saveFile }, { sanitizeExportFilename }] = await Promise.all([import('../utils/fileOps'), import('../utils/exportFilename')]);
      const name = sanitizeExportFilename(book.title || documentTitle);
      const language = writerLanguage(doc) ?? bookLanguage(book) ?? i18n.language;
      if (opts.format === 'epub') {
        const [{ bookToEpub }, { epubDetails, epubIdentifier, readBookMetadata }] = await Promise.all([import('../utils/bookEpub'), import('../utils/bookMetadata')]);
        const metadata = readBookMetadata(doc, book);
        const epub = await bookToEpub(book, {
          language, layout, matter, labels, details: epubDetails(metadata), identifier: epubIdentifier(metadata.facts),
        });
        const bytes = credentials ? await signedOrPlain(epub, () => signEpub(epub, credentials)) : epub;
        if (!bytes) return;
        await saveFile(bytes, `${name}.epub`, [{ name: 'EPUB', extensions: ['epub'] }]);
      } else {
        const { bookToPdf } = await import('../utils/bookPdf');
        const trim = TRIM_SIZES.find((s) => s.id === opts.trim) ?? TRIM_SIZES[0];
        let pages = 0;
        const bytes = await bookToPdf(book, {
          trim, layout, matter, labels, rectoChapters: opts.rectoChapters, largePrint: opts.largePrint, language,
          onPageCount: (n) => { pages = n; },
        });
        const saved = await saveFile(bytes, `${name}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        if (saved && opts.checkPrint) {
          setExported({ name: `${name}.pdf`, bytes: bytes.buffer as ArrayBuffer });
          return;
        }
        // The check says so itself. An error toast, so it stays until it has been read.
        if (saved && pages > KDP_MAX_PAGES) {
          showToast(t('bookExport.tooLong', { total: pages, service: 'KDP', min: KDP_MIN_PAGES, max: KDP_MAX_PAGES }), 'error');
        }
      }
      onClose();
    } catch (err) {
      console.error('[book export] failed:', err);
      showToast(err instanceof Error && err.name === 'BookFontError'
        ? t('bookExport.fontMissing')
        : t('bookExport.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const trimOption = (s: TrimSize) => (
    <option key={s.id} value={s.id}>
      {t('bookExport.trimInches', { width: s.width, height: s.height })}{s.name ? ` (${s.name})` : ''}
    </option>
  );

  const textArea = (key: keyof BookMatter, rows: number) => (
    <label className="book-export-text">
      <span>{t(`bookExport.${key}`)}</span>
      <textarea
        rows={rows}
        value={matter[key]}
        placeholder={t(`bookExport.${key}Placeholder`)}
        onChange={(e) => setMatter((m) => ({ ...m, [key]: e.target.value }))}
      />
    </label>
  );

  if (exported) return <PrintCheckDialog file={exported} onClose={onClose} />;

  return (<>
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-export-title"
      >
        <div className="dialog-header" id="book-export-title">{t('bookExport.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">
            {t('bookExport.summary', { title: book.title || t('common:untitled'), count: chapters })}
            {book.author ? '' : ` ${t('bookExport.noAuthor')}`}
          </p>
          <div className="pdf-export-mode" role="group" aria-label={t('bookExport.format')}>
            <button type="button" className={opts.format === 'pdf' ? 'active' : ''} onClick={() => set('format', 'pdf')}>
              {t('bookExport.printPdf')}
            </button>
            <button type="button" className={opts.format === 'epub' ? 'active' : ''} onClick={() => set('format', 'epub')}>
              {t('bookExport.epub')}
            </button>
          </div>

          {opts.format === 'pdf' && (
            <label className="pdf-export-field">
              <span>{t('bookExport.trimSize')}</span>
              <Select aria-label={t('bookExport.trimSize')} value={opts.trim} onChange={(e) => set('trim', e.target.value)}>
                <optgroup label={t('bookExport.trimCommon')}>{TRIM_SIZES.filter((s) => s.common).map(trimOption)}</optgroup>
                <optgroup label={t('bookExport.trimOther')}>{TRIM_SIZES.filter((s) => !s.common).map(trimOption)}</optgroup>
              </Select>
            </label>
          )}
          <label className="pdf-export-field">
            <span>{t('bookExport.chapterStyle')}</span>
            <Select aria-label={t('bookExport.chapterStyle')} value={opts.chapterStyle} onChange={(e) => set('chapterStyle', e.target.value as ChapterStyle)}>
              {CHAPTER_STYLES.map((s) => <option key={s} value={s}>{t(`bookExport.chapterStyles.${s}`)}</option>)}
            </Select>
          </label>
          <label className="pdf-export-field">
            <span>{t('bookExport.sceneBreak')}</span>
            <Select aria-label={t('bookExport.sceneBreak')} value={opts.ornament} onChange={(e) => set('ornament', e.target.value as SceneOrnament)}>
              {SCENE_ORNAMENTS.map((s) => <option key={s} value={s}>{t(`bookExport.ornaments.${s}`)}</option>)}
            </Select>
          </label>

          <div className="pdf-export-checks">
            <label className="pdf-export-check">
              <input type="checkbox" checked={opts.dropCaps} onChange={(e) => set('dropCaps', e.target.checked)} />
              <span>{t('bookExport.dropCaps')}</span>
            </label>
            <label className="pdf-export-check">
              <input type="checkbox" checked={opts.contents} onChange={(e) => set('contents', e.target.checked)} />
              <span>{t('bookExport.tableOfContents')}</span>
            </label>
            {opts.format === 'pdf' && (
              <label className="pdf-export-check">
                <input type="checkbox" checked={opts.rectoChapters} onChange={(e) => set('rectoChapters', e.target.checked)} />
                <span>{t('bookExport.rectoChapters')}</span>
              </label>
            )}
            {opts.format === 'pdf' && (
              <label className="pdf-export-check">
                <input
                  type="checkbox"
                  checked={opts.largePrint}
                  aria-describedby="book-export-hint"
                  onChange={(e) => set('largePrint', e.target.checked)}
                />
                <span>{t('bookExport.largePrint', { size: LARGE_PRINT_BOOK_PT })}</span>
              </label>
            )}
            {opts.format === 'pdf' && (
              <label className="pdf-export-check">
                <input type="checkbox" checked={opts.checkPrint} onChange={(e) => set('checkPrint', e.target.checked)} />
                <span>{t('printCheck.afterExport')}</span>
              </label>
            )}
          </div>

          {textArea('copyright', 2)}
          {textArea('dedication', 2)}
          {textArea('aboutAuthor', 3)}

          <div className="book-details-links">
            <button type="button" onClick={() => setDetailsOpen(true)}>{t('bookDetails.open')}</button>
            <span className="pdf-export-hint">{t('bookDetails.openHint')}</span>
          </div>
          {opts.format === 'epub' && detailsNeedFixing && <p className="dialog-error">{t('bookDetails.leftOut')}</p>}

          {/* Not on the print PDF: it goes to a printer, and their checks can refuse a file with attachments. */}
          {opts.format === 'epub' && <ContentCredentialsOption value={credentials} onChange={setCredentials} />}

          <p className="pdf-export-hint" id="book-export-hint">
            {opts.format === 'pdf' && opts.largePrint
              ? t('bookExport.largePrintHint', { size: LARGE_PRINT_BOOK_PT })
              : t(opts.format === 'pdf' ? 'bookExport.pdfHint' : 'bookExport.epubHint')}
          </p>
        </div>
        <div className="dialog-actions">
          <button onClick={close}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={() => { void exportNow(); }} disabled={busy}>
            {t('bookExport.export')}
          </button>
        </div>
      </div>
    </ModalOverlay>
    {detailsOpen && <BookDetailsDialog doc={doc} documentTitle={documentTitle} onClose={() => setDetailsOpen(false)} />}
  </>);
};

export default PublishBookDialog;
