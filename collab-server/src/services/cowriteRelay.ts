/**
 * The relay behind co-writing by invite code.
 *
 * Unlike the Hocuspocus rooms, the server never sees the script here. The
 * host's app makes the session key; what passes through is ciphertext, and
 * nothing is written to disk or logged. The relay knows only who may be in a
 * room, who may write, and which opaque frame goes to whom.
 *
 * Wire format (frontend/src/services/cowrite/protocol.ts is the other half):
 *
 *  - Text frames are JSON control messages. The first one a client sends is
 *    `host` (opens or re-opens a room) or `join` (enters one with an invite).
 *  - Binary frames are `[kind u8][peer u32][ciphertext]`. Going up, `peer` is
 *    who the frame is for, 0 meaning everyone; coming down, it is the sender.
 *
 * A room is named after the SHA-256 of a secret only its host has, so after a
 * restart the host can open the same room again and nobody else can. Rooms
 * live in memory alone, for as long as somebody is in them.
 *
 * No imports on purpose, so the frontend's tests can run its client against
 * this relay (cowriteSession.test.ts).
 */

export const COWRITE_PROTOCOL = 1;
export const COWRITE_PATH = '/cowrite';

/** Frame kinds. A read-only guest may send every kind but UPDATE. */
const SYNC = 0;
const UPDATE = 1;
const AWARENESS = 2;
const FRAME_HEADER = 5;

export const COWRITE_CLOSE = {
  badRequest: 4400,
  unknownInvite: 4401,
  revoked: 4403,
  ended: 4404,
  hostReplaced: 4408,
  documentChanged: 4409,
  limit: 4429,
} as const;

export interface RelaySocket {
  send(data: string | Uint8Array): void;
  close(code: number, reason?: string): void;
  /** Bytes queued for a client that is not keeping up. */
  readonly bufferedAmount: number;
}

export interface RelayOptions {
  sha256Hex: (text: string) => string;
  maxRooms?: number;
  maxPeersPerRoom?: number;
  /** Codes one person may have in use at a time, over all their sessions. */
  maxInvitesPerOwner?: number;
  /** The same for one network address. A person is only who their app says
   *  they are, so this is what holds an app that says otherwise. */
  maxInvitesPerAddress?: number;
  /** How long a room goes on without its host, who alone can revoke codes. */
  hostGraceMs?: number;
  /** Bytes a client may send at once, and per second after that. */
  burstBytes?: number;
  bytesPerSecond?: number;
  maxBufferedBytes?: number;
}

type Role = 'editor' | 'viewer';
interface Invite { id: string; role: Role; blob: string }
interface SharedDocument { id: string; info: string }

interface Room {
  id: string;
  /** Who opened it: a random id their app keeps, and where they connect from. */
  owner: string;
  address: string;
  document: SharedDocument;
  invites: Map<string, Invite>;
  peers: Map<number, Peer>;
  host: Peer | null;
  hostGone: ReturnType<typeof setTimeout> | null;
}

interface Peer {
  id: number;
  socket: RelaySocket;
  room: Room;
  role: Role;
  inviteId: string | null;
  allowance: number;
  allowanceAt: number;
}

const ID = /^[A-Za-z0-9_-]{16,128}$/;
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
/** More than this in one message is not an app being used. */
const MAX_INVITES_READ = 200;
const isBlob = (v: unknown): v is string => typeof v === 'string' && v.length <= 4096;

function parseDocument(value: unknown): SharedDocument | null {
  const doc = value as Partial<SharedDocument> | null;
  return doc && isId(doc.id) && isBlob(doc.info) ? { id: doc.id, info: doc.info } : null;
}

function parseInvites(value: unknown): Map<string, Invite> | null {
  if (!Array.isArray(value) || value.length > MAX_INVITES_READ) return null;
  const invites = new Map<string, Invite>();
  for (const v of value as Partial<Invite>[]) {
    if (!v || !isId(v.id) || !isBlob(v.blob) || (v.role !== 'editor' && v.role !== 'viewer')) return null;
    invites.set(v.id, { id: v.id, role: v.role, blob: v.blob });
  }
  return invites;
}

/** One client's connection: what the socket layer reports to the relay. */
export interface RelayConnection {
  message(data: string | Uint8Array): void;
  closed(): void;
}

export class CowriteRelay {
  private readonly rooms = new Map<string, Room>();
  private readonly roomByInvite = new Map<string, Room>();
  private nextPeerId = 1;
  private readonly sha256Hex: (text: string) => string;
  private readonly limits: Required<Omit<RelayOptions, 'sha256Hex'>>;

  constructor({ sha256Hex, ...limits }: RelayOptions) {
    this.sha256Hex = sha256Hex;
    this.limits = {
      maxRooms: 500,
      maxPeersPerRoom: 20,
      maxInvitesPerOwner: 5,
      maxInvitesPerAddress: 25,
      hostGraceMs: 60 * 60 * 1000,
      burstBytes: 64 * 1024 * 1024,
      bytesPerSecond: 512 * 1024,
      maxBufferedBytes: 64 * 1024 * 1024,
      ...limits,
    };
  }

  stats(): { rooms: number; connections: number } {
    let connections = 0;
    for (const room of this.rooms.values()) connections += room.peers.size;
    return { rooms: this.rooms.size, connections };
  }

  connect(socket: RelaySocket, address = ''): RelayConnection {
    let introduced = false;
    let peer: Peer | null = null;
    return {
      message: (data) => {
        if (!introduced) {
          introduced = true;
          peer = this.enter(socket, address, typeof data === 'string' ? data : '');
          return;
        }
        // Refused or dropped, but the socket has not finished closing.
        if (!peer || peer.room.peers.get(peer.id) !== peer) return;
        if (typeof data === 'string') this.control(peer, data);
        else this.frame(peer, data);
      },
      closed: () => { if (peer) this.leave(peer); },
    };
  }

  private enter(socket: RelaySocket, address: string, text: string): Peer | null {
    const message = parseJson(text);
    if (message?.v === COWRITE_PROTOCOL && message.t === 'host') return this.enterAsHost(socket, address, message);
    if (message?.v === COWRITE_PROTOCOL && message.t === 'join') return this.enterAsGuest(socket, message);
    socket.close(COWRITE_CLOSE.badRequest);
    return null;
  }

  private enterAsHost(socket: RelaySocket, address: string, message: Record<string, unknown>): Peer | null {
    const document = parseDocument(message.document);
    const invites = parseInvites(message.invites);
    if (!isId(message.secret) || !isId(message.owner) || !document || !invites) {
      socket.close(COWRITE_CLOSE.badRequest);
      return null;
    }
    const id = this.sha256Hex(message.secret);
    let room = this.rooms.get(id);
    if (!room) {
      if (this.rooms.size >= this.limits.maxRooms || this.invitesLeftAt(address) <= 0) {
        socket.close(COWRITE_CLOSE.limit);
        return null;
      }
      room = { id, owner: message.owner, address, document, invites: new Map(), peers: new Map(), host: null, hostGone: null };
      this.rooms.set(id, room);
    }
    if (room.hostGone) clearTimeout(room.hostGone);
    room.hostGone = null;

    const previous = room.host;
    const host = this.addPeer(socket, room, 'editor', null);
    room.host = host;
    if (previous) this.drop(previous, COWRITE_CLOSE.hostReplaced);

    // The host opened another script: guests come back in for the new one.
    if (room.document.id !== document.id) {
      for (const peer of [...room.peers.values()]) {
        if (peer !== host) this.drop(peer, COWRITE_CLOSE.documentChanged);
      }
    }
    room.document = document;
    room.owner = message.owner;
    room.address = address;
    const refused = this.setInvites(room, invites);
    this.welcome(host);
    this.tellInvites(host, refused);
    return host;
  }

  private enterAsGuest(socket: RelaySocket, message: Record<string, unknown>): Peer | null {
    const inviteId = isId(message.invite) ? message.invite : '';
    const room = this.roomByInvite.get(inviteId);
    const invite = room?.invites.get(inviteId);
    if (!room || !invite) {
      socket.close(COWRITE_CLOSE.unknownInvite);
      return null;
    }
    if (room.peers.size >= this.limits.maxPeersPerRoom) {
      socket.close(COWRITE_CLOSE.limit);
      return null;
    }
    const guest = this.addPeer(socket, room, invite.role, inviteId);
    this.welcome(guest, invite);
    return guest;
  }

  private addPeer(socket: RelaySocket, room: Room, role: Role, inviteId: string | null): Peer {
    const peer: Peer = {
      id: this.nextPeerId, socket, room, role, inviteId,
      allowance: this.limits.burstBytes, allowanceAt: Date.now(),
    };
    this.nextPeerId = (this.nextPeerId % 0xffffffff) + 1;
    room.peers.set(peer.id, peer);
    return peer;
  }

  private welcome(peer: Peer, invite?: Invite): void {
    const { room } = peer;
    this.send(peer, JSON.stringify({ t: 'welcome', document: room.document, blob: invite?.blob }));
    this.tellOthers(peer, { t: 'joined', peer: peer.id });
  }

  private control(peer: Peer, text: string): void {
    const message = parseJson(text);
    const { room } = peer;
    if (peer !== room.host) return;
    if (message?.t === 'invites') {
      const invites = parseInvites(message.invites);
      if (invites) this.tellInvites(peer, this.setInvites(room, invites));
      else this.drop(peer, COWRITE_CLOSE.badRequest);
    } else if (message?.t === 'end') {
      this.endRoom(room);
    }
  }

  /** The codes an address has left. An open session counts for one even with
   *  no codes, or an address could fill the server with empty ones. */
  private invitesLeftAt(address: string, except?: Room): number {
    let left = this.limits.maxInvitesPerAddress;
    for (const room of this.rooms.values()) {
      if (room !== except && room.address === address) left -= Math.max(1, room.invites.size);
    }
    return left;
  }

  /** The codes a room may have, given those its owner has in others. A session
   *  the owner has dropped out of is left out: their app may have crashed, and
   *  it would hold their codes for as long as guests stay. The address still
   *  answers for it. */
  private invitesAllowed(room: Room): number {
    let left = this.limits.maxInvitesPerOwner;
    for (const other of this.rooms.values()) {
      if (other !== room && other.host && other.owner === room.owner) left -= other.invites.size;
    }
    return Math.max(0, Math.min(left, this.invitesLeftAt(room.address, room)));
  }

  /** Tell the host the limit, and which codes were turned down. */
  private tellInvites(host: Peer, refused: string[]): void {
    this.send(host, JSON.stringify({ t: 'invites', limit: this.limits.maxInvitesPerOwner, refused }));
  }

  /** Returns the ids that were refused: over the limit, or somebody else's. */
  private setInvites(room: Room, invites: Map<string, Invite>): string[] {
    const allowed = this.invitesAllowed(room);
    for (const id of room.invites.keys()) this.roomByInvite.delete(id);
    // Codes already handed out come first.
    const inOrder = [...invites.keys()].sort((a, b) => Number(room.invites.has(b)) - Number(room.invites.has(a)));
    const refused: string[] = [];
    let used = 0;
    for (const id of inOrder) {
      // An id somebody else's room already answers to stays theirs.
      if (used >= allowed || this.roomByInvite.has(id)) {
        invites.delete(id);
        refused.push(id);
      } else {
        this.roomByInvite.set(id, room);
        used++;
      }
    }
    room.invites = invites;
    for (const peer of [...room.peers.values()]) {
      if (peer.inviteId && !invites.has(peer.inviteId)) this.drop(peer, COWRITE_CLOSE.revoked);
    }
    return refused;
  }

  private frame(peer: Peer, data: Uint8Array): void {
    if (data.length <= FRAME_HEADER || data[0] > AWARENESS) {
      this.drop(peer, COWRITE_CLOSE.badRequest);
      return;
    }
    if (!this.withinAllowance(peer, data.length)) {
      this.drop(peer, COWRITE_CLOSE.limit);
      return;
    }
    const kind = data[0];
    // Read-only is enforced here: a frame's kind is sealed into its
    // ciphertext, so an update passed off as another kind will not open.
    if (kind === UPDATE && peer.role !== 'editor') return;

    const { room } = peer;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const target = view.getUint32(1);
    // Copied: the caller's buffer may be reused, and the header changes.
    const out = data.slice();
    new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(1, peer.id);

    if (target) {
      const to = room.peers.get(target);
      if (to && to !== peer) this.send(to, out);
      return;
    }
    if (kind === SYNC) {
      // "What am I missing?" needs one answer, not one from everybody.
      const answers = this.whoAnswers(room, peer);
      if (answers) this.send(answers, out);
      else this.send(peer, JSON.stringify({ t: 'alone' }));
      return;
    }
    for (const other of [...room.peers.values()]) if (other !== peer) this.send(other, out);
  }

  private whoAnswers(room: Room, asking: Peer): Peer | null {
    if (room.host && room.host !== asking) return room.host;
    for (const peer of room.peers.values()) {
      if (peer !== asking && peer.role === 'editor') return peer;
    }
    return null;
  }

  private withinAllowance(peer: Peer, bytes: number): boolean {
    const now = Date.now();
    const earned = ((now - peer.allowanceAt) / 1000) * this.limits.bytesPerSecond;
    peer.allowance = Math.min(this.limits.burstBytes, peer.allowance + earned) - bytes;
    peer.allowanceAt = now;
    return peer.allowance >= 0;
  }

  private send(peer: Peer, data: string | Uint8Array): void {
    if (peer.socket.bufferedAmount > this.limits.maxBufferedBytes) {
      this.drop(peer, COWRITE_CLOSE.limit);
      return;
    }
    peer.socket.send(data);
  }

  private tellOthers(peer: Peer, message: object): void {
    const text = JSON.stringify(message);
    for (const other of [...peer.room.peers.values()]) if (other !== peer) this.send(other, text);
  }

  private drop(peer: Peer, code: number): void {
    this.leave(peer);
    peer.socket.close(code);
  }

  private leave(peer: Peer): void {
    const { room } = peer;
    if (!room.peers.delete(peer.id)) return;
    if (room.host === peer) {
      room.host = null;
      room.hostGone = setTimeout(() => this.endRoom(room), this.limits.hostGraceMs);
    }
    if (room.peers.size === 0) this.forget(room);
    else this.tellOthers(peer, { t: 'left', peer: peer.id });
  }

  private endRoom(room: Room): void {
    const peers = [...room.peers.values()];
    this.forget(room);
    for (const peer of peers) peer.socket.close(COWRITE_CLOSE.ended);
  }

  private forget(room: Room): void {
    if (room.hostGone) clearTimeout(room.hostGone);
    room.hostGone = null;
    room.peers.clear();
    for (const [id, owner] of this.roomByInvite) if (owner === room) this.roomByInvite.delete(id);
    if (this.rooms.get(room.id) === room) this.rooms.delete(room.id);
  }
}

/** Where a client connects from. A proxy adds the address it saw to the end of
 *  X-Forwarded-For; what comes before that is only what the client claimed. */
export function clientAddress(forwardedFor: string, socketAddress: string): string {
  const address = forwardedFor.split(',').pop()!.trim() || socketAddress;
  // One IPv6 connection is given a whole /64, so it counts as one address.
  if (!address.includes(':') || address.includes('.')) return address.replace(/^::ffff:/i, '');
  const [head, tail] = address.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(':') : [];
    groups.push(...Array<string>(Math.max(0, 8 - groups.length - end.length)).fill('0'), ...end);
  }
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':')}::/64`;
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}
