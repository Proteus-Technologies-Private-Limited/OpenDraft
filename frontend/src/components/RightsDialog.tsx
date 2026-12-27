/**
 * File → Export → Submissions and Pitch → Rights and Source Material…
 *
 * What the script is based on and who allowed it, whether real people are in
 * it, and which rights are sold (utils/rightsRecord). Like Book Details, it
 * keeps whatever was typed however it is closed; a PDF of it can be saved for
 * an agent, a producer or the writer's own files.
 */
import React, { useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { pluginRegistry } from '../plugins/registry';
import { saveTablesPdf } from '../utils/reportExport';
import {
  RIGHTS_KEY, SOLD_RIGHTS, SOURCE_STATUSES, WORK_KINDS, hasAgreement, isEmptyRights, newSale, newSource, readRights, rightsTables, saleWarnings,
  sourceWarnings, titlePageSource, withoutBlanks,
  type RealPeople, type RightsRecord, type RightsSale, type SoldRight, type SourceStatus, type SourceWork, type WorkKind,
} from '../utils/rightsRecord';

interface Props {
  doc: JSONContent;
  documentTitle: string;
  onClose: () => void;
}

const Field: React.FC<{ label: string; value: string; onChange: (value: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'>> =
  ({ label, value, onChange, ...props }) => (
    <label className="pdf-export-field">
      <span>{label}</span>
      <input type="text" autoComplete="off" {...props} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

const Choice: React.FC<{ label: string; value: string; onChange: (value: string) => void; none: string; options: ReadonlyArray<[string, string]> }> =
  ({ label, value, onChange, none, options }) => (
    <label className="pdf-export-field">
      <span>{label}</span>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none}</option>
        {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </Select>
    </label>
  );

const NoteField: React.FC<{ label: string; value: string; onChange: (value: string) => void; placeholder?: string }> =
  ({ label, value, onChange, placeholder }) => (
    <label className="book-export-text">
      <span>{label}</span>
      <textarea rows={2} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

const Warnings: React.FC<{ warnings: string[] }> = ({ warnings }) => (
  <div className="rights-warnings" aria-live="polite">{warnings.map((w) => <p key={w}>{w}</p>)}</div>
);

const RightsDialog: React.FC<Props> = ({ doc, documentTitle, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const id = useId();
  const [rights, setRights] = useState<RightsRecord>(readRights);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const credited = useMemo(() => titlePageSource(doc), [doc]);

  const set = (change: Partial<RightsRecord>) => {
    setSaveError('');
    setRights((r) => ({ ...r, ...change }));
  };
  const setSource = (index: number, change: Partial<SourceWork>) =>
    set({ sources: rights.sources.map((s, i) => (i === index ? { ...s, ...change } : s)) });
  const setSale = (index: number, change: Partial<RightsSale>) =>
    set({ sales: rights.sales.map((s, i) => (i === index ? { ...s, ...change } : s)) });

  /** Keep the record in the script, which is only touched when it changed. */
  const keep = () => {
    const kept = withoutBlanks(rights);
    if (JSON.stringify(kept) !== JSON.stringify(readRights())) pluginRegistry.setDocumentData(RIGHTS_KEY, kept);
  };
  const keepFailed = (err: unknown) => {
    console.error('[rights] not kept:', err);
    setSaveError(t('rights.saveFailed', { message: err instanceof Error ? err.message : String(err) }));
  };
  const close = () => {
    if (busy) return;
    try {
      keep();
    } catch (err) {
      keepFailed(err);
      return;
    }
    onClose();
  };

  const exportPdf = async () => {
    try {
      keep();
    } catch (err) {
      keepFailed(err);
      return;
    }
    setBusy(true);
    try {
      if (await saveTablesPdf(rightsTables(rights), t('rights.title'), documentTitle)) {
        showToast(t('reports.exported', { title: t('rights.title') }), 'success');
      }
    } catch (err) {
      console.error('[rights] export failed:', err);
      showToast(t('reports.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const dates = (entry: { from: string; until: string }, change: (dates: { from?: string; until?: string }) => void) => (<>
    <Field label={t('rights.from')} type="date" value={entry.from} onChange={(from) => change({ from })} />
    <Field label={t('rights.until')} type="date" value={entry.until} onChange={(until) => change({ until })} />
  </>);

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog book-details-dialog rights-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('rights.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('rights.intro')}</p>

          <h3 className="rights-heading">{t('rights.sources')}</h3>
          {!rights.sources.length && <p className="pdf-export-hint">{t('rights.sourcesHint')}</p>}
          {credited && <p className="pdf-export-hint">{t('rights.titlePage', { text: credited })}</p>}
          {rights.sources.map((s, i) => (
            <fieldset className="rights-entry" key={i}>
              <legend>{t('rights.workNumber', { number: i + 1 })}</legend>
              <Field label={t('rights.workTitle')} value={s.title} onChange={(title) => setSource(i, { title })} />
              <Field label={t('rights.author')} value={s.author} onChange={(author) => setSource(i, { author })} />
              <Choice
                label={t('rights.kind')} none={t('rights.answers.none')} value={s.kind}
                options={WORK_KINDS.map((k) => [k, t(`rights.kinds.${k}`)])} onChange={(kind) => setSource(i, { kind: kind as WorkKind | '' })}
              />
              <Field label={t('rights.year')} inputMode="numeric" value={s.year} onChange={(year) => setSource(i, { year })} />
              <Choice
                label={t('rights.status')} none={t('rights.statuses.unsettled')} value={s.status}
                options={SOURCE_STATUSES.map((k) => [k, t(`rights.statuses.${k}`)])} onChange={(status) => setSource(i, { status: status as SourceStatus | '' })}
              />
              {hasAgreement(s.status) && (<>
                <Field label={t('rights.holder')} value={s.holder} onChange={(holder) => setSource(i, { holder })} />
                {dates(s, (change) => setSource(i, change))}
              </>)}
              <Warnings warnings={sourceWarnings(s)} />
              <NoteField label={t('rights.note')} placeholder={t('rights.sourceNotePlaceholder')} value={s.note} onChange={(note) => setSource(i, { note })} />
              <div className="book-details-links">
                <button type="button" aria-label={t('rights.removeWork', { number: i + 1 })} onClick={() => set({ sources: rights.sources.filter((_, n) => n !== i) })}>
                  {t('common:remove')}
                </button>
              </div>
            </fieldset>
          ))}
          <div className="book-details-links">
            <button type="button" onClick={() => set({ sources: [...rights.sources, newSource()] })}>{t('rights.addWork')}</button>
          </div>

          <h3 className="rights-heading">{t('rights.people')}</h3>
          <Choice
            label={t('rights.realPeople')} none={t('rights.answers.none')} value={rights.realPeople}
            options={[['yes', t('rights.answers.yes')], ['no', t('rights.answers.no')]]} onChange={(realPeople) => set({ realPeople: realPeople as RealPeople | '' })}
          />
          {rights.realPeople === 'yes' && (<>
            <p className="pdf-export-hint">{t('rights.peopleHint')}</p>
            <NoteField label={t('rights.peopleNote')} value={rights.peopleNote} onChange={(peopleNote) => set({ peopleNote })} />
          </>)}

          <h3 className="rights-heading">{t('rights.sales')}</h3>
          {!rights.sales.length && <p className="pdf-export-hint">{t('rights.salesHint')}</p>}
          {rights.sales.map((s, i) => (
            <fieldset className="rights-entry" key={i}>
              <legend>{t('rights.saleNumber', { number: i + 1 })}</legend>
              <Choice
                label={t('rights.right')} none={t('rights.answers.none')} value={s.right}
                options={SOLD_RIGHTS.map((k) => [k, t(`rights.soldRights.${k}`)])} onChange={(right) => setSale(i, { right: right as SoldRight | '' })}
              />
              <Field label={t('rights.language')} value={s.language} onChange={(language) => setSale(i, { language })} />
              <Field label={t('rights.territory')} placeholder={t('rights.territoryPlaceholder')} value={s.territory} onChange={(territory) => setSale(i, { territory })} />
              <Field label={t('rights.buyer')} value={s.buyer} onChange={(buyer) => setSale(i, { buyer })} />
              {dates(s, (change) => setSale(i, change))}
              <label className="pdf-export-check">
                <input type="checkbox" checked={s.exclusive} onChange={(e) => setSale(i, { exclusive: e.target.checked })} />
                <span>{t('rights.exclusive')}</span>
              </label>
              <Warnings warnings={saleWarnings(s)} />
              <NoteField label={t('rights.note')} value={s.note} onChange={(note) => setSale(i, { note })} />
              <div className="book-details-links">
                <button type="button" aria-label={t('rights.removeSale', { number: i + 1 })} onClick={() => set({ sales: rights.sales.filter((_, n) => n !== i) })}>
                  {t('common:remove')}
                </button>
              </div>
            </fieldset>
          ))}
          <div className="book-details-links">
            <button type="button" onClick={() => set({ sales: [...rights.sales, newSale()] })}>{t('rights.addSale')}</button>
          </div>
        </div>
        {saveError && <p className="dialog-error book-details-error" role="alert">{saveError}</p>}
        <div className="dialog-actions book-details-actions">
          <button onClick={() => { void exportPdf(); }} disabled={busy || isEmptyRights(rights)}>{t('reports.exportPdf')}</button>
          <button className="dialog-primary" onClick={close} disabled={busy}>{t('common:done')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default RightsDialog;
