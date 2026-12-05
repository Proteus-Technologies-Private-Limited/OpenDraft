/**
 * Choose where each act opens before any marker is inserted.
 *
 * Used by the format-change confirmation (FormatChangeDialog). The plan it edits comes from
 * `defaultActPlan`; acts open on scene headings only, and the first always
 * opens at the top of the script.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import Select from './Select';
import { addActToPlan, validateActPlan } from '../utils/actStructure';
import type { ActOutline, ActPlanEntry, ScriptScenes } from '../utils/actStructure';

interface ActStructureEditorProps {
  outline: ActOutline;
  script: ScriptScenes;
  plan: ActPlanEntry[];
  onChange: (plan: ActPlanEntry[]) => void;
  disabled?: boolean;
}

const ActStructureEditor: React.FC<ActStructureEditorProps> = ({ outline, script, plan, onChange, disabled }) => {
  const { t } = useTranslation(['templates', 'common']);
  const problem = validateActPlan(plan);
  const sceneCount = script.scenes.length;

  const update = (index: number, patch: Partial<ActPlanEntry>) => {
    onChange(plan.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  };

  const remove = (index: number) => {
    onChange(plan.filter((_, i) => i !== index));
  };

  // Null when the acts already take every scene they can.
  const withAnotherAct = addActToPlan(outline, plan, sceneCount);
  const add = () => {
    if (withAnotherAct) onChange(withAnotherAct);
  };

  return (
    <div className="act-structure-editor">
      {sceneCount === 0 && <p className="template-conflict-section-desc">{t('acts.noScenes')}</p>}
      {plan.map((entry, i) => (
        <div key={i} className="act-structure-row">
          <input
            className="dialog-input act-structure-name"
            type="text"
            value={entry.name}
            disabled={disabled}
            aria-label={t('acts.nameLabel', { n: i + 1 })}
            onChange={(e) => update(i, { name: e.target.value })}
          />
          {i === 0 ? (
            <span className="act-structure-start act-structure-start-fixed">{t('acts.startOfScript')}</span>
          ) : (
            <Select
              className="dialog-input act-structure-start"
              value={String(entry.startScene)}
              disabled={disabled}
              aria-label={t('acts.startsAtLabel', { name: entry.name })}
              onChange={(e) => update(i, { startScene: Number(e.target.value) })}
            >
              {script.scenes.map((scene, s) => (
                <option key={s} value={s}>
                  {t('acts.sceneOption', { n: s + 1, heading: scene.heading, page: scene.startPage })}
                </option>
              ))}
            </Select>
          )}
          {i > 0 && (
            <button
              type="button"
              className="dialog-btn dialog-btn-sm"
              disabled={disabled}
              aria-label={t('acts.removeLabel', { name: entry.name })}
              title={t('acts.removeLabel', { name: entry.name })}
              onClick={() => remove(i)}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <div className="act-structure-footer">
        <button
          type="button"
          className="dialog-btn dialog-btn-sm"
          disabled={disabled || !withAnotherAct}
          onClick={add}
        >
          {t('acts.add')}
        </button>
        {problem && problem !== 'empty' ? (
          <span className="act-structure-problem" role="alert">
            {problem === 'unnamed' ? t('acts.problemUnnamed') : t('acts.problemOrder')}
          </span>
        ) : !withAnotherAct && !disabled && (
          // Say why Add Act is greyed out rather than leave it looking broken.
          <span className="act-structure-note">{t('acts.noRoom')}</span>
        )}
      </div>
    </div>
  );
};

export default ActStructureEditor;
