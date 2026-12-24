/**
 * What the host's app keeps for a co-writing session: the session key, the
 * codes handed out, and the secret that proves to the server whose room it is.
 * In memory only. The session ends with the app, so nothing needs storing.
 */
import { deriveInvite, importKey, newSessionKeyBytes, randomId, sealJson, toBase64Url } from './crypto';
import { newInviteCode } from './inviteCode';
import type { CowriteRole, RegisteredInvite, SharedDocument } from './protocol';

export interface CowriteInvite extends RegisteredInvite {
  code: string;
  /** Who it was made for: the host's own note, never sent. */
  label: string;
}

export class CowriteHost {
  readonly wsUrl: string;
  readonly secret = randomId();
  readonly key: Promise<CryptoKey>;
  private readonly keyBytes = newSessionKeyBytes();
  private sharedDocument: Promise<SharedDocument> | null = null;
  private inviteList: CowriteInvite[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(wsUrl: string) {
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
