/**
 * The project's Submissions tab: what each entry's status says, the changes
 * it records, and the order and counts the list shows.
 */
import { describe, it, expect } from 'vitest';
import type { SubmissionEntry } from '../services/api';
import {
  clampFollowUpWeeks, parseFollowUpWeeks, daysSince, followUpDue, followUpNote, updateLabel, withFollowUp, withTypedField,
  formatLogDate, isKnownStatus, lastActivity, logDate, newSubmission, partyNames, sortSubmissions, submissionParties, submissionTone, withDeal, statusLabel, statusTone,
  submissionCounts, submissionHistory, withStatus,
  deadlineDetails, deadlineDue, missedDeadline, newContest, parseRemindDays, plannedDeadline, withFieldValue,
} from './submissionTracker';

const entry = (over: Partial<SubmissionEntry>): SubmissionEntry => ({
  id: 'a', date: '2026-11-02', submitted_to: 'Bright Lane Pictures', type: 'Query', status: 'sent', notes: '', ...over,
});

describe('status', () => {
  it('names a known status in the writer’s language, and keeps hand-typed text as it was typed', () => {
    expect(statusLabel('requested')).toBe('Requested the script');
    expect(statusLabel('Waiting on notes')).toBe('Waiting on notes');
    expect(statusLabel('  ')).toBe('No status');
    expect(isKnownStatus('passed')).toBe(true);
    expect(isKnownStatus('Passed')).toBe(false);
  });

  it('tells what is still out from what is going somewhere and what is over', () => {
    expect(['sent', 'considering', 'Pending', ''].map(statusTone)).toEqual(['open', 'open', 'open', 'open']);
    expect(['requested', 'meeting', 'offer'].map(statusTone)).toEqual(['good', 'good', 'good']);
    expect(statusTone('passed')).toBe('closed');
  });
});

describe('history', () => {
  it('records each change of status with its day', () => {
    const asked = withStatus(entry({}), 'requested', '2026-11-20');
    const met = withStatus(asked, 'meeting', '2026-12-03');
    expect(met.status).toBe('meeting');
    expect(met.history).toEqual([
      { date: '2026-11-02', status: 'sent' },
      { date: '2026-11-20', status: 'requested' },
      { date: '2026-12-03', status: 'meeting' },
    ]);
    expect(withStatus(met, 'meeting', '2026-12-04')).toBe(met);
  });

  it('starts an older entry’s history from the status it was logged with', () => {
    const old = entry({ status: 'Pending', history: undefined });
    expect(submissionHistory(old)).toEqual([{ date: '2026-11-02', status: 'Pending' }]);
    expect(submissionHistory(entry({ status: '' }))).toEqual([]);
  });

  it('starts a new entry as sent today', () => {
    expect(newSubmission('n', '2026-12-05')).toMatchObject({ status: 'sent', date: '2026-12-05', history: [{ date: '2026-12-05', status: 'sent' }] });
  });
});

describe('the list', () => {
  it('puts what happened most recently first', () => {
    const quiet = entry({ id: 'quiet', date: '2026-10-01' });
    const busy = withStatus(entry({ id: 'busy', date: '2026-09-01' }), 'requested', '2026-12-01');
    const recent = entry({ id: 'recent', date: '2026-11-15' });
    const undated = entry({ id: 'undated', date: '' });
    expect(lastActivity(busy)).toBe('2026-12-01');
    expect(sortSubmissions([quiet, undated, busy, recent], new Date(2026, 11, 5)).map((e) => e.id)).toEqual(['busy', 'recent', 'quiet', 'undated']);
  });

  it('counts what is out, going somewhere and over', () => {
    const entries = ['sent', 'considering', 'requested', 'meeting', 'passed', 'Pending'].map((status, i) => entry({ id: String(i), status }));
    expect(submissionCounts(entries)).toEqual({ planned: 0, open: 3, good: 2, closed: 1 });
  });

  it('stores and shows days by the writer’s calendar', () => {
    expect(logDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(formatLogDate('2026-01-05', 'en-US')).toBe('Jan 5, 2026');
    expect(formatLogDate('last spring', 'en-US')).toBe('last spring');
  });
});

describe('follow-ups', () => {
  const today = new Date(2026, 11, 5, 9, 30);

  it('counts days by the calendar, whatever the time of day', () => {
    expect(daysSince('2026-12-05', today)).toBe(0);
    expect(daysSince('2026-10-24', today)).toBe(42);
    expect(daysSince('2026-03-01', new Date(2026, 3, 1, 0, 30))).toBe(31);
    expect(daysSince('sometime', today)).toBeNull();
  });

  it('is due once a waiting submission has been quiet for the chosen weeks', () => {
    expect(followUpDue(entry({ date: '2026-10-24', status: 'sent' }), today, 6)).toBe(6);
    expect(followUpDue(entry({ date: '2026-10-25', status: 'sent' }), today, 6)).toBeNull();
    expect(followUpDue(entry({ date: '2026-09-01', status: 'considering' }), today, 6)).toBe(13);
    // Waiting on the script they asked for to be read.
    expect(followUpDue(withStatus(entry({ date: '2026-08-01' }), 'requested', '2026-10-01'), today, 6)).toBe(9);
  });

  it('leaves alone what is going somewhere, what is over, and what was typed by hand', () => {
    for (const status of ['meeting', 'offer', 'passed', 'Pending', '']) {
      expect(followUpDue(entry({ date: '2026-01-01', status }), today, 6)).toBeNull();
    }
    expect(followUpDue(entry({ date: '', status: 'sent' }), today, 6)).toBeNull();
  });

  it('starts the wait again from a follow-up, keeping the status', () => {
    const chased = withFollowUp(entry({ date: '2026-09-01', status: 'sent' }), '2026-11-20');
    expect(chased.status).toBe('sent');
    expect(chased.history).toEqual([
      { date: '2026-09-01', status: 'sent' },
      { date: '2026-11-20', status: 'sent', kind: 'followUp' },
    ]);
    expect(followUpDue(chased, today, 6)).toBeNull();
    expect(followUpDue(chased, new Date(2027, 0, 1), 6)).toBe(6);
    expect(chased.history!.map(updateLabel)).toEqual(['Sent', 'Followed up']);
  });

  it('drafts a note naming the script and when it went out', () => {
    const note = followUpNote(entry({ date: '2026-10-14', submitted_to: 'Bright Lane Pictures' }), 'The Harbour Light', 'en-US');
    expect(note).toMatch(/^Hi Bright Lane Pictures,\n\n/);
    expect(note).toContain('The Harbour Light, which I sent on Oct 14, 2026.');
    expect(followUpNote(entry({ submitted_to: ' ' }), 'X', 'en-US')).toMatch(/^Hi,\n\n/);
  });
});

describe('when a submission went out', () => {
  it('dates the first step by the entry, for an entry added today and dated back', () => {
    const added = { ...newSubmission('n', '2026-12-06'), date: '2026-10-01' };
    expect(submissionHistory(added)[0]).toEqual({ date: '2026-10-01', status: 'sent' });
    expect(lastActivity(added)).toBe('2026-10-01');
  });

  it('dates a status picked for a new row in Project Properties by the row’s date', () => {
    const row = entry({ date: '2026-10-01', status: '', history: undefined });
    const picked = withStatus(row, 'sent', '2026-12-06');
    expect(submissionHistory(picked)).toEqual([{ date: '2026-10-01', status: 'sent' }]);
    expect(lastActivity(picked)).toBe('2026-10-01');
  });

  it('keeps the day of every later change', () => {
    const asked = withStatus({ ...newSubmission('n', '2026-12-06'), date: '2026-10-01' }, 'requested', '2026-11-20');
    expect(submissionHistory(asked)).toEqual([{ date: '2026-10-01', status: 'sent' }, { date: '2026-11-20', status: 'requested' }]);
    expect(lastActivity(asked)).toBe('2026-11-20');
  });
});

describe('follow-ups, second review', () => {
  it('flags an entry dated back on time, not weeks after it was written down', () => {
    // Added on 6 December, dated 1 October, still Sent: quiet for nine weeks.
    const added = { ...newSubmission('n', '2026-12-06'), date: '2026-10-01', submitted_to: 'Elm Street Films' };
    expect(followUpDue(added, new Date(2026, 11, 6), 6)).toBe(9);
  });

  it('reads the weeks box when the writer leaves it, never on the way to a number', () => {
    expect(parseFollowUpWeeks('12', 6)).toBe(12);
    expect(parseFollowUpWeeks('0', 6)).toBe(1);
    expect(parseFollowUpWeeks('612', 6)).toBe(52);
    expect(parseFollowUpWeeks('', 8)).toBe(8);
    expect(parseFollowUpWeeks('abc', 8)).toBe(8);
    expect(clampFollowUpWeeks(0)).toBe(1);
    expect(clampFollowUpWeeks(Number.NaN)).toBe(6);
  });
});

describe('representation, buyer and deal', () => {
  it('lists what is filled in, the deal first', () => {
    expect(submissionParties(entry({}))).toEqual([]);
    expect(submissionParties(entry({ agency: 'North Agency', management: ' ', buyer: 'Harbour Studios', deal: 'option' })))
      .toEqual(['Deal: Option', 'Buyer: Harbour Studios', 'Agency: North Agency']);
  });

  it('keeps the deal in the history, and an option that becomes a purchase as two steps', () => {
    const optioned = withDeal(entry({ status: 'offer' }), 'option', '2026-11-20');
    const bought = withDeal(optioned, 'purchase', '2027-05-01');
    expect(bought).toMatchObject({ deal: 'purchase', status: 'offer' });
    expect(bought.history!.map((step) => [step.date, updateLabel(step)])).toEqual([
      ['2026-11-02', 'Offer'], ['2026-11-20', 'Deal: Option'], ['2027-05-01', 'Deal: Purchase'],
    ]);
    expect(lastActivity(bought)).toBe('2027-05-01');
    expect(withDeal(bought, 'purchase', '2027-05-02')).toBe(bought);
  });

  it('corrects a choice made the same day, and keeps an earlier deal that ended', () => {
    const optioned = withDeal(entry({}), 'option', '2026-11-20');
    expect(withDeal(optioned, 'purchase', '2026-11-20').history!.map((step) => step.kind)).toEqual([undefined, 'purchase']);
    expect(withDeal(optioned, '', '2026-11-20').history).toEqual(submissionHistory(entry({})));
    expect(withDeal(optioned, '', '2027-11-20')).toMatchObject({ deal: '', history: optioned.history });
  });

  it('dates a deal by its own day on an entry with no status', () => {
    const dealt = withDeal(entry({ status: '', date: '2026-10-01' }), 'option', '2026-11-20');
    expect(submissionHistory(dealt)).toEqual([{ date: '2026-11-20', status: '', kind: 'option' }]);
  });

  it('counts a deal as going somewhere and stops asking for a follow-up', () => {
    const dealt = entry({ date: '2026-01-01', status: 'sent', deal: 'option' });
    expect(submissionTone(dealt)).toBe('good');
    expect(submissionTone({ ...dealt, status: 'passed' })).toBe('closed');
    expect(submissionCounts([dealt])).toEqual({ planned: 0, open: 0, good: 1, closed: 0 });
    expect(followUpDue(dealt, new Date(2026, 11, 5), 6)).toBeNull();
  });

  it('suggests the project’s own representation and the names already used, once each', () => {
    const log = [entry({ agency: 'North Agency' }), entry({ agency: 'Elm Talent ' }), entry({ agency: 'North Agency' }), entry({})];
    expect(partyNames(log, 'agency', 'Elm Talent')).toEqual(['Elm Talent', 'North Agency']);
    expect(partyNames(log, 'buyer')).toEqual([]);
  });
});

it('saves only the field that was typed in, keeping what another device filled in meanwhile', () => {
  const saved = [entry({ agency: 'North Agency', deal: 'option', notes: 'old' }), entry({ id: 'b' })];
  const openTab = [entry({ notes: 'Call in January' }), entry({ id: 'b', notes: 'not left yet' })];
  expect(withTypedField(saved, openTab, { id: 'a', field: 'notes' })).toEqual([{ ...saved[0], notes: 'Call in January' }, saved[1]]);
  expect(withTypedField(saved, openTab, { id: 'gone', field: 'notes' })).toBe(saved);
});

describe('contest deadlines', () => {
  const contest = (over: Partial<SubmissionEntry> = {}): SubmissionEntry => ({
    ...newContest('c', 'd1', '2026-12-05'),
    submitted_to: 'Harbour Screenplay Prize',
    // Added out of order, as a writer may, with one not filled in yet.
    deadlines: [
      { id: 'd2', name: 'Late', date: '2027-02-15', fee: '$70' },
      { id: 'd1', name: 'Early', date: '2026-12-20', fee: '$45' },
      { id: 'd3', name: 'Extended', date: '', fee: '' },
    ],
    ...over,
  });
  const dec = (day: number) => new Date(2026, 11, day, 9, 30);

  it('starts as a contest to enter, neither sent nor waiting', () => {
    const fresh = newContest('c', 'd1', '2026-12-05');
    expect(fresh).toMatchObject({ status: 'planned', date: '', type: 'Contest', remind_days: 7, deadlines: [{ id: 'd1', name: '', date: '', fee: '' }] });
    expect(submissionCounts([fresh])).toEqual({ planned: 1, open: 0, good: 0, closed: 0 });
    expect(followUpDue(fresh, new Date(2027, 5, 1), 6)).toBeNull();
    expect(missedDeadline(fresh, dec(5))).toBeNull();
    expect(deadlineDue(fresh, dec(5))).toBe(false);
  });

  it('moves to the next deadline and fee when one closes, the closing day still in time', () => {
    expect(plannedDeadline(contest(), dec(20))?.id).toBe('d1');
    expect(deadlineDetails(contest(), dec(20))).toEqual(['Deadline: Early', 'Entry fee: $45']);
    expect(deadlineDetails(contest(), dec(21))).toEqual(['Deadline: Late', 'Entry fee: $70']);
    expect(missedDeadline(contest(), dec(21))).toBeNull();
    expect(plannedDeadline(contest(), new Date(2027, 1, 16))).toBeUndefined();
    expect(missedDeadline(contest(), new Date(2027, 1, 16))?.id).toBe('d2');
  });

  it('reminds the chosen days before each closing date, or never', () => {
    expect([12, 13, 20, 21].map((day) => deadlineDue(contest(), dec(day)))).toEqual([false, true, true, false]);
    expect(deadlineDue(contest(), new Date(2027, 1, 8))).toBe(true);
    expect(deadlineDue(contest({ remind_days: undefined }), dec(13))).toBe(true);
    expect(deadlineDue(contest({ remind_days: 0 }), dec(19))).toBe(false);
    expect(deadlineDue(contest({ remind_days: 0 }), dec(20))).toBe(true);
    expect(deadlineDue(contest({ remind_days: null }), dec(20))).toBe(false);
    expect(deadlineDue(withStatus(contest(), 'sent', '2026-12-14'), dec(14))).toBe(false);
  });

  it('dates an entry the day it is sent, and keeps the fee it was sent under', () => {
    const sent = withStatus(contest(), 'sent', '2026-12-28');
    expect(sent.date).toBe('2026-12-28');
    expect(submissionHistory(sent)).toEqual([{ date: '2026-12-05', status: 'planned' }, { date: '2026-12-28', status: 'sent' }]);
    expect(deadlineDetails(sent, new Date(2027, 5, 1))).toEqual(['Deadline: Late', 'Entry fee: $70']);
    // Sent on a day the writer already gave.
    expect(withStatus(contest({ date: '2026-12-10' }), 'sent', '2026-12-28')).toMatchObject({ date: '2026-12-10', history: [{}, { date: '2026-12-10' }] });
    // Decided against: it was never sent.
    expect(withStatus(contest(), 'passed', '2026-12-28').date).toBe('');
  });

  it('starts the log again when an entry just added turns out not to be sent', () => {
    expect(withStatus(newSubmission('n', '2026-12-06'), 'planned', '2026-12-06')).toMatchObject({ date: '', history: [{ date: '2026-12-06', status: 'planned' }] });
    const met = withStatus(newSubmission('n', '2026-12-05'), 'meeting', '2026-12-06');
    expect(withStatus(met, 'planned', '2026-12-07')).toMatchObject({ date: '2026-12-05', history: [{}, {}, { status: 'planned' }] });
  });

  it('keeps the day a script went out when it is set to be entered by mistake, and back', () => {
    const sent = newSubmission('n', '2026-03-01');
    const slip = withStatus(sent, 'planned', '2026-12-31');
    expect(slip).toMatchObject({ date: '2026-03-01', history: [{ date: '2026-03-01', status: 'sent' }, { date: '2026-12-31', status: 'planned' }] });
    // Put right the same day: as if it never happened.
    expect(withStatus(slip, 'sent', '2026-12-31')).toEqual(sent);
    // Noticed later: the date stays, and both steps keep their own days.
    expect(withStatus(slip, 'sent', '2027-01-02')).toMatchObject({
      date: '2026-03-01',
      history: [{ date: '2026-03-01', status: 'sent' }, { date: '2026-12-31', status: 'planned' }, { date: '2027-01-02', status: 'sent' }],
    });
    // A log kept before the tracker has no history to read the day from.
    const old = entry({ date: '2026-03-01', status: 'sent', history: undefined });
    expect(withStatus(withStatus(old, 'planned', '2026-12-31'), 'sent', '2026-12-31')).toMatchObject({ date: '2026-03-01', status: 'sent' });
    // Sent today, then there and back: still today.
    const today = newSubmission('n', '2026-12-31');
    expect(withStatus(withStatus(today, 'planned', '2026-12-31'), 'sent', '2026-12-31').date).toBe('2026-12-31');
  });

  it('lists what closes soonest first, then the rest by activity', () => {
    const late = contest({ id: 'late', deadlines: [{ id: 'x', name: '', date: '2027-03-01', fee: '' }] });
    const over = contest({ id: 'over', deadlines: [{ id: 'x', name: '', date: '2026-12-01', fee: '' }] });
    const recent = entry({ id: 'recent', date: '2026-12-06' });
    expect(sortSubmissions([over, late, recent, contest()], dec(7)).map((e) => e.id)).toEqual(['c', 'late', 'recent', 'over']);
  });

  it('reads the reminder box: a number of days, none when emptied', () => {
    expect(['14', ' ', '-3', '500', 'x'].map((text) => parseRemindDays(text, 7))).toEqual([14, null, 0, 90, 7]);
  });

  it('saves only the deadline field typed in', () => {
    const typed = { id: 'c', deadline: 'd1', field: 'fee' } as const;
    const local = withFieldValue([contest()], typed, '$50');
    const elsewhere = withFieldValue([contest({ notes: 'From the phone' })], { id: 'c', deadline: 'd1', field: 'name' }, 'First');
    const [saved] = withTypedField(elsewhere, local, typed);
    expect(saved.notes).toBe('From the phone');
    expect(saved.deadlines![1]).toEqual({ id: 'd1', name: 'First', date: '2026-12-20', fee: '$50' });
    // Removed on another device: it stays removed.
    expect(withTypedField([contest({ deadlines: [] })], local, typed)[0].deadlines).toEqual([]);
  });
});
