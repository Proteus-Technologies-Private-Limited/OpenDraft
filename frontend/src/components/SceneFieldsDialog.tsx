/**
 * Scene Statuses & Fields: the statuses a scene can have and the fields each
 * scene can fill in, saved with the script (utils/sceneStatus). Opened from
 * Scene Details and the Navigator's filters.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { useEditorStore } from '../stores/editorStore';
import { showToast } from './Toast';
import {
  activeSceneFieldSetup, copyOfDefaults, cleanOptions, moveItem, newSceneField, newSceneStatus,
  sceneFieldName, sceneStatusName, type SceneField, type SceneFieldSetup, type SceneFieldType, type SceneStatus,
} from '../utils/sceneStatus';

interface Props {
  onClose: () => void;
}

const TYPES: SceneFieldType[] = ['text', 'choice', 'character'];

const SceneFieldsDialog: React.FC<Props> = ({ onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const setSetup = useEditorStore((s) => s.setSceneFieldSetup);
  // Names are kept as typed while the dialog is open; the store keeps them trimmed.
  const [draft, setDraft] = useState<SceneFieldSetup>(() => activeSceneFieldSetup(useEditorStore.getState().sceneFieldSetup));
  // Opening the dialog is how a writer starts using statuses: from then on the
  // script shows them (useSceneFieldsInUse), even before anything is changed.
  useEffect(() => {
    if (!useEditorStore.getState().sceneFieldSetup) setSetup(copyOfDefaults());
  }, [setSetup]);
  // A choice field's options as typed, one per line, until the field loses focus.
  const [optionText, setOptionText] = useState<Record<string, string>>({});

  const commit = (next: SceneFieldSetup) => {
    setDraft(next);
    setSetup(next);
  };
  /** Close, keeping choices typed into a field that never lost focus (Escape, a click outside). */
  const close = () => {
    const pending = Object.entries(optionText);
    if (pending.length) {
      setSetup({
        ...draft,
        fields: draft.fields.map((f) => (Object.hasOwn(optionText, f.id) ? { ...f, options: cleanOptions(optionText[f.id].split('\n')) } : f)),
      });
    }
    onClose();
  };
  const restoreDefaults = () => {
    const before = draft;
    const defaults = copyOfDefaults();
    setDraft(defaults);
    setOptionText({});
    setSetup(defaults);
    showToast(t('sceneStatus.restored'), 'info', {
      label: t('sceneStatus.undo'),
      run: () => { setSetup(before); setDraft(before); },
    });
  };
  const editStatus = (id: string, patch: Partial<SceneStatus>) =>
    commit({ ...draft, statuses: draft.statuses.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const editField = (id: string, patch: Partial<SceneField>) =>
    commit({ ...draft, fields: draft.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  const arrows = (index: number, length: number, move: (by: -1 | 1) => void, name: string) => (
    <>
      <button type="button" className="sp-icon-btn" disabled={index === 0} onClick={() => move(-1)}
        title={t('sceneStatus.moveUp', { name })} aria-label={t('sceneStatus.moveUp', { name })}>&#8593;</button>
      <button type="button" className="sp-icon-btn" disabled={index === length - 1} onClick={() => move(1)}
        title={t('sceneStatus.moveDown', { name })} aria-label={t('sceneStatus.moveDown', { name })}>&#8595;</button>
    </>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box scene-fields-dialog" role="dialog" aria-modal="true" aria-labelledby="scene-fields-title"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
        <div className="dialog-header" id="scene-fields-title">{t('sceneStatus.dialogTitle')}</div>
        <div className="dialog-body">
          <p className="scene-fields-intro">{t('sceneStatus.intro')}</p>

          <h3 className="scene-fields-sec">{t('sceneStatus.statuses')}</h3>
          {draft.statuses.length === 0 && <p className="scene-fields-empty">{t('sceneStatus.noStatuses')}</p>}
          {draft.statuses.map((s, i) => {
            const name = sceneStatusName(s) || t('sceneStatus.unnamed');
            return (
              <div key={s.id} className="scene-fields-row">
                <input type="color" className="scene-fields-color" value={s.color}
                  aria-label={t('sceneStatus.colorOf', { name })} title={t('sceneStatus.colorOf', { name })}
                  onChange={(e) => editStatus(s.id, { color: e.target.value })} />
                <input className="sp-input scene-fields-name" value={s.name} placeholder={sceneStatusName({ ...s, name: '' })}
                  aria-label={t('sceneStatus.statusName')} onChange={(e) => editStatus(s.id, { name: e.target.value })} />
                {arrows(i, draft.statuses.length, (by) => commit({ ...draft, statuses: moveItem(draft.statuses, i, by) }), name)}
                <button type="button" className="sp-icon-btn" onClick={() => commit({ ...draft, statuses: draft.statuses.filter((x) => x.id !== s.id) })}
                  title={t('sceneStatus.remove', { name })} aria-label={t('sceneStatus.remove', { name })}>&times;</button>
              </div>
            );
          })}
          <button type="button" className="sp-btn" onClick={() => commit({ ...draft, statuses: [...draft.statuses, newSceneStatus(draft.statuses, t('sceneStatus.newStatus'))] })}>
            {t('sceneStatus.addStatus')}
          </button>

          <h3 className="scene-fields-sec">{t('sceneStatus.fields')}</h3>
          {draft.fields.length === 0 && <p className="scene-fields-empty">{t('sceneStatus.noFields')}</p>}
          {draft.fields.map((f, i) => {
            const name = sceneFieldName(f) || t('sceneStatus.unnamed');
            return (
              <div key={f.id} className="scene-fields-field">
                <div className="scene-fields-row">
                  <input className="sp-input scene-fields-name" value={f.name} placeholder={sceneFieldName({ ...f, name: '' })}
                    aria-label={t('sceneStatus.fieldName')} onChange={(e) => editField(f.id, { name: e.target.value })} />
                  <Select className="sp-select" value={f.type} aria-label={t('sceneStatus.fieldType', { name })}
                    onChange={(e) => editField(f.id, { type: e.target.value as SceneFieldType })}>
                    {TYPES.map((type) => <option key={type} value={type}>{t(`sceneStatus.type.${type}`)}</option>)}
                  </Select>
                  {arrows(i, draft.fields.length, (by) => commit({ ...draft, fields: moveItem(draft.fields, i, by) }), name)}
                  <button type="button" className="sp-icon-btn" onClick={() => commit({ ...draft, fields: draft.fields.filter((x) => x.id !== f.id) })}
                    title={t('sceneStatus.remove', { name })} aria-label={t('sceneStatus.remove', { name })}>&times;</button>
                </div>
                {f.type === 'choice' && (
                  <textarea className="sp-input scene-fields-options" rows={3}
                    value={optionText[f.id] ?? f.options.join('\n')}
                    placeholder={t('sceneStatus.optionsPlaceholder')}
                    aria-label={t('sceneStatus.optionsOf', { name })}
                    onChange={(e) => setOptionText({ ...optionText, [f.id]: e.target.value })}
                    onBlur={() => {
                      const text = optionText[f.id];
                      if (text === undefined) return;
                      editField(f.id, { options: cleanOptions(text.split('\n')) });
                      setOptionText((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== f.id)));
                    }} />
                )}
              </div>
            );
          })}
          <button type="button" className="sp-btn" onClick={() => commit({ ...draft, fields: [...draft.fields, newSceneField(t('sceneStatus.newField'))] })}>
            {t('sceneStatus.addField')}
          </button>
        </div>
        <div className="dialog-footer">
          <button type="button" className="dialog-btn" onClick={restoreDefaults}>{t('sceneStatus.restoreDefaults')}</button>
          <div style={{ flex: 1 }} />
          <button type="button" className="dialog-btn dialog-btn-primary" onClick={close}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SceneFieldsDialog;
