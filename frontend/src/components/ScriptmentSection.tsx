/**
 * The part of FormatChangeDialog a scriptment gets when it becomes a script:
 * whose lines in the prose turn into dialogue, and what happens to the prose
 * (utils/scriptment).
 */
import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProseBecomes, RunOnSpeaker } from '../utils/scriptment';

interface Props {
  speakers: readonly RunOnSpeaker[];
  leftOut: ReadonlySet<string>;
  onLeftOut: (names: ReadonlySet<string>) => void;
  prose: ProseBecomes;
  onProse: (prose: ProseBecomes) => void;
  /** Whether the script's notes that do not print go into Final Draft files. */
  notesInFdx: boolean;
  onNotesInFdx: (include: boolean) => void;
}

const ScriptmentSection: React.FC<Props> = ({ speakers, leftOut, onLeftOut, prose, onProse, notesInFdx, onNotesInFdx }) => {
  const { t } = useTranslation(['templates', 'format', 'editor']);
  const id = useId();
  const toggle = (name: string) => {
    const next = new Set(leftOut);
    if (!next.delete(name)) next.add(name);
    onLeftOut(next);
  };
  return (
    <>
      <div className="template-conflict-section" role="group" aria-labelledby={`${id}-speech`}>
        <h4 id={`${id}-speech`}>{t('scriptment.speechTitle')}</h4>
        <p className="template-conflict-section-desc">
          {speakers.length > 0 ? t('scriptment.speechDesc') : t('scriptment.speechNone')}
        </p>
        {speakers.length > 0 && (
          <div className="scriptment-speakers">
            {speakers.map(({ name, lines }) => (
              <label key={name} className="template-conflict-checkbox">
                <input type="checkbox" checked={!leftOut.has(name)} onChange={() => toggle(name)} />
                <span><bdi>{name}</bdi> <span className="template-conflict-count">{lines}</span></span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="template-conflict-section" role="radiogroup" aria-labelledby={`${id}-prose`}>
        <h4 id={`${id}-prose`}>{t('scriptment.proseTitle')}</h4>
        {(['action', 'note'] as const).map((choice) => (
          <label key={choice} className="template-conflict-checkbox format-change-toggle">
            <input type="radio" name={`${id}-prose`} checked={prose === choice} onChange={() => onProse(choice)} />
            <span>{choice === 'action' ? t('scriptment.proseAction') : t('scriptment.proseNote')}</span>
          </label>
        ))}
        {prose === 'note' && (
          <>
            <label className="template-conflict-checkbox format-change-toggle">
              <input type="checkbox" checked={notesInFdx} onChange={(e) => onNotesInFdx(e.target.checked)} />
              <span>{t('format:footnote.nonPrintingInFdx')}</span>
            </label>
            <p className="template-conflict-section-desc">
              {t('format:footnote.nonPrintingInFdxHint', { element: t('editor:elements.note') })}
            </p>
          </>
        )}
      </div>
    </>
  );
};

export default ScriptmentSection;
