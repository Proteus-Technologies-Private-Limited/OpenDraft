/**
 * A project's Submissions tab: everyone the script has gone to, when, and how
 * it is going, most recent first. Changing a status records the day it
 * changed; the details hold the rest of the entry, who represents the writer
 * on it, who is buying and the deal made, and its history. The log is
 * the project's own (`properties.submissions`), the same one Project
 * Properties edits. A submission still waiting after the writer's chosen
 * number of weeks is marked for a follow-up, with a note drafted to send;
 * marking it followed up keeps that in its history and starts the wait again.
 * A contest can be logged before it is entered, with its closing dates and
 * what each costs; it is marked when the next one is near.
 * See utils/submissionTracker.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaChevronDown, FaChevronRight } from 'react-icons/fa';
import { showToast } from './Toast';
import { useSettingsStore } from '../stores/settingsStore';
import { writeClipboard } from '../utils/clipboardCommands';
import Select from './Select';
import SubmissionStatusSelect from './SubmissionStatusSelect';
import { projectApi } from '../services/projectApi';
import { uuid } from '../utils/uuid';
import SubmissionDeadlines from './SubmissionDeadlines';
import type { ProjectInfo, SubmissionDeal, SubmissionEntry } from '../services/api';
import {
  MAX_FOLLOW_UP_WEEKS, SUBMISSION_DEALS, deadlineDetails, deadlineDue, dealLabel, missedDeadline, newContest, plannedDeadline, followUpDue, parseFollowUpWeeks, followUpNote, formatLogDate, lastActivity, logDate, newSubmission, partyNames,
  sortSubmissions, submissionCounts, submissionHistory, submissionParties, submissionTone, updateLabel, withDeal, withFollowUp, withStatus,
  withFieldValue, withTypedField, type TextField, type TypedField,
} from '../utils/submissionTracker';

interface Props {
  project: ProjectInfo;
  onSaved: (updated: ProjectInfo) => void;
}

/** Plain text as HTML, so a note pasted into an email keeps its lines. */
const textAsHtml = (text: string) =>
  text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/\n/g, '<br>');

const SubmissionTracker: React.FC<Props> = ({ project, onSaved }) => {
  const { t, i18n } = useTranslation(['projects', 'common']);
  // Read once: the tab is remounted when Project Properties saves the log, so
  // a save of its own never resets a field the writer is still typing in.
  const [entries, setEntries] = useState<SubmissionEntry[]>(() => project.properties.submissions ?? []);
  // The log as last saved, which the list is ordered by: a year half typed must not move the row being typed in.
  const [settled, setSettled] = useState(entries);
  const [openId, setOpenId] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<{ id: string; note: string } | null>(null);
  const weeks = useSettingsStore((s) => s.followUpWeeks);
  const setWeeks = useSettingsStore((s) => s.setFollowUpWeeks);
  // What is typed in the weeks box, taken when the writer leaves it, so typing 12 is never read as 1 on the way.
  const [weeksText, setWeeksText] = useState<string | null>(null);
  const commitWeeks = () => {
    if (weeksText === null) return;
    setWeeks(parseFollowUpWeeks(weeksText, weeks));
    setWeeksText(null);
  };
  // What the handlers read: the log and project as last rendered, or as just saved.
  const latest = useRef({ entries, project });
  useLayoutEffect(() => { latest.current = { entries, project }; }, [entries, project]);
  const saving = useRef<Promise<void>>(Promise.resolve());

  // The field being typed in, saved when it is left.
  const typing = useRef<TypedField | null>(null);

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
    setSettled(next);
    latest.current.entries = next;
    saving.current = saving.current.then(async () => {
      try {
        const fresh = await projectApi.getProject(latest.current.project.id);
        const updated = await projectApi.updateProject(fresh.id, {
          properties: { ...fresh.properties, submissions: change(fresh.properties.submissions ?? []) },
        });
        latest.current.project = updated;
        // The log as saved, other devices' changes included; a field still being typed in stays as typed.
        const saved = updated.properties.submissions ?? [];
        setEntries(typing.current ? withTypedField(saved, latest.current.entries, typing.current) : saved);
        setSettled(saved);
        onSaved(updated);
      } catch (err) {
        console.error('[submissions] could not save the log', err);
        showToast(t('tracker.saveFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
      }
    });
  };

  const update = (id: string, apply: (entry: SubmissionEntry) => SubmissionEntry) =>
    save((log) => log.map((entry) => (entry.id === id ? apply(entry) : entry)));
  const edit = (typed: TypedField, value: string) => {
    typing.current = typed;
    setEntries((prev) => withFieldValue(prev, typed, value));
  };
  const commit = () => {
    const typed = typing.current;
    typing.current = null;
    if (!typed) return;
    const local = latest.current.entries;
    save((log) => withTypedField(log, local, typed));
  };

  const add = (entry: SubmissionEntry) => {
    save((log) => [...log, entry]);
    setOpenId(entry.id);
  };

  const counts = submissionCounts(entries);
  const today = new Date();
  const listed = sortSubmissions(settled, today).flatMap(({ id }) => entries.find((entry) => entry.id === id) ?? []);
  const due = (entry: SubmissionEntry) => followUpDue(entry, today, weeks) !== null;
  const dueCount = entries.filter(due).length;
  const closingCount = entries.filter((entry) => deadlineDue(entry, today)).length;
  const markFollowedUp = (id: string) => {
    setFollowUp(null);
    update(id, (e) => withFollowUp(e, logDate(new Date())));
  };
  const copyNote = async (note: string) => {
    let copied = false;
    try {
      copied = await writeClipboard(textAsHtml(note), note);
    } catch (err) {
      console.error('[submissions] could not copy the note', err);
    }
    if (copied) showToast(t('tracker.followUp.copied'), 'success');
    else showToast(t('tracker.followUp.copyFailed'), 'error');
  };
  const date = (value: string) => formatLogDate(value, i18n.language);
  const nameOf = (entry: SubmissionEntry) => entry.submitted_to.trim() || t('tracker.unnamed');

  const field = (entry: SubmissionEntry, key: TextField, label: string, placeholder?: string, names?: string[]) => {
    const id = `submission-${entry.id}-${key}`;
    const props = {
      id,
      className: 'props-input',
      value: entry[key] ?? '',
      placeholder,
      onBlur: commit,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => edit({ id: entry.id, field: key }, e.target.value),
    };
    return (
      <div className={`props-field${key === 'notes' ? ' props-field-wide' : ''}`}>
        <label className="props-label" htmlFor={id}>{label}</label>
        {key === 'notes' ? <textarea {...props} className="props-textarea" rows={3} /> : <input {...props} type={key === 'date' ? 'date' : 'text'} list={names && `${id}-names`} />}
        {names && <datalist id={`${id}-names`}>{names.map((name) => <option key={name} value={name} />)}</datalist>}
      </div>
    );
  };

  return (
    <div className="submission-tracker">
      <div className="submission-tracker-head">
        <span className="submission-tracker-summary">
          {t('tracker.summary', { open: counts.open, good: counts.good, closed: counts.closed })}
          {counts.planned > 0 && ` · ${t('tracker.deadlines.planned', { count: counts.planned })}`}
          {closingCount > 0 && <strong className="submission-due-count"> · {t('tracker.deadlines.due', { count: closingCount })}</strong>}
          {dueCount > 0 && <strong className="submission-due-count"> · {t('tracker.followUp.summaryDue', { count: dueCount })}</strong>}
        </span>
        <label className="submission-weeks">
          {t('tracker.followUp.weeks')}
          <input
            type="number"
            className="props-input"
            min={1}
            max={MAX_FOLLOW_UP_WEEKS}
            value={weeksText ?? String(weeks)}
            onChange={(e) => setWeeksText(e.target.value)}
            onBlur={commitWeeks}
            onKeyDown={(e) => { if (e.key === 'Enter') commitWeeks(); }}
          />
        </label>
        <span className="submission-add">
          <button type="button" className="project-action-btn" onClick={() => add(newSubmission(uuid(), logDate(new Date())))}>{t('properties.submission.add')}</button>
          <button type="button" className="project-action-btn" onClick={() => add(newContest(uuid(), uuid(), logDate(new Date())))}>{t('tracker.addContest')}</button>
        </span>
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
            {listed.map((entry) => {
              const open = openId === entry.id;
              const isDue = due(entry);
              const parties = [...deadlineDetails(entry, today), ...submissionParties(entry)];
              const isClosing = deadlineDue(entry, today);
              const next = plannedDeadline(entry, today);
              const missed = missedDeadline(entry, today);
              const following = followUp?.id === entry.id ? followUp : null;
              return (
                <React.Fragment key={entry.id}>
                  <tr className={`submission-row submission-${submissionTone(entry)}${isDue || isClosing ? ' submission-due' : ''}`}>
                    <td>
                      <span className="submission-name">{nameOf(entry)}</span>
                      {parties.length > 0 && (
                        <span className="submission-parties">{parties.map((party) => <span key={party}>{party}</span>)}</span>
                      )}
                    </td>
                    <td>{entry.type}</td>
                    <td>
                      {next && <span className={isClosing ? 'submission-closing' : undefined}>{t('tracker.deadlines.closes', { date: date(next.date) })}</span>}
                      {missed && t('tracker.deadlines.closed', { date: date(missed.date) })}
                      {!next && !missed && date(entry.date)}
                    </td>
                    <td>
                      <SubmissionStatusSelect
                        className="submission-status"
                        value={entry.status}
                        aria-label={t('tracker.statusFor', { name: nameOf(entry) })}
                        onChange={(status) => update(entry.id, (e) => withStatus(e, status, logDate(new Date())))}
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
                          {(entry.status === 'planned' || !!entry.deadlines?.length) && (
                            <SubmissionDeadlines entry={entry} onType={edit} onLeave={commit} onChange={(apply) => update(entry.id, apply)} />
                          )}
                          {field(entry, 'buyer', t('tracker.buyer'), t('tracker.buyerPlaceholder'), partyNames(entries, 'buyer'))}
                          {field(entry, 'agency', t('tracker.agency'), undefined, partyNames(entries, 'agency', project.properties.agent_name))}
                          {field(entry, 'management', t('tracker.management'), undefined, partyNames(entries, 'management', project.properties.manager_name))}
                          <div className="props-field">
                            <label className="props-label" htmlFor={`submission-${entry.id}-deal`}>{t('tracker.deal')}</label>
                            <Select
                              id={`submission-${entry.id}-deal`}
                              className="props-input"
                              value={entry.deal ?? ''}
                              onChange={(e) => {
                                const deal = e.target.value as SubmissionDeal | '';
                                update(entry.id, (saved) => withDeal(saved, deal, logDate(new Date())));
                              }}
                            >
                              <option value="">{t('tracker.deals.none')}</option>
                              {SUBMISSION_DEALS.map((deal) => <option key={deal} value={deal}>{dealLabel(deal)}</option>)}
                            </Select>
                          </div>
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
