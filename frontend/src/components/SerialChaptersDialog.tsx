/**
 * File → Export → Book → Serial Chapters: hand a manuscript over one chapter at
 * a time to a site that publishes in instalments (utils/serialChapters).
 *
 * A chapter is copied and pasted into the site's editor, then ticked as posted.
 * Everything set here is kept in the script when the dialog closes, and at once
 * when a chapter is ticked.
 */
import React, { useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { formatDate, formatNumber } from '../i18n/format';
import { pluginRegistry } from '../plugins/registry';
import { bookLanguage, scriptToBook } from '../utils/bookModel';
import { copyRichText } from '../utils/copyText';
import { writerLanguage } from '../utils/documentLanguage';
import {
  MAX_DAYS_BETWEEN, SERIAL_KEY, SERIAL_SITES, chapterHtml, chapterText, daysBetween, lengthProblem, noteHtml, postedStates,
  readSerialSettings, releaseDates, serialChapters, withPosted, withPostedUpdate,
  type SerialChapter, type SerialNotes, type SerialSchedule, type SerialSettings, type SerialSite,
} from '../utils/serialChapters';
import { escapeXml } from '../utils/epubExporter';

const SITE_NAMES: Record<SerialSite, string> = {
  substack: 'Substack', // i18n-ignore: brand name
  royalroad: 'Royal Road', // i18n-ignore: brand name
};

interface Props {
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const SerialChaptersDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const id = useId();
  const book = useMemo(() => scriptToBook(doc, documentTitle), [doc, documentTitle]);
  const chapters = useMemo(() => serialChapters(book), [book]);
  const [settings, setSettings] = useState<SerialSettings>(readSerialSettings);
  const [days, setDays] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { site, notes } = settings;
  const schedule = settings.schedules[site];
  const states = useMemo(() => postedStates(chapters, schedule.posted), [chapters, schedule.posted]);
  const dates = releaseDates(states, schedule);
  const waiting = states.filter((s) => s === 'no').length;
  const notesInText = site === 'substack' ? notes : undefined;

  /** Keep the settings in the script, which is only touched when they changed. */
  const keep = (value: SerialSettings): boolean => {
    try {
      if (JSON.stringify(value) !== JSON.stringify(readSerialSettings())) pluginRegistry.setDocumentData(SERIAL_KEY, value);
      return true;
    } catch (err) {
      console.error('[serial chapters] not kept:', err);
      showToast(t('serial.keepFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      return false;
    }
  };
  const withSchedule = (change: SerialSchedule): SerialSettings =>
    ({ ...settings, schedules: { ...settings.schedules, [site]: change } });
  const setNote = (key: keyof SerialNotes, value: string) => setSettings({ ...settings, notes: { ...notes, [key]: value } });
  const mark = (change: SerialSchedule) => {
    const next = withSchedule(change);
    setSettings(next);
    keep(next);
  };
  const close = () => {
    if (!busy && keep(settings)) onClose();
  };

  const copy = async (what: string, html: string, text: string) => {
    let copied = false;
    try { copied = await copyRichText(html, text); } catch (err) { console.warn('[serial chapters] copy failed:', err); }
    if (copied) showToast(t('serial.copied', { what }), 'success');
    else showToast(t('serial.copyFailed'), 'error');
  };
  const copyTitle = (c: SerialChapter) => { void copy(c.title, escapeXml(c.title), c.title); };
  const copyChapter = (c: SerialChapter) => { void copy(c.title, chapterHtml(c, site, notesInText), chapterText(c, notesInText)); };

  const save = async () => {
    if (!keep(settings)) return;
    setBusy(true);
    try {
      const [{ serialPack }, { saveFile }, { sanitizeExportFilename }] = await Promise.all([
        import('../utils/serialPack'), import('../utils/fileOps'), import('../utils/exportFilename'),
      ]);
      const bytes = await serialPack(chapters, settings, writerLanguage(doc) ?? bookLanguage(book) ?? i18n.language);
      const name = sanitizeExportFilename(book.title || documentTitle);
      await saveFile(bytes, `${name} - ${SITE_NAMES[site]}.zip`, [{ name: 'ZIP', extensions: ['zip'] }]);
    } catch (err) {
      console.error('[serial chapters] export failed:', err);
      showToast(t('serial.failed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const note = (key: keyof SerialNotes, label: string) => (
    <div className="book-export-text">
      <label htmlFor={`${id}-${key}`}>{label}</label>
      <textarea id={`${id}-${key}`} rows={2} value={notes[key]} onChange={(e) => setNote(key, e.target.value)} />
      {site === 'royalroad' && notes[key].trim() && (
        <div className="book-details-links">
          <button
            type="button" id={`${id}-${key}-copy`} aria-labelledby={`${id}-${key}-copy ${id}-${key}-name`}
            onClick={() => { void copy(label, noteHtml(notes[key]), notes[key].trim()); }}
          >{t('common:copy')}</button>
          <span id={`${id}-${key}-name`} hidden>{label}</span>
        </div>
      )}
    </div>
  );

  const row = (chapter: SerialChapter, i: number) => {
    const state = states[i];
    const problem = lengthProblem(chapter, site);
    const date = dates[i];
    const titleId = `${id}-title-${i}`;
    const named = (part: string) => ({ id: `${id}-${part}-${i}`, 'aria-labelledby': `${id}-${part}-${i} ${titleId}` });
    return (
      <li key={chapter.number} className="serial-chapter">
        <div className="serial-chapter-about">
          <span className="serial-chapter-title" id={titleId} dir="auto">{chapter.title}</span>
          <span className="pdf-export-hint">
            {t('serial.words', { number: formatNumber(chapter.words) })}
            {date && ` · ${formatDate(date, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}`}
          </span>
          {problem && <span className="pdf-export-hint serial-chapter-warning">{t(problem === 'short' ? 'serial.tooShort' : 'serial.tooLong')}</span>}
          {state === 'changed' && <span className="pdf-export-hint serial-chapter-warning">{t('serial.changed')}</span>}
        </div>
        <div className="book-details-links">
          <button type="button" {...named('copy-title')} onClick={() => copyTitle(chapter)}>{t('serial.copyTitle')}</button>
          <button type="button" {...named('copy-text')} onClick={() => copyChapter(chapter)}>{t('serial.copyChapter')}</button>
          {state === 'changed' && (
            <button type="button" {...named('update')} onClick={() => mark(withPostedUpdate(chapters, schedule, i))}>{t('serial.updated')}</button>
          )}
          <label className="pdf-export-check">
            <input
              type="checkbox" checked={state !== 'no'} aria-labelledby={`${id}-posted-${i} ${titleId}`}
              onChange={(e) => mark(withPosted(chapters, schedule, i, e.target.checked))}
            />
            <span id={`${id}-posted-${i}`}>{t('serial.posted')}</span>
          </label>
        </div>
      </li>
    );
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('serial.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('serial.intro')}</p>
          <div className="pdf-export-mode" role="group" aria-label={t('serial.site')}>
            {SERIAL_SITES.map((s) => (
              <button
                key={s} type="button" className={site === s ? 'active' : ''} aria-pressed={site === s}
                onClick={() => { setDays(null); setSettings({ ...settings, site: s }); }}
              >{SITE_NAMES[s]}</button>
            ))}
          </div>

          {note('before', t('serial.noteBefore'))}
          {note('after', t('serial.noteAfter'))}
          <p className="pdf-export-hint">{t(site === 'substack' ? 'serial.notesInText' : 'serial.notesInFields')}</p>

          <label className="pdf-export-field">
            <span>{t('serial.nextRelease')}</span>
            <input type="date" value={schedule.next} onChange={(e) => setSettings(withSchedule({ ...schedule, next: e.target.value }))} />
          </label>
          <label className="pdf-export-field">
            <span>{t('serial.everyDays')}</span>
            <input
              type="number" min={1} max={MAX_DAYS_BETWEEN} value={days ?? schedule.everyDays}
              onChange={(e) => {
                setDays(e.target.value);
                if (Number(e.target.value) >= 1) setSettings(withSchedule({ ...schedule, everyDays: daysBetween(e.target.value) }));
              }}
              onBlur={() => setDays(null)}
            />
          </label>
          <p className="pdf-export-hint">{t('serial.scheduleHint')}</p>

          {chapters.length
            ? <ol className="serial-chapters">{chapters.map(row)}</ol>
            : <p className="pdf-export-empty">{t('serial.empty')}</p>}
          <p className="pdf-export-hint">{t('serial.saveHint')}</p>
        </div>
        <div className="dialog-actions book-details-actions">
          <button onClick={() => { void save(); }} disabled={busy || !waiting}>{t('serial.save')}</button>
          <button className="dialog-primary" onClick={close} disabled={busy}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SerialChaptersDialog;
