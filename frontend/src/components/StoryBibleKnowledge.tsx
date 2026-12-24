/**
 * A Story Bible entry's "Who knows this": each character who does, where they
 * learn it, and a warning when they speak of it before then
 * (utils/storyKnowledge).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import Select from './Select';
import type { BibleEntry, Knowing } from '../utils/storyBible';
import {
  firstSpokenOf, isTooSoon, learnedAt, learnedLabel, placeLabel, type KnowledgeScene, type KnowledgeScript,
} from '../utils/storyKnowledge';

interface Props {
  entry: BibleEntry;
  /** The scripts the entry is read against, in order: the series', or the open one for its own entry. */
  scripts: KnowledgeScript[];
  /** Whether the entry is shared, so a record has to say which script it means. */
  shared: boolean;
  /** Characters that can be added. */
  characters: string[];
  editable: boolean;
  /** The stable id of a scene, given one where it can be. */
  sceneUid: (scene: KnowledgeScene) => string | null;
  onChange: (knownBy: Knowing[]) => void;
}

const StoryBibleKnowledge: React.FC<Props> = ({ entry, scripts, shared, characters, editable, sceneUid, onChange }) => {
  const { t } = useTranslation(['story']);
  const known = entry.knownBy ?? [];
  const free = characters.filter((c) => !known.some((k) => k.character === c));

  const pick = (character: string, value: string) => {
    if (value === 'kept') return;
    let next: Knowing = { character };
    if (value !== 'start') {
      const [script, scene] = value.split(':').map((n) => (n ? Number(n) : null));
      const target = scripts[script ?? 0];
      const at = scene === null ? undefined : target.scenes?.[scene];
      const uid = at ? sceneUid(at) : null;
      next = {
        character,
        ...(shared ? { ...(target.id ? { scriptId: target.id } : {}), script: target.title } : {}),
        ...(at ? { ...(uid ? { sceneUid: uid } : {}), number: at.number, heading: at.heading } : {}),
      };
    }
    onChange(known.map((k) => (k.character === character ? next : k)));
  };

  return (
    <>
      <h3>{t('storyBible.knows.title')}</h3>
      {known.length === 0 && <p className="story-bible-none">{t('storyBible.knows.none')}</p>}
      {known.length > 0 && (
        <ul className="story-bible-knows">
          {known.map((k) => {
            const learned = learnedAt(k, scripts);
            // A scene that is gone, or in a script not read here, is no choice of the list's: it is shown as it was.
            const kept = learned.at === 'missing' || (learned.at === 'script' && learned.scene === null && !!k.heading);
            const value = learned.at === 'start' ? 'start' : learned.at === 'missing' || kept ? 'kept' : `${learned.script}:${learned.scene ?? ''}`;
            const spoken = firstSpokenOf(entry, k.character, scripts);
            return (
              <li key={k.character}>
                <span className="story-bible-knows-name">{k.character}</span>
                <Select
                  value={value}
                  disabled={!editable}
                  aria-label={t('storyBible.knows.learns', { name: k.character })}
                  onChange={(e) => pick(k.character, e.target.value)}
                >
                  <option value="start">{t('storyBible.knows.start')}</option>
                  {kept && <option value="kept">{learnedLabel(k, scripts)}</option>}
                  {scripts.map((script, s) => {
                    const scenes = (script.scenes ?? []).map((_, i) => (
                      <option key={`${s}:${i}`} value={`${s}:${i}`}>{placeLabel(scripts, s, i)}</option>
                    ));
                    if (!shared) return scenes;
                    return [
                      <option key={`${s}:`} value={`${s}:`}>{t('storyBible.knows.somewhere', { title: script.title })}</option>,
                      ...scenes,
                    ];
                  })}
                </Select>
                <button
                  type="button"
                  className="story-bible-knows-remove"
                  disabled={!editable}
                  aria-label={t('storyBible.knows.remove', { name: k.character })}
                  onClick={() => onChange(known.filter((x) => x !== k))}
                >
                  <FaTimes />
                </button>
                {spoken && isTooSoon(spoken, learned) && (
                  <span className="story-bible-knows-warning">
                    {t('storyBible.knows.speaksEarly', { name: k.character, place: placeLabel(scripts, spoken.script, spoken.scene) })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {editable && free.length > 0 && (
        <div className="story-bible-chips">
          <Select value="" aria-label={t('storyBible.knows.add')} onChange={(e) => { if (e.target.value) onChange([...known, { character: e.target.value }]); }}>
            <option value="">{t('storyBible.knows.add')}</option>
            {free.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </div>
      )}
    </>
  );
};

export default StoryBibleKnowledge;
