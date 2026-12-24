/** Co-writing by invite code: the app's client against the server's own relay. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CowriteRelay, COWRITE_CLOSE, COWRITE_PATH, COWRITE_PROTOCOL as SERVER_PROTOCOL } from '../../../../collab-server/src/services/cowriteRelay';
import { PUBLIC_COLLAB_WS } from '../../config';
import { sha256Hex } from '../../utils/sha256';
import { CowriteHost } from './CowriteHost';
import { CowriteProvider, type CowriteOptions } from './CowriteProvider';
import { deriveInvite, importKey, newSessionKeyBytes, open, seal } from './crypto';
import { formatInviteCode, newInviteCode, parseInviteCode } from './inviteCode';
import { COWRITE_PATH as APP_PATH, COWRITE_PROTOCOL, CowriteClose, Frame, type CowriteRole } from './protocol';

/** A socket pair in memory. `seen` is everything the server was handed. */
class Network {
  relay: CowriteRelay;
  seen: (string | Uint8Array)[] = [];
  up = true;
  private open = new Set<{ cut: () => void }>();

  constructor(limits: Partial<ConstructorParameters<typeof CowriteRelay>[0]> = {}) {
    this.relay = new CowriteRelay({ sha256Hex, ...limits });
  }

  /** Every connection drops at once, as when the server restarts. */
  restart(): void {
    const sockets = [...this.open];
    this.relay = new CowriteRelay({ sha256Hex });
    sockets.forEach((s) => s.cut());
  }

  connect = (): WebSocket => {
    const client = {
      readyState: 0, binaryType: '', bufferedAmount: 0,
      onopen: null as null | (() => void),
      onmessage: null as null | ((e: { data: unknown }) => void),
      onclose: null as null | ((e: { code: number }) => void),
      send: (data: string | Uint8Array) => {
        this.seen.push(data);
        queueMicrotask(() => connection?.message(data));
      },
      // After what was sent before it, as a real socket does.
      close: () => queueMicrotask(() => shut(1000)),
    };
    let connection: ReturnType<CowriteRelay['connect']> | null = null;
    const shut = (code: number) => {
      if (client.readyState === 3) return;
      client.readyState = 3;
      this.open.delete(entry);
      connection?.closed();
      setTimeout(() => client.onclose?.({ code }), 0);
    };
    const entry = { cut: () => shut(1006), client };
    this.open.add(entry);
    setTimeout(() => {
      if (!this.up) return shut(1006);
      if (client.readyState !== 0) return;
      client.readyState = 1;
      connection = this.relay.connect({
        bufferedAmount: 0,
        send: (data) => {
          const copy = typeof data === 'string' ? data : data.slice().buffer;
          setTimeout(() => { if (client.readyState === 1) client.onmessage?.({ data: copy }); }, 0);
        },
        close: (code) => { setTimeout(() => shut(code), 0); },
      });
      client.onopen?.();
    }, 0);
    return client as unknown as WebSocket;
  };

  cutLast(): void { [...this.open].at(-1)!.cut(); }
}

const running: CowriteProvider[] = [];
afterEach(() => { running.splice(0).forEach((p) => p.destroy()); });

function start(net: Network, entry: CowriteOptions['entry'], extra: Partial<CowriteOptions> = {}, document = new Y.Doc()) {
  const provider = new CowriteProvider({ wsUrl: 'wss://test', document, entry, createSocket: net.connect, ...extra });
  running.push(provider);
  return { provider, document, text: document.getText('t') };
}

function hostOf(net: Network, text = 'FADE IN:', extra: Partial<CowriteOptions> = {}) {
  const host = new CowriteHost('wss://test');
  host.shareDocument('Heist');
  const document = new Y.Doc();
  document.getText('t').insert(0, text);
  return { host, ...start(net, { host }, extra, document) };
}

async function guestOf(net: Network, host: CowriteHost, role: CowriteRole = 'editor', extra: Partial<CowriteOptions> = {}) {
  const invite = await host.addInvite('Sam', role);
  const secrets = await deriveInvite(invite.code);
  return { invite, secrets, ...start(net, { invite: secrets }, extra) };
}

const eventually = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 });

describe('invite codes', () => {
  it('makes codes that read back as themselves, however they are typed', () => {
    const code = newInviteCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/);
    const shown = formatInviteCode(code, PUBLIC_COLLAB_WS);
    expect(shown).toMatch(/^(.{4}-){3}.{4}$/);
    for (const typed of [shown, shown.toLowerCase(), ` ${code} `, shown.replace(/-/g, ' '), shown.replace(/-/g, '–')]) {
      expect(parseInviteCode(typed)).toEqual({ code, wsUrl: PUBLIC_COLLAB_WS });
    }
  });

  it('takes the letters people misread for digits', () => {
    expect(parseInviteCode('OIL0-1111-2222-3333')?.code).toBe('0110111122223333');
  });

  it('names a server that is not the public one', () => {
    const code = '0123456789ABCDEF';
    for (const wsUrl of ['wss://write.example.com', 'ws://192.168.1.5:4000']) {
      expect(parseInviteCode(formatInviteCode(code, wsUrl))).toEqual({ code, wsUrl });
    }
    expect(formatInviteCode(code, 'wss://write.example.com/')).toBe('0123-4567-89AB-CDEF@write.example.com');
  });

  it('leaves links and tokens to the ordinary way in', () => {
    for (const other of ['', 'https://collab.example.com/collab/abcdefghijklmnop', 'mV3-kPq_8sLw2XyZ01234567890abcde', '0123-4567-89AB-CDEU', '0123-4567-89AB-CDEF@', '0123-4567-89AB-CDEF@a b']) {
      expect(parseInviteCode(other)).toBeNull();
    }
  });
});

describe('encryption', () => {
  it('opens only with the same key, for the same purpose, unaltered', async () => {
    const key = await importKey(newSessionKeyBytes());
    const sealed = await seal(key, 'a', new Uint8Array([1, 2, 3]));
    expect([...await open(key, 'a', sealed)]).toEqual([1, 2, 3]);
    await expect(open(key, 'b', sealed)).rejects.toThrow();
    await expect(open(await importKey(newSessionKeyBytes()), 'a', sealed)).rejects.toThrow();
    sealed[sealed.length - 1] ^= 1;
    await expect(open(key, 'a', sealed)).rejects.toThrow();
  });
});

describe('a co-writing session', () => {
  it('speaks the same protocol as the server', () => {
    expect(COWRITE_PROTOCOL).toBe(SERVER_PROTOCOL);
    expect(APP_PATH).toBe(COWRITE_PATH);
    expect(CowriteClose).toEqual(COWRITE_CLOSE);
  });

  it('brings a guest the script, then keeps everybody in step', async () => {
    const net = new Network();
    const { host, provider, text } = hostOf(net);
    await provider.ready;
    const guest = await guestOf(net, host);
    expect(await guest.provider.ready).toEqual({ role: 'editor', title: 'Heist' });
    await eventually(() => expect(guest.text.toString()).toBe('FADE IN:'));
    const second = await guestOf(net, host);
    await eventually(() => expect(second.text.toString()).toBe('FADE IN:'));
    guest.text.insert(8, ' INT. BANK');
    text.insert(0, '1. ');
    await eventually(() => {
      for (const t of [text, guest.text, second.text]) expect(t.toString()).toBe('1. FADE IN: INT. BANK');
    });
  });

  it('shows who is there, and that they have gone', async () => {
    const net = new Network();
    const { host, provider } = hostOf(net);
    provider.setAwarenessField('user', { name: 'Ana' });
    await provider.ready;
    const guest = await guestOf(net, host);
    guest.provider.setAwarenessField('user', { name: 'Sam' });
    const names = (p: CowriteProvider) => [...p.awareness.getStates().values()].map((s) => s.user?.name).filter(Boolean).sort();
    await eventually(() => {
      expect(names(provider)).toEqual(['Ana', 'Sam']);
      expect(names(guest.provider)).toEqual(['Ana', 'Sam']);
    });
    guest.provider.destroy();
    await eventually(() => expect(names(provider)).toEqual(['Ana']));
  });

  it('never shows the server the script, a name, the title or a code', async () => {
    const net = new Network();
    const { host, provider } = hostOf(net, 'THE BUTLER DID IT');
    provider.setAwarenessField('user', { name: 'Ana' });
    await provider.ready;
    const guest = await guestOf(net, host);
    await eventually(() => expect(guest.text.toString()).toBe('THE BUTLER DID IT'));
    guest.text.insert(0, 'PERHAPS ');
    await eventually(() => expect(host.invites).toHaveLength(1));
    const all = net.seen.map((d) => (typeof d === 'string' ? d : new TextDecoder('latin1').decode(d))).join('\n');
    expect(net.seen.some((d) => typeof d !== 'string')).toBe(true);
    for (const secret of ['BUTLER', 'PERHAPS', 'Ana', 'Sam', 'Heist', guest.invite.code]) expect(all).not.toContain(secret);
  });

  it('holds a read-only guest to reading, on the server', async () => {
    const net = new Network();
    const { host, provider, text } = hostOf(net);
    await provider.ready;
    const guest = await guestOf(net, host, 'viewer');
    expect((await guest.provider.ready).role).toBe('viewer');
    await eventually(() => expect(guest.text.toString()).toBe('FADE IN:'));
    // A doctored app that sends regardless, as an update and as another kind.
    const doctored = guest.provider as unknown as { role: string; sendFrame: (kind: number, data: Uint8Array) => void };
    doctored.role = 'editor';
    guest.text.insert(0, 'HACKED ');
    doctored.sendFrame(Frame.awareness, new Uint8Array([1, 2, 3]));
    text.insert(8, ' EXT. ROOF');
    await eventually(() => expect(guest.text.toString()).toContain('EXT. ROOF'));
    expect(text.toString()).toBe('FADE IN: EXT. ROOF');
  });

  it('turns out the guest whose code is revoked, and only them', async () => {
    const net = new Network();
    const { host, provider, text } = hostOf(net);
    await provider.ready;
    const onEnded = vi.fn();
    const stays = await guestOf(net, host);
    const goes = await guestOf(net, host, 'editor', { onEnded });
    await Promise.all([stays.provider.ready, goes.provider.ready]);
    host.revokeInvite(goes.invite.id);
    await eventually(() => expect(onEnded).toHaveBeenCalledWith('revoked'));
    text.insert(0, 'X');
    await eventually(() => expect(stays.text.toString()).toBe('XFADE IN:'));
    expect(goes.text.toString()).not.toContain('X');
    await expect(start(net, { invite: goes.secrets }).provider.ready).rejects.toMatchObject({ problem: 'notOpen' });
  });

  it('ends for everybody when the host ends it', async () => {
    const net = new Network();
    const { host, provider } = hostOf(net);
    await provider.ready;
    const onEnded = vi.fn();
    const guest = await guestOf(net, host, 'editor', { onEnded });
    await guest.provider.ready;
    provider.end();
    await eventually(() => expect(onEnded).toHaveBeenCalledWith('ended'));
    expect(net.relay.stats()).toEqual({ rooms: 0, connections: 0 });
  });

  it('refuses a code nobody gave out', async () => {
    const net = new Network();
    const invite = await deriveInvite(newInviteCode());
    await expect(start(net, { invite }).provider.ready).rejects.toMatchObject({ problem: 'notOpen' });
  });

  it('merges what both sides wrote while the server was down, and keeps the codes', async () => {
    const net = new Network();
    const { host, provider, text } = hostOf(net);
    await provider.ready;
    const guest = await guestOf(net, host);
    const other = await guestOf(net, host);
    await eventually(() => {
      expect(guest.text.toString()).toBe('FADE IN:');
      expect(other.text.toString()).toBe('FADE IN:');
    });
    net.up = false;
    net.restart();
    text.insert(0, '[host] ');
    guest.text.insert(guest.text.length, ' [guest]');
    net.up = true;
    await eventually(() => {
      for (const t of [text, guest.text, other.text]) expect(t.toString()).toBe('[host] FADE IN: [guest]');
    });
  }, 20_000);

  it('lets guests carry on without the host, who catches up on return', async () => {
    const net = new Network();
    const { host, provider, text, document } = hostOf(net);
    await provider.ready;
    const guest = await guestOf(net, host);
    await eventually(() => expect(guest.text.toString()).toBe('FADE IN:'));
    provider.destroy();
    guest.text.insert(0, 'MORE ');
    await new Promise((r) => setTimeout(r, 50));
    expect(text.toString()).toBe('FADE IN:');
    await start(net, { host }, {}, document).provider.ready;
    await eventually(() => expect(text.toString()).toBe('MORE FADE IN:'));
  });

  it('ends a session its host has left for good', async () => {
    const net = new Network({ hostGraceMs: 30 });
    const { host, provider } = hostOf(net);
    await provider.ready;
    const onEnded = vi.fn();
    const guest = await guestOf(net, host, 'editor', { onEnded });
    await guest.provider.ready;
    provider.destroy();
    await eventually(() => expect(onEnded).toHaveBeenCalledWith('ended'));
  });

  it('takes guests to the next script, with nothing carried over', async () => {
    const net = new Network();
    const { host, provider } = hostOf(net);
    await provider.ready;
    const onDocumentChanged = vi.fn();
    const guest = await guestOf(net, host, 'editor', { onDocumentChanged });
    await eventually(() => expect(guest.text.toString()).toBe('FADE IN:'));
    provider.destroy();
    host.shareDocument('Sequel');
    const next = new Y.Doc();
    next.getText('t').insert(0, 'PART TWO');
    await start(net, { host }, {}, next).provider.ready;
    await eventually(() => expect(onDocumentChanged).toHaveBeenCalledOnce());
    const followed = start(net, { invite: guest.secrets });
    expect(await followed.provider.ready).toEqual({ role: 'editor', title: 'Sequel' });
    await eventually(() => expect(followed.text.toString()).toBe('PART TWO'));
  });
});

describe('the relay on its own', () => {
  const socket = () => ({ bufferedAmount: 0, send: vi.fn(), close: vi.fn() });
  const id = (c: string) => c.repeat(43);
  const hello = (over = {}) => JSON.stringify({
    v: 1, t: 'host', secret: id('s'), document: { id: id('d'), info: 'x' }, invites: [{ id: id('i'), role: 'viewer', blob: 'b' }], ...over,
  });

  it('refuses anything but an introduction first', () => {
    const relay = new CowriteRelay({ sha256Hex });
    for (const first of ['', '{}', 'null', hello({ v: 2 }), hello({ secret: 'short' }), hello({ invites: 'x' }), hello({ invites: [{ id: id('i'), role: 'owner', blob: '' }] }), new Uint8Array(9)]) {
      const s = socket();
      const c = relay.connect(s);
      c.message(first);
      expect(s.close).toHaveBeenCalledWith(COWRITE_CLOSE.badRequest);
      c.message(hello());
    }
    expect(relay.stats().rooms).toBe(0);
  });

  it('does not let one session claim another one’s code', () => {
    const relay = new CowriteRelay({ sha256Hex });
    const [first, second, guest] = [socket(), socket(), socket()];
    relay.connect(first).message(hello());
    relay.connect(second).message(hello({ secret: id('t') }));
    relay.connect(guest).message(JSON.stringify({ v: 1, t: 'join', invite: id('i') }));
    expect(first.send.mock.calls.some(([m]) => String(m).includes('joined'))).toBe(true);
    expect(second.send.mock.calls.some(([m]) => String(m).includes('joined'))).toBe(false);
  });

  it('keeps to its limits', () => {
    const relay = new CowriteRelay({ sha256Hex, maxRooms: 1, maxPeersPerRoom: 2, burstBytes: 20, bytesPerSecond: 0 });
    const host = socket();
    const hostConnection = relay.connect(host);
    hostConnection.message(hello());
    const refused = socket();
    relay.connect(refused).message(hello({ secret: id('t') }));
    expect(refused.close).toHaveBeenCalledWith(COWRITE_CLOSE.limit);
    const join = JSON.stringify({ v: 1, t: 'join', invite: id('i') });
    relay.connect(socket()).message(join);
    const third = socket();
    relay.connect(third).message(join);
    expect(third.close).toHaveBeenCalledWith(COWRITE_CLOSE.limit);
    hostConnection.message(new Uint8Array(15).fill(1));
    expect(host.close).not.toHaveBeenCalled();
    hostConnection.message(new Uint8Array(15).fill(1));
    expect(host.close).toHaveBeenCalledWith(COWRITE_CLOSE.limit);
  });

  it('takes orders only from the host', () => {
    const relay = new CowriteRelay({ sha256Hex });
    relay.connect(socket()).message(hello());
    const guest = relay.connect(socket());
    guest.message(JSON.stringify({ v: 1, t: 'join', invite: id('i') }));
    guest.message(JSON.stringify({ t: 'end' }));
    guest.message(JSON.stringify({ t: 'invites', invites: [] }));
    expect(relay.stats()).toEqual({ rooms: 1, connections: 2 });
  });
});
