/**
 * File → Export → Submissions and Pitch → Check Before Upload: what a site
 * would turn the open script away for (utils/uploadCheck), and what only the
 * writer can answer.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { openExternal } from '../services/platform';
import { formatDate } from '../i18n/format';
import { pageRanges } from '../utils/printCheck';
import { UPLOAD_KINDS, UPLOAD_SITES, checkUpload, guessUploadKind, type UploadFinding, type UploadKind, type UploadScript } from '../utils/uploadCheck';

const LEVELS = ['fix', 'advice', 'ok'] as const;
const site = UPLOAD_SITES.blackList;

interface Props {
  script: UploadScript;
  onExport: () => void;
  onClose: () => void;
}

const UploadCheckDialog: React.FC<Props> = ({ script, onExport, onClose }) => {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const [kind, setKind] = useState<UploadKind>(() => guessUploadKind(script.template));

  const { findings, failure } = useMemo((): { findings: UploadFinding[]; failure: string } => {
    try {
      return { findings: checkUpload(script, site, kind), failure: '' };
    } catch (err) {
      console.error('[upload check] could not check the script:', err);
      return { findings: [], failure: err instanceof Error ? err.message : String(err) };
    }
  }, [script, kind]);

  const message = useMemo(() => {
    const fmt = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 });
    return (values: UploadFinding['values']) => ({
      site: site.name,
      ...Object.fromEntries(Object.entries(values).map(([key, v]) => [key, typeof v === 'number' ? fmt.format(v) : v])),
    });
  }, [i18n.language]);

  const guide = kind === 'feature' ? site.guides.feature : site.guides.tv;
  const [year, month] = guide.date.split('-').map(Number);
  const questions = kind === 'feature' ? (['rights', 'pdf'] as const) : (['pilot', 'rights', 'pdf'] as const);

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box pdf-export-dialog print-check-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-check-title"
      >
        <div className="dialog-header" id="upload-check-title">{t('uploadCheck.title', { site: site.name })}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('uploadCheck.intro', { site: site.name })}</p>
          <label className="pdf-export-field">
            <span>{t('uploadCheck.kind')}</span>
            <Select aria-label={t('uploadCheck.kind')} value={kind} onChange={(e) => setKind(e.target.value as UploadKind)}>
              {UPLOAD_KINDS.map((k) => <option key={k} value={k}>{t(`uploadCheck.kinds.${k}`)}</option>)}
            </Select>
          </label>
          {failure ? <p className="dialog-error" role="alert">{failure}</p> : (
            <p className="print-check-verdict" role="status">
              {t(findings.some((f) => f.level === 'fix') ? 'uploadCheck.needsFixing' : 'uploadCheck.ready', { site: site.name })}
            </p>
          )}
          {LEVELS.map((level) => {
            const group = findings.filter((f) => f.level === level);
            return group.length > 0 && (
              <section key={level} className={`print-check-group ${level}`}>
                <h3>{t(`printCheck.levels.${level}`)}</h3>
                <ul>
                  {group.map((f, index) => (
                    <li key={`${f.id}:${index}`}>
                      {t(`uploadCheck.findings.${f.id}`, message(f.values))}
                      {f.pages.length > 0 && <span className="print-check-pages">{t('uploadCheck.pages', { pages: pageRanges(f.pages) })}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <section className="print-check-group">
            <h3>{t('uploadCheck.yourself')}</h3>
            <ul>{questions.map((q) => <li key={q}>{t(`uploadCheck.questions.${q}`)}</li>)}</ul>
          </section>
          <p className="pdf-export-hint">{t('uploadCheck.limits')}</p>
          <div className="book-details-links">
            <a
              href={guide.url}
              onClick={(e) => {
                e.preventDefault();
                openExternal(guide.url).catch((err) => console.error('[upload check] link failed:', err));
              }}
            >{t('uploadCheck.guide', { date: formatDate(new Date(year, month - 1), { year: 'numeric', month: 'long' }) })}</a>
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button className="dialog-primary" onClick={onExport}>{t('uploadCheck.export')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default UploadCheckDialog;
