/**
 * Frozen reader copies (backend/app/services/reader_copy_service.py).
 *
 * The writer freezes the script as it stands into a copy on their cloud
 * account and shares its link. Anyone with the link reads it in the browser
 * (ReaderPage) and can leave feedback on a paragraph, which comes back to the
 * writer here. Revoking the copy stops the link working.
 *
 * Only what a reader sees leaves the device: each paragraph's element and
 * text. Notes, tags, profiles and the rest of the script stay behind.
 */
import type { JSONContent } from '@tiptap/react';
import { getApiBase } from '../config';
import { authedFetch } from './authedFetch';
import { handleNonOkResponse } from './api';
import { jsonBlockText } from '../utils/nodeText';
import { isNonPrintingType } from '../utils/nonPrinting';

export interface ReaderBlock { type: string; text: string }

export interface ReaderCopySummary {
  token: string;
  title: string;
  created_at: string;
  revoked_at: string | null;
  paragraphs: number;
  feedback_count: number;
  source: { project_id?: string; script_id?: string };
}

export interface ReaderFeedback {
  id: string;
  paragraph: number;
  name: string;
  text: string;
  created_at: string;
  paragraph_text: string | null;
  paragraph_type: string | null;
}

export interface ReaderCopy { title: string; created_at: string; blocks: ReaderBlock[] }

/** Nodes that only hold paragraphs side by side: dual dialogue, and an AV script's rows of video and audio cells. */
const CONTAINERS = new Set(['dualDialogue', 'dualDialogueColumn', 'avBlock', 'avRow', 'avCell']);

/** What a reader sees of the script: printing paragraphs, in order, side-by-side ones one after the other. */
export function readerBlocks(doc: JSONContent): ReaderBlock[] {
  const out: ReaderBlock[] = [];
  const visit = (node: JSONContent) => {
    const type = node.type ?? '';
    if (CONTAINERS.has(type)) {
      for (const child of node.content ?? []) visit(child);
      return;
    }
    if (type.startsWith('titlePage') || isNonPrintingType(type)) return;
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
  const options = { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) } };
  const res = signedIn ? await authedFetch(url, options) : await fetch(url, options);
  if (!res.ok) await handleNonOkResponse(res, 'Reader copies');
  return res.json() as Promise<T>;
}

export const readerCopies = {
  create: (title: string, doc: JSONContent, source: { project_id?: string; script_id: string }) =>
    call<ReaderCopySummary>('/reader-copies', { method: 'POST', body: JSON.stringify({ title, blocks: readerBlocks(doc), source }) }),
  list: () => call<ReaderCopySummary[]>('/reader-copies'),
  feedback: (token: string) =>
    call<ReaderCopySummary & { feedback: ReaderFeedback[] }>(`/reader-copies/${encodeURIComponent(token)}/feedback`),
  deleteFeedback: (token: string, id: string) =>
    call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}/feedback/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Delete a copy no longer shared, and its notes. */
  forget: (token: string) =>
    call<null>(`/reader-copies/${encodeURIComponent(token)}?permanently=true`, { method: 'DELETE' }),
  revoke: (token: string) => call<ReaderCopySummary>(`/reader-copies/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  /** For anyone with the link: no account needed. */
  read: (token: string) => call<ReaderCopy>(`/read/${encodeURIComponent(token)}`, {}, false),
  sendFeedback: (token: string, paragraph: number, text: string, name: string) =>
    call<{ id: string }>(`/read/${encodeURIComponent(token)}/feedback`, {
      method: 'POST', body: JSON.stringify({ paragraph, text, name }),
    }, false),
};
