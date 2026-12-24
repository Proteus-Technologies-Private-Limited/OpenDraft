/**
 * What the host's app keeps for a co-writing session: the session key, the
 * codes handed out, and the secret that proves to the server whose room it is.
 * In memory only. The session ends with the app, so nothing needs storing.
 */
import { deriveInvite, importKey, newSessionKeyBytes, randomId, sealJson, toBase64Url } from './crypto';
import { newInviteCode } from './inviteCode';
import { CowriteError, type CowriteRole, type RegisteredInvite, type SharedDocument } from './protocol';

export interface CowriteInvite extends RegisteredInvite {
  code: string;
  /** Who it was made for: the host's own note, never sent. */
  label: string;
}

const OWNER_KEY = 'opendraft:cowriteOwner';

/** A random id for whoever uses this app, so that the server can count their
 *  codes over all their windows. It says nothing about who they are. */
function cowriteOwner(): string {
  try {
    const saved = localStorage.getItem(OWNER_KEY);
    if (saved && /^[A-Za-z0-9_-]{43}$/.test(saved)) return saved;
    const made = randomId();
    localStorage.setItem(OWNER_KEY, made);
    return made;
  } catch {
    // A private window: counted for this session alone.
    return randomId();
  }
}

export class CowriteHost {
  readonly wsUrl: string;
  readonly secret = randomId();
  readonly owner: string;
  /** Codes one person may have in use at a time, once the server has said. */
  limit: number | null = null;
  /** The server turned a code down, and it is gone from the list. */
  onRefused: ((problem: CowriteError) => void) | null = null;
  readonly key: Promise<CryptoKey>;
  private readonly keyBytes = newSessionKeyBytes();
  private sharedDocument: Promise<SharedDocument> | null = null;
  private inviteList: CowriteInvite[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(wsUrl: string, owner = cowriteOwner()) {
    this.owner = owner;
    this.wsUrl = wsUrl.replace(/\/+$/, '');
    this.key = importKey(this.keyBytes);
  }

  get invites(): readonly CowriteInvite[] { return this.inviteList; }

  /** Called whenever a code is added or revoked. */
  onInvitesChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async addInvite(label: string, role: CowriteRole): Promise<CowriteInvite> {
    if (this.limit !== null && this.inviteList.length >= this.limit) throw new CowriteError('codeLimit', this.limit);
    const code = newInviteCode();
    const { id, key } = await deriveInvite(code);
    // The role is locked in with the key, so the server cannot change it unseen.
    const blob = await sealJson(key, 'invite', { key: toBase64Url(this.keyBytes), role });
    const invite: CowriteInvite = { id, role, blob, code, label };
    this.setInvites([...this.inviteList, invite]);
    return invite;
  }

  revokeInvite(id: string): void {
    this.setInvites(this.inviteList.filter((i) => i.id !== id));
  }

  /** The server's answer to the codes it was sent. */
  settleInvites(limit: number, refused: readonly string[]): void {
    const kept = this.inviteList.filter((i) => !refused.includes(i.id));
    const lost = kept.length < this.inviteList.length;
    if (!lost && limit === this.limit) return;
    this.limit = limit;
    this.setInvites(kept);
    if (lost) this.onRefused?.(new CowriteError('codeLimit', limit));
  }

  private setInvites(invites: CowriteInvite[]): void {
    this.inviteList = invites;
    for (const listener of this.listeners) listener();
  }

  /** Share a script from here on. Each one gets an id of its own, so what was
   *  written in the last one can never end up in this one. */
  shareDocument(title: string): void {
    const id = randomId();
    this.sharedDocument = this.key
      .then((key) => sealJson(key, `document:${id}`, { title }))
      .then((info) => ({ id, info }));
  }

  get document(): Promise<SharedDocument> {
    return this.sharedDocument ?? Promise.reject(new Error('No script is being shared'));
  }

  /** What the server is told of the codes: not the codes, nor whose they are. */
  registeredInvites(): RegisteredInvite[] {
    return this.inviteList.map(({ id, role, blob }) => ({ id, role, blob }));
  }
}
