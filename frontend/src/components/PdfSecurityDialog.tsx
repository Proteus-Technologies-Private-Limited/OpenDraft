/**
 * File → Export → PDF with Watermark or Password…, and the same for the budget
 * (components/BudgetDialog).
 *
 * A script going out to readers carries a watermark — CONFIDENTIAL, or the
 * name of the person it was sent to, so a leaked copy says whose it was — and
 * can be locked with a password and against printing or copying.
 *
 * Given a list of recipients it writes one copy per name, each watermarked
 * with that name, and saves them together as a .zip. Once saved, the copies
 * can be recorded in the Distribution List (utils/distribution).
 */
import React, { useState } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useTranslation } from 'react-i18next';
import SendFields from './SendFields';
import { showToast } from './Toast';
import { formatList, formatNumber } from '../i18n/format';
import { useEditorStore } from '../stores/editorStore';
import { emptyDistribution, recordSend, recordSendByName, type SendDetails } from '../utils/distribution';
import { watermarkFor, type PdfSecurity, type PdfWatermark } from '../utils/pdfExporter';
import { canRecord as isComplete, currentSendDetails } from '../utils/sendDetails';
import type { PdfCopy } from '../utils/pdfCopies';

export interface PdfSecurityRequest {
  /** One watermark per copy; a single entry for a single file. */
  copies: PdfCopy[];
  security: PdfSecurity | null;
  /** Only the pages the revision changed. */
  revisedPagesOnly?: boolean;
}

/** People on the Distribution List to make copies for, and what the send is. */
export interface DistributionCopies {
  people: Array<{ id: string; name: string }>;
  details: SendDetails;
}

interface Props {
  /** Render and save; resolves to whether it was saved, rejects with the reason. */
  onExport: (request: PdfSecurityRequest) => Promise<boolean>;
  /** Make these copies, and record them once saved. Without it the writer types the names. */
  copiesFor?: DistributionCopies;
  /** Whether copies for typed names can be recorded: not in someone else's script. */
  canRecord?: boolean;
  onClose: () => void;
}

/** The writer's watermark choices, remembered between exports. Never the passwords. */
const PREFS_KEY = 'opendraft:pdfWatermarkPrefs';

interface Prefs {
  text: string;
  style: 'diagonal' | 'footer';
  opacity: number;
}

function loadPrefs(): Prefs {
  // i18n-ignore: default watermark text is written into the PDF, so it stays as it always was
  const fallback: Prefs = { text: 'CONFIDENTIAL', style: 'diagonal', opacity: 15 };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      text: typeof p.text === 'string' ? p.text : fallback.text,
      style: p.style === 'footer' ? 'footer' : 'diagonal',
      opacity: typeof p.opacity === 'number' ? Math.min(60, Math.max(5, p.opacity)) : fallback.opacity,
    };
  } catch {
    return fallback;
  }
}

const PdfSecurityDialog: React.FC<Props> = ({ onExport, copiesFor, canRecord = false, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const initial = loadPrefs();
  const [text, setText] = useState(initial.text);
  const [style, setStyle] = useState<'diagonal' | 'footer'>(initial.style);
  const [opacity, setOpacity] = useState(initial.opacity);
  const [recipients, setRecipients] = useState('');
  const [password, setPassword] = useState('');
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // On from the start once the writer keeps a list.
  const [recording, setRecording] = useState(() => useEditorStore.getState().distribution !== null);
  const [details, setDetails] = useState(currentSendDetails);

  const names = copiesFor ? copiesFor.people.map((p) => p.name) : recipients.split(/\r?\n/).map((n) => n.trim()).filter(Boolean);
  const records = !copiesFor && canRecord && recording && names.length > 0;
  const nothingToDo = !text.trim() && names.length === 0 && !password && allowPrinting && allowCopying;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ text, style, opacity }));
    } catch { /* a preference that cannot be saved is not worth failing the export */ }
    const watermarkOf = (recipient: string | null): PdfWatermark | null => {
      const marked = watermarkFor(text, recipient);
      return marked ? { text: marked, style, opacity: opacity / 100 } : null;
    };
    const copies = names.length > 0
      ? names.map((name) => ({ watermark: watermarkOf(name), recipient: name }))
      : [{ watermark: watermarkOf(null), recipient: null }];
    const security: PdfSecurity | null = password || !allowPrinting || !allowCopying
      ? { userPassword: password || undefined, allowPrinting, allowCopying }
      : null;
    try {
      const saved = await onExport({ copies, security, revisedPagesOnly: copiesFor?.details.kind === 'pages' });
      if (saved && (copiesFor || records)) {
        const { distribution, setDistribution } = useEditorStore.getState();
        const list = distribution ?? emptyDistribution();
        setDistribution(copiesFor
          ? recordSend(list, copiesFor.details, copiesFor.people.map((p) => p.id))
          : recordSendByName(list, details, names));
        showToast(t('distribution.recorded', { number: formatNumber(names.length) }), 'success');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box pdf-security-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-security-title"
      >
        <div className="dialog-header" id="pdf-security-title">{t('pdfSecurity.title')}</div>
        <div className="dialog-body">
          <div className="revision-settings-subhead">{t('pdfSecurity.watermark')}</div>
          <label className="pdf-security-field">
            <span>{t('pdfSecurity.text')}</span>
            <input
              type="text"
              value={text}
              placeholder={t('pdfSecurity.textPlaceholder')}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="pdf-security-inline" role="radiogroup" aria-label={t('pdfSecurity.placement')}>
            <label><input type="radio" checked={style === 'diagonal'} onChange={() => setStyle('diagonal')} /> {t('pdfSecurity.acrossPage')}</label>
            <label><input type="radio" checked={style === 'footer'} onChange={() => setStyle('footer')} /> {t('pdfSecurity.pageFoot')}</label>
          </div>
          <label className="pdf-security-field">
            <span>{t('pdfSecurity.strength', { value: opacity })}</span>
            <input type="range" min={5} max={60} step={5} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} />
          </label>

          <div className="revision-settings-subhead">{t('pdfSecurity.perRecipient')}</div>
          {copiesFor ? (
            <p className="revision-settings-help">{t('distribution.copiesFor', { names: formatList(names) })}</p>
          ) : (
            <>
              <p className="revision-settings-help">
                {t('pdfSecurity.recipientsHelp')}
              </p>
              <textarea
                className="pdf-security-recipients"
                rows={4}
                value={recipients}
                onChange={(e) => setRecipients(e.target.value)}
                aria-label={t('pdfSecurity.recipientsLabel')}
                placeholder={t('pdfSecurity.recipientsPlaceholder')}
              />
              {canRecord && names.length > 0 && (
                <>
                  <label className="revision-settings-check">
                    <input type="checkbox" checked={recording} onChange={(e) => setRecording(e.target.checked)} />
                    <span>{t('distribution.recordCopies')}</span>
                  </label>
                  {recording && <SendFields scriptOnly value={details} onChange={(patch) => setDetails((d) => ({ ...d, ...patch }))} />}
                  {records && !isComplete(details) && (
                    <p className="revision-settings-help" role="status">{t('distribution.needsDraft')} {t('distribution.withoutRecording')}</p>
                  )}
                </>
              )}
            </>
          )}

          <div className="revision-settings-subhead">{t('pdfSecurity.protection')}</div>
          <label className="pdf-security-field">
            <span>{t('pdfSecurity.password')}</span>
            <input
              type="password"
              value={password}
              autoComplete="new-password"
              placeholder={t('common:none')}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="revision-settings-check">
            <input type="checkbox" checked={allowPrinting} onChange={(e) => setAllowPrinting(e.target.checked)} />
            <span>{t('pdfSecurity.allowPrinting')}</span>
          </label>
          <label className="revision-settings-check">
            <input type="checkbox" checked={allowCopying} onChange={(e) => setAllowCopying(e.target.checked)} />
            <span>{t('pdfSecurity.allowCopying')}</span>
          </label>
          <p className="revision-settings-help">
            {t('pdfSecurity.restrictionsHelp')}
          </p>
          {error && <p className="revision-settings-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={() => { void run(); }} disabled={busy || nothingToDo || (records && !isComplete(details))}>
            {busy ? t('pdfSecurity.exporting') : names.length > 1 ? t('pdfSecurity.exportMany', { count: names.length }) : t('pdfSecurity.exportOne')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default PdfSecurityDialog;
