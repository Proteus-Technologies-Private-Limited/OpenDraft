/**
 * A scene's status and its scene fields (utils/sceneStatus), as Scene Details
 * edits them, with the way to the dialog that sets up the lists.
 */
import React, { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import Select from './Select';
import { DraftText } from './StoryPanelParts';
import SceneFieldsDialog from './SceneFieldsDialog';
import WriterSplitDialog from './WriterSplitDialog';
import { useEditorStore } from '../stores/editorStore';
import { sceneFieldValue, withSceneField, withSceneStatus, type SceneDetails } from '../utils/sceneDetails';
import { activeSceneFieldSetup, sceneFieldName, sceneStatusName, statusById } from '../utils/sceneStatus';

interface Props {
  editor: Editor | null;
  /** Tells the fields of one scene from another's. */
  sceneKey: string | number;
  details: SceneDetails;
  onChange: (change: (d: SceneDetails) => SceneDetails) => void;
  /** False in a read-only script, for a viewer and while suggesting: values show, nothing changes. */
  canEdit: boolean;
  /** Whether the script uses statuses and fields (utils/sceneStatus sceneFieldsInUse). */
  inUse: boolean;
}

const SceneStatusFields: React.FC<Props> = ({ editor, sceneKey, details, onChange, canEdit, inUse }) => {
  const { t } = useTranslation(['story', 'common']);
  const setup = activeSceneFieldSetup(useEditorStore((s) => s.sceneFieldSetup));
  const characters = useEditorStore((s) => s.characters);
  const [editing, setEditing] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const status = statusById(setup, details.status);

  // A script that has never used statuses keeps the panel as it was, with only the way in.
  const fields = !inUse ? canEdit && (
    <div className="sp-field">
      <button type="button" className="sp-link sp-note" onClick={() => setEditing(true)}>{t('sceneStatus.edit')}</button>
    </div>
  ) : (
    <>
      <div className="sp-field">
        <div className="sp-label-row">
          <label className="sp-label" htmlFor={`sd-status-${sceneKey}`}>{t('sceneStatus.status')}</label>
          {canEdit && <button type="button" className="sp-link sp-note" onClick={() => setEditing(true)}>{t('sceneStatus.edit')}</button>}
        </div>
        <div className="sp-status-row">
          <span className="sp-status-dot" style={status ? { background: status.color } : undefined} aria-hidden="true" />
          <Select
            id={`sd-status-${sceneKey}`}
            className="sp-select"
            value={status?.id ?? ''}
            disabled={!canEdit}
            onChange={(e) => onChange((d) => withSceneStatus(d, e.target.value))}
          >
            <option value="">{t('sceneStatus.none')}</option>
            {setup.statuses.map((s) => <option key={s.id} value={s.id}>{sceneStatusName(s) || t('sceneStatus.unnamed')}</option>)}
          </Select>
        </div>
      </div>
      {setup.fields.map((f) => {
        const id = `sd-field-${sceneKey}-${f.id}`;
        const value = sceneFieldValue(details.fields, f.id);
        const set = (v: string) => onChange((d) => withSceneField(d, f.id, v));
        const choices = f.type === 'choice' ? f.options : f.type === 'character' ? characters : [];
        return (
          <div key={f.id} className="sp-field">
            <label className="sp-label" htmlFor={id}>{sceneFieldName(f) || t('sceneStatus.unnamed')}</label>
            {f.type === 'text' ? (
              <DraftText id={id} value={value} onCommit={set} disabled={!canEdit} />
            ) : (
              <Select id={id} className="sp-select" value={value} disabled={!canEdit} onChange={(e) => set(e.target.value)}>
                <option value="">{t('sceneStatus.none')}</option>
                {/* A value no longer offered (a renamed choice, a cut character) still shows. */}
                {value && !choices.includes(value) && <option value={value}>{value}</option>}
                {choices.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            )}
          </div>
        );
      })}
    </>
  );

  // The dialogs keep one place whether or not fields are in use: adding the
  // first writer or status changes that, and must not start the dialog over.
  return (
    <>
      {fields}
      {canEdit && editor && (
        <div className="sp-field">
          <button type="button" className="sp-link sp-note" onClick={() => setSplitting(true)}>{t('writerSplit.open')}</button>
        </div>
      )}
      {splitting && canEdit && editor && <WriterSplitDialog editor={editor} onClose={() => setSplitting(false)} />}
      {editing && canEdit && <SceneFieldsDialog onClose={() => setEditing(false)} />}
    </>
  );
};

export default SceneStatusFields;
