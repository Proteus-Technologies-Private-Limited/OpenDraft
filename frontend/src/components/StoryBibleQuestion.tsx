/**
 * A story question's own part of its Story Bible entry: the working answer,
 * the lock that settles it, and the scenes that raise it, hint at it or
 * answer it (utils/storyQuestions).
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import Select from './Select';
import { QUESTION_PARTS, withDetail, type BibleEntry, type QuestionPart, type QuestionScene } from '../utils/storyBible';
import { learnedLabel, type KnowledgeScene, type KnowledgeScript } from '../utils/storyKnowledge';
import { placedScenes, questionChecks, sceneChoices, sceneRefOf } from '../utils/storyQuestions';

interface Props {
  entry: BibleEntry;
  /** The scripts the entry is read against, in order: the series', or the open one for its own entry. */
  scripts: KnowledgeScript[];
  /** Whether the entry is shared, so a scene has to say which script it is in. */
  shared: boolean;
  editable: boolean;
  /** The stable id of a scene, given one where it can be. */
  sceneUid: (scene: KnowledgeScene) => string | null;
  onEdit: (to: (entry: BibleEntry) => BibleEntry) => void;
  /** Go to a scene of the open script, where there is one. */
  onGoTo?: (nodeIndex: number) => void;
}

const StoryBibleQuestion: React.FC<Props> = ({ entry, scripts, shared, editable, sceneUid, onEdit, onGoTo }) => {
  const { t } = useTranslation(['story']);
  const locked = !!entry.answerLocked;
  // What is typed is saved on leaving the field, but can be locked straight away.
  const [hasAnswer, setHasAnswer] = useState(!!entry.details?.answer);
  const placed = placedScenes(entry, scripts);
  const checks = questionChecks(entry, placed);
  // A scene of a script that was not read here is known only by its heading, so it is no choice of the list's.
  const taken = new Set(placed.map(({ scene, at }) => (at.at === 'script' && (at.scene !== null || !scene.heading) ? `${at.script}:${at.scene ?? ''}` : '')));
  const free = sceneChoices(scripts, shared).filter((c) => !taken.has(c.value));

  const setScenes = (to: (scenes: QuestionScene[]) => QuestionScene[]) => onEdit((e) => {
    const scenes = to(e.questionScenes ?? []);
    return { ...e, questionScenes: scenes.length ? scenes : undefined };
  });
  const add = (value: string) => {
    const part: QuestionPart = placed.some((p) => p.scene.part === 'raised') ? 'clue' : 'raised';
    const scene = { part, ...sceneRefOf(value, scripts, shared, sceneUid) };
    setScenes((scenes) => [...scenes, scene]);
  };
  // The list is read afresh for each change, so a scene is found by what it says.
  const same = (a: QuestionScene, b: QuestionScene) => JSON.stringify(a) === JSON.stringify(b);

  return (
    <>
      <div className="story-bible-fields">
        <label>
          <span>{t('storyBible.fields.answer')}</span>
          <textarea
            className="dialog-input story-bible-description"
            defaultValue={entry.details?.answer ?? ''}
            rows={3}
            readOnly={!editable || locked}
            onChange={(e) => setHasAnswer(!!e.target.value.trim())}
            onBlur={(e) => { const text = e.target.value; onEdit((x) => withDetail(x, 'answer', text)); }}
          />
        </label>
      </div>
      <label className="story-bible-lock">
        <input
          type="checkbox"
          checked={locked}
          disabled={!editable || (!locked && !hasAnswer)}
          onChange={(e) => { const on = e.target.checked; onEdit((x) => ({ ...x, answerLocked: on || undefined })); }}
        />
        {t('storyBible.question.lock')}
      </label>

      <h3>{t('storyBible.question.scenes')}</h3>
      {placed.length === 0 && <p className="story-bible-none">{t('storyBible.question.noScenes')}</p>}
      {placed.length > 0 && (
        <ul className="story-bible-knows story-bible-question-scenes">
          {placed.map(({ scene, at }, i) => {
            const place = learnedLabel(scene, scripts);
            const node = at.at === 'script' && at.scene !== null ? scripts[at.script].scenes?.[at.scene].nodeIndex : undefined;
            return (
              <li key={i}>
                <Select
                  value={scene.part}
                  disabled={!editable}
                  aria-label={t('storyBible.question.part', { place })}
                  onChange={(e) => {
                    const part = e.target.value as QuestionPart;
                    setScenes((scenes) => scenes.map((s) => (same(s, scene) ? { ...s, part } : s)));
                  }}
                >
                  {QUESTION_PARTS.map((part) => <option key={part} value={part}>{t(`storyBible.question.parts.${part}`)}</option>)}
                </Select>
                {onGoTo && node !== undefined
                  ? <button type="button" className="story-bible-question-place" onClick={() => onGoTo(node)}>{place}</button>
                  : <span className="story-bible-question-place">{place}</span>}
                <button
                  type="button"
                  className="story-bible-knows-remove"
                  disabled={!editable}
                  aria-label={t('storyBible.knows.remove', { name: place })}
                  onClick={() => setScenes((scenes) => scenes.filter((s) => !same(s, scene)))}
                >
                  <FaTimes />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {checks.map((check) => check !== 'gone' && (
        <p key={check} className="story-bible-knows-warning story-bible-question-check">{t(`storyBible.question.checks.${check}`)}</p>
      ))}
      {editable && free.length > 0 && (
        <div className="story-bible-links">
          <Select value="" aria-label={t('storyBible.question.addScene')} onChange={(e) => { if (e.target.value) add(e.target.value); }}>
            <option value="">{t('storyBible.question.addScene')}</option>
            {free.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </Select>
        </div>
      )}
    </>
  );
};

export default StoryBibleQuestion;
