import { describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  ApiError: class extends Error {
    status: number;
    body: unknown;
    constructor(status: number, body?: unknown) { super(String(status)); this.status = status; this.body = body; }
  },
  quotaKind: (error: { status: number; body?: { detail?: { kind?: string } } }) => (error.status !== 402 ? null
    : error.body?.detail?.kind === 'storage' || error.body?.detail?.kind === 'upload' ? error.body.detail.kind : 'files'),
}));
vi.mock('./cloudApi', () => ({ CloudUnreachable: class extends Error {} }));
const { ApiError } = await import('./api') as unknown as { ApiError: new (status: number, body?: unknown) => Error };
const { CloudUnreachable } = await import('./cloudApi');
const {
  MAX_SYNC_ATTEMPTS, RETRY_DELAYS_MS, isDue, isLiveRefusal, isTransient, needsDecision, problemOf, recordFailure, retryIsPointless,
  LARGE_UPLOAD_BYTES, SyncAttempts,
} = await import('./syncAttempts');

describe('sync attempts', () => {
  it('names what went wrong in terms the writer can act on', () => {
    // A 402 says which limit: storage, the number of files (also what an older server's 402 meant), or one upload.
    expect(problemOf(new ApiError(402, { detail: { kind: 'storage' } }), 'upload')).toBe('quota');
    expect(problemOf(new ApiError(402, { detail: { kind: 'files' } }), 'script')).toBe('fileLimit');
    expect(problemOf(new ApiError(402), 'script')).toBe('fileLimit');
    expect(problemOf(new ApiError(402, { detail: { kind: 'upload' } }), 'upload')).toBe('tooLarge');
    expect(problemOf(new ApiError(413), 'upload')).toBe('tooLarge');
    expect(problemOf(new ApiError(415), 'upload')).toBe('fileType');
    expect(problemOf(new ApiError(404), 'download')).toBe('missing');
    expect(problemOf(new ApiError(404), 'details')).toBe('refused');
    expect(problemOf(new ApiError(503), 'script')).toBe('network');
    // An unverified email lifts once the writer verifies it, on any device: waited out, never counted to the limit.
    expect(problemOf(new ApiError(403, { detail: { error: 'email_not_verified' } }), 'script')).toBe('unverified');
    expect(isTransient('unverified')).toBe(true);
    expect(problemOf(new ApiError(403, { detail: { error: 'forbidden' } }), 'script')).toBe('refused');
    expect(problemOf(new CloudUnreachable('cannot reach'), 'script')).toBe('network');
    // A missing file, a full disk or unreadable stored content failed here, not on the way.
    expect(problemOf(new Error('asset file missing'), 'upload')).toBe('local');
    expect(problemOf(new SyntaxError('Unexpected token'), 'script')).toBe('local');
    // cloudApi turns every failed request into CloudUnreachable, so a bare TypeError
    // is a bug in this app: it counts to the limit rather than being retried forever.
    expect(problemOf(new TypeError("Cannot read properties of undefined (reading 'updated_at')"), 'script')).toBe('local');
  });

  it('tells a screenplay edited in a live session from other refusals, and goes to the limit at once', () => {
    const live = new ApiError(409, { detail: { error: 'script_is_live', message: 'edited live' } });
    expect(problemOf(live, 'script')).toBe('live');
    expect(isLiveRefusal(live)).toBe(true);
    expect(problemOf(new ApiError(409, { detail: 'Refusing to overwrite with an empty body' }), 'script')).toBe('refused');
    expect(isLiveRefusal(new ApiError(409))).toBe(false);
    // While sharing cannot be checked, saves wait: that is retried, not a decision.
    expect(problemOf(new ApiError(503, { detail: { error: 'sharing_unavailable' } }), 'script')).toBe('network');
    const record = recordFailure(undefined, 'script:a', 'script', 'Pilot', 'live', 1_000);
    expect(record).toMatchObject({ attempts: MAX_SYNC_ATTEMPTS, next_try: 0 });
    expect(needsDecision(record)).toBe(true);
    expect(retryIsPointless('live')).toBe(true);
    expect(retryIsPointless('refused')).toBe(false);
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

  it('counts a large upload that never gets an answer to the limit, instead of retrying it quietly for ever (#406)', async () => {
    const attempts = new SyncAttempts([], async () => {}, async () => {});
    for (let i = 0; i < MAX_SYNC_ATTEMPTS; i++) {
      await attempts.fail('upload:big', 'upload', 'Beat 1.jpg', new CloudUnreachable('dropped'), LARGE_UPLOAD_BYTES + 1);
    }
    expect(attempts.get('upload:big')!.problem).toBe('drops');
    expect(needsDecision(attempts.get('upload:big'))).toBe(true);

    // A small file, or a server error on a large one, is still an outage: retried at the longest wait.
    for (let i = 0; i < MAX_SYNC_ATTEMPTS + 2; i++) {
      await attempts.fail('upload:small', 'upload', 'a.jpg', new CloudUnreachable('dropped'), 1024);
      await attempts.fail('upload:busy', 'upload', 'b.jpg', new ApiError(503), LARGE_UPLOAD_BYTES + 1);
    }
    expect(attempts.get('upload:small')!.problem).toBe('network');
    expect(needsDecision(attempts.get('upload:small'))).toBe(false);
    expect(attempts.get('upload:busy')!.problem).toBe('network');
    expect(needsDecision(attempts.get('upload:busy'))).toBe(false);
  });
});
