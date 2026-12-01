/**
 * End-to-end check that a live collaboration room is reachable only by the
 * invites issued for it:
 *
 *  - only the user who started a room can add invites to it;
 *  - listing and revoking invites covers only the caller's own;
 *  - an invite opens only its own room over the WebSocket;
 *  - a room with live invites closes only for the user who started it, and
 *    closes for anyone once its invites are revoked (what older apps do);
 *  - resetting a room needs an invite for that room.
 *
 * Starts its own collab server on a spare port with a throwaway database.
 * Does not touch the dev servers.
 *
 *   cd collab-server && NODE_PATH=$PWD/node_modules \
 *     npx ts-node -P tsconfig.json --transpile-only ../test-script/collab-room-access-e2e.ts
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import * as jwt from 'jsonwebtoken';
import WebSocket from 'ws';

const COLLAB_DIR = path.resolve(__dirname, '../collab-server');
const SECRET = 'e2e-room-access-secret';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

async function startCollab(port: number, dataDir: string, log: string[]): Promise<ChildProcess> {
  const child = spawn('npx', ['ts-node', '--transpile-only', 'src/server.ts'], {
    cwd: COLLAB_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      DB_TYPE: 'sqlite',
      JWT_SECRET: SECRET,
      BACKEND_URL: 'http://127.0.0.1:9',
      SMTP_HOST: '', SMTP_PORT: '', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: '',
      GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout!.on('data', (d) => log.push(d.toString()));
  child.stderr!.on('data', (d) => log.push(d.toString()));
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`collab server exited early:\n${log.join('')}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return child;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`collab server did not come up within 30 s:\n${log.join('')}`);
}

const accessToken = (sub: string) =>
  jwt.sign({ sub, email: `${sub}@example.test`, type: 'access' }, SECRET, { expiresIn: '10m' });

// ── Minimal Hocuspocus client: just enough to learn whether auth passes ──

function writeVarUint(out: number[], n: number): void {
  while (n > 0x7f) { out.push((n & 0x7f) | 0x80); n >>>= 7; }
  out.push(n);
}
function writeVarString(out: number[], s: string): void {
  const bytes = Buffer.from(s, 'utf8');
  writeVarUint(out, bytes.length);
  out.push(...bytes);
}
function readVarUint(buf: Buffer, pos: { i: number }): number {
  let n = 0; let shift = 0;
  for (;;) {
    const b = buf[pos.i++];
    n |= (b & 0x7f) << shift;
    if (b < 0x80) return n >>> 0;
    shift += 7;
  }
}
function readVarString(buf: Buffer, pos: { i: number }): string {
  const len = readVarUint(buf, pos);
  const s = buf.subarray(pos.i, pos.i + len).toString('utf8');
  pos.i += len;
  return s;
}

/** Resolves 'authenticated' or 'denied' for a token on a room. */
function tryJoin(port: number, documentName: string, token: string): Promise<'authenticated' | 'denied'> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const timer = setTimeout(() => { ws.terminate(); reject(new Error(`no auth answer for ${documentName}`)); }, 10000);
    ws.on('open', () => {
      // MessageType.Auth = 2, AuthMessageType.Token = 0
      const out: number[] = [];
      writeVarString(out, documentName);
      writeVarUint(out, 2);
      writeVarUint(out, 0);
      writeVarString(out, token);
      ws.send(Buffer.from(out));
    });
    ws.on('message', (data: Buffer) => {
      const pos = { i: 0 };
      const name = readVarString(data, pos);
      if (name !== documentName) return;
      if (readVarUint(data, pos) !== 2) return;
      const kind = readVarUint(data, pos); // 0 = Token, 1 = PermissionDenied, 2 = Authenticated
      if (kind === 0) return;
      clearTimeout(timer);
      ws.close();
      resolve(kind === 2 ? 'authenticated' : 'denied');
    });
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

async function main(): Promise<void> {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opendraft-room-access-'));
  const log: string[] = [];
  let collab: ChildProcess | null = null;
  const base = `http://127.0.0.1:${port}`;
  const call = async (method: string, url: string, body?: unknown, token?: string) => {
    const res = await fetch(`${base}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };

  try {
    collab = await startCollab(port, dataDir, log);
    const alice = accessToken('alice');
    const bob = accessToken('bob');

    // Alice starts a room.
    const guest = await call('POST', '/api/collab/invite',
      { project_id: 'p1', script_id: 's1', collaborator_name: 'Guest', role: 'editor' }, alice);
    assert.strictEqual(guest.status, 201, JSON.stringify(guest.body));
    const nonce: string = guest.body.session_nonce;
    const room = `p1/s1/${nonce}`;
    const host = await call('POST', '/api/collab/invite',
      { project_id: 'p1', script_id: 's1', collaborator_name: 'Host', role: 'editor', session_nonce: nonce }, alice);
    assert.strictEqual(host.status, 201, 'the host may add invites to their own room');

    // Bob cannot invite himself into Alice's room, by naming it or by reuse.
    const forced = await call('POST', '/api/collab/invite',
      { project_id: 'p1', script_id: 's1', collaborator_name: 'Bob', role: 'editor', session_nonce: nonce }, bob);
    assert.strictEqual(forced.status, 403, 'naming another user\'s room must be refused');
    const reused = await call('POST', '/api/collab/invite',
      { project_id: 'p1', script_id: 's1', collaborator_name: 'Bob', role: 'editor' }, bob);
    assert.strictEqual(reused.status, 201);
    assert.notStrictEqual(reused.body.session_nonce, nonce, 'another user gets a room of their own');
    const bobRoom = `p1/s1/${reused.body.session_nonce}`;

    // Listing and revoking cover only the caller's own invites.
    const bobList = await call('GET', '/api/collab/sessions/p1/s1', undefined, bob);
    assert.deepStrictEqual(bobList.body.map((s: { token: string }) => s.token), [reused.body.token]);
    const aliceList = await call('GET', '/api/collab/sessions/p1/s1', undefined, alice);
    assert.strictEqual(aliceList.body.length, 2);
    assert.strictEqual((await call('DELETE', '/api/collab/sessions/p1/s1', undefined, bob)).status, 200);
    assert.strictEqual((await call('GET', `/api/collab/session/${guest.body.token}`)).status, 200,
      'another user revoking must not touch Alice\'s invites');

    // An invite opens only its own room.
    assert.strictEqual(await tryJoin(port, room, guest.body.token), 'authenticated');
    assert.strictEqual(await tryJoin(port, bobRoom, guest.body.token), 'denied');
    assert.strictEqual(await tryJoin(port, 'p1/s1', guest.body.token), 'denied');

    // Resetting needs an invite for that room.
    const bobAgain = await call('POST', '/api/collab/invite',
      { project_id: 'p2', script_id: 's2', collaborator_name: 'Bob', role: 'editor' }, bob);
    assert.strictEqual((await call('POST', '/api/reset-document', { documentName: room, token: bobAgain.body.token })).status, 403);
    assert.strictEqual((await call('POST', '/api/reset-document', { documentName: room, token: host.body.token })).status, 200);

    // Names that would reach this room's saved file under another spelling are refused.
    for (const alias of [`p1--s1/${nonce}`, `p1\\s1/${nonce}`, `p1/s1--${nonce}`, `../p1/s1`]) {
      assert.strictEqual((await call('POST', '/api/close-document', { documentName: alias })).status, 400, alias);
      assert.strictEqual((await call('POST', '/api/reset-document', { documentName: alias, token: host.body.token })).status, 400, alias);
    }

    // Only the creator revokes an invite.
    assert.strictEqual((await call('DELETE', `/api/collab/session/${guest.body.token}`, undefined, bob)).status, 404);
    assert.strictEqual((await call('GET', `/api/collab/session/${guest.body.token}`)).status, 200);

    // A room whose invites expired but were never revoked may still be in use.
    const brief = await call('POST', '/api/collab/invite',
      { project_id: 'p3', script_id: 's3', collaborator_name: 'Guest', role: 'editor', expires_in_hours: 0.0001 }, alice);
    await new Promise((r) => setTimeout(r, 800));
    const briefRoom = `p3/s3/${brief.body.session_nonce}`;
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: briefRoom })).status, 401,
      'an expired but unrevoked room still needs its starter');

    // A room with live invites closes only for whoever started it.
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: room })).status, 401);
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: room }, bob)).status, 403);
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: room }, alice)).status, 200);
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: 'not-a-room' }, alice)).status, 400);

    // Once its invites are revoked, closing needs no sign-in, as older apps do it.
    assert.strictEqual((await call('DELETE', '/api/collab/sessions/p1/s1', undefined, alice)).status, 200);
    assert.strictEqual((await call('POST', '/api/close-document', { documentName: room })).status, 200);

    console.log('Collab room access checks passed.');
  } finally {
    collab?.kill('SIGTERM');
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
