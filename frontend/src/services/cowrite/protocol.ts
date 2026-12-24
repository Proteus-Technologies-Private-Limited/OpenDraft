/** The app's half of the co-writing protocol; collab-server/src/services/cowriteRelay.ts has the other. */
import { platformFetch } from '../platform';

export const COWRITE_PROTOCOL = 1;
export const COWRITE_PATH = '/cowrite';

export const Frame = { sync: 0, update: 1, awareness: 2 } as const;
export type FrameKind = (typeof Frame)[keyof typeof Frame];
export const FRAME_HEADER = 5;

export const CowriteClose = {
  badRequest: 4400,
  unknownInvite: 4401,
  revoked: 4403,
  ended: 4404,
  hostReplaced: 4408,
  documentChanged: 4409,
  limit: 4429,
} as const;

/** A code gives full editing or reading. Suggest is missing on purpose: the
 *  server holds suggesters to suggesting by reading their changes, and here
 *  it cannot read them. */
export type CowriteRole = 'editor' | 'viewer';

export interface SharedDocument { id: string; info: string }
export interface RegisteredInvite { id: string; role: CowriteRole; blob: string }

/** Why a session could not be opened or joined. */
export type CowriteProblem = 'unreachable' | 'notOffered' | 'notOpen' | 'full' | 'refused' | 'insecure' | 'codeLimit';
export class CowriteError extends Error {
  readonly problem: CowriteProblem;
  /** For `codeLimit`: how many codes one person may have in use. */
  readonly limit?: number;
  constructor(problem: CowriteProblem, limit?: number) {
    super(`Co-writing: ${problem}`);
    this.problem = problem;
    this.limit = limit;
  }
}

/** Whether a server offers invite codes. An older or differently set-up one
 *  would take the connection for an ordinary room and never answer. */
export async function checkCowriteServer(wsUrl: string): Promise<void> {
  const base = wsUrl.replace(/^ws/i, 'http').replace(/\/+$/, '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let health: { cowriteProtocol?: unknown } | null;
  try {
    const response = await Promise.race([
      platformFetch(`${base}/health`, { cache: 'no-store' }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), 10_000); }),
    ]);
    if (!response.ok) throw new Error(`answered ${response.status}`);
    health = await response.json();
  } catch (err) {
    console.warn(`[cowrite] ${base} did not answer:`, err);
    throw new CowriteError('unreachable');
  } finally {
    clearTimeout(timer);
  }
  if (health?.cowriteProtocol !== COWRITE_PROTOCOL) throw new CowriteError('notOffered');
}
