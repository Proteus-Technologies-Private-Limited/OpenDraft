/**
 * Keeps one Yjs document in step with everybody else in a co-writing session,
 * through a server that passes on ciphertext and keeps no copy. What
 * HocuspocusProvider does for a room whose server reads the script.
 *
 * With no copy on the server, a newcomer asks the others what it is missing.
 * One of them answers, and asks the same back, so whatever either wrote while
 * apart reaches everybody.
 */
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { fromBase64Url, importKey, open, openJson, seal, type InviteSecrets } from './crypto';
import type { CowriteHost } from './CowriteHost';
import {
  COWRITE_PATH, COWRITE_PROTOCOL, CowriteClose, CowriteError, FRAME_HEADER, Frame,
  type CowriteProblem, type CowriteRole, type FrameKind, type SharedDocument,
} from './protocol';

export type CowriteStatus = 'connecting' | 'connected' | 'synced' | 'disconnected';
export type CowriteEnding = 'ended' | 'revoked' | 'replaced';

export interface CowriteOptions {
  wsUrl: string;
  document: Y.Doc;
  /** The host's session, or the invite a guest came with. */
  entry: { host: CowriteHost } | { invite: InviteSecrets };
  onStatus?: (status: CowriteStatus) => void;
  /** Over for this person, for good. */
  onEnded?: (why: CowriteEnding) => void;
  /** The host opened another script: join again, with a new document. */
  onDocumentChanged?: () => void;
  createSocket?: (url: string) => WebSocket;
}

export interface CowriteWelcome { role: CowriteRole; title: string }

/** First byte inside a sealed sync frame: a question, or one asked in return. */
const ASKING = 0;
const ASKING_BACK = 1;
/** First byte inside a sealed update: as it is typed, or the answer to a question. */
const LIVE = 0;
const ANSWER = 1;

const SOCKET_OPEN = 1;
const FIRST_CONNECTION_MS = 20_000;
const ANSWER_MS = 8_000;
const MAX_RETRY_MS = 15_000;

/** Marks awareness changes as coming from a peer, and which. */
class FromPeer {
  readonly peer: number;
  constructor(peer: number) { this.peer = peer; }
}

const withFirstByte = (first: number, rest: Uint8Array): Uint8Array => {
  const out = new Uint8Array(rest.length + 1);
  out[0] = first;
  out.set(rest, 1);
  return out;
};

const PROBLEM_BY_CODE: Record<number, CowriteProblem> = {
  [CowriteClose.unknownInvite]: 'notOpen',
  [CowriteClose.ended]: 'notOpen',
  [CowriteClose.revoked]: 'notOpen',
  [CowriteClose.limit]: 'full',
  [CowriteClose.badRequest]: 'refused',
};

const ENDING_BY_CODE: Record<number, CowriteEnding> = {
  [CowriteClose.ended]: 'ended',
  [CowriteClose.revoked]: 'revoked',
  [CowriteClose.hostReplaced]: 'replaced',
};

export class CowriteProvider {
  readonly awareness: Awareness;
  /** Settles once: when first let in, or with the reason why not. */
  readonly ready: Promise<CowriteWelcome>;

  private readonly options: CowriteOptions;
  private readonly host: CowriteHost | null;
  private readonly doc: Y.Doc;
  private socket: WebSocket | null = null;
  private key: CryptoKey | null = null;
  private role: CowriteRole = 'editor';
  private documentId: string | null = null;
  private status: CowriteStatus = 'connecting';
  private everSynced = false;
  private destroyed = false;
  private attempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private answerTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly firstTimer: ReturnType<typeof setTimeout>;
  private readonly clientsByPeer = new Map<number, Set<number>>();
  /** Sealing and opening are asynchronous; these keep each side in order. */
  private outgoing: Promise<void> = Promise.resolve();
  private incoming: Promise<void> = Promise.resolve();
  private settleReady: { resolve: (w: CowriteWelcome) => void; reject: (e: CowriteError) => void } | null = null;
  private readonly stopWatchingInvites: () => void;

  constructor(options: CowriteOptions) {
    this.options = options;
    this.doc = options.document;
    this.host = 'host' in options.entry ? options.entry.host : null;
    this.awareness = new Awareness(this.doc);
    this.ready = new Promise((resolve, reject) => { this.settleReady = { resolve, reject }; });
    this.firstTimer = setTimeout(() => this.fail('unreachable'), FIRST_CONNECTION_MS);
    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    this.stopWatchingInvites = this.host?.onInvitesChanged(() => this.sendInvites()) ?? (() => {});
    this.connect();
  }

  setAwarenessField(field: string, value: unknown): void {
    this.awareness.setLocalStateField(field, value);
  }

  /** Host: close the session for everybody, now. */
  end(): void {
    this.sendControl({ t: 'end' });
    this.destroy();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    clearTimeout(this.answerTimer);
    clearTimeout(this.firstTimer);
    this.stopWatchingInvites();
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);
    this.awareness.destroy();
    this.socket?.close();
    this.socket = null;
  }

  // ── Connection ──

  private connect(): void {
    if (this.destroyed) return;
    this.setStatus('connecting');
    const url = `${this.options.wsUrl.replace(/\/+$/, '')}${COWRITE_PATH}`;
    let socket: WebSocket;
    try {
      socket = this.options.createSocket?.(url) ?? new WebSocket(url);
    } catch (err) {
      console.error('[cowrite] could not open a connection:', err);
      this.fail('unreachable');
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    const isCurrent = () => !this.destroyed && this.socket === socket;
    socket.onopen = () => {
      this.introduce()
        .then((hello) => { if (isCurrent()) socket.send(hello); })
        .catch((err) => { console.error('[cowrite] could not introduce this app:', err); socket.close(); });
    };
    socket.onmessage = ({ data }) => {
      this.incoming = this.incoming
        .then(() => { if (isCurrent()) return this.receive(data as string | ArrayBuffer); })
        // One frame that does not open is not worth the session.
        .catch((err) => console.warn('[cowrite] ignored a message:', err));
    };
    // Queued behind the messages before it, so a welcome is never overtaken.
    socket.onclose = ({ code }) => {
      this.incoming = this.incoming.then(() => { if (isCurrent()) this.handleClose(code); });
    };
  }

  private async introduce(): Promise<string> {
    const hello = this.host
      ? { t: 'host', secret: this.host.secret, owner: this.host.owner, document: await this.host.document, invites: this.host.registeredInvites() }
      : { t: 'join', invite: (this.options.entry as { invite: InviteSecrets }).invite.id };
    return JSON.stringify({ v: COWRITE_PROTOCOL, ...hello });
  }

  private handleClose(code: number): void {
    this.socket = null;
    clearTimeout(this.answerTimer);
    this.forgetPeers([...this.clientsByPeer.keys()]);
    if (this.settleReady && code !== CowriteClose.documentChanged) {
      this.fail(PROBLEM_BY_CODE[code] ?? 'unreachable');
      return;
    }
    this.setStatus('disconnected');
    const ending = ENDING_BY_CODE[code];
    if (ending) {
      this.destroy();
      this.options.onEnded?.(ending);
      return;
    }
    if (code === CowriteClose.documentChanged && !this.settleReady) {
      this.documentChanged();
      return;
    }
    // An unknown invite is worth retrying too: after the server restarts, the
    // host has to come back before anybody's code works again.
    const wait = Math.min(MAX_RETRY_MS, 1000 * 2 ** this.attempts) * (0.75 + Math.random() / 2);
    this.attempts++;
    this.retryTimer = setTimeout(() => this.connect(), wait);
  }

  private documentChanged(): void {
    this.destroy();
    this.options.onDocumentChanged?.();
  }

  private fail(problem: CowriteProblem): void {
    const { settleReady } = this;
    if (!settleReady || this.destroyed) return;
    this.settleReady = null;
    this.destroy();
    settleReady.reject(new CowriteError(problem));
  }

  private setStatus(status: CowriteStatus): void {
    if (this.status === status || this.destroyed) return;
    this.status = status;
    this.options.onStatus?.(status);
  }

  // ── Receiving ──

  private async receive(data: string | ArrayBuffer): Promise<void> {
    if (typeof data !== 'string') return this.receiveFrame(new Uint8Array(data));
    const message = JSON.parse(data) as {
      t?: string; peer?: number; document?: SharedDocument; blob?: string; limit?: number; refused?: string[];
    };
    if (message.t === 'welcome' && message.document) {
      await this.receiveWelcome(message.document, message.blob);
    } else if (message.t === 'invites' && message.limit && Array.isArray(message.refused)) {
      this.host?.settleInvites(message.limit, message.refused);
    } else if (message.t === 'joined' && message.peer) {
      this.sendAwareness(message.peer);
      // Nobody could answer before; this one may.
      if (this.status === 'connected') this.askWhatIsMissing();
    } else if (message.t === 'left' && message.peer) {
      this.forgetPeers([message.peer]);
    } else if (message.t === 'alone') {
      clearTimeout(this.answerTimer);
      // The host starts with the script; a guest has nothing until told.
      if (this.host || this.everSynced) this.markSynced();
    }
  }

  private async receiveWelcome(document: SharedDocument, blob?: string): Promise<void> {
    let title = '';
    try {
      if (this.host) {
        this.key = await this.host.key;
      } else {
        const { invite } = this.options.entry as { invite: InviteSecrets };
        const session = await openJson<{ key: string; role: CowriteRole }>(invite.key, 'invite', blob ?? '');
        this.key = await importKey(fromBase64Url(session.key));
        this.role = session.role;
      }
      title = (await openJson<{ title: string }>(this.key, `document:${document.id}`, document.info)).title;
    } catch (err) {
      console.error('[cowrite] the session could not be unlocked:', err);
      this.socket?.close();
      this.fail('refused');
      return;
    }
    if (this.destroyed) return;
    if (this.documentId && this.documentId !== document.id) {
      this.documentChanged();
      return;
    }
    this.documentId = document.id;
    this.attempts = 0;
    clearTimeout(this.firstTimer);
    this.setStatus('connected');
    this.settleReady?.resolve({ role: this.role, title });
    this.settleReady = null;
    this.sendInvites();
    this.askWhatIsMissing();
    this.sendAwareness(0);
  }

  private async receiveFrame(frame: Uint8Array): Promise<void> {
    if (!this.key || frame.length <= FRAME_HEADER) return;
    const kind = frame[0] as FrameKind;
    const peer = new DataView(frame.buffer, frame.byteOffset).getUint32(1);
    const data = await open(this.key, this.contextOf(kind), frame.subarray(FRAME_HEADER));
    if (this.destroyed) return;
    if (kind === Frame.awareness) {
      applyAwarenessUpdate(this.awareness, data, new FromPeer(peer));
    } else if (kind === Frame.update) {
      Y.applyUpdate(this.doc, data.subarray(1), this);
      if (data[0] === ANSWER) this.markSynced();
    } else if (kind === Frame.sync && this.role === 'editor') {
      const missing = Y.encodeStateAsUpdate(this.doc, data.subarray(1));
      if (data[0] === ASKING) {
        this.sendFrame(Frame.update, withFirstByte(ANSWER, missing), peer);
        this.sendFrame(Frame.sync, withFirstByte(ASKING_BACK, Y.encodeStateVector(this.doc)), peer);
      } else {
        // To everybody: the one who asked may not be the only one without it.
        this.sendFrame(Frame.update, withFirstByte(LIVE, missing));
      }
    }
  }

  private forgetPeers(peers: number[]): void {
    for (const peer of peers) {
      const clients = this.clientsByPeer.get(peer);
      this.clientsByPeer.delete(peer);
      if (clients) removeAwarenessStates(this.awareness, [...clients], new FromPeer(peer));
    }
  }

  // ── Sending ──

  private askWhatIsMissing(): void {
    clearTimeout(this.answerTimer);
    this.sendFrame(Frame.sync, withFirstByte(ASKING, Y.encodeStateVector(this.doc)));
    // Whoever was asked may have dropped out before answering.
    this.answerTimer = setTimeout(() => { if (this.status === 'connected') this.askWhatIsMissing(); }, ANSWER_MS);
  }

  private markSynced(): void {
    clearTimeout(this.answerTimer);
    this.everSynced = true;
    this.setStatus('synced');
  }

  private readonly handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this || this.role !== 'editor') return;
    this.sendFrame(Frame.update, withFirstByte(LIVE, update));
  };

  private readonly handleAwarenessUpdate = (
    { added, updated }: { added: number[]; updated: number[] }, origin: unknown,
  ): void => {
    if (origin instanceof FromPeer) {
      const clients = this.clientsByPeer.get(origin.peer) ?? new Set();
      for (const id of [...added, ...updated]) clients.add(id);
      if (clients.size) this.clientsByPeer.set(origin.peer, clients);
    } else if (origin === 'local') {
      this.sendAwareness(0);
    }
  };

  private sendAwareness(peer: number): void {
    if (!this.awareness.getLocalState()) return;
    this.sendFrame(Frame.awareness, encodeAwarenessUpdate(this.awareness, [this.doc.clientID]), peer);
  }

  /** Not connected: nothing is sent, and the next sync makes up for it. */
  private sendFrame(kind: FrameKind, data: Uint8Array, peer = 0): void {
    const { socket, key } = this;
    if (!socket || !key || this.status === 'connecting' || this.status === 'disconnected') return;
    this.outgoing = this.outgoing.then(async () => {
      const sealed = await seal(key, this.contextOf(kind), data);
      if (this.socket !== socket || socket.readyState !== SOCKET_OPEN) return;
      const frame = new Uint8Array(FRAME_HEADER + sealed.length);
      frame[0] = kind;
      new DataView(frame.buffer).setUint32(1, peer);
      frame.set(sealed, FRAME_HEADER);
      socket.send(frame);
    }).catch((err) => console.error('[cowrite] could not send:', err));
  }

  /** The host's word to the server. Held back until the server knows who it is
   *  hearing from; the codes are sent again then. */
  private sendControl(message: object): void {
    if (this.status !== 'connecting' && this.socket?.readyState === SOCKET_OPEN) this.socket.send(JSON.stringify(message));
  }

  private sendInvites(): void {
    if (this.host) this.sendControl({ t: 'invites', invites: this.host.registeredInvites() });
  }

  private contextOf(kind: FrameKind): string {
    return `frame:${this.documentId}:${kind}`;
  }
}
