/**
 * Reader copies (backend/app/services/reader_copy_service.py).
 *
 * The writer shares a script by a link on their cloud account: either a
 * frozen copy of it as it stands, or a live one that shows it as last saved.
 * Anyone with the link reads it in the browser (ReaderPage) and can leave
 * feedback on a paragraph, which comes back to the writer here. A copy can
 * expire; revoking it stops the link working at once.
 *
 * For a frozen copy only what a reader sees leaves the device: each
 * paragraph's element and text. Notes, tags, profiles and the rest of the
 * script stay behind. A live copy is read on the server the same way.
 */
import type { JSONContent } from '@tiptap/react';
import { getApiBase } from '../config';
import { authedFetch } from './authedFetch';
import { ApiError, handleNonOkResponse } from './api';
import { jsonBlockText } from '../utils/nodeText';
import { sha256Hex } from '../utils/sha256';
import { isNonPrintingType } from '../utils/nonPrinting';

export interface ReaderBlock { type: string; text: string }

export type ReaderCopyMode = 'frozen' | 'live';

/** How far along a draft can be said to be (STAGES in reader_copy_service.py). */
export const READER_STAGES = ['rough', 'first', 'revised', 'nearly_final'] as const;
export type ReaderStage = typeof READER_STAGES[number];

/** Longest questions the server keeps (MAX_QUESTIONS). */
export const QUESTIONS_MAX = 1000;

/** What the writer tells readers before they start: the draft's stage, and the notes they are after. */
export interface ReaderRequest {
  stage: ReaderStage | null;
  questions: string;
}

export interface ReaderCopySummary extends Partial<ReaderRequest> {
  token: string;
  title: string;
  created_at: string;
  revoked_at: string | null;
  mode: ReaderCopyMode;
  /** ISO time the link stops working, or null for never. */
  expires_at: string | null;
  expired: boolean;
  show_credit?: boolean;
  paragraphs: number;
  feedback_count: number;
  source: { project_id?: string; script_id?: string };
}

export interface ReaderFeedback {
  id: string;
  /** Null for a note on the whole script. */
  paragraph: number | null;
  name: string;
  text: string;
  created_at: string;
  paragraph_text: string | null;
  paragraph_type: string | null;
  /** The words the reader selected in the paragraph, and where they start in it. */
  quote?: string;
  quote_start?: number | null;
}

/** What a reader's note is about: a paragraph as they saw it, or words in it. */
export interface FeedbackTarget {
  paragraph: number;
  seen: string;
  quote?: { text: string; start: number };
}

export interface ReaderCopy extends Partial<ReaderRequest> {
  title: string;
  created_at: string;
  mode: ReaderCopyMode;
  expires_at: string | null;
  show_credit?: boolean;
  blocks: ReaderBlock[];
}

export interface NewReaderCopy {
  mode?: ReaderCopyMode;
  /** ISO time with a time zone; omitted for no expiry. */
  expiresAt?: string | null;
  /** Whether the shared page renders the "Written in OpenDraft" link. */
  showCredit?: boolean;
  request?: ReaderRequest;
}

/** A copy's request; an older server sends none, and a newer one may name a stage this app does not know. */
export function requestOf(copy: { stage?: string | null; questions?: string }): ReaderRequest {
  return { stage: READER_STAGES.find((stage) => stage === copy.stage) ?? null, questions: copy.questions ?? '' };
}

const CREDIT_PREF_KEY = 'opendraft:readerCopyShowCredit';

/** Remembered writer preference for showing "Written in OpenDraft" on shared reader pages (on by default until unchecked). */
export function readCreditPreference(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  try {
    return storage?.getItem(CREDIT_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Save the writer's reader-page credit preference so future links inherit it. */
export function writeCreditPreference(show: boolean, storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): void {
  try {
    storage?.setItem(CREDIT_PREF_KEY, show ? '1' : '0');
  } catch {
    /* best effort when storage is blocked */
  }
}

/**
 * Why a reader's page cannot show a copy: gone (404), expired (410), refused
 * by a server plugin's own check (401 or 403, with the server's detail, for
 * the `reader-gate` slot), or any other error.
 */
export type ReaderFailure = 'gone' | 'expired' | 'error' | { status: number; detail: unknown };

/** The `error` code in a failed request's JSON detail (`{ error, message }`), if any. */
export function errorCode(err: unknown): string | null {
  const detail = err instanceof ApiError ? (err.body as { detail?: unknown } | null)?.detail : null;
  const code = detail && typeof detail === 'object' ? (detail as { error?: unknown }).error : null;
  return typeof code === 'string' ? code : null;
}

/** Longest refusal shown as is; anything longer is not a message meant for the writer. */
const REFUSAL_MAX = 300;

/**
 * Why a plugin's gate refused the writer (a 403 with `detail.message`, such
 * as `quota:check:create_reader_copy`), to show in place of the generic
 * failure. Null for anything else, and for a 403 another dialog already
 * handled (an unverified email).
 */
export function refusalMessage(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.handled || err.status !== 403) return null;
  const detail = (err.body as { detail?: unknown } | null)?.detail;
  const message = detail && typeof detail === 'object' ? (detail as { message?: unknown }).message : null;
  if (typeof message !== 'string') return null;
  const text = message.trim();
  return text && text.length <= REFUSAL_MAX ? text : null;
}

/** A local date (YYYY-MM-DD) for the expiry picker, from a stored ISO time. */
export function expiryChoiceFor(expiresAt: string | null): Expiry {
  if (!expiresAt) return { choice: 'never', date: '' };
  const when = new Date(expiresAt);
  if (Number.isNaN(when.getTime())) return { choice: 'never', date: '' };
  const pad = (n: number) => String(n).padStart(2, '0');
  return { choice: 'date', date: `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}` };
}

export function readerFailure(err: unknown): ReaderFailure {
  const status = err instanceof ApiError ? err.status : 0;
  if (status === 404) return 'gone';
  if (status === 410) return 'expired';
  if (status === 401 || status === 403) {
    return { status, detail: ((err as ApiError).body as { detail?: unknown } | null)?.detail ?? null };
  }
  return 'error';
}

/** A link's expiry as the writer picks it: never, in 7 or 30 days, or at the end of a chosen day. */
export type ExpiryChoice = 'never' | '7' | '30' | 'date';
export interface Expiry { choice: ExpiryChoice; date: string }

/** The expiry as the server takes it: null for none, undefined when the chosen date is not ahead. */
export function expiryTime(expiry: Expiry, now = new Date()): string | null | undefined {
  if (expiry.choice === 'never') return null;
  if (expiry.choice === 'date') {
    // The end of the chosen day, where the writer is.
    const [y, m, d] = expiry.date.split('-').map(Number);
    if (!y || !m || !d) return undefined;
    const end = new Date(y, m - 1, d, 23, 59, 59, 999);
    return end > now ? end.toISOString() : undefined;
  }
  return new Date(now.getTime() + Number(expiry.choice) * 86_400_000).toISOString();
}

/** Nodes that only hold paragraphs side by side: dual dialogue, and an AV script's rows of video and audio cells. */
export const READER_CONTAINERS: ReadonlySet<string> = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

/** Whether a reader never sees a node of this type. */
export const isHiddenFromReaders = (type: string) => type.startsWith('titlePage') || isNonPrintingType(type);

/** What a reader sees of the script: printing paragraphs, in order, side-by-side ones one after the other. */
export function readerBlocks(doc: JSONContent): ReaderBlock[] {
  const out: ReaderBlock[] = [];
  const visit = (node: JSONContent) => {
    const type = node.type ?? '';
    if (READER_CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (isHiddenFromReaders(type)) return;
    out.push({ type, text: jsonBlockText(node) });
  };
  for (const node of doc.content ?? []) visit(node);
  // Blank lines carry nothing for a reader and would only be places to comment on.
  return out.filter((block) => block.text.trim());
}

/** The web address a copy is read at, on the server the API is on. */
export function readerLink(token: string, base = getApiBase(), here = typeof window !== 'undefined' ? window.location.origin : ''): string {
  const url = new URL(base, here || undefined);
  return `${url.origin}${url.pathname.replace(/\/api\/?$/, '')}/read/${encodeURIComponent(token)}`;
}

async function call<T>(path: string, init: RequestInit = {}, signedIn = true): Promise<T> {
  const url = `${getApiBase()}${path}`;
  const options: RequestInit = { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) } };
  // A reader's own requests carry the site's cookies, so a server plugin that
  // put a check in front of a copy can recognise a reader it let through.
  if (!signedIn) options.credentials = init.credentials ?? 'same-origin';
  const res = signedIn ? await authedFetch(url, options) : await fetch(url, options);
  if (!res.ok) {
    if (signedIn) await handleNonOkResponse(res, 'Reader copies');
    throw await readerError(res);
  }
  return res.json() as Promise<T>;
}

/**
 * A reader's failed request, with the server's body. Kept apart from the
 * app's own error handling: a 401 on a shared copy is the copy's own check
 * (see `reader-gate`), not the visitor's account, so it must never sign
 * anyone out or open a sign-in prompt.
 */
async function readerError(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON: keep the text.
  }
  return new ApiError(res.status, body, `Reader copy request failed (${res.status})`);
}

export const readerCopies = {
  /** A live copy sends no paragraphs: the server reads the saved script. */
  create: (title: string, doc: JSONContent, source: { project_id?: string; script_id: string }, options: NewReaderCopy = {}) => {
    const mode = options.mode ?? 'frozen';
    return call<ReaderCopySummary>('/reader-copies', {
      method: 'POST',
      body: JSON.stringify({
        title, source, mode,
        ...(mode === 'frozen' ? { blocks: readerBlocks(doc) } : {}),
        ...(options.expiresAt ? { expires_at: options.expiresAt } : {}),
        ...(options.showCredit !== undefined ? { show_credit: options.showCredit } : {}),
        ...(options.request?.stage ? { stage: options.request.stage } : {}),
        ...(options.request?.questions.trim() ? { questions: options.request.questions.trim() } : {}),
      }),
    });
  },
  /** Set, move or remove (null) a shared copy's expiry. */
  setExpiry: (token: string, expiresAt: string | null) =>
    call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}`, {
      method: 'PATCH', body: JSON.stringify({ expires_at: expiresAt }),
    }),
  /** Show or hide the "Written in OpenDraft" footer link on an existing shared copy. */
  setCredit: (token: string, showCredit: boolean) =>
    call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}`, {
      method: 'PATCH', body: JSON.stringify({ show_credit: showCredit }),
    }),
  /** Change what a shared copy asks of its readers. */
  setRequest: (token: string, { stage, questions }: ReaderRequest) =>
    call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}`, {
      method: 'PATCH', body: JSON.stringify({ stage, questions: questions.trim() }),
    }),
  list: () => call<ReaderCopySummary[]>('/reader-copies'),
  feedback: (token: string) =>
    call<ReaderCopySummary & { feedback: ReaderFeedback[] }>(`/reader-copies/${encodeURIComponent(token)}/feedback`),
  deleteFeedback: (token: string, id: string) =>
    call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}/feedback/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Delete a copy no longer shared, and its notes. */
  forget: (token: string) =>
    call<null>(`/reader-copies/${encodeURIComponent(token)}?permanently=true`, { method: 'DELETE' }),
  revoke: (token: string) => call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  /** For anyone with the link: no account needed. `headers` are for a plugin's own check (`reader-gate`). */
  read: (token: string, headers?: Record<string, string>) =>
    call<ReaderCopy>(`/read/${encodeURIComponent(token)}`, { headers }, false),
  /** Without a target the note is on the whole script. `seen` is the
   * paragraph's text as the reader saw it: a live copy saved again since finds
   * it there, or refuses the note (409, `changed`). */
  sendFeedback: (token: string, target: FeedbackTarget | null, text: string, name: string, headers?: Record<string, string>) =>
    call<{ id: string }>(`/read/${encodeURIComponent(token)}/feedback`, {
      method: 'POST',
      body: JSON.stringify({
        text, name,
        ...(target ? { paragraph: target.paragraph, paragraph_hash: sha256Hex(target.seen) } : {}),
        ...(target?.quote ? { quote: target.quote.text, quote_start: target.quote.start } : {}),
      }),
      headers,
    }, false),
};
