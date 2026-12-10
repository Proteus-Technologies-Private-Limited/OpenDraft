import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaDownload } from 'react-icons/fa';
import { sanitizeExportFilename, uniqueExportFilename } from '../../utils/exportFilename';
import { renderPDF } from '../../utils/pdfExporter';
import { watermarkFor, type PdfSecurity, type PdfWatermark } from '../../utils/pdfSecurity';
import type { LoadedScript } from './toolTypes';

interface Props {
  loaded: LoadedScript;
  onError: (msg: string | null) => void;
}

const WatermarkToolPanel: React.FC<Props> = ({ loaded, onError }) => {
  const { t } = useTranslation(['tools', 'common']);
  // i18n-ignore: default watermark text written into the PDF
  const [text, setText] = useState('CONFIDENTIAL');
  const [style, setStyle] = useState<'diagonal' | 'footer'>('diagonal');
  const [opacity, setOpacity] = useState(15);
  const [recipients, setRecipients] = useState('');
  const [password, setPassword] = useState('');
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(true);
  const [busy, setBusy] = useState(false);

  const names = recipients.split(/\r?\n/).map((n) => n.trim()).filter(Boolean);
  const nothingToDo = !text.trim() && names.length === 0 && !password && allowPrinting && allowCopying;

  const handleExport = useCallback(async () => {
    onError(null);
    setBusy(true);
    try {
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

      const producePdf = async (watermark: PdfWatermark | null): Promise<Uint8Array> => {
        if (loaded.sourcePdfBytes) {
          const { stampOriginalPdf } = await import('../../utils/pdfWatermark');
          return stampOriginalPdf(loaded.sourcePdfBytes, { watermark, security });
        }
        const rendered = await renderPDF(loaded.doc, loaded.title, loaded.pageLayout, {
          template: loaded.template,
          sceneNumbersVisible: loaded.sceneNumbersVisible,
          documentTitle: loaded.title,
          security,
          watermark,
        });
        return rendered.bytes;
      };

      const { saveFile } = await import('../../utils/fileOps');

      if (copies.length === 1) {
        const [copy] = copies;
        const outName = copy.recipient ? `${loaded.title} - ${copy.recipient}` : loaded.title;
        const bytes = await producePdf(copy.watermark);
        await saveFile(bytes, `${sanitizeExportFilename(outName || 'screenplay')}.pdf`, [{ name: 'PDF', extensions: ['pdf'] }]);
        return;
      }

      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const used = new Set<string>();
      for (const copy of copies) {
        const bytes = await producePdf(copy.watermark);
        const file = uniqueExportFilename(`${loaded.title} - ${copy.recipient ?? 'Copy'}`, used);
        zip.file(`${file}.pdf`, bytes);
      }
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      const zipName = `${sanitizeExportFilename(loaded.title)}.zip`;
      await saveFile(bytes, zipName, [{ name: 'ZIP', extensions: ['zip'] }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onError(t('tools:webTools.exportFailed', { error: msg }));
    } finally {
      setBusy(false);
    }
  }, [allowCopying, allowPrinting, loaded.doc, loaded.pageLayout, loaded.sceneNumbersVisible, loaded.sourcePdfBytes, loaded.template, loaded.title, names, onError, opacity, password, style, t, text]);

  return (
    <section className="od-tools-panel">
      <h2>{t('tools:pdfSecurity.title')}</h2>
      <div className="od-tools-two-col">
        <div className="od-tools-form-col">
          <h3 className="od-tools-subhead">{t('tools:pdfSecurity.watermark')}</h3>
          <label className="od-tools-field">
            <span>{t('tools:pdfSecurity.text')}</span>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('tools:pdfSecurity.textPlaceholder')}
            />
          </label>
          <div className="od-tools-field">
            <span>{t('tools:pdfSecurity.placement')}</span>
            <div className="od-tools-inline-radios">
              <label>
                <input type="radio" checked={style === 'diagonal'} onChange={() => setStyle('diagonal')} />
                <span>{t('tools:pdfSecurity.acrossPage')}</span>
              </label>
              <label>
                <input type="radio" checked={style === 'footer'} onChange={() => setStyle('footer')} />
                <span>{t('tools:pdfSecurity.pageFoot')}</span>
              </label>
            </div>
          </div>
          <label className="od-tools-field">
            <span>{t('tools:pdfSecurity.strength', { value: opacity })}</span>
            <input
              type="range"
              min={5}
              max={60}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="od-tools-form-col">
          <h3 className="od-tools-subhead">{t('tools:pdfSecurity.perRecipient')}</h3>
          <p className="od-tools-muted">{t('tools:pdfSecurity.recipientsHelp')}</p>
          <textarea
            className="od-tools-textarea-sm"
            value={recipients}
            onChange={(e) => setRecipients(e.target.value)}
            placeholder={t('tools:pdfSecurity.recipientsPlaceholder')}
            aria-label={t('tools:pdfSecurity.recipientsLabel')}
          />

          <h3 className="od-tools-subhead">{t('tools:pdfSecurity.protection')}</h3>
          <label className="od-tools-field">
            <span>{t('tools:pdfSecurity.password')}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label className="od-tools-check">
            <input type="checkbox" checked={allowPrinting} onChange={(e) => setAllowPrinting(e.target.checked)} />
            <span>{t('tools:pdfSecurity.allowPrinting')}</span>
          </label>
          <label className="od-tools-check">
            <input type="checkbox" checked={allowCopying} onChange={(e) => setAllowCopying(e.target.checked)} />
            <span>{t('tools:pdfSecurity.allowCopying')}</span>
          </label>
        </div>
      </div>

      <p className="od-tools-muted" style={{ marginTop: 12 }}>{t('tools:pdfSecurity.restrictionsHelp')}</p>

      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="od-tools-btn-primary"
          disabled={busy || nothingToDo}
          onClick={() => void handleExport()}
        >
          <FaDownload />
          <span>
            {busy
              ? t('tools:pdfSecurity.exporting')
              : names.length > 1
                ? t('tools:pdfSecurity.exportMany', { count: names.length })
                : t('tools:pdfSecurity.exportOne')}
          </span>
        </button>
      </div>
    </section>
  );
};

export default WatermarkToolPanel;
