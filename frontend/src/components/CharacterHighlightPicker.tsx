/**
 * "Highlight lines of": the characters whose lines a PDF marks with a
 * highlighter colour (utils/characterHighlight). Shared by File → Export → PDF
 * and the Sides dialog. Each chosen character keeps the colour of its place in
 * the order chosen.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { characterHighlightColor } from '../utils/characterHighlight';

interface Props {
  characters: readonly string[];
  value: readonly string[];
  onChange: (names: string[]) => void;
}

const CharacterHighlightPicker: React.FC<Props> = ({ characters, value, onChange }) => {
  const { t } = useTranslation('tools');
  if (characters.length === 0) return null;
  const toggle = (name: string) => onChange(value.includes(name) ? value.filter((n) => n !== name) : [...value, name]);
  return (
    <fieldset className="character-highlight">
      <legend>{t('characterHighlight.label')}</legend>
      <div className="character-highlight-list">
        {characters.map((name) => {
          const index = value.indexOf(name);
          return (
            <label key={name} className="character-highlight-item">
              <input type="checkbox" checked={index >= 0} onChange={() => toggle(name)} />
              <span
                className="character-highlight-swatch"
                style={index >= 0 ? { background: characterHighlightColor(index) } : undefined}
                aria-hidden="true"
              />
              <span className="character-highlight-name">{name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
};

export default CharacterHighlightPicker;
