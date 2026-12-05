/**
 * The project's Submissions tab: what each entry's status says, the changes
 * it records, and the order and counts the list shows.
 */
import { describe, it, expect } from 'vitest';
import type { SubmissionEntry } from '../services/api';
import {
  formatLogDate, isKnownStatus, lastActivity, logDate, newSubmission, sortSubmissions, statusLabel, statusTone,
  submissionCounts, submissionHistory, withStatus,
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
    expect(sortSubmissions([quiet, undated, busy, recent]).map((e) => e.id)).toEqual(['busy', 'recent', 'quiet', 'undated']);
  });

  it('counts what is out, going somewhere and over', () => {
    const entries = ['sent', 'considering', 'requested', 'meeting', 'passed', 'Pending'].map((status, i) => entry({ id: String(i), status }));
    expect(submissionCounts(entries)).toEqual({ open: 3, good: 2, closed: 1 });
  });

  it('stores and shows days by the writer’s calendar', () => {
    expect(logDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(formatLogDate('2026-01-05', 'en-US')).toBe('Jan 5, 2026');
    expect(formatLogDate('last spring', 'en-US')).toBe('last spring');
  });
});
