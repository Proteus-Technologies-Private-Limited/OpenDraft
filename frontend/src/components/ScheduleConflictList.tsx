/** A shoot day's conflicts (utils/scheduleConflicts), on the Shooting Schedule and on the day's call sheet. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaExclamationTriangle } from 'react-icons/fa';
import { conflictPerson, type DayConflicts } from '../utils/scheduleConflicts';
import type { ScheduledDay } from '../utils/shootingSchedule';

const ScheduleConflictList: React.FC<{ found: DayConflicts; days: ScheduledDay[] }> = ({ found, days }) => {
  const { t } = useTranslation('tools');
  if (found.unchecked) return <p className="schedule-unchecked">{t('schedule.conflicts.undated')}</p>;
  if (found.conflicts.length === 0) return null;
  const dayName = (index: number) => days[index].day.label || t('schedule.dayN', { number: days[index].number });
  return (
    <ul className="schedule-conflicts" aria-label={t('schedule.conflicts.title')}>
      {found.conflicts.map((c, i) => (
        <li key={i}>
          <FaExclamationTriangle aria-hidden="true" />
          <span>
            {c.kind === 'unavailable'
              ? t('schedule.conflicts.unavailable', { person: conflictPerson(c) })
              : t('schedule.conflicts.doubleBooked', { person: conflictPerson(c), days: c.otherDays.map(dayName).join(', ') })}
            {c.note && ` ${c.note}.`.replace(/([.!?…])\.$/, '$1')}
            {c.scenes.length > 0 && ` ${t('schedule.conflicts.scenes', { scenes: c.scenes.join(', ') })}`}
          </span>
        </li>
      ))}
    </ul>
  );
};

export default ScheduleConflictList;
