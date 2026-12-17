/**
 * The alt text of a picture (utils/altText): a description, or a tick to say
 * it is decorative. Used by every place a writer adds a picture, so each asks
 * the same question in the same words.
 */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_ALT_LENGTH, type AltText } from '../utils/altText';
import '../styles/altText.css';

interface Props {
  value: AltText;
  onChange(next: AltText): void;
  /** Names the picture when there are several on screen ("Frame 2"). */
  name?: string;
  disabled?: boolean;
  className?: string;
  /** Hand the description over when the box loses focus, not on every key: for owners saved over the network. */
  deferText?: boolean;
}

export default function AltTextField({ value, onChange, name, disabled, className, deferText }: Props) {
  const { t } = useTranslation('common');
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className={`alt-text-field${className ? ` ${className}` : ''}`}>
      <label htmlFor={`${id}-alt`}>{name ? t('altText.for', { name }) : t('altText.label')}</label>
      <textarea
        id={`${id}-alt`}
        rows={2}
        dir="auto"
        maxLength={MAX_ALT_LENGTH}
        value={draft ?? value.alt}
        disabled={disabled || value.decorative}
        aria-describedby={`${id}-help`}
        // Stored as typed; utils/altText cleans it wherever it is read.
        onChange={(e) => (deferText ? setDraft(e.target.value) : onChange({ ...value, alt: e.target.value }))}
        onBlur={() => {
          if (draft === null) return;
          if (draft !== value.alt) onChange({ ...value, alt: draft });
          setDraft(null);
        }}
      />
      <span id={`${id}-help`} className="alt-text-help">{t('altText.help')}</span>
      <label className="alt-text-decorative">
        <input
          type="checkbox"
          checked={value.decorative}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, decorative: e.target.checked })}
        />
        {t('altText.decorative')}
      </label>
    </div>
  );
}
