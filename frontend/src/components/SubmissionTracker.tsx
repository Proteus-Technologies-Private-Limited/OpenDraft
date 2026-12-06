/**
 * A project's Submissions tab: everyone the script has gone to, when, and how
 * it is going, most recent first. Changing a status records the day it
 * changed; the details hold the rest of the entry and its history. The log is
 * the project's own (`properties.submissions`), the same one Project
 * Properties edits. See utils/submissionTracker.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaChevronDown, FaChevronRight } from 'react-icons/fa';
import { showToast } from './Toast';
import SubmissionStatusSelect from './SubmissionStatusSelect';
import { projectApi } from '../services/projectApi';
import { uuid } from '../utils/uuid';
import type { ProjectInfo, SubmissionEntry } from '../services/api';
import {
  formatLogDate, lastActivity, logDate, newSubmission, sortSubmissions, statusLabel, statusTone, submissionCounts,
  submissionHistory, withStatus,
} from '../utils/submissionTracker';

interface Props {
  project: ProjectInfo;
  onSaved: (updated: ProjectInfo) => void;
}

type TextField = 'submitted_to' | 'type' | 'date' | 'notes';

const SubmissionTracker: React.FC<Props> = ({ project, onSaved }) => {
  const { t, i18n } = useTranslation(['projects', 'common']);
  // Read once: the tab is remounted when Project Properties saves the log, so
  // a save of its own never resets a field the writer is still typing in.
  const [entries, setEntries] = useState<SubmissionEntry[]>(() => project.properties.submissions ?? []);
  const [openId, setOpenId] = useState<string | null>(null);
  // What the handlers read: the log and project as last rendered, or as just saved.
  const latest = useRef({ entries, project });
  useLayoutEffect(() => { latest.current = { entries, project }; }, [entries, project]);
  const saving = useRef<Promise<void>>(Promise.resolve());

  // The entry being typed in, saved when its field is left.
  const typing = useRef<string | null>(null);

  /**
   * A change to the log, made here at once and then to the log as it is
   * saved now — read again first, since another device may have changed it
   * since this tab read it, and the server replaces the properties rather
   * than merging them. Each change is by entry id, so it lands on the right
   * entry in either. One save at a time.
   */
  const save = (change: (log: SubmissionEntry[]) => SubmissionEntry[]) => {
    const next = change(latest.current.entries);
    setEntries(next);
    latest.current.entries = next;
    saving.current = saving.current.then(async () => {
      try {
        const fresh = await projectApi.getProject(latest.current.project.id);
        const updated = await projectApi.updateProject(fresh.id, {
          properties: { ...fresh.properties, submissions: change(fresh.properties.submissions ?? []) },
        });
        latest.current.project = updated;
        // The log as saved, other devices' changes included; an entry still being typed in stays as typed.
        const saved = updated.properties.submissions ?? [];
        const local = latest.current.entries.find((e) => e.id === typing.current);
        setEntries(saved.map((e) => (local && e.id === local.id ? local : e)));
        onSaved(updated);
      } catch (err) {
        console.error('[submissions] could not save the log', err);
        showToast(t('tracker.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      }
    });
  };

  const update = (id: string, apply: (entry: SubmissionEntry) => SubmissionEntry) =>
    save((log) => log.map((entry) => (entry.id === id ? apply(entry) : entry)));
  const edit = (id: string, field: TextField, value: string) => {
    typing.current = id;
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, [field]: value } : e)));
  };
  const commit = () => {
    const id = typing.current;
    const local = latest.current.entries.find((e) => e.id === id);
    typing.current = null;
    if (!id || !local) return;
    const { submitted_to, type, date, notes } = local;
    update(id, (e) => ({ ...e, submitted_to, type, date, notes }));
  };

  const add = () => {
    const entry = newSubmission(uuid(), logDate(new Date()));
    save((log) => [...log, entry]);
    setOpenId(entry.id);
  };

  const counts = submissionCounts(entries);
  const date = (value: string) => formatLogDate(value, i18n.language);
  const nameOf = (entry: SubmissionEntry) => entry.submitted_to.trim() || t('tracker.unnamed');

  const field = (entry: SubmissionEntry, key: TextField, label: string, placeholder?: string) => {
    const id = `submission-${entry.id}-${key}`;
    const props = {
      id,
      className: 'props-input',
      value: entry[key],
      placeholder,
      onBlur: commit,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => edit(entry.id, key, e.target.value),
    };
    return (
      <div className={`props-field${key === 'notes' ? ' props-field-wide' : ''}`}>
        <label className="props-label" htmlFor={id}>{label}</label>
        {key === 'notes' ? <textarea {...props} className="props-textarea" rows={3} /> : <input {...props} type={key === 'date' ? 'date' : 'text'} />}
      </div>
    );
  };

  return (
    <div className="submission-tracker">
      <div className="submission-tracker-head">
        <span className="submission-tracker-summary">
          {t('tracker.summary', { open: counts.open, good: counts.good, closed: counts.closed })}
        </span>
        <button type="button" className="project-action-btn" onClick={add}>{t('properties.submission.add')}</button>
      </div>
      {entries.length === 0 ? (
        <div className="project-tab-empty">{t('tracker.empty')}</div>
      ) : (
        <table className="submission-tracker-table">
          <thead>
            <tr>
              <th scope="col">{t('properties.submission.submittedTo')}</th>
              <th scope="col">{t('properties.submission.type')}</th>
              <th scope="col">{t('properties.submission.date')}</th>
              <th scope="col">{t('properties.submission.status')}</th>
              <th scope="col">{t('tracker.lastUpdate')}</th>
              <th scope="col" aria-label={t('tracker.history')} />
            </tr>
          </thead>
          <tbody>
            {sortSubmissions(entries).map((entry) => {
              const open = openId === entry.id;
              return (
                <React.Fragment key={entry.id}>
                  <tr className={`submission-row submission-${statusTone(entry.status)}`}>
                    <td className="submission-name">{nameOf(entry)}</td>
                    <td>{entry.type}</td>
                    <td>{date(entry.date)}</td>
                    <td>
                      <SubmissionStatusSelect
                        className="submission-status"
                        value={entry.status}
                        aria-label={t('tracker.statusFor', { name: nameOf(entry) })}
                        onChange={(status) => update(entry.id, (e) => withStatus(e, status, logDate(new Date())))}
                      />
                    </td>
                    <td>{date(lastActivity(entry))}</td>
                    <td>
                      <button
                        type="button"
                        className="submission-toggle"
                        aria-expanded={open}
                        aria-label={t('tracker.details', { name: nameOf(entry) })}
                        title={t('tracker.details', { name: nameOf(entry) })}
                        onClick={() => setOpenId(open ? null : entry.id)}
                      >
                        {open ? <FaChevronDown /> : <FaChevronRight />}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="submission-details">
                      <td colSpan={6}>
                        <div className="props-grid">
                          {field(entry, 'submitted_to', t('properties.submission.submittedTo'), t('properties.submission.submittedToPlaceholder'))}
                          {field(entry, 'type', t('properties.submission.type'), t('properties.submission.typePlaceholder'))}
                          {field(entry, 'date', t('properties.submission.date'))}
                          {field(entry, 'notes', t('properties.submission.notes'))}
                        </div>
                        <div className="submission-history">
                          <h4>{t('tracker.history')}</h4>
                          <ol>
                            {submissionHistory(entry).map((step, i) => (
                              <li key={i}><span className="submission-history-date">{date(step.date)}</span> {statusLabel(step.status)}</li>
                            ))}
                          </ol>
                        </div>
                        <button
                          type="button"
                          className="project-action-btn submission-remove"
                          onClick={() => { setOpenId(null); save((log) => log.filter((e) => e.id !== entry.id)); }}
                        >
                          {t('properties.submission.remove')}
                        </button>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
};

export default SubmissionTracker;
