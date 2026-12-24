/**
 * Who reads the audiobook: a person, an AI voice or an authorized copy of a
 * real voice, and the name. Shown in Book Details and in Audiobook Narration
 * Script, which keep it in the same place (utils/bookDetails).
 */
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import Select from './Select';
import { NARRATIONS, type BookDetails, type Narration } from '../utils/bookDetails';

interface Props {
  details: BookDetails;
  onChange: <K extends 'narration' | 'narratorName'>(key: K, value: BookDetails[K]) => void;
  /** What is wrong with a field, or empty. */
  problemText: (field: 'narration' | 'narratorName') => string;
}

const NarrationFields: React.FC<Props> = ({ details, onChange, problemText }) => {
  const { t } = useTranslation(['tools']);
  const id = useId();
  const errorId = (field: string) => `${id}-${field}-error`;
  const invalid = (field: 'narration' | 'narratorName') =>
    (problemText(field) ? { 'aria-invalid': true, 'aria-describedby': errorId(field) } : {});
  const error = (field: 'narration' | 'narratorName') =>
    problemText(field) && <p className="dialog-error" id={errorId(field)}>{problemText(field)}</p>;

  return (<>
    <div>
      <label className="pdf-export-field">
        <span>{t('bookDetails.narration')}</span>
        <Select
          aria-label={t('bookDetails.narration')} {...invalid('narration')}
          value={details.narration} onChange={(e) => onChange('narration', e.target.value as Narration | '')}
        >
          <option value="">{t('bookDetails.narrations.none')}</option>
          {NARRATIONS.map((n) => <option key={n} value={n}>{t(`bookDetails.narrations.${n}`)}</option>)}
        </Select>
      </label>
      {error('narration')}
    </div>
    <div>
      <label className="pdf-export-field">
        <span>{t('bookDetails.narratorName')}</span>
        <input
          type="text" autoComplete="off" {...invalid('narratorName')}
          value={details.narratorName} onChange={(e) => onChange('narratorName', e.target.value)}
        />
      </label>
      {error('narratorName')}
    </div>
    <p className="pdf-export-hint">{t('bookDetails.narrationHint')}</p>
  </>);
};

export default NarrationFields;
