import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SubmissionDetails } from '../utils/submissionPackage';

const MULTILINE: ReadonlySet<keyof SubmissionDetails> = new Set(['logline', 'comparables', 'synopsis', 'bio', 'contact', 'representation']);

/** One of the submission details, as the Submission Package and Pitch Document dialogs edit it. */
const SubmissionDetailField: React.FC<{
  name: keyof SubmissionDetails;
  details: SubmissionDetails;
  onChange: (key: keyof SubmissionDetails, value: string) => void;
  hint?: string;
  idPrefix: string;
}> = ({ name, details, onChange, hint, idPrefix }) => {
  const { t } = useTranslation('dialogs');
  const id = `${idPrefix}-${name}`;
  const multiline = MULTILINE.has(name);
  return (
    <div className={`props-field${multiline ? ' props-field-wide' : ''}`}>
      <label className="props-label" htmlFor={id}>{t(`submission.field.${name}`)}</label>
      {multiline ? (
        <textarea id={id} className="props-textarea" rows={name === 'synopsis' ? 5 : 2} value={details[name]}
          placeholder={hint} onChange={(e) => onChange(name, e.target.value)} />
      ) : (
        <input id={id} className="props-input" value={details[name]} placeholder={hint} onChange={(e) => onChange(name, e.target.value)} />
      )}
    </div>
  );
};

export default SubmissionDetailField;
