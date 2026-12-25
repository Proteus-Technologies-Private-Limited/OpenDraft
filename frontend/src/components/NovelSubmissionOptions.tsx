import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NOVEL_FILE_TYPES, OPENING_KINDS, statedWords, type NovelFileType, type Opening, type OpeningKind } from '../utils/novelSubmission';

const FILE_TYPE_NAMES: Record<Exclude<NovelFileType, 'txt'>, string> = { docx: 'Word (.docx)', pdf: 'PDF' }; // i18n-ignore: format names

/** How much of the manuscript the Submission Package sends. */
export const OpeningChoice: React.FC<{
  opening: Opening;
  words: number;
  /** The choice takes in all of the manuscript. */
  whole: boolean;
  disabled: boolean;
  onChange: (opening: Opening) => void;
}> = ({ opening, words, whole, disabled, onChange }) => {
  const { t } = useTranslation(['dialogs', 'format']);
  // As typed, so the box can be cleared on the way to another number.
  const [typed, setTyped] = useState(String(opening.count));
  return (
    <div className="submission-sub">
      <div className="submission-opening">
        <select className="props-input" value={opening.kind} disabled={disabled} aria-label={t('submission.novel.howMuch')}
          onChange={(e) => onChange({ ...opening, kind: e.target.value as OpeningKind })}>
          {OPENING_KINDS.map((kind) => <option key={kind} value={kind}>{t(`submission.novel.amount.${kind}`)}</option>)}
        </select>
        {opening.kind !== 'whole' && (
          <input className="props-input" type="number" min={1} step={1} value={typed} disabled={disabled}
            aria-label={t('submission.novel.howMany')}
            onChange={(e) => {
              setTyped(e.target.value);
              onChange({ ...opening, count: Math.max(1, Math.floor(Number(e.target.value)) || 1) });
            }}
            onBlur={() => setTyped(String(opening.count))} />
        )}
      </div>
      {!disabled && (
        <span className="submission-hint" role="status">
          {whole && opening.kind !== 'whole' ? `${t('submission.novel.allOfIt')} · ` : ''}
          {t('format:titlePage.wordCountValue', { words: statedWords(words) })}
        </span>
      )}
    </div>
  );
};

/** The kind of file the synopsis and the opening are saved as. */
export const NovelFileTypeChoice: React.FC<{ value: NovelFileType; onChange: (value: NovelFileType) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation('dialogs');
  return (
    <div className="props-field">
      <label className="props-label" htmlFor="submission-file-type">{t('submission.novel.fileType')}</label>
      <select id="submission-file-type" className="props-input" value={value} onChange={(e) => onChange(e.target.value as NovelFileType)}>
        {NOVEL_FILE_TYPES.map((type) => (
          <option key={type} value={type}>{type === 'txt' ? t('submission.novel.asText') : FILE_TYPE_NAMES[type]}</option>
        ))}
      </select>
    </div>
  );
};
