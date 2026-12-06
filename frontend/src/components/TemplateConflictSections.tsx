/**
 * Template conflict choices, shown inside the format-change confirmation
 * (FormatChangeDialog) when the new format meets a script that has:
 * 1. Element types the format disables — the writer picks replacements
 * 2. Inline marks that conflict with locked formatting — the writer can strip them
 *
 * Controlled: the dialog owns the conflicts and applies them on confirm.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TemplateConflicts } from '../utils/templateConflicts';
import Select from './Select';

interface TemplateConflictSectionsProps {
  conflicts: TemplateConflicts;
  enabledElements: Array<{ id: string; label: string }>;
  onChange: (conflicts: TemplateConflicts) => void;
  disabled?: boolean;
}

const TemplateConflictSections: React.FC<TemplateConflictSectionsProps> = ({
  conflicts,
  enabledElements,
  onChange,
  disabled,
}) => {
  const { t } = useTranslation(['templates', 'common']);
  const { disabledElements, formattingViolations } = conflicts;

  const updateReplacement = (index: number, replacementType: string) => {
    onChange({
      ...conflicts,
      disabledElements: disabledElements.map((c, i) => (i === index ? { ...c, replacementType } : c)),
    });
  };

  const toggleReformat = (index: number) => {
    onChange({
      ...conflicts,
      formattingViolations: formattingViolations.map((v, i) => (i === index ? { ...v, shouldReformat: !v.shouldReformat } : v)),
    });
  };

  return (
    <>
      {/* Disabled Element Types */}
      {disabledElements.length > 0 && (
        <div className="template-conflict-section">
          <h4>{t('conflict.disabled.title')}</h4>
          <p className="template-conflict-section-desc">
            {t('conflict.disabled.desc')}
          </p>
          {disabledElements.map((c, i) => (
            <div key={c.elementType} className="template-conflict-item">
              <div className="template-conflict-item-info">
                <span className="template-conflict-count">{c.nodeCount}</span>
                <span className="template-conflict-item-label">
                  {t('conflict.elementCount', { label: c.elementLabel, count: c.nodeCount })}
                </span>
              </div>
              <div className="template-conflict-item-action">
                <label>{t('conflict.replaceWith')}</label>
                <Select
                  className="dialog-input template-conflict-select"
                  value={c.replacementType}
                  disabled={disabled}
                  onChange={(e) => updateReplacement(i, e.target.value)}
                >
                  {enabledElements.map((el) => (
                    <option key={el.id} value={el.id}>{el.label}</option>
                  ))}
                </Select>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Formatting Violations */}
      {formattingViolations.length > 0 && (
        <div className="template-conflict-section">
          <h4>{t('conflict.formatting.title')}</h4>
          <p className="template-conflict-section-desc">
            {t('conflict.formatting.desc')}
          </p>
          {formattingViolations.map((v, i) => (
            <div key={v.elementType} className="template-conflict-item">
              <label className="template-conflict-checkbox">
                <input
                  type="checkbox"
                  checked={v.shouldReformat}
                  disabled={disabled}
                  onChange={() => toggleReformat(i)}
                />
                <div>
                  <span className="template-conflict-item-label">
                    {v.elementLabel}
                  </span>
                  <span className="template-conflict-detail">
                    {t('conflict.formatting.detail', { count: v.nodeCount, marks: v.conflictingMarks.join(', ') })}
                  </span>
                </div>
              </label>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

export default TemplateConflictSections;
