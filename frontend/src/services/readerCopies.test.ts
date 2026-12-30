import { describe, expect, it, vi } from 'vitest';

vi.mock('./authedFetch', () => ({ authedFetch: vi.fn() }));
vi.mock('./api', () => ({
  handleNonOkResponse: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number;
    body: unknown;
    handled: boolean;
    constructor(status: number, body: unknown, message: string, handled = false) {
      super(message);
      this.status = status;
      this.body = body;
      this.handled = handled;
    }
  },
}));
vi.mock('../config', () => ({ getApiBase: () => 'https://open-draft.com/api' }));
const {
  readerBlocks, readerLink, readerCopies, expiryTime, readerFailure, errorCode,
  expiryChoiceFor, refusalMessage, requestOf, readCreditPreference, writeCreditPreference,
} = await import('./readerCopies');
const { sha256Hex } = await import('../utils/sha256');
const { authedFetch } = await import('./authedFetch');
const { handleNonOkResponse, ApiError } = await import('./api');

const el = (type: string, text: string, marks?: unknown[]) => ({ type, content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] });

describe('reader copies', () => {
  it('sends only what a reader sees: printing paragraphs as plain text, side-by-side speeches in turn', () => {
    const doc = {
      type: 'doc',
      _notes: [{ id: 'n1', content: 'private' }],
      content: [
        { type: 'titlePage', attrs: { field: 'title' }, content: [{ type: 'text', text: 'PILOT' }] },
        el('sceneHeading', 'INT. KITCHEN - NIGHT'),
        el('action', 'Maya grips the knife.', [{ type: 'scriptNote', attrs: { noteId: 'n1' } }]),
        el('action', '   '),
        {
          type: 'dualDialogue',
          content: [
            { type: 'dualDialogueColumn', content: [el('character', 'MAYA'), el('dialogue', 'Now.')] },
            { type: 'dualDialogueColumn', content: [el('character', 'SAM'), el('dialogue', 'Not yet.')] },
          ],
        },
      ],
    };
    expect(readerBlocks(doc as never)).toEqual([
      { type: 'sceneHeading', text: 'INT. KITCHEN - NIGHT' },
      { type: 'action', text: 'Maya grips the knife.' },
      { type: 'character', text: 'MAYA' },
      { type: 'dialogue', text: 'Now.' },
      { type: 'character', text: 'SAM' },
      { type: 'dialogue', text: 'Not yet.' },
    ]);
  });

  it('reads an AV script row by row, the video cell then the audio cell', () => {
    const cell = (side: string, ...content: unknown[]) => ({ type: 'avCell', attrs: { side }, content });
    const doc = {
      type: 'doc',
      content: [{
        type: 'avBlock',
        content: [
          { type: 'avRow', content: [cell('video', el('avShot', 'WIDE: the harbour'), { type: 'avImage', attrs: { src: 'x' } }), cell('audio', el('avPara', 'NARRATOR: Dawn.'))] },
          { type: 'avRow', content: [cell('video', el('avDirection', 'Slow push in')), cell('audio', el('avPara', 'Gulls.'))] },
        ],
      }],
    };
    expect(readerBlocks(doc as never)).toEqual([
      { type: 'avShot', text: 'WIDE: the harbour' },
      { type: 'avPara', text: 'NARRATOR: Dawn.' },
      { type: 'avDirection', text: 'Slow push in' },
      { type: 'avPara', text: 'Gulls.' },
    ]);
  });

  it('links to the web app on the server the API is on', () => {
    expect(readerLink('abc')).toBe('https://open-draft.com/read/abc');
    expect(readerLink('abc', 'https://draft.example.org/studio/api')).toBe('https://draft.example.org/studio/read/abc');
    expect(readerLink('abc', '/api', 'http://localhost:8008')).toBe('http://localhost:8008/read/abc');
  });

  it('sends a frozen copy its paragraphs, and a live one only where to read them', async () => {
    const sent: Record<string, unknown>[] = [];
    vi.mocked(authedFetch).mockImplementation(async (_url, init) => {
      sent.push(JSON.parse(String((init as RequestInit).body)));
      return new Response(JSON.stringify({ token: 't' }), { status: 200 });
    });
    const doc = { type: 'doc', content: [el('action', 'Hello.')] };
    await readerCopies.create('Pilot', doc as never, { project_id: 'p', script_id: 's' }, { showCredit: true });
    await readerCopies.create('Pilot', doc as never, { project_id: 'p', script_id: 's' }, { mode: 'live', expiresAt: '2030-01-01T00:00:00.000Z', showCredit: false });
    expect(sent[0]).toEqual({ title: 'Pilot', source: { project_id: 'p', script_id: 's' }, mode: 'frozen', blocks: [{ type: 'action', text: 'Hello.' }], show_credit: true });
    expect(sent[1]).toEqual({ title: 'Pilot', source: { project_id: 'p', script_id: 's' }, mode: 'live', expires_at: '2030-01-01T00:00:00.000Z', show_credit: false });
  });

  it('sends what the writer asks of readers, and nothing when they ask nothing', async () => {
    const sent: Record<string, unknown>[] = [];
    vi.mocked(authedFetch).mockImplementation(async (_url, init) => {
      sent.push(JSON.parse(String((init as RequestInit).body)));
      return new Response(JSON.stringify({ token: 't' }), { status: 200 });
    });
    const doc = { type: 'doc', content: [el('action', 'Hello.')] } as never;
    await readerCopies.create('Pilot', doc, { script_id: 's' }, { request: { stage: 'first', questions: ' Big picture only. ' } });
    await readerCopies.create('Pilot', doc, { script_id: 's' }, { request: { stage: null, questions: ' ' } });
    await readerCopies.setRequest('t', { stage: null, questions: '' });
    expect(sent[0]).toMatchObject({ stage: 'first', questions: 'Big picture only.' });
    expect(sent[1]).not.toHaveProperty('stage');
    expect(sent[1]).not.toHaveProperty('questions');
    expect(sent[2]).toEqual({ stage: null, questions: '' });
  });

  it('reads a copy from an older server, or with a stage it does not know', () => {
    expect(requestOf({})).toEqual({ stage: null, questions: '' });
    expect(requestOf({ stage: 'someday', questions: 'Is it funny?' })).toEqual({ stage: null, questions: 'Is it funny?' });
    expect(requestOf({ stage: 'nearly_final' }).stage).toBe('nearly_final');
  });

  it('defaults the reader credit preference on and remembers when the writer unchecks it', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(readCreditPreference(storage)).toBe(true);
    writeCreditPreference(false, storage);
    expect(readCreditPreference(storage)).toBe(false);
    writeCreditPreference(true, storage);
    expect(readCreditPreference(storage)).toBe(true);
  });

  it("keeps a reader's refusal away from the app's sign-in handling", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ detail: { error: 'access_check' } }), { status: 401 }),
    );
    vi.stubGlobal('fetch', fetch);
    try {
      const failure = await readerCopies.read('tok', { 'X-Check': '1' }).catch((err: unknown) => err);
      expect(failure).toMatchObject({ status: 401, body: { detail: { error: 'access_check' } } });
      expect(handleNonOkResponse).not.toHaveBeenCalled();
      const init = fetch.mock.calls[0][1] as RequestInit;
      expect(init.credentials).toBe('same-origin');
      expect((init.headers as Record<string, string>)['X-Check']).toBe('1');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('turns the expiry the writer picks into a time ahead, or none', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    expect(expiryTime({ choice: 'never', date: '' }, now)).toBeNull();
    expect(expiryTime({ choice: '7', date: '' }, now)).toBe('2026-12-09T10:00:00.000Z');
    expect(expiryTime({ choice: 'date', date: '' }, now)).toBeUndefined();
    expect(expiryTime({ choice: 'date', date: '2026-11-30' }, now)).toBeUndefined();
    const end = new Date(expiryTime({ choice: 'date', date: '2026-12-31' }, now) as string);
    expect([end.getFullYear(), end.getMonth(), end.getDate(), end.getHours()]).toEqual([2026, 11, 31, 23]);
  });

  it("names the paragraph a reader saw, so a live copy saved since can find it", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ id: 'n' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetch);
    try {
      await readerCopies.sendFeedback('tok', { paragraph: 2, seen: 'Maya grips the knife.' }, 'Tense.', 'Ann');
      await readerCopies.sendFeedback('tok', { paragraph: 2, seen: 'Maya grips the knife.', quote: { text: 'knife', start: 15 } }, 'Tense.', 'Ann');
      await readerCopies.sendFeedback('tok', null, 'Tense.', 'Ann');
      const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
      expect(bodies[0]).toEqual({ paragraph: 2, text: 'Tense.', name: 'Ann', paragraph_hash: sha256Hex('Maya grips the knife.') });
      expect(bodies[1]).toEqual({ ...bodies[0], quote: 'knife', quote_start: 15 });
      expect(bodies[2]).toEqual({ text: 'Tense.', name: 'Ann' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reads the server's error code, and only a structured one", () => {
    expect(errorCode(new ApiError(400, { detail: { error: 'live_source_missing', message: 'x' } }, 'x'))).toBe('live_source_missing');
    expect(errorCode(new ApiError(400, { detail: 'Choose an expiry in the future.' }, 'x'))).toBeNull();
    expect(errorCode(new Error('offline'))).toBeNull();
  });

  it("shows a plugin gate's reason for refusing the writer, and nothing else", () => {
    const refused = (body: unknown, status = 403, handled = false) => new ApiError(status, body, 'x', handled);
    expect(refusalMessage(refused({ detail: { error: 'not_allowed', message: '  Ask the project owner.  ' } })))
      .toBe('Ask the project owner.');
    // Not a refusal: other statuses, plain details, missing or empty messages, errors another dialog handled.
    expect(refusalMessage(refused({ detail: { error: 'x', message: 'Busy.' } }, 503))).toBeNull();
    expect(refusalMessage(refused({ detail: 'Forbidden' }))).toBeNull();
    expect(refusalMessage(refused({ detail: { error: 'x' } }))).toBeNull();
    expect(refusalMessage(refused({ detail: { error: 'x', message: '   ' } }))).toBeNull();
    expect(refusalMessage(refused({ detail: { error: 'x', message: 'y'.repeat(301) } }))).toBeNull();
    expect(refusalMessage(refused({ detail: { error: 'email_not_verified', message: 'Verify.' } }, 403, true))).toBeNull();
    expect(refusalMessage(refused(null))).toBeNull();
    expect(refusalMessage(new Error('offline'))).toBeNull();
  });

  it("opens the expiry picker on the copy's own expiry", () => {
    expect(expiryChoiceFor(null)).toEqual({ choice: 'never', date: '' });
    const at = new Date(2027, 0, 9, 14, 30);
    expect(expiryChoiceFor(at.toISOString())).toEqual({ choice: 'date', date: '2027-01-09' });
    expect(expiryChoiceFor('not a date')).toEqual({ choice: 'never', date: '' });
  });

  it("tells a reader's page why a copy cannot be shown", () => {
    expect(readerFailure(new ApiError(404, null, 'x'))).toBe('gone');
    expect(readerFailure(new ApiError(410, { detail: { error: 'expired' } }, 'x'))).toBe('expired');
    expect(readerFailure(new ApiError(401, { detail: { error: 'access_check' } }, 'x')))
      .toEqual({ status: 401, detail: { error: 'access_check' } });
    expect(readerFailure(new ApiError(403, null, 'x'))).toEqual({ status: 403, detail: null });
    expect(readerFailure(new Error('offline'))).toBe('error');
  });
});

