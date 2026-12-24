/**
 * File → Export → Book → Check a Print PDF: what KDP or IngramSpark would send
 * a book's interior PDF back for, with the pages it is on (utils/printCheck).
 *
 * Opened with a book just exported it checks that one; otherwise the writer
 * picks a file, which can come from any program.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { pickFile } from '../plugins/host';
import {
  BLEED_MODES, PRINT_SERVICES, checkPrintPdf, guessBleed, pageRanges, readPrintPdf, trimOf,
  type BleedMode, type PrintFinding, type PrintPdf, type PrintService,
} from '../utils/printCheck';

const SERVICE_NAMES: Record<PrintService, string> = { kdp: 'Amazon KDP', ingramSpark: 'IngramSpark' }; // i18n-ignore: brand names
const LEVELS = ['fix', 'advice', 'ok'] as const;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface PrintCheckFile { name: string; bytes: ArrayBuffer }

interface Props {
  /** A PDF to check straight away. */
  file?: PrintCheckFile;
  onClose: () => void;
}

const PrintCheckDialog: React.FC<Props> = ({ file, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const [name, setName] = useState('');
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [pdf, setPdf] = useState<PrintPdf | null>(null);
  const [service, setService] = useState<PrintService>('kdp');
  const [bleed, setBleed] = useState<BleedMode>('none');
  const reading = useRef<AbortController | null>(null);

  const check = useCallback(async (picked: PrintCheckFile) => {
    reading.current?.abort();
    const run = new AbortController();
    reading.current = run;
    setName(picked.name);
    setPdf(null);
    setError('');
    setProgress({ page: 0, total: 0 });
    try {
      const read = await readPrintPdf(picked.bytes, {
        signal: run.signal,
        onProgress: (page, total) => { if (!run.signal.aborted) setProgress({ page, total }); },
      });
      if (run.signal.aborted) return;
      setBleed(guessBleed(read.pages[0]));
      setPdf(read);
    } catch (err) {
      if (run.signal.aborted) return;
      console.error('[print check] could not read the file:', err);
      setError(messageOf(err));
    }
    setProgress(null);
  }, []);

  useEffect(() => {
    if (file) queueMicrotask(() => { void check(file); });
    return () => reading.current?.abort();
  }, [file, check]);

  const choose = async () => {
    try {
      const picked = await pickFile([{ name: 'PDF', extensions: ['pdf'] }]);
      if (picked) await check(picked);
    } catch (err) {
      console.error('[print check] could not open the file:', err);
      setPdf(null);
      setName('');
      setError(messageOf(err));
    }
  };

  const inches = useMemo(() => {
    const fmt = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 3 });
    return (n: number) => fmt.format(n);
  }, [i18n.language]);

  const { findings, failure } = useMemo((): { findings: PrintFinding[]; failure: string } => {
    try {
      return { findings: pdf ? checkPrintPdf(pdf, service, bleed) : [], failure: '' };
    } catch (err) {
      console.error('[print check] could not check the file:', err);
      return { findings: [], failure: messageOf(err) };
    }
  }, [pdf, service, bleed]);
  const message = (values: Record<string, number | string>) => ({
    service: SERVICE_NAMES[service],
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? inches(v) : v])),
  });
  const failed = findings.some((f) => f.level === 'fix');

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box pdf-export-dialog print-check-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-check-title"
      >
        <div className="dialog-header" id="print-check-title">{t('printCheck.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('printCheck.intro')}</p>
          {name && <p className="print-check-file" dir="auto">{name}</p>}
          <div role="status">
            {progress && progress.total > 0 && (
              // The page count is for the eye; read aloud, it would never stop.
              <p className="pdf-export-hint" aria-hidden="true">{t('printCheck.progress', progress)}</p>
            )}
            {pdf && !failure && <p className="print-check-verdict">{t(failed ? 'printCheck.needsFixing' : 'printCheck.ready', { service: SERVICE_NAMES[service] })}</p>}
          </div>
          {progress && <progress aria-label={t('printCheck.title')} value={progress.page} max={progress.total || 1} />}
          {(error || failure) && <p className="dialog-error" role="alert">{error || failure}</p>}
          {pdf && (
            <>
              <label className="pdf-export-field">
                <span>{t('printCheck.service')}</span>
                <Select aria-label={t('printCheck.service')} value={service} onChange={(e) => setService(e.target.value as PrintService)}>
                  {PRINT_SERVICES.map((s) => <option key={s} value={s}>{SERVICE_NAMES[s]}</option>)}
                </Select>
              </label>
              <label className="pdf-export-field">
                <span>{t('printCheck.bookSize')}</span>
                <Select aria-label={t('printCheck.bookSize')} value={bleed} onChange={(e) => setBleed(e.target.value as BleedMode)}>
                  {BLEED_MODES.map((mode) => {
                    const trim = trimOf(pdf.pages[0], mode);
                    return (
                      <option key={mode} value={mode}>
                        {t(`printCheck.sizes.${mode}`, { width: inches(trim.width), height: inches(trim.height) })}
                      </option>
                    );
                  })}
                </Select>
              </label>
              {LEVELS.map((level) => {
                const group = findings.filter((f) => f.level === level);
                return group.length > 0 && (
                  <section key={level} className={`print-check-group ${level}`}>
                    <h3>{t(`printCheck.levels.${level}`)}</h3>
                    <ul>
                      {group.map((f) => (
                        <li key={f.id}>
                          {t(`printCheck.findings.${f.id}`, message(f.values))}
                          {f.pages.length > 0 && <span className="print-check-pages">{t('printCheck.pages', { pages: pageRanges(f.pages) })}</span>}
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              <p className="pdf-export-hint">{t('printCheck.limits')}</p>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={() => { void choose(); }} disabled={!!progress}>{t('printCheck.choose')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PrintCheckDialog;
