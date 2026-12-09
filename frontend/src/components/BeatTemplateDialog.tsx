/**
 * Beat Board → Templates…: start the board from a story structure
 * (utils/beatTemplates). The chosen template's acts are added after the
 * columns already on the board, as one step Undo takes back.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { useEditorStore } from '../stores/editorStore';
import { STRUCTURE_TEMPLATES, addTemplate } from '../utils/beatTemplates';
import { showToast } from './Toast';

export const BeatTemplateDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useTranslation(['story', 'common', 'menu']);
  const [chosen, setChosen] = useState(STRUCTURE_TEMPLATES[0].id);
  const hasColumns = useEditorStore((s) => s.beatColumns.length > 0);
  const template = STRUCTURE_TEMPLATES.find((tpl) => tpl.id === chosen)!;
  const text = (key: string, options?: { n?: number }) => t(key as 'beatTemplates.title', options);

  const apply = () => {
    const store = useEditorStore.getState();
    store.setBeatBoard(addTemplate(template, store, text));
    onClose();
    showToast(t('beatTemplates.added', { name: text(`beatTemplates.template.${template.id}.name`) }), 'info',
      { label: t('menu:edit.undo'), run: () => useEditorStore.getState().beatUndo() });
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box beat-template-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="beat-template-title">
        <div className="dialog-header" id="beat-template-title">{t('beatTemplates.title')}</div>
        <div className="dialog-body beat-template-body">
          <fieldset className="beat-template-list">
            <legend>{t('beatTemplates.choose')}</legend>
            {STRUCTURE_TEMPLATES.map((tpl) => (
              <label key={tpl.id} className={`beat-template-option${tpl.id === chosen ? ' beat-template-option-on' : ''}`}>
                <input type="radio" name="beat-template" checked={tpl.id === chosen} onChange={() => setChosen(tpl.id)} />
                <span>
                  <strong>{text(`beatTemplates.template.${tpl.id}.name`)}</strong>
                  <span className="beat-template-hint">{text(`beatTemplates.template.${tpl.id}.hint`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="beat-template-preview" aria-live="polite">
            {template.columns.map((column, i) => (
              <div key={i} className="beat-template-preview-column">
                <div className="beat-template-preview-title">{text(`beatTemplates.column.${column.key}`)}</div>
                <ol>
                  {column.beats.map((beat) => (
                    <li key={beat.key} title={text(`beatTemplates.beat.${beat.key}.text`)}>
                      {text(`beatTemplates.beat.${beat.n ? 'sequence' : beat.key}.title`, { n: beat.n })}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
          {hasColumns && <p className="beat-template-note">{t('beatTemplates.addedAfter')}</p>}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button className="dialog-primary" onClick={apply}>{t('beatTemplates.add')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};
