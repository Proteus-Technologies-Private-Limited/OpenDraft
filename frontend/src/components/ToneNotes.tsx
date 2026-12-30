/**
 * What the writer wants the director to know about a scene, as Scene Details
 * edits it: what matters, the tone, and what not to lose. The Tone Meeting
 * report (utils/toneMeetingReport) puts every scene's notes in one document.
 */
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DraftText } from './StoryPanelParts';
import { TONE_NOTE_KINDS, withToneNote, type SceneDetails, type ToneNoteKind } from '../utils/sceneDetails';

interface Props {
  /** The id of the scene shown, if it has one yet. */
  sceneUid: string | null;
  details: SceneDetails;
  /** The writer entered a note: the id of the scene shown, to save it to. */
  onStart: () => string | null;
  onChange: (sceneUid: string, change: (d: SceneDetails) => SceneDetails) => void;
  /** False in a read-only script and while suggesting: notes show, nothing changes. */
  canEdit: boolean;
}

const ToneNotes: React.FC<Props> = ({ sceneUid, details, onStart, onChange, canEdit }) => {
  const { t } = useTranslation(['story']);
  // Kept from scene to scene, so the writer can go through the script filling them in.
  const [open, setOpen] = useState(false);
  // The scene the writer is typing about. Another one can be showing by the time
  // the note is saved: the panel follows the cursor, and scenes come and go.
  const typedIn = useRef<string | null>(null);

  const start = () => {
    if (!canEdit) return;
    typedIn.current = onStart();
    // Clearing the last note must not close the section under the writer.
    setOpen(true);
  };
  const save = (kind: ToneNoteKind, value: string): boolean => {
    const uid = typedIn.current;
    if (!uid) return false;
    onChange(uid, (d) => withToneNote(d, kind, value));
    // False puts the shown scene's own note back in the field.
    return uid === sceneUid;
  };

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
        const id = `sd-tone-${kind}`;
        return (
          <div key={kind} className="sp-field" onFocus={start}>
            <label className="sp-label" htmlFor={id}>{t(`sceneDetails.toneNotes.${kind}`)}</label>
            <DraftText
              id={id}
              className="sp-tone-note"
              multiline
              value={details.toneNotes?.[kind] ?? ''}
              placeholder={canEdit ? t(`sceneDetails.toneNotes.${kind}Placeholder`) : undefined}
              onCommit={(v) => save(kind, v)}
              disabled={!canEdit}
            />
          </div>
        );
      })}
    </>
  );
};

export default ToneNotes;
