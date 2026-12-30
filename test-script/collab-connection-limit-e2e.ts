/**
 * End-to-end check of the collab server's WebSocket connection limits, behind
 * a proxy as in production:
 *
 *  - each writer's address has its own limit, although every connection comes
 *    from the proxy;
 *  - an address made up by the client does not get round it;
 *  - closing a connection frees its place;
 *  - the whole server has a limit of its own;
 *  - outside production X-Forwarded-For is ignored;
 *  - a mistyped limit falls back to the default, and 0 switches it off.
 *
 * Starts its own collab servers on spare ports with throwaway databases.
 * Does not touch the dev servers.
 *
 *   cd collab-server && NODE_PATH=$PWD/node_modules \
 *     npx ts-node -P tsconfig.json --transpile-only ../test-script/collab-connection-limit-e2e.ts
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import WebSocket from 'ws';

const COLLAB_DIR = path.resolve(__dirname, '../collab-server');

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

interface Health { connections: { total: number; unique_ips: number } }

class Server {
  private readonly log: string[] = [];
  private readonly sockets: WebSocket[] = [];
  private constructor(
    private readonly child: ChildProcess,
    private readonly port: number,
    private readonly dataDir: string,
  ) {
    child.stdout!.on('data', (d) => this.log.push(d.toString()));
    child.stderr!.on('data', (d) => this.log.push(d.toString()));
  }

  static async start(env: Record<string, string>): Promise<Server> {
    const port = await freePort();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'collab-limit-'));
    // node itself, not npx: stopping npx would leave the server running.
    const child = spawn(process.execPath, ['-r', 'ts-node/register/transpile-only', 'src/server.ts'], {
      cwd: COLLAB_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        HOST: '127.0.0.1',
        DATA_DIR: dataDir,
        DB_TYPE: 'sqlite',
        JWT_SECRET: 'e2e-connection-limit-secret',
        BACKEND_URL: 'http://127.0.0.1:9',
        SMTP_HOST: '', SMTP_PORT: '', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: '',
        GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '',
        INVITE_CODE_SESSIONS: '1',
        RATE_LIMIT_MAX: '1000',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const server = new Server(child, port, dataDir);
    try {
      for (let i = 0; i < 150; i++) {
        if (child.exitCode !== null) throw new Error(`collab server exited early:\n${server.log.join('')}`);
        try { await server.health(); return server; } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`collab server did not come up within 15 s:\n${server.log.join('')}`);
    } catch (error) {
      await server.stop();
      throw error;
    }
  }

  async health(): Promise<Health> {
    const res = await fetch(`http://127.0.0.1:${this.port}/health`);
    if (!res.ok) throw new Error(`/health answered ${res.status}`);
    return await res.json() as Health;
  }

  /** The open socket, or the HTTP status the server refused it with. */
  connect(forwardedFor?: string, route = '/'): Promise<WebSocket | number> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}${route}`, {
        headers: forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {},
        handshakeTimeout: 5000,
      });
      ws.on('open', () => { this.sockets.push(ws); resolve(ws); });
      ws.on('unexpected-response', (_req, res) => { res.resume(); resolve(res.statusCode ?? 0); });
      ws.on('error', reject);
    });
  }

  async opens(forwardedFor?: string, route?: string): Promise<WebSocket> {
    const result = await this.connect(forwardedFor, route);
    assert.ok(result instanceof WebSocket, `expected ${forwardedFor ?? 'no address'} to connect, got ${result}`);
    return result;
  }

  async waitForTotal(total: number): Promise<void> {
    for (let i = 0; i < 50; i++) {
      if ((await this.health()).connections.total === total) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`the server never got to ${total} connections`);
  }

  async stop(): Promise<void> {
    for (const ws of this.sockets) ws.terminate();
    if (this.child.exitCode === null) {
      const gone = new Promise((r) => this.child.once('exit', r));
      this.child.kill('SIGKILL');
      await gone;
    }
    fs.rmSync(this.dataDir, { recursive: true, force: true });
  }
}

async function withServer(env: Record<string, string>, run: (server: Server) => Promise<void>): Promise<void> {
  const server = await Server.start(env);
  try { await run(server); } finally { await server.stop(); }
}

const checks: [string, () => Promise<void>][] = [
  ['each address has its own limit', () => withServer({ WS_MAX_CONNECTIONS_PER_IP: '2' }, async (s) => {
    const first = await s.opens('203.0.113.1');
    await s.opens('203.0.113.1', '/cowrite');
    assert.strictEqual(await s.connect('203.0.113.1'), 429);
    assert.strictEqual(await s.connect('203.0.113.1', '/cowrite'), 429);
    await s.opens('203.0.113.2');
    assert.strictEqual((await s.health()).connections.unique_ips, 2);

    // What comes before the proxy's own entry is only what the client claimed.
    assert.strictEqual(await s.connect('198.51.100.9, 203.0.113.1'), 429);

    first.close();
    await s.waitForTotal(2);
    await s.opens('203.0.113.1');
    assert.strictEqual(await s.connect('203.0.113.1'), 429);

    // One IPv6 connection is given a whole /64.
    await s.opens('2001:db8:1:2::1');
    await s.opens('2001:db8:1:2::2');
    assert.strictEqual(await s.connect('2001:db8:1:2::3'), 429);
    await s.opens('2001:db8:1:3::1');
  })],
  ['the whole server has a limit', () => withServer({ WS_MAX_CONNECTIONS_TOTAL: '2' }, async (s) => {
    const first = await s.opens('203.0.113.1');
    await s.opens('203.0.113.2', '/cowrite');
    assert.strictEqual(await s.connect('203.0.113.3'), 503);
    first.close();
    await s.waitForTotal(1);
    await s.opens('203.0.113.3');
  })],
  ['outside production the header is ignored', () => withServer({ NODE_ENV: 'development', WS_MAX_CONNECTIONS_PER_IP: '1' }, async (s) => {
    await s.opens('203.0.113.1');
    assert.strictEqual(await s.connect('203.0.113.2'), 429);
  })],
  ['a typo gives the default, 0 means no limit', () => withServer({ WS_MAX_CONNECTIONS_PER_IP: 'lots', WS_MAX_CONNECTIONS_TOTAL: '0' }, async (s) => {
    for (let i = 0; i < 50; i++) await s.opens('203.0.113.1');
    assert.strictEqual(await s.connect('203.0.113.1'), 429);
    await s.opens('203.0.113.2');
  })],
];

async function main(): Promise<void> {
  const results = await Promise.allSettled(checks.map(([, run]) => run()));
  results.forEach((result, i) => {
    const ok = result.status === 'fulfilled';
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${checks[i][0]}`);
    if (!ok) { console.error((result as PromiseRejectedResult).reason); process.exitCode = 1; }
  });
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
