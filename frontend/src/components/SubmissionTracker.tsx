/**
 * A project's Submissions tab: everyone the script has gone to, when, and how
 * it is going, most recent first. Changing a status records the day it
 * changed; the details hold the rest of the entry and its history. The log is
 * the project's own (`properties.submissions`), the same one Project
 * Properties edits. A submission still waiting after the writer's chosen
 * number of weeks is marked for a follow-up, with a note drafted to send;
 * marking it followed up keeps that in its history and starts the wait again.
 * See utils/submissionTracker.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaChevronDown, FaChevronRight } from 'react-icons/fa';
import { showToast } from './Toast';
import { useSettingsStore } from '../stores/settingsStore';
import { writeClipboard } from '../utils/clipboardCommands';
import SubmissionStatusSelect from './SubmissionStatusSelect';
import { projectApi } from '../services/projectApi';
import type { ProjectInfo, SubmissionEntry } from '../services/api';
import {
  MAX_FOLLOW_UP_WEEKS, followUpDue, followUpNote, formatLogDate, lastActivity, logDate, newSubmission, sortSubmissions,
  statusTone, submissionCounts, submissionHistory, updateLabel, withFollowUp, withStatus,
} from '../utils/submissionTracker';

interface Props {
  project: ProjectInfo;
  onSaved: (updated: ProjectInfo) => void;
}

type TextField = 'submitted_to' | 'type' | 'date' | 'notes';

/** Plain text as HTML, so a note pasted into an email keeps its lines. */
const textAsHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/\n/g, '<br>');

const SubmissionTracker: React.FC<Props> = ({ project, onSaved }) => {
  const { t, i18n } = useTranslation(['projects', 'common']);
  // Read once: the tab is remounted when Project Properties saves the log, so
  // a save of its own never resets a field the writer is still typing in.
  const [entries, setEntries] = useState<SubmissionEntry[]>(() => project.properties.submissions ?? []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<{ id: string; note: string } | null>(null);
  const weeks = useSettingsStore((s) => s.followUpWeeks);
  const setWeeks = useSettingsStore((s) => s.setFollowUpWeeks);
  // What the handlers read: the log and project as last rendered, or as just saved.
  const latest = useRef({ entries, project });
  useLayoutEffect(() => { latest.current = { entries, project }; }, [entries, project]);
  const saving = useRef<Promise<void>>(Promise.resolve());

  // One save at a time, each of the whole log as it stands, since the server
  // replaces the properties rather than merging them.
  const save = (next: SubmissionEntry[]) => {
    setEntries(next);
    latest.current.entries = next;
    saving.current = saving.current.then(async () => {
      try {
        const { project: current } = latest.current;
        const updated = await projectApi.updateProject(current.id, { properties: { ...current.properties, submissions: next } });
        latest.current.project = updated;
        onSaved(updated);
      } catch (err) {
        console.error('[submissions] could not save the log', err);
        showToast(t('tracker.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      }
    });
  };

  const change = (id: string, update: (entry: SubmissionEntry) => SubmissionEntry) =>
    latest.current.entries.map((entry) => (entry.id === id ? update(entry) : entry));
  // Typing changes the entry here; it is saved when the field is left.
  const edited = useRef(false);
  const edit = (id: string, field: TextField, value: string) => {
    edited.current = true;
    setEntries(change(id, (e) => ({ ...e, [field]: value })));
  };
  const commit = () => {
    if (!edited.current) return;
    edited.current = false;
    save(latest.current.entries);
  };

  const add = () => {
    const entry = newSubmission(crypto.randomUUID(), logDate(new Date()));
    save([...latest.current.entries, entry]);
    setOpenId(entry.id);
  };

  const counts = submissionCounts(entries);
  const today = new Date();
  const due = (entry: SubmissionEntry) => followUpDue(entry, today, weeks) !== null;
  const dueCount = entries.filter(due).length;
  const markFollowedUp = (id: string) => {
    setFollowUp(null);
    save(change(id, (e) => withFollowUp(e, logDate(new Date()))));
  };
  const copyNote = async (note: string) => {
    if (await writeClipboard(textAsHtml(note), note)) showToast(t('tracker.followUp.copied'), 'success');
  };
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
          {dueCount > 0 && <strong className="submission-due-count"> · {t('tracker.followUp.summaryDue', { count: dueCount })}</strong>}
        </span>
        <label className="submission-weeks">
          {t('tracker.followUp.weeks')}
          <input
            type="number"
            className="props-input"
            min={1}
            max={MAX_FOLLOW_UP_WEEKS}
            value={weeks}
            onChange={(e) => { if (e.target.value) setWeeks(Number(e.target.value)); }}
          />
        </label>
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
              const isDue = due(entry);
              const following = followUp?.id === entry.id ? followUp : null;
              return (
                <React.Fragment key={entry.id}>
                  <tr className={`submission-row submission-${statusTone(entry.status)}${isDue ? ' submission-due' : ''}`}>
                    <td className="submission-name">{nameOf(entry)}</td>
                    <td>{entry.type}</td>
                    <td>{date(entry.date)}</td>
                    <td>
                      <SubmissionStatusSelect
                        className="submission-status"
                        value={entry.status}
                        aria-label={t('tracker.statusFor', { name: nameOf(entry) })}
                        onChange={(status) => save(change(entry.id, (e) => withStatus(e, status, logDate(new Date()))))}
                      />
                    </td>
                    <td>
                      {isDue ? (
                        <span className="submission-due-cell">
                          <span>{t('tracker.followUp.due', { date: date(lastActivity(entry)) })}</span>
                          <button
                            type="button"
                            className="project-action-btn"
                            aria-expanded={!!following}
                            onClick={() => setFollowUp(following ? null : { id: entry.id, note: followUpNote(entry, project.name, i18n.language) })}
                          >
                            {t('tracker.followUp.button')}
                          </button>
                        </span>
                      ) : date(lastActivity(entry))}
                    </td>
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
                  {following && (
                    <tr className="submission-details submission-follow-up">
                      <td colSpan={6}>
                        <h4 id={`follow-up-${entry.id}`}>{t('tracker.followUp.title', { name: nameOf(entry) })}</h4>
                        <label className="props-label" htmlFor={`follow-up-note-${entry.id}`}>{t('tracker.followUp.noteLabel')}</label>
                        <textarea
                          id={`follow-up-note-${entry.id}`}
                          className="props-textarea"
                          rows={7}
                          value={following.note}
                          onChange={(e) => setFollowUp({ id: entry.id, note: e.target.value })}
                        />
                        <div className="submission-follow-up-actions">
                          <button type="button" className="project-action-btn" onClick={() => { void copyNote(following.note); }}>
                            {t('tracker.followUp.copy')}
                          </button>
                          <button type="button" className="project-action-btn" onClick={() => markFollowedUp(entry.id)}>
                            {t('tracker.followUp.mark')}
                          </button>
                          <button type="button" className="project-action-btn" onClick={() => setFollowUp(null)}>{t('common:cancel')}</button>
                        </div>
                      </td>
                    </tr>
                  )}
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
                              <li key={i}><span className="submission-history-date">{date(step.date)}</span> {updateLabel(step)}</li>
                            ))}
                          </ol>
                        </div>
                        <button
                          type="button"
                          className="project-action-btn submission-remove"
                          onClick={() => { setOpenId(null); save(latest.current.entries.filter((e) => e.id !== entry.id)); }}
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
