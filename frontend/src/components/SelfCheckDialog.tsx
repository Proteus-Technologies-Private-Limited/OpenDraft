/**
 * Tools → Analytics → Self-Check…
 *
 * Questions a reader is likely to ask, answered by the writer for each draft,
 * with notes and the scenes that show it, and read beside an earlier draft's
 * answers. Kept in the script; see utils/selfCheck.
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { docJSON, useEditorDoc } from '../hooks/useEditorTransactions';
import { pluginRegistry } from '../plugins/registry';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { formatDate } from '../i18n/format';
import { ensureSceneUid } from '../utils/beatScenes';
import { confirmAction } from '../utils/confirmAction';
import { topLevelPos } from '../utils/nodeText';
import { parseCoverageDate } from '../utils/scriptCoverage';
import {
  SELF_CHECK_ANSWERS, SELF_CHECK_AREAS, SELF_CHECK_FILTERS, SELF_CHECK_KEY, SELF_CHECK_QUESTIONS, SELF_CHECK_TOTAL,
  answerChanged, filterQuestions, newSelfCheck, readSelfChecks, selfChecksValue, withEntry,
  type SelfCheckDraft, type SelfCheckEntry, type SelfCheckFilter, type SelfCheckQuestion,
} from '../utils/selfCheck';
import type { SceneRef } from '../utils/storyBible';
import { knowledgeScenes, learnedAt, learnedLabel, type KnowledgeScene, type KnowledgeScript } from '../utils/storyKnowledge';
import { sceneChoices, sceneRefOf } from '../utils/storyQuestions';
import { goToPosition } from '../utils/storyPanels';
import '../styles/selfCheck.css';

interface Props {
  editor: Editor;
  onClose: () => void;
}

const readChecks = () => readSelfChecks(usePluginDataStore.getState().data[SELF_CHECK_KEY]);

const SelfCheckDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'story', 'common']);
  const doc = useEditorDoc(editor);
  const raw = usePluginDataStore((s) => s.data[SELF_CHECK_KEY]);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const readOnly = !editor.isEditable;
  const editable = !readOnly && !suggesting;

  // Shown until there is something to keep: opening the dialog changes nothing in the script.
  const [first] = useState(() => newSelfCheck(t('selfCheck.draftNumber', { number: 1 })));
  const drafts = useMemo(() => {
    const kept = readSelfChecks(raw);
    return kept.length ? kept : [first];
  }, [raw, first]);
  const [draftId, setDraftId] = useState<string | null>(null);
  const index = Math.max(0, drafts.findIndex((d) => d.id === (draftId ?? drafts[drafts.length - 1].id)));
  const draft = drafts[index];
  // Beside the draft before it, until the writer picks another or none ('').
  const [otherId, setOtherId] = useState<string | null>(null);
  const other = (otherId === null ? drafts[index - 1] : drafts.find((d) => d.id === otherId && d !== draft)) ?? null;

  const [filter, setFilter] = useState<SelfCheckFilter>('all');
  // Which questions a filter shows is settled when it is chosen, so one does not vanish as it is answered.
  const [shown, setShown] = useState(() => filterQuestions('all', draft, other));
  const comparison = `${draft.id} ${other?.id ?? ''}`;
  useEffect(() => {
    setFilter('all');
    setShown(filterQuestions('all', draft, other));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of drafts starts the list again
  }, [comparison]);

  const scripts = useMemo<KnowledgeScript[]>(() => [{ title: '', scenes: doc ? knowledgeScenes(docJSON(doc)) : [] }], [doc]);
  const choices = useMemo(() => sceneChoices(scripts, false), [scripts]);

  // Read afresh for every change: leaving a note saves it just before the click that did so.
  const change = (to: (list: SelfCheckDraft[]) => SelfCheckDraft[]): boolean => {
    if (editor.isDestroyed || !editor.isEditable || useSuggestModeStore.getState().suggesting) return false;
    const kept = readChecks();
    const before = kept.length ? kept : [first];
    const next = to(before);
    if (JSON.stringify(next) === JSON.stringify(before)) return true;
    try {
      pluginRegistry.setDocumentData(SELF_CHECK_KEY, selfChecksValue(next));
      return true;
    } catch (err) {
      console.error('[self-check] could not save', err);
      showToast(t('selfCheck.saveFailed'), 'error');
      return false;
    }
  };
  const changeDraft = (to: (d: SelfCheckDraft) => SelfCheckDraft) => change((list) => list.map((d) => (d.id === draft.id ? to(d) : d)));
  const changeEntry = (question: SelfCheckQuestion, to: (entry: SelfCheckEntry) => SelfCheckEntry) =>
    changeDraft((d) => withEntry(d, question, to));

  // A note is saved on leaving it, and closing with the keyboard doesn't leave it.
  const close = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
  };
  const startDraft = () => {
    const next = newSelfCheck(t('selfCheck.draftNumber', { number: drafts.length + 1 }));
    if (!change((list) => [...list, next])) return;
    setDraftId(next.id);
    setOtherId(null);
  };
  const removeDraft = async () => {
    if (!(await confirmAction(t('selfCheck.deleteConfirm', { draft: draft.name })))) return;
    if (!change((list) => list.filter((d) => d.id !== draft.id))) return;
    setDraftId(null);
    setOtherId(null);
  };

  const sceneUid = (scene: KnowledgeScene): string | null => {
    const pos = topLevelPos(editor.state.doc, scene.nodeIndex);
    const given = pos === null ? null : ensureSceneUid(editor.state, pos);
    if (given?.tr) editor.view.dispatch(given.tr);
    return given?.uid ?? null;
  };
  const addScene = (question: SelfCheckQuestion, value: string) => {
    if (!editable) return;
    const scene = sceneRefOf(value, scripts, false, sceneUid);
    changeEntry(question, (e) => ({ ...e, scenes: [...(e.scenes ?? []), scene] }));
  };
  const removeScene = (question: SelfCheckQuestion, scene: SceneRef) => {
    const json = JSON.stringify(scene);
    changeEntry(question, (e) => ({ ...e, scenes: e.scenes?.filter((s) => JSON.stringify(s) !== json) }));
  };
  const goTo = (nodeIndex: number) => {
    const pos = topLevelPos(editor.state.doc, nodeIndex);
    if (pos === null) return;
    close();
    goToPosition(editor, pos + 1);
  };

  const draftLabel = (d: SelfCheckDraft) => {
    const date = parseCoverageDate(d.date);
    return [d.name, date && formatDate(date, { dateStyle: 'medium' })].filter(Boolean).join(' · ');
  };
  const answerLabel = (entry: SelfCheckEntry | undefined) => (entry?.answer ? t(`selfCheck.answer.${entry.answer}`) : t('selfCheck.noAnswer'));

  const renderQuestion = (question: SelfCheckQuestion) => {
    const entry = draft.entries[question] ?? {};
    const before = other?.entries[question];
    const id = `self-check-${question}`;
    const placed = (entry.scenes ?? []).map((scene) => ({ scene, at: learnedAt(scene, scripts) }));
    const taken = new Set(placed.map(({ at }) => (at.at === 'script' ? `${at.script}:${at.scene ?? ''}` : '')));
    const free = choices.filter((c) => !taken.has(c.value));
    return (
      <li key={question} className="self-check-question">
        <p id={id}>{t(`selfCheck.question.${question}`)}</p>
        <div className="self-check-answers" role="group" aria-labelledby={id}>
          {SELF_CHECK_ANSWERS.map((answer) => (
            <button key={answer} type="button" aria-pressed={entry.answer === answer} disabled={!editable}
              onClick={() => changeEntry(question, (e) => ({ ...e, answer: e.answer === answer ? undefined : answer }))}>
              {t(`selfCheck.answer.${answer}`)}
            </button>
          ))}
        </div>
        {other && (
          <p className="self-check-before">
            {t('selfCheck.before', { draft: other.name, answer: answerLabel(before) })}
            {answerChanged(draft, other, question) && <strong>{t('selfCheck.changed')}</strong>}
            {before?.note && <span dir="auto">{before.note}</span>}
          </p>
        )}
        <textarea key={draft.id} className="props-textarea" dir="auto" rows={1} defaultValue={entry.note ?? ''} readOnly={!editable}
          placeholder={t('selfCheck.note')} aria-label={t('selfCheck.note')} aria-describedby={id}
          onBlur={(e) => {
            // Left as it was, it may since have been changed by a collaborator.
            const { value: note, defaultValue } = e.target;
            if (note !== defaultValue) changeEntry(question, (x) => ({ ...x, note }));
          }} />
        <div className="self-check-scenes">
          {placed.map(({ scene, at }) => {
            const place = learnedLabel(scene, scripts);
            const node = at.at === 'script' && at.scene !== null ? scripts[at.script].scenes?.[at.scene].nodeIndex : undefined;
            return (
              <span key={JSON.stringify(scene)} className="self-check-scene">
                {node === undefined ? <span>{place}</span> : <button type="button" onClick={() => goTo(node)}>{place}</button>}
                <button type="button" disabled={!editable} aria-label={t('story:storyBible.knows.remove', { name: place })}
                  onClick={() => removeScene(question, scene)}><FaTimes /></button>
              </span>
            );
          })}
          {editable && free.length > 0 && (
            <Select value="" aria-label={t('story:storyBible.question.addScene')} onChange={(e) => { if (e.target.value) addScene(question, e.target.value); }}>
              <option value="">{t('story:storyBible.question.addScene')}</option>
              {free.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
          )}
        </div>
      </li>
    );
  };

  const answered = SELF_CHECK_TOTAL - filterQuestions('unanswered', draft, null).length;
  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div className="dialog-box self-check-dialog" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-labelledby="self-check-title">
        <div className="dialog-header" id="self-check-title">{t('selfCheck.title')}</div>
        <div className="dialog-body self-check-body">
          <p className="self-check-help">{t('selfCheck.intro')} {t('selfCheck.kept')}</p>
          {!editable && <p className="self-check-help">{t(readOnly ? 'story:storyTools.readOnly' : 'story:storyTools.suggesting')}</p>}
          <div className="self-check-bar">
            <div className="props-field">
              <span className="props-label" aria-hidden="true">{t('selfCheck.draft')}</span>
              <Select aria-label={t('selfCheck.draft')} value={draft.id} onChange={(e) => { setDraftId(e.target.value); setOtherId(null); }}>
                {drafts.map((d) => <option key={d.id} value={d.id}>{draftLabel(d)}</option>)}
              </Select>
            </div>
            <div className="props-field">
              <label className="props-label" htmlFor="self-check-name">{t('selfCheck.draftName')}</label>
              <input key={`${draft.id} ${draft.name}`} id="self-check-name" className="props-input" dir="auto" defaultValue={draft.name} readOnly={!editable}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name) changeDraft((d) => ({ ...d, name })); else e.target.value = draft.name;
                }} />
            </div>
            {drafts.length > 1 && (
              <div className="props-field">
                <span className="props-label" aria-hidden="true">{t('selfCheck.compare')}</span>
                <Select aria-label={t('selfCheck.compare')} value={other?.id ?? ''} onChange={(e) => setOtherId(e.target.value)}>
                  <option value="">{t('selfCheck.compareNone')}</option>
                  {drafts.filter((d) => d !== draft).map((d) => <option key={d.id} value={d.id}>{draftLabel(d)}</option>)}
                </Select>
              </div>
            )}
            <div className="props-field">
              <span className="props-label" aria-hidden="true">{t('selfCheck.show')}</span>
              <Select aria-label={t('selfCheck.show')} value={filter} onChange={(e) => {
                const next = SELF_CHECK_FILTERS.find((f) => f === e.target.value) ?? 'all';
                setFilter(next);
                setShown(filterQuestions(next, draft, other));
              }}>
                {SELF_CHECK_FILTERS.filter((f) => f !== 'changed' || other).map((f) => <option key={f} value={f}>{t(`selfCheck.filter.${f}`)}</option>)}
              </Select>
            </div>
          </div>
          <p className="self-check-help" role="status">
            {t('selfCheck.progress', { done: answered, total: SELF_CHECK_TOTAL, notYet: filterQuestions('notYet', draft, null).length })}
          </p>
          {shown.length === 0 && <p className="self-check-help">{t('selfCheck.empty')}</p>}
          {SELF_CHECK_AREAS.map((area) => {
            const questions = SELF_CHECK_QUESTIONS[area].filter((question) => shown.includes(question));
            return questions.length > 0 && (
              <section key={area} aria-labelledby={`self-check-area-${area}`}>
                <h3 id={`self-check-area-${area}`}>{t(`selfCheck.area.${area}`)}</h3>
                <ul>{questions.map(renderQuestion)}</ul>
              </section>
            );
          })}
        </div>
        <div className="dialog-actions">
          <button onClick={() => { void removeDraft(); }} disabled={!editable || !raw}>{t('selfCheck.delete')}</button>
          <button onClick={startDraft} disabled={!editable || !raw} title={t('selfCheck.newDraftTip')}>{t('selfCheck.newDraft')}</button>
          <button className="dialog-primary" onClick={close}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SelfCheckDialog;
