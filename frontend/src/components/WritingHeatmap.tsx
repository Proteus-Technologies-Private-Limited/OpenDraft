import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { formatDate, formatNumber } from '../i18n/format';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';
import {
  dayKey, heatmap, lastSevenDays, presetRange, rangeTotals, writingStreak, type RangePreset,
} from '../utils/writingGoals';
import Select from './Select';

const WEEKS = 18;
/** No writing history is older than this; it also stops a year typed digit by digit from spanning centuries. */
const RANGE_MIN = '2000-01-01';
const PRESETS: RangePreset[] = ['week', 'month', 'last30', 'year', 'custom'];

const keyDate = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Script Statistics: words written per day over the last few months, what was
 * written over a chosen range, and the authorship record — all kept on this device.
 */
const WritingHeatmap: React.FC<{ editor?: Editor }> = ({ editor }) => {
  const { t } = useTranslation('tools');
  const history = useWritingGoalsStore((s) => s.history);
  const dailyGoal = useWritingGoalsStore((s) => s.goals.dailyWords);
  const setOpen = useWritingGoalsStore((s) => s.setDialogOpen);
  const today = new Date();
  const todayKey = dayKey(today);
  const cols = heatmap(history, today, WEEKS, dailyGoal);
  const week = lastSevenDays(history, today);
  const streak = writingStreak(history, today);

  const [preset, setPreset] = useState<RangePreset>('month');
  // The calendar looks as it always has until the writer picks a period.
  const [picked, setPicked] = useState(false);
  const [custom, setCustom] = useState(() => presetRange('month', today)!);
  // What the date boxes show. A year typed digit by digit passes through days
  // like 0202-01-01: the box keeps them, the totals wait for a day in range.
  const [typed, setTyped] = useState(custom);
  const range = presetRange(preset, today) ?? custom;
  const totals = rangeTotals(history, range.from, range.to);
  const [lo, hi] = range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
  const presetLabels: Record<RangePreset, string> = {
    week: t('heatmap.range.week'), month: t('heatmap.range.month'), last30: t('heatmap.range.last30'),
    year: t('heatmap.range.year'), custom: t('heatmap.range.custom'),
  };
  const inRange = (key: string) => key >= RANGE_MIN && key <= todayKey;
  const typeDate = (end: 'from' | 'to', key: string) => {
    setTyped((d) => ({ ...d, [end]: key }));
    if (inRange(key)) setCustom((c) => ({ ...c, [end]: key }));
  };
  const fromId = useId();
  const toId = useId();

  return (
    <div className="stats-section">
      <h3 className="stats-section-title">{t('heatmap.title')}</h3>
      <p className="writing-heatmap-summary">
        {t('heatmap.summary', { today: history[todayKey]?.words ?? 0, week, count: streak })}
        {' '}<button className="writing-heatmap-goals" onClick={() => setOpen(true)}>{t('heatmap.goalsAndSprints')}</button>
      </p>
      <div className={`writing-heatmap${picked ? ' has-range' : ''}`} role="img" aria-label={t('heatmap.ariaLabel', { weeks: WEEKS })}>
        {cols.map((col, i) => (
          <div key={i} className="writing-heatmap-col">
            {col.map((c) => (
              <div
                key={c.key}
                className={`writing-heatmap-cell level-${c.level}${c.future ? ' is-future' : ''}${c.key === todayKey ? ' is-today' : ''}${c.key >= lo && c.key <= hi ? ' in-range' : ''}`}
                title={c.future ? undefined : t('heatmap.cellTitle', { date: formatDate(c.date, { weekday: 'short', month: 'short', day: 'numeric' }), count: c.words })}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="writing-heatmap-legend">
        {t('heatmap.less')} {[0, 1, 2, 3, 4].map((l) => <span key={l} className={`writing-heatmap-cell level-${l}`} />)} {t('heatmap.more')}
        <span className="writing-heatmap-private">{t('heatmap.private')}</span>
      </div>
      <div className="writing-range">
        <Select
          className="writing-range-preset"
          aria-label={t('heatmap.range.label')}
          value={preset}
          onChange={(e) => {
            const next = e.target.value as RangePreset;
            if (next === 'custom') { setCustom(range); setTyped(range); }
            setPreset(next);
            setPicked(true);
          }}
        >
          {PRESETS.map((p) => <option key={p} value={p}>{presetLabels[p]}</option>)}
        </Select>
        {preset === 'custom' && (
          <>
            <label htmlFor={fromId}>{t('heatmap.range.from')}</label>
            <input
              id={fromId} type="date" value={typed.from} min={RANGE_MIN} max={todayKey}
              onChange={(e) => typeDate('from', e.target.value)} onBlur={() => setTyped(custom)}
            />
            <label htmlFor={toId}>{t('heatmap.range.to')}</label>
            <input
              id={toId} type="date" value={typed.to} min={RANGE_MIN} max={todayKey}
              onChange={(e) => typeDate('to', e.target.value)} onBlur={() => setTyped(custom)}
            />
          </>
        )}
        <p className="writing-range-totals" aria-live="polite">
          {t('heatmap.range.totals', {
            words: formatNumber(totals.words), pages: formatNumber(totals.pages),
            days: formatNumber(totals.days), writingDays: formatNumber(totals.writingDays),
          })}
          {totals.best && (
            <>
              {' · '}
              {t('heatmap.range.best', {
                date: formatDate(keyDate(totals.best.key), { weekday: 'short', month: 'short', day: 'numeric' }),
                words: formatNumber(totals.best.words),
              })}
            </>
          )}
        </p>
      </div>
      {editor && (
        <p className="writing-authorship">
          <button
            className="writing-heatmap-goals"
            onClick={() => void import('../utils/authorshipRecordExport').then((m) => m.saveAuthorshipRecord(editor))}
          >
            {t('authorship.button')}
          </button>
          {' '}{t('authorship.buttonHint')}
        </p>
      )}
    </div>
  );
};

export default WritingHeatmap;
