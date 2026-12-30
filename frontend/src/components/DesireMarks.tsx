/**
 * Buttons marking which of a character's want, need and contradiction a scene
 * tests. Only what the profile fills in is offered, so nothing shows for a
 * character without any. Used by Character Arcs, the profile's Scenes tab and
 * Scene Details.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { CharacterProfile } from '../stores/editorStore';
import { shownDesires } from '../utils/characterArcs';
import type { DesireKind } from '../utils/sceneDetails';

interface Props {
  character: string;
  profile: CharacterProfile | undefined;
  /** The scene's number, for screen readers. */
  scene: string | number;
  marked: readonly DesireKind[];
  onToggle: (kind: DesireKind, on: boolean) => void;
  disabled?: boolean;
}

const DesireMarks: React.FC<Props> = ({ character, profile, scene, marked, onToggle, disabled }) => {
  const { t } = useTranslation('story');
  const kinds = shownDesires(profile, marked);
  if (!kinds.length) return null;
  return (
    <span className="desire-marks" role="group" aria-label={t('characters.desire.marksLabel', { character, scene })}>
      {kinds.map((kind) => {
        const on = marked.includes(kind);
        return (
          <button
            key={kind}
            type="button"
            className={`desire-mark${on ? ' on' : ''}`}
            aria-pressed={on}
            disabled={disabled}
            title={profile?.[kind] || undefined}
            onClick={() => onToggle(kind, !on)}
          >
            {t(`characters.desire.${kind}`)}
          </button>
        );
      })}
    </span>
  );
};

export default DesireMarks;
