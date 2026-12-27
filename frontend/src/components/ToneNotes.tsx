/**
 * What the writer wants the director to know about a scene, as Scene Details
 * edits it: what matters, the tone, and what not to lose. The Tone Meeting
 * report (utils/toneMeetingReport) puts every scene's notes in one document.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DraftText } from './StoryPanelParts';
import { TONE_NOTE_KINDS, withToneNote, type SceneDetails } from '../utils/sceneDetails';

interface Props {
  /** Tells the fields of one scene from another's. */
  sceneKey: string | number;
  details: SceneDetails;
  onChange: (change: (d: SceneDetails) => SceneDetails) => void;
  /** False in a read-only script and while suggesting: notes show, nothing changes. */
  canEdit: boolean;
}

const ToneNotes: React.FC<Props> = ({ sceneKey, details, onChange, canEdit }) => {
  const { t } = useTranslation(['story']);
  // Kept from scene to scene, so the writer can go through the script filling them in.
  const [open, setOpen] = useState(false);

  if (!details.toneNotes && !(open && canEdit)) {
    return canEdit ? (
      <div className="sp-field">
        <button type="button" className="sp-link sp-note" onClick={() => setOpen(true)}>{t('sceneDetails.toneNotes.add')}</button>
      </div>
    ) : null;
  }

  return (
    <>
      <div className="sp-sec">{t('sceneDetails.toneNotes.title')}</div>
      {TONE_NOTE_KINDS.map((kind) => {
        const id = `sd-tone-${kind}-${sceneKey}`;
        return (
          <div key={id} className="sp-field">
            <label className="sp-label" htmlFor={id}>{t(`sceneDetails.toneNotes.${kind}`)}</label>
            <DraftText
              id={id}
              className="sp-tone-note"
              multiline
              value={details.toneNotes?.[kind] ?? ''}
              placeholder={canEdit ? t(`sceneDetails.toneNotes.${kind}Placeholder`) : undefined}
              onCommit={(v) => onChange((d) => withToneNote(d, kind, v))}
              disabled={!canEdit}
            />
          </div>
        );
      })}
    </>
  );
};

export default ToneNotes;
