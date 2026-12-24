import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { Trans, useTranslation } from 'react-i18next';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { useEditorStore } from '../stores/editorStore';
import {
  countWords, dayKey, draftPlan, nextClockTime, MAX_SPRINT_MINUTES, MAX_SPRINT_ROUNDS, type DraftPlan,
} from '../utils/writingGoals';
import { playChime, unlockUiSound } from '../utils/uiSound';
import Select from './Select';

const SPRINT_LENGTHS = [5, 10, 15, 20, 25, 30, 45, 60];
const BREAK_LENGTHS = [5, 10, 15, 20, 30];
const ROUND_COUNTS = Array.from({ length: MAX_SPRINT_ROUNDS - 1 }, (_, i) => i + 2);
type LengthMode = 'preset' | 'custom' | 'until';

/** Minutes from `from` until the clock reads `time`, not rounded; null while no time is set. */
function minutesUntil(time: string, from: Date): number | null {
  const end = nextClockTime(time, from);
  return end === null ? null : (end - from.getTime()) / 60_000;
}

/** Tools → Writing Goals & Sprints: set goals, see today, start a sprint. */
const WritingGoalsDialog: React.FC<{ editor: Editor | null }> = ({ editor }) => {
  const { t } = useTranslation(['tools', 'common', 'a11y']);
  const goals = useWritingGoalsStore((s) => s.goals);
  const setGoals = useWritingGoalsStore((s) => s.setGoals);
  const history = useWritingGoalsStore((s) => s.history);
  const session = useWritingGoalsStore((s) => s.session);
  const sprint = useWritingGoalsStore((s) => s.sprint);
  const startSprint = useWritingGoalsStore((s) => s.startSprint);
  const endSprint = useWritingGoalsStore((s) => s.endSprint);
  const pauseSprint = useWritingGoalsStore((s) => s.pauseSprint);
  const resumeSprint = useWritingGoalsStore((s) => s.resumeSprint);
  const extendSprint = useWritingGoalsStore((s) => s.extendSprint);
  const setOpen = useWritingGoalsStore((s) => s.setDialogOpen);
  const close = () => setOpen(false);
  const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
  // Counted from the open script itself: the tracker's count lags a switch of script.
  const pages = useEditorStore((s) => s.pageCount);
  const words = useMemo(() => {
    if (!editor || editor.isDestroyed) return 0;
    const doc = editor.state.doc;
    return countWords(doc.textBetween(0, doc.content.size, ' ', ' '));
  }, [editor]);
  const advanceSprint = useWritingGoalsStore((s) => s.advanceSprint);
  const settings = useWritingGoalsStore((s) => s.sprintSettings);
  const setSettings = useWritingGoalsStore((s) => s.setSprintSettings);
  const [mode, setMode] = useState<LengthMode>(SPRINT_LENGTHS.includes(settings.minutes) ? 'preset' : 'custom');
  const [customMinutes, setCustomMinutes] = useState(String(settings.minutes));
  const [untilTime, setUntilTime] = useState('');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (mode !== 'until') return;
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, [mode]);
  const pickLength = (value: string) => {
    if (value === 'custom' || value === 'until') {
      setMode(value);
      setNow(new Date());
      setCustomMinutes(String(settings.minutes));
    } else {
      setMode('preset');
      setSettings({ minutes: Number(value) });
    }
  };
  const customValid = num(customMinutes) >= 1 && num(customMinutes) <= MAX_SPRINT_MINUTES;
  const canStart = mode === 'until' ? minutesUntil(untilTime, now) !== null : mode === 'preset' || customValid;
  const start = () => {
    const at = new Date();
    const length = mode === 'until' ? minutesUntil(untilTime, at) : settings.minutes;
    if (length === null) return;
    if (settings.sound) unlockUiSound();
    // A sprint with a set end has no room for breaks.
    startSprint(length, noBackspace, at.getTime(), mode === 'until' ? undefined : { minutes: settings.breakMinutes, rounds: settings.rounds });
    close();
  };
  const [noBackspace, setNoBackspace] = useState(false);
  const today = history[dayKey(new Date())]?.words ?? 0;
  const plan = editor ? draftPlan(goals, { words, pages }, new Date()) : null;
  const amount = (p: DraftPlan, n: number) => (p.unit === 'pages' ? t('goals.draft.pages', { count: n }) : t('goals.draft.words', { count: n }));
  const planText = (p: DraftPlan) => {
    const progress = t('goals.draft.progress', { done: p.done, target: amount(p, p.target) });
    if (p.reached) return `${progress} · ${t('goals.draft.reached')}`;
    if (!p.daysLeft) return `${progress} · ${t('goals.draft.passed')}`;
    return `${progress} · ${t('goals.draft.perDay', { amount: amount(p, p.perDay), days: t('goals.draft.days', { count: p.daysLeft }) })}`;
  };

  const untilLeft = mode === 'until' ? minutesUntil(untilTime, now) : null;
  const untilMinutes = untilLeft === null ? null : Math.ceil(untilLeft);
  const sprintText = (() => {
    if (!sprint) return '';
    const { rounds } = sprint;
    if (rounds?.onBreak) return t('goals.sprint.onBreak', { round: rounds.round, rounds: rounds.of });
    const running = sprint.noBackspace ? t('goals.sprint.runningNoBackspace', { count: sprint.words }) : t('goals.sprint.running', { count: sprint.words });
    return rounds ? `${t('goals.sprint.roundOf', { round: rounds.round, rounds: rounds.of })} · ${running}` : running;
  })();

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box writing-goals-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="writing-goals-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
      >
        <div className="dialog-header" id="writing-goals-title">{t('goals.title')}</div>
        <div className="dialog-body">
          <p className="writing-goals-summary">
            <Trans ns="tools" i18nKey="goals.summary.today" count={today} components={{ strong: <strong /> }} /> &middot; <Trans ns="tools" i18nKey="goals.summary.session" count={session.words} components={{ strong: <strong /> }} />
            {session.pages > 0 && <>, {t('goals.summary.pages', { count: session.pages })}</>}
          </p>

          <div className="dialog-row">
            <label htmlFor="goal-daily">{t('goals.daily')}</label>
            <input
              id="goal-daily"
              type="number"
              min={0}
              step={50}
              value={goals.dailyWords}
              onChange={(e) => setGoals({ dailyWords: num(e.target.value) })}
            />
          </div>

          <div className="dialog-row writing-goals-row">
            <label htmlFor="goal-session">{t('goals.session')}</label>
            <div className="writing-goals-inline">
              <input
                id="goal-session"
                type="number"
                min={0}
                step={goals.sessionUnit === 'pages' ? 1 : 50}
                value={goals.sessionTarget}
                onChange={(e) => setGoals({ sessionTarget: num(e.target.value) })}
              />
              <Select
                value={goals.sessionUnit}
                onChange={(e) => setGoals({ sessionUnit: e.target.value === 'pages' ? 'pages' : 'words' })}
                aria-label={t('goals.sessionUnit')}
              >
                <option value="words">{t('goals.words')}</option>
                <option value="pages">{t('goals.pages')}</option>
              </Select>
            </div>
          </div>

          <div className="dialog-row writing-goals-row">
            <label htmlFor="goal-draft">{t('goals.draft.label')}</label>
            <div className="writing-goals-inline">
              <input
                id="goal-draft"
                type="number"
                min={0}
                step={goals.draftUnit === 'pages' ? 5 : 500}
                value={goals.draftTarget}
                onChange={(e) => setGoals({ draftTarget: num(e.target.value) })}
              />
              <Select
                value={goals.draftUnit}
                onChange={(e) => setGoals({ draftUnit: e.target.value === 'words' ? 'words' : 'pages' })}
                aria-label={t('goals.draft.unit')}
              >
                <option value="pages">{t('goals.pages')}</option>
                <option value="words">{t('goals.words')}</option>
              </Select>
              <span>{t('goals.draft.by')}</span>
              <input
                type="date"
                className="writing-goals-date"
                aria-label={t('goals.draft.deadline')}
                value={goals.draftDeadline}
                onChange={(e) => setGoals({ draftDeadline: e.target.value })}
              />
            </div>
            {plan && <p className="writing-goals-draft" role="status">{planText(plan)}</p>}
          </div>

          <div className="writing-goals-sprint">
            <div className="writing-goals-sprint-title">{t('goals.sprint.title')}</div>
            {sprint ? (
              <div className="writing-goals-inline">
                <span>{sprintText}</span>
                {sprint.pausedAt !== undefined
                  ? <button className="dialog-btn" onClick={() => resumeSprint()}>{t('a11y:timing.resume')}</button>
                  : <button className="dialog-btn" onClick={() => pauseSprint()}>{t('a11y:timing.pause')}</button>}
                <button className="dialog-btn" onClick={() => extendSprint(5)}>{t('a11y:timing.addFive')}</button>
                {sprint.rounds?.onBreak && (
                  <button className="dialog-btn" onClick={() => advanceSprint()}>{t('goals.sprint.skipBreak')}</button>
                )}
                <button className="dialog-btn" onClick={() => endSprint()}>{t('goals.sprint.stop')}</button>
              </div>
            ) : (
              <>
                <div className="writing-goals-inline">
                  <Select value={mode === 'preset' ? String(settings.minutes) : mode} onChange={(e) => pickLength(e.target.value)} aria-label={t('goals.sprint.length')}>
                    {SPRINT_LENGTHS.map((m) => <option key={m} value={m}>{t('goals.sprint.minutes', { count: m })}</option>)}
                    <option value="custom">{t('goals.sprint.custom')}</option>
                    <option value="until">{t('goals.sprint.until')}</option>
                  </Select>
                  {mode === 'custom' && (
                    <input
                      type="number"
                      className="writing-goals-minutes"
                      min={1}
                      max={MAX_SPRINT_MINUTES}
                      aria-label={t('goals.sprint.customMinutes')}
                      value={customMinutes}
                      onChange={(e) => {
                        setCustomMinutes(e.target.value);
                        const n = num(e.target.value);
                        if (n >= 1 && n <= MAX_SPRINT_MINUTES) setSettings({ minutes: n });
                      }}
                    />
                  )}
                  {mode === 'until' && (
                    <input
                      type="time"
                      className="writing-goals-minutes"
                      aria-label={t('goals.sprint.endTime')}
                      value={untilTime}
                      onChange={(e) => { setUntilTime(e.target.value); setNow(new Date()); }}
                    />
                  )}
                  <button className="dialog-btn dialog-btn-primary" disabled={!canStart} onClick={start}>
                    {t('goals.sprint.start')}
                  </button>
                </div>
                {mode === 'until' && untilMinutes !== null && (
                  <span role="status">{t('goals.sprint.lasts', { length: t('goals.sprint.minutes', { count: untilMinutes }) })}</span>
                )}
                {mode !== 'until' && (
                  <div className="writing-goals-inline">
                    <span className="writing-goals-pair">
                      {t('goals.sprint.break')}
                      <Select
                        value={String(settings.breakMinutes)}
                        onChange={(e) => setSettings({ breakMinutes: Number(e.target.value) })}
                        aria-label={t('goals.sprint.break')}
                      >
                        <option value="0">{t('goals.sprint.noBreak')}</option>
                        {BREAK_LENGTHS.map((m) => <option key={m} value={m}>{t('goals.sprint.minutes', { count: m })}</option>)}
                      </Select>
                    </span>
                    {settings.breakMinutes > 0 && (
                      <span className="writing-goals-pair">
                        {t('goals.sprint.count')}
                        <Select
                          value={String(settings.rounds)}
                          onChange={(e) => setSettings({ rounds: Number(e.target.value) })}
                          aria-label={t('goals.sprint.count')}
                        >
                          {ROUND_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                        </Select>
                      </span>
                    )}
                  </div>
                )}
                <label className="writing-goals-check">
                  <input type="checkbox" checked={noBackspace} onChange={(e) => setNoBackspace(e.target.checked)} />
                  {t('goals.sprint.noBackspace')}
                </label>
              </>
            )}
            <label className="writing-goals-check">
              <input
                type="checkbox"
                checked={settings.sound}
                onChange={(e) => { setSettings({ sound: e.target.checked }); if (e.target.checked) playChime(); }}
              />
              {t('goals.sprint.sound')}
            </label>
          </div>

          <p className="writing-goals-note">
            {t('goals.note')}
          </p>
        </div>
        <div className="dialog-actions">
          <button className="dialog-primary" onClick={close}>{t('common:done')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default WritingGoalsDialog;
