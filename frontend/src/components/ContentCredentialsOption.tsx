/**
 * "Add Content Credentials" in the export dialogs (utils/contentCredentials).
 * Off, and with nothing said about AI, each time a dialog opens: both are
 * statements about one file, not a preference.
 */
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import Select from './Select';
import { showToast } from './Toast';
import { AI_STATEMENTS, type AiStatement } from '../utils/contentCredentials';
import { canSign, certificatePem } from '../utils/contentCredentialSigner';

interface Props {
  /** What to say about AI in the file, or null for no credentials at all. */
  value: AiStatement | null;
  onChange: (value: AiStatement | null) => void;
}

const ContentCredentialsOption: React.FC<Props> = ({ value, onChange }) => {
  const { t } = useTranslation('tools');
  const id = useId();
  const available = canSign();

  const saveCertificate = async () => {
    try {
      const { saveFile } = await import('../utils/fileOps');
      await saveFile(new TextEncoder().encode(await certificatePem()), 'OpenDraft certificate.pem', [{ name: 'PEM', extensions: ['pem'] }]);
    } catch (err) {
      console.error('[content credentials] certificate not saved:', err);
      showToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div className="content-credentials">
      <label className="pdf-export-check">
        <input
          type="checkbox" checked={value !== null} disabled={!available} aria-describedby={value !== null || !available ? `${id}-hint` : undefined}
          onChange={(e) => onChange(e.target.checked ? 'unsaid' : null)}
        />
        <span>{t('contentCredentials.option')}</span>
      </label>
      {(value !== null || !available) && (
        <p className="pdf-export-hint" id={`${id}-hint`}>{t(available ? 'contentCredentials.hint' : 'contentCredentials.unavailable')}</p>
      )}
      {value !== null && (<>
        <div className="pdf-export-field">
          <label htmlFor={`${id}-ai`}>{t('contentCredentials.ai')}</label>
          <Select id={`${id}-ai`} value={value} aria-describedby={`${id}-ai-hint`} onChange={(e) => onChange(e.target.value as AiStatement)}>
            {AI_STATEMENTS.map((s) => <option key={s} value={s}>{t(`contentCredentials.statements.${s}`)}</option>)}
          </Select>
        </div>
        <p className="pdf-export-hint" id={`${id}-ai-hint`}>{t('contentCredentials.aiHint')}</p>
        <div className="book-details-links">
          <button type="button" onClick={() => { void saveCertificate(); }}>{t('contentCredentials.saveCertificate')}</button>
        </div>
      </>)}
    </div>
  );
};

export default ContentCredentialsOption;
