/**
 * A contest's closing dates in a submission's details: what each is called,
 * when it closes and what it costs to enter by then, and how many days ahead
 * to remind the writer. See utils/submissionTracker.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { uuid } from '../utils/uuid';
import type { SubmissionEntry } from '../services/api';
import { DEFAULT_REMIND_DAYS, MAX_REMIND_DAYS, newDeadline, parseRemindDays, type DeadlineField, type TypedField } from '../utils/submissionTracker';

interface Props {
  entry: SubmissionEntry;
  /** A field typed in, and that field left. */
  onType: (typed: TypedField, value: string) => void;
  onLeave: () => void;
  /** Any other change, made to the entry as it is saved. */
  onChange: (apply: (entry: SubmissionEntry) => SubmissionEntry) => void;
}

const FIELDS: DeadlineField[] = ['name', 'date', 'fee'];

const SubmissionDeadlines: React.FC<Props> = ({ entry, onType, onLeave, onChange }) => {
  const { t } = useTranslation('projects');
  const deadlines = entry.deadlines ?? [];
  const remindDays = entry.remind_days === undefined ? DEFAULT_REMIND_DAYS : entry.remind_days;
  // What is typed in the days box, taken when the writer leaves it.
  const [daysText, setDaysText] = useState<string | null>(null);
  const commitDays = () => {
    if (daysText === null) return;
    const days = parseRemindDays(daysText, remindDays);
    setDaysText(null);
    if (days !== remindDays) onChange((saved) => ({ ...saved, remind_days: days }));
  };
  const titleId = `submission-${entry.id}-deadlines`;

  return (
    <div className="submission-deadlines props-field-wide" role="group" aria-labelledby={titleId}>
      <h4 id={titleId}>{t('tracker.deadlines.title')}</h4>
      {deadlines.map((deadline) => (
        <div key={deadline.id} className="submission-deadline">
          {FIELDS.map((field) => (
            <label key={field} className="props-label">
              {t(`tracker.deadlines.${field}`)}
              <input
                className="props-input"
                type={field === 'date' ? 'date' : 'text'}
                value={deadline[field]}
                placeholder={field === 'name' ? t('tracker.deadlines.namePlaceholder') : undefined}
                onChange={(e) => onType({ id: entry.id, deadline: deadline.id, field }, e.target.value)}
                onBlur={onLeave}
              />
            </label>
          ))}
          <button
            type="button"
            className="submission-toggle"
            aria-label={t('tracker.deadlines.remove')}
            title={t('tracker.deadlines.remove')}
            onClick={() => onChange((saved) => ({ ...saved, deadlines: saved.deadlines?.filter(({ id }) => id !== deadline.id) }))}
          >
            &times;
          </button>
        </div>
      ))}
      <div className="submission-deadline-actions">
        <button
          type="button"
          className="project-action-btn"
          onClick={() => {
            const added = newDeadline(uuid());
            onChange((saved) => ({ ...saved, deadlines: [...(saved.deadlines ?? []), added] }));
          }}
        >
          {t('tracker.deadlines.add')}
        </button>
        {deadlines.length > 0 && (
          <label className="submission-remind">
            {t('tracker.deadlines.remind')}
            <input
              type="number"
              className="props-input"
              min={0}
              max={MAX_REMIND_DAYS}
              value={daysText ?? String(remindDays ?? '')}
              placeholder={t('tracker.deadlines.noReminder')}
              onChange={(e) => setDaysText(e.target.value)}
              onBlur={commitDays}
              onKeyDown={(e) => { if (e.key === 'Enter') commitDays(); }}
            />
          </label>
        )}
      </div>
    </div>
  );
};

export default SubmissionDeadlines;
