/** The two characters the Character Voices report compares, shown above it (utils/characterVoicesReport). */
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { voicePair, voiceSpeakers } from '../utils/characterVoicesReport';

interface Props {
  doc: JSONContent;
  value: string[] | undefined;
  onChange: (pair: string[]) => void;
}

const VoicePairPicker: React.FC<Props> = ({ doc, value, onChange }) => {
  const { t } = useTranslation(['messages']);
  const speakers = useMemo(() => voiceSpeakers(doc), [doc]);
  const pair = voicePair(speakers, value);
  if (pair.length < 2) return null;
  const labels = [t('reports.characterVoices.first'), t('reports.characterVoices.second')];
  return (
    <div className="voice-pair">
      {pair.map((name, i) => (
        <label key={i} className="reports-part">
          <span>{labels[i]}</span>
          <select
            value={name}
            onChange={(e) => {
              const other = pair[1 - i];
              // Choosing the other one swaps them.
              const next = e.target.value === other ? [other, name] : [e.target.value, other];
              onChange(i === 0 ? next : next.reverse());
            }}
          >
            {speakers.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      ))}
    </div>
  );
};

export default VoicePairPicker;
