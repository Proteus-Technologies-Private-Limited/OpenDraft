/** What was sent: the draft, its revision colour, whether it was the whole script, the day and a note (utils/distribution). */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { revisionColorLabel } from '../editor/elementLabels';
import { pickerColors, revisionSequenceFor } from '../editor/revisionColors';
import { useEditorStore } from '../stores/editorStore';
import type { SendDetails, SendKind } from '../utils/distribution';
import '../styles/distribution.css';

interface Props {
  value: SendDetails;
  onChange: (patch: Partial<SendDetails>) => void;
  /** Leave out "What was sent", where only complete scripts can be. */
  scriptOnly?: boolean;
}

const SendFields: React.FC<Props> = ({ value, onChange, scriptOnly }) => {
  const { t } = useTranslation(['tools', 'common']);
  const settings = useEditorStore((s) => s.revisionSettings);
  const current = useEditorStore((s) => s.revisionColor);
  const history = useEditorStore((s) => s.revisionHistory);
  const colors = pickerColors(revisionSequenceFor(settings, current, history), [current, value.color, ...history.map((h) => h.color)]);
  return (
    <div className="distribution-fields">
      <label className="distribution-field-wide">{t('distribution.draft')}
        <input value={value.draft} placeholder={t('distribution.draftHint')} onChange={(e) => onChange({ draft: e.target.value })} />
      </label>
      <label>{t('distribution.color')}
        <select value={value.color} onChange={(e) => onChange({ color: e.target.value })}>
          <option value="">{t('common:none')}</option>
          {colors.map((c) => <option key={c.name} value={c.name}>{revisionColorLabel(c.name)}</option>)}
        </select>
      </label>
      {!scriptOnly && (
        <label>{t('distribution.what')}
          <select value={value.kind} onChange={(e) => onChange({ kind: e.target.value as SendKind })}>
            <option value="script">{t('distribution.script')}</option>
            <option value="pages">{t('distribution.pages')}</option>
          </select>
        </label>
      )}
      <label>{t('distribution.date')}
        <input type="date" value={value.date} onChange={(e) => onChange({ date: e.target.value })} />
      </label>
      <label className="distribution-field-wide">{t('distribution.note')}
        <input value={value.note} placeholder={t('distribution.noteHint')} onChange={(e) => onChange({ note: e.target.value })} />
      </label>
    </div>
  );
};

export default SendFields;
