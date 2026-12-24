/**
 * Tools → Production → Revision Cover Sheet: the memo that goes on top of a
 * batch of revised pages — for each revision colour, its changed pages, new
 * scenes and omitted scenes — previewed here and saved as a PDF.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { useEditorStore } from '../stores/editorStore';
import { revisionColorLabel } from '../editor/elementLabels';
import { findRevisionColor } from '../editor/revisionColors';
import type { RevisedPage } from '../utils/pdfExporter';
import {
  coverSheetEntries, formatPageList, type CoverSheetEntry, type CoverSheetScene,
} from '../utils/revisionCoverSheet';

interface Props {
  onClose: () => void;
  /** Lay the script out and report which pages carry which revisions. */
  load: () => Promise<{ doc: JSONContent; pages: RevisedPage[] }>;
  scriptTitle: string;
  pageWidthPt: number;
  pageHeightPt: number;
}

const ALL = '__all__';

const RevisionCoverSheetDialog: React.FC<Props> = ({ onClose, load, scriptTitle, pageWidthPt, pageHeightPt }) => {
  const { t, i18n } = useTranslation(['format', 'common']);
  const revisionColor = useEditorStore((s) => s.revisionColor);
  const revisionHistory = useEditorStore((s) => s.revisionHistory);
  const sceneNumbersVisible = useEditorStore((s) => s.sceneNumbersVisible);
  const [entries, setEntries] = useState<CoverSheetEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [dates, setDates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    load()
      .then(({ doc, pages }) => {
        if (cancelled) return;
        const list = coverSheetEntries(doc, pages, { sceneNumbersVisible });
        setEntries(list);
        const current = findRevisionColor(revisionColor)?.name;
        setSelected(list.some((e) => e.color === current) ? current! : list[list.length - 1]?.color ?? '');
        // Each colour's date: the day it was first used, as the writer reads dates.
        const initial: Record<string, string> = {};
        for (const e of list) {
          const iso = revisionHistory.find((h) => findRevisionColor(h.color)?.name === e.color)?.date;
          const d = iso ? new Date(iso) : null;
          initial[e.color] = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(i18n.language) : '';
        }
        setDates(initial);
      })
      .catch((err) => {
        console.error('[revisions] cover sheet layout failed', err);
        if (!cancelled) setError(t('revisions.cover.failed', { message: err instanceof Error ? err.message : String(err) }));
      });
    return () => { cancelled = true; };
    // Laid out once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(
    () => (entries ?? []).filter((e) => selected === ALL || e.color === selected),
    [entries, selected],
  );

  const exportPdf = async () => {
    if (shown.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const { coverSheetPdf } = await import('../utils/revisionCoverSheet');
      const bytes = await coverSheetPdf(shown, {
        title: scriptTitle || t('revisions.cover.untitled'),
        dates,
        notes,
        pageWidthPt,
        pageHeightPt,
      }, {
        heading: (color) => t('revisions.cover.heading', { color }),
        date: (date) => t('revisions.cover.datePrinted', { date }),
        pages: t('revisions.cover.pages'),
        newScenes: t('revisions.cover.newScenes'),
        omittedScenes: t('revisions.cover.omittedScenes'),
        none: t('revisions.cover.none'),
        notes: t('revisions.cover.notesHeading'),
        colorLabel: revisionColorLabel,
      });
      const { savePdf } = await import('../utils/reportExport');
      // i18n-ignore: the file name is written to disk
      const name = selected === ALL ? 'Revision Cover Sheets' : `Revision Cover Sheet - ${selected}`;
      if (await savePdf(bytes, name, scriptTitle)) onClose();
    } catch (err) {
      console.error('[revisions] cover sheet export failed', err);
      setError(t('revisions.cover.failed', { message: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const sceneList = (list: CoverSheetScene[]) => (list.length === 0
    ? <p className="revision-cover-none">{t('revisions.cover.none')}</p>
    : (
      <ul className="revision-cover-scenes">
        {list.map((s, i) => <li key={i}>{s.number ? <><strong>{s.number}</strong> {s.heading}</> : s.heading}</li>)}
      </ul>
    ));

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box revision-cover-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="revision-cover-title"
      >
        <div className="dialog-header" id="revision-cover-title">{t('revisions.cover.title')}</div>
        <div className="dialog-body">
          <p className="revision-settings-help">{t('revisions.cover.help')}</p>
          {entries === null && !error && <p role="status">{t('revisions.cover.loading')}</p>}
          {entries !== null && entries.length === 0 && <p role="status">{t('revisions.cover.empty')}</p>}
          {entries !== null && entries.length > 0 && (
            <>
              <label className="revision-cover-row">
                <span>{t('revisions.cover.revision')}</span>
                <select className="od-select" value={selected} onChange={(e) => setSelected(e.target.value)}>
                  {entries.map((e) => <option key={e.color} value={e.color}>{revisionColorLabel(e.color)}</option>)}
                  {entries.length > 1 && <option value={ALL}>{t('revisions.cover.all')}</option>}
                </select>
              </label>
              {shown.map((e) => (
                <section key={e.color} className="revision-cover-entry" aria-label={t('revisions.cover.heading', { color: revisionColorLabel(e.color) })}>
                  <h3>
                    <span className="ctx-color-swatch" data-color={findRevisionColor(e.color)?.slug} aria-hidden="true" />
                    {t('revisions.cover.heading', { color: revisionColorLabel(e.color) })}
                  </h3>
                  <label className="revision-cover-row">
                    <span>{t('revisions.cover.date')}</span>
                    <input
                      type="text"
                      value={dates[e.color] ?? ''}
                      onChange={(ev) => setDates((d) => ({ ...d, [e.color]: ev.target.value }))}
                    />
                  </label>
                  <div className="revision-cover-subhead">{t('revisions.cover.pages')} ({e.pages.length})</div>
                  <p>{e.pages.length ? formatPageList(e.pages) : t('revisions.cover.none')}</p>
                  <div className="revision-cover-subhead">{t('revisions.cover.newScenes')}</div>
                  {sceneList(e.newScenes)}
                  <div className="revision-cover-subhead">{t('revisions.cover.omittedScenes')}</div>
                  {sceneList(e.omittedScenes)}
                </section>
              ))}
              <label className="revision-cover-notes">
                <span>{t('revisions.cover.notes')}</span>
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </>
          )}
          {error && <p className="revision-settings-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={exportPdf} disabled={busy || shown.length === 0}>
            {t('revisions.cover.export')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default RevisionCoverSheetDialog;
