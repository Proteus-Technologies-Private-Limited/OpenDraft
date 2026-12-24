import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditorStore } from '../stores/editorStore';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import { dayKey, goalFraction, sprintLeft } from '../utils/writingGoals';

const R = 6;
const CIRCUMFERENCE = 2 * Math.PI * R;

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(s / 60);
  return minutes < 60 ? `${minutes}:${two(s % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(s % 60)}`;
}

/**
 * Status bar: progress towards the daily goal (or the session goal when there
 * is no daily one) as a ring, or the sprint countdown while a sprint runs.
 * Click for Writing Goals & Sprints.
 */
const WritingProgress: React.FC = () => {
  const { t } = useTranslation('tools');
  const goals = useWritingGoalsStore((s) => s.goals);
  const history = useWritingGoalsStore((s) => s.history);
  const session = useWritingGoalsStore((s) => s.session);
  const sprint = useWritingGoalsStore((s) => s.sprint);
  const setOpen = useWritingGoalsStore((s) => s.setDialogOpen);
  const pageCount = useEditorStore((s) => s.pageCount);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!sprint) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sprint]);

  const today = history[dayKey(new Date())]?.words ?? 0;
  let label: string;
  let fraction: number;
  let title: string;
  if (sprint) {
    // `now` ticks once a second and may still be from before the sprint began.
    const left = sprintLeft(sprint, now);
    fraction = goalFraction(sprint.durationMs - left, sprint.durationMs);
    const { rounds } = sprint;
    const time = `${clock(left)}${sprint.pausedAt !== undefined ? ' ⏸' : ''}`;
    label = rounds?.onBreak ? `${t('goals.sprint.breakShort')} ${time}` : `${time} · ${sprint.words}w`;
    if (rounds && !rounds.onBreak) label = `${rounds.round}/${rounds.of} · ${label}`;
    if (rounds?.onBreak) title = t('goals.sprint.onBreak', { round: rounds.round, rounds: rounds.of });
    else title = sprint.noBackspace
      ? t('progress.sprintNoBackspace', { count: sprint.words })
      : t('progress.sprint', { count: sprint.words });
  } else if (goals.dailyWords > 0) {
    fraction = goalFraction(today, goals.dailyWords);
    label = `${today} / ${goals.dailyWords}`;
    title = t('progress.dailyGoal', { today, goal: goals.dailyWords, count: goals.dailyWords });
  } else if (goals.sessionTarget > 0) {
    const done = goals.sessionUnit === 'pages' ? session.pages : session.words;
    fraction = goalFraction(done, goals.sessionTarget);
    label = `${done} / ${goals.sessionTarget}${goals.sessionUnit === 'pages' ? 'p' : ''}`;
    title = goals.sessionUnit === 'pages'
      ? t('progress.sessionPages', { done, target: goals.sessionTarget, pages: pageCount })
      : t('progress.sessionWords', { done, target: goals.sessionTarget, pages: pageCount });
  } else {
    fraction = 0;
    label = t('progress.todayLabel', { count: today });
    title = t('progress.todayNoGoal', { count: today });
  }

  return (
    <button
      type="button"
      className={`status-item status-goals${sprint ? ' is-sprint' : ''}${fraction >= 1 && !sprint ? ' is-met' : ''}`}
      onClick={() => setOpen(true)}
      title={t('progress.withDialogName', { title })}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r={R} className="status-goals-track" />
        <circle
          cx="8" cy="8" r={R} className="status-goals-fill"
          strokeDasharray={`${fraction * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          transform="rotate(-90 8 8)"
        />
      </svg>
      <span>{label}</span>
    </button>
  );
};

export default WritingProgress;
