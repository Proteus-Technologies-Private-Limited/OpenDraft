import { describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  ApiError: class extends Error {
    status: number;
    constructor(status: number) { super(String(status)); this.status = status; }
  },
}));
vi.mock('./cloudApi', () => ({ CloudUnreachable: class extends Error {} }));
const { ApiError } = await import('./api') as unknown as { ApiError: new (status: number) => Error };
const { CloudUnreachable } = await import('./cloudApi');
const { MAX_SYNC_ATTEMPTS, RETRY_DELAYS_MS, isDue, needsDecision, problemOf, recordFailure } = await import('./syncAttempts');

describe('sync attempts', () => {
  it('names what went wrong in terms the writer can act on', () => {
    expect(problemOf(new ApiError(402), 'upload')).toBe('quota');
    expect(problemOf(new ApiError(413), 'upload')).toBe('tooLarge');
    expect(problemOf(new ApiError(415), 'upload')).toBe('fileType');
    expect(problemOf(new ApiError(404), 'download')).toBe('missing');
    expect(problemOf(new ApiError(404), 'details')).toBe('refused');
    expect(problemOf(new ApiError(503), 'script')).toBe('network');
    expect(problemOf(new CloudUnreachable('cannot reach'), 'script')).toBe('network');
    expect(problemOf(new TypeError('Failed to fetch'), 'upload')).toBe('network');
    // A missing file, a full disk or unreadable stored content failed here, not on the way.
    expect(problemOf(new Error('asset file missing'), 'upload')).toBe('local');
    expect(problemOf(new SyntaxError('Unexpected token'), 'script')).toBe('local');
  });

  it('waits longer after each refusal and stops at the limit', () => {
    let record;
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS; n++) {
      record = recordFailure(record, 'script:a', 'script', 'Pilot', 'refused', 1_000);
      expect(record.attempts).toBe(n);
      expect(record.next_try).toBe(n < MAX_SYNC_ATTEMPTS ? 1_000 + RETRY_DELAYS_MS[n - 1] : 0);
    }
    expect(needsDecision(record)).toBe(true);
    expect(isDue(record, Number.MAX_SAFE_INTEGER)).toBe(false);
  });

  it('keeps retrying a brief failure at the longest wait, one short of the limit', () => {
    let record;
    for (let n = 1; n <= MAX_SYNC_ATTEMPTS + 3; n++) {
      record = recordFailure(record, 'script:a', 'script', 'Pilot', 'network', 1_000);
      expect(record.attempts).toBe(Math.min(n, MAX_SYNC_ATTEMPTS - 1));
      expect(record.next_try).toBe(1_000 + RETRY_DELAYS_MS[Math.min(n, RETRY_DELAYS_MS.length) - 1]);
    }
    // Every wait is used, the longest included.
    expect(record!.next_try).toBe(1_000 + RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
    expect(needsDecision(record)).toBe(false);
    // A refusal after the outage still reaches the writer.
    expect(needsDecision(recordFailure(record, 'script:a', 'script', 'Pilot', 'refused', 2_000))).toBe(true);
  });

  it('sends a failure no retry can fix straight to the limit', () => {
    const record = recordFailure(undefined, 'upload:a', 'upload', 'a.mov', 'tooLarge', 0);
    expect(record.attempts).toBe(MAX_SYNC_ATTEMPTS);
    expect(needsDecision(record)).toBe(true);
  });

  it('never tries an item the writer left out, and does not ask about it', () => {
    const record = { ...recordFailure(undefined, 'upload:a', 'upload', 'a.mov', 'quota', 0), kept: 1 };
    expect(isDue(record, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(needsDecision(record)).toBe(false);
    expect(recordFailure(record, 'upload:a', 'upload', 'a.mov', 'quota', 5).kept).toBe(1);
  });
});
