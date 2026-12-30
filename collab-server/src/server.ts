import { Hocuspocus } from '@hocuspocus/server';
import type {
  onAuthenticatePayload,
  onConnectPayload,
  onDisconnectPayload,
  onLoadDocumentPayload,
  onStoreDocumentPayload,
  onChangePayload,
  beforeHandleMessagePayload,
} from '@hocuspocus/server';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as http from 'http';
import * as https from 'https';
import * as Y from 'yjs';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { WebSocketServer, type WebSocket } from 'ws';

import { config } from './config';
import { ReviewGate, supportsReview, REVIEW_PROTOCOL } from './services/reviewProtocol';
import { reviewDataDirectory, findReviewStateFile, deleteReviewStateFiles } from './services/reviewStorage';
import { initDB, getDB } from './db';
import { seedDemoUser } from './bootstrap/seedDemoUser';
import { verifyAccessToken } from './services/tokenService';
import * as auditService from './services/auditService';
import { checkSuggesterUpdate, suggesterIdOf, updateInMessage, SUGGESTION_REFUSED_CLOSE_CODE, SUGGESTION_REFUSED_REASON, type YjsLike } from './services/suggestionGuard';
import authRoutes from './routes/auth';
import collabRoutes from './routes/collab';
import adminRoutes from './routes/admin';
import internalRoutes from './routes/internal';
import * as liveStats from './services/liveStats';
import { CowriteRelay, clientAddress, COWRITE_PATH, COWRITE_PROTOCOL } from './services/cowriteRelay';
import { standardLimiter } from './middleware/rateLimit';

// ── Data directory for Yjs documents ──
const reviewGate = new ReviewGate();
const reviewY = Y as unknown as YjsLike;
const DATA_DIR = reviewDataDirectory(config.dataDir);
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function docPath(documentName: string): string {
  const safeName = documentName.replace(/[/\\]/g, '--');
  const basename = path.basename(safeName);
  const resolved = path.resolve(DATA_DIR, `${basename}.yjs`);
  if (!resolved.startsWith(path.resolve(DATA_DIR) + path.sep)) {
    throw new Error('Invalid document name');
  }
  return resolved;
}

// ── Invite token validation ──
// Extracted to services/collabValidation.ts to avoid circular imports
// (routes/collab.ts also needs it).

import { validateInviteToken } from './services/collabValidation';
import { parseRoomName, roomNameFor, sessionOpensRoom, type RoomSession } from './services/roomAccess';
import type { CollabSession } from './services/collabValidation';
export { validateInviteToken, type CollabSession };

// ── Connection tracking for WebSocket limits ──

const connectionsPerIp = new Map<string, number>();
const connectionsPerUser = new Map<string, number>();

function incrementCounter(map: Map<string, number>, key: string): number {
  const count = (map.get(key) || 0) + 1;
  map.set(key, count);
  return count;
}

function decrementCounter(map: Map<string, number>, key: string): void {
  const count = (map.get(key) || 1) - 1;
  if (count <= 0) {
    map.delete(key);
  } else {
    map.set(key, count);
  }
}

function totalConnections(): number {
  let total = 0;
  for (const count of connectionsPerIp.values()) total += count;
  return total;
}

// ── Document activity tracking for eviction ──

const docLastActivity = new Map<string, number>();

function touchDocument(documentName: string): void {
  docLastActivity.set(documentName, Date.now());
}

function startDocumentEviction(): void {
  const timeoutMinutes = config.docIdleTimeoutMinutes;
  if (timeoutMinutes <= 0) {
    console.log('Document eviction: disabled');
    return;
  }

  console.log(`Document eviction: idle documents unloaded after ${timeoutMinutes} minutes`);

  setInterval(() => {
    const now = Date.now();
    const timeoutMs = timeoutMinutes * 60 * 1000;

    for (const [docName, lastActive] of docLastActivity.entries()) {
      if (now - lastActive > timeoutMs) {
        const idleMinutes = Math.round((now - lastActive) / 60_000);
        console.log(`Evicting idle document: ${docName} (idle ${idleMinutes}m)`);
        hocuspocus.closeConnections(docName);
        docLastActivity.delete(docName);
      }
    }
  }, 60 * 1000); // Check every minute
}

// ── Hocuspocus WebSocket server ──

const hocuspocus = new Hocuspocus({
  name: 'OpenDraft Collaboration Server',

  async onAuthenticate(data: onAuthenticatePayload) {
    const wireToken = data.token;
    if (!wireToken) {
      throw new Error('No authentication token provided');
    }

    const rawToken = wireToken;
    const reviewCapable = supportsReview(wireToken);

    let userId: string | null = null;
    let userEmail: string | null = null;
    let inviteToken: string;

    // Parse compound token format: "jwt:<access_token>|invite:<invite_token>"
    if (rawToken.includes('|')) {
      const parts: Record<string, string> = {};
      for (const segment of rawToken.split('|')) {
        const colonIdx = segment.indexOf(':');
        if (colonIdx > 0) {
          parts[segment.slice(0, colonIdx)] = segment.slice(colonIdx + 1);
        }
      }

      // Validate JWT if present — but don't reject if it's expired;
      // the invite token is the primary auth, JWT is supplementary identity
      if (parts.jwt) {
        const jwtPayload = verifyAccessToken(parts.jwt);
        if (jwtPayload) {
          userId = jwtPayload.sub;
          userEmail = jwtPayload.email;
        } else {
          console.warn('JWT expired/invalid — continuing with invite token only');
        }
      }

      inviteToken = parts.invite || '';
    } else {
      // Legacy: plain invite token (backward compatibility)
      inviteToken = rawToken;
    }

    if (!inviteToken) {
      throw new Error('No invite token provided');
    }

    // Validate invite token against backend
    const session = await validateInviteToken(inviteToken);
    if (!session) {
      console.error(`[onAuthenticate] Invalid or expired invite token: ${inviteToken.slice(0, 12)}... for doc: ${data.documentName}`);
      throw new Error('Invalid or expired invite token');
    }
    // An invite opens only the room it was issued for.
    if (!sessionOpensRoom(session, data.documentName)) {
      console.error(`[onAuthenticate] Invite ${inviteToken.slice(0, 12)}... was not issued for doc: ${data.documentName}`);
      throw new Error('Invalid or expired invite token');
    }

    // Per-user connection limit check
    const userKey = userId || session.collaborator_name;
    if (config.wsMaxConnectionsPerUser > 0) {
      const userCount = connectionsPerUser.get(userKey) || 0;
      if (userCount >= config.wsMaxConnectionsPerUser) {
        console.warn(`[onAuthenticate] User connection limit reached for: ${userKey} (${userCount}/${config.wsMaxConnectionsPerUser})`);
        throw new Error('Too many connections for this user');
      }
    }
    // Reserve before any further await: no format update may race a legacy join.
    reviewGate.join(data.documentName, data.socketId, reviewCapable);
    const releaseReview = () => reviewGate.leave(data.documentName, data.socketId);
    data.request.socket.once('close', releaseReview);
    try {
      const loaded = data.instance.documents.get(data.documentName);
      if (loaded) reviewGate.checkClient(reviewY, loaded, reviewCapable);
      else if (!reviewCapable) {
        const file = findReviewStateFile(config.dataDir, path.basename(docPath(data.documentName)));
        if (file) {
          const saved = new Y.Doc();
          try {
            Y.applyUpdate(saved, new Uint8Array(fs.readFileSync(file)));
            reviewGate.checkClient(reviewY, saved, false);
          } finally { saved.destroy(); }
        }
      }
    } catch (error) {
      releaseReview();
      data.request.socket.off('close', releaseReview);
      throw error;
    }

    incrementCounter(connectionsPerUser, userKey);

    // A viewer's connection takes no changes at all; Hocuspocus drops them.
    if (session.role === 'viewer') data.connectionConfig.readOnly = true;

    // Store session info in the connection context
    data.context.user = {
      id: userId,
      email: userEmail,
      name: session.collaborator_name,
      projectId: session.project_id,
      scriptId: session.script_id,
      role: session.role || 'editor',
      reviewCapable,
      // What a suggester's suggestions must be signed with beside their name:
      // two people invited under the same name are told apart by it.
      suggesterId: suggesterIdOf((text) => crypto.createHash('sha256').update(text).digest('hex'), inviteToken),
      _connKey: userKey, // internal: for tracking disconnections
    };

    liveStats.addConnection({
      socketId: data.socketId,
      userId,
      name: session.collaborator_name,
      email: userEmail,
      role: session.role || 'editor',
      document: data.documentName,
      projectId: session.project_id,
      scriptId: session.script_id,
      ip: String(data.requestHeaders['x-forwarded-for'] || data.request.socket.remoteAddress || 'unknown').split(',')[0].trim(),
      since: Date.now(),
    });
    data.request.socket.once('close', () => liveStats.removeConnection(data.socketId));

    await auditService.logEvent('connect', userId, data.documentName, {
      name: session.collaborator_name,
      role: session.role,
    });
  },

  async connected(data) {
    const document = data.connection.document;
    document.broadcastStateless(JSON.stringify({ type: 'review-capability', enabled: !reviewGate.hasLegacy(data.documentName) }));
  },

  async onConnect(data: onConnectPayload) {
    const user = data.context?.user;
    console.log(`Client connected to document: ${data.documentName} (${user?.name || 'unknown'}, role: ${user?.role || 'unknown'})`);
    touchDocument(data.documentName);
  },

  async onDisconnect(data: onDisconnectPayload) {
    reviewGate.leave(data.documentName, data.socketId);
    liveStats.removeConnection(data.socketId);
    data.document.broadcastStateless(JSON.stringify({ type: 'review-capability', enabled: !reviewGate.hasLegacy(data.documentName) }));
    const user = data.context?.user;
    console.log(`Client disconnected from document: ${data.documentName} (${user?.name || 'unknown'})`);

    // Decrement per-user connection counter
    if (user?._connKey) {
      decrementCounter(connectionsPerUser, user._connKey);
    }

    await auditService.logEvent('disconnect', user?.id || null, data.documentName, {
      name: user?.name,
    });
  },

  /**
   * A suggester's changes must be suggestions, signed with their own name —
   * see services/suggestionGuard. Anything else is refused before it reaches
   * the document, and the connection is closed.
   */
  async beforeHandleMessage(data: beforeHandleMessagePayload) {
    const user = data.context?.user;
    const update = updateInMessage(data.update);
    if (!update) return;
    reviewGate.checkUpdate(reviewY, data.documentName, data.document, update, !!user?.reviewCapable);
    const why = user?.role === 'suggester'
      ? checkSuggesterUpdate(reviewY, data.document, update, { name: user.name, uid: user.suggesterId })
      : null;
    if (why) {
      console.warn(`[suggest] Refused a change from ${user.name} on ${data.documentName}: ${why}`);
      await auditService.logEvent('suggestion_refused', user.id || null, data.documentName, { name: user.name, why });
      // A close code of its own, so the client can say why and stop
      // reconnecting: it would only send the same change again.
      throw Object.assign(new Error(`Suggesters can only suggest: ${why}`), {
        code: SUGGESTION_REFUSED_CLOSE_CODE,
        reason: SUGGESTION_REFUSED_REASON,
      });
    }
    // Apply synchronously with the checks so a legacy authentication cannot
    // slip between validation and commit. Hocuspocus's second apply is a no-op.
    if (!data.connection.readOnly) Y.applyUpdate(data.document, update, data.connection);
  },

  async onChange(data: onChangePayload) {
    // Viewers may trigger onChange during initial Yjs sync (the Collaboration
    // extension seeds the fragment even with editable:false).  Silently ignore
    // these instead of crashing the server.
    if (data.context?.user?.role === 'viewer') {
      return;
    }
    touchDocument(data.documentName);
  },

  async onLoadDocument(data: onLoadDocumentPayload) {
    const filePath = findReviewStateFile(config.dataDir, path.basename(docPath(data.documentName)));

    if (filePath) {
      try {
        const binary = fs.readFileSync(filePath);
        const update = new Uint8Array(binary);
        Y.applyUpdate(data.document, update);
        console.log(`Document loaded from disk: ${data.documentName}`);
      } catch (err) {
        console.error(`Failed to load document ${data.documentName}:`, err);
      }
    } else {
      console.log(`New document (no persisted state): ${data.documentName}`);
    }

    touchDocument(data.documentName);
    await auditService.logEvent('document_load', null, data.documentName);
    return data.document;
  },

  async onStoreDocument(data: onStoreDocumentPayload) {
    const filePath = docPath(data.documentName);

    try {
      const state = Y.encodeStateAsUpdate(data.document);
      fs.writeFileSync(filePath, Buffer.from(state));
      console.log(`Document stored: ${data.documentName}`);
    } catch (err) {
      console.error(`Failed to store document ${data.documentName}:`, err);
    }

    await auditService.logEvent('document_store', null, data.documentName);
  },
});

// ── Co-writing by invite code: an end-to-end encrypted relay, off unless asked for ──

const cowriteRelay = config.inviteCodeSessions
  ? new CowriteRelay({
      sha256Hex: (text) => crypto.createHash('sha256').update(text).digest('hex'),
      maxRooms: config.inviteCodeMaxSessions,
      maxInvitesPerOwner: config.inviteCodesPerUser,
      maxInvitesPerAddress: config.inviteCodesPerAddress,
    })
  : null;

/** Hand an upgraded socket to the relay, and notice when it has gone quiet. */
function handleCowriteSocket(ws: WebSocket, address: string): void {
  if (!cowriteRelay) return;
  const connection = cowriteRelay.connect(ws, address);
  const introduce = setTimeout(() => ws.terminate(), 10_000);
  let alive = true;
  const heartbeat = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 30_000);
  ws.on('pong', () => { alive = true; });
  ws.on('message', (data: Buffer, isBinary: boolean) => {
    clearTimeout(introduce);
    connection.message(isBinary ? data : data.toString('utf8'));
  });
  ws.on('error', (err) => console.warn('[cowrite] socket error:', err.message));
  ws.on('close', () => {
    clearTimeout(introduce);
    clearInterval(heartbeat);
    connection.closed();
  });
}

// ── Express app for REST API ──

const app = express();

// Trust proxy headers. In production (Cloud Run / load balancer) we trust
// every hop; in development the Python backend proxies /auth/* to us from
// the loopback interface, so we trust only loopback there. Without this,
// express-rate-limit throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR whenever the
// backend forwards X-Forwarded-For.
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', true);
} else {
  app.set('trust proxy', 'loopback');
}

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. curl, Tauri, mobile apps)
    if (!origin) return callback(null, true);

    // Allow explicitly configured origins
    if (config.corsOrigins.includes(origin)) return callback(null, true);

    // Allow any private/local network origin (192.168.*, 10.*, 172.16-31.*, localhost, 127.*)
    try {
      const url = new URL(origin);
      const host = url.hostname;
      if (
        host === 'localhost' ||
        host.startsWith('127.') ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        host === '::1' ||
        host === 'tauri.localhost'
      ) {
        return callback(null, true);
      }
    } catch { /* invalid URL, fall through to reject */ }

    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json());

// Admin console: mounted ahead of the request logger and the general limiter
// because it polls every few seconds and has a limiter of its own.
app.use('/admin', adminRoutes);

// Backend → collab audit events: one address sends every writer's events, so
// this sits ahead of the per-IP limiter too, with a limiter of its own.
app.use('/internal', internalRoutes);

// Request metrics for the admin console
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => liveStats.recordRequest(res.statusCode, Date.now() - started));
  next();
});

// Request logger — logs all incoming HTTP requests
app.use((req, _res, next) => {
  console.log(`[http] ${req.method} ${req.path} from ${req.ip} origin=${req.headers.origin || 'none'}`);
  next();
});

app.use(standardLimiter);

// Auth routes
app.use('/auth', authRoutes);

// Collab invite management (create, validate, list, revoke)
// Used by both Tauri desktop/mobile clients and the web frontend.
app.use('/api/collab', collabRoutes);

// Health check with memory & connection stats
app.get('/health', (_req, res) => {
  const mem = process.memoryUsage();

  res.json({
    status: 'ok',
    service: 'opendraft-collab',
    reviewProtocol: REVIEW_PROTOCOL,
    // Absent when this server does not offer co-writing by invite code.
    ...(cowriteRelay && { cowriteProtocol: COWRITE_PROTOCOL, cowrite: cowriteRelay.stats() }),
    uptime: Math.round(process.uptime()),
    database: config.dbType,
    memory: {
      rss_mb: Math.round(mem.rss / 1024 / 1024),
      heap_used_mb: Math.round(mem.heapUsed / 1024 / 1024),
      heap_total_mb: Math.round(mem.heapTotal / 1024 / 1024),
      external_mb: Math.round(mem.external / 1024 / 1024),
    },
    documents: {
      tracked: docLastActivity.size,
    },
    connections: {
      total: totalConnections(),
      unique_ips: connectionsPerIp.size,
      unique_users: connectionsPerUser.size,
    },
  });
});

/** Whether a room still has an invite that was not revoked. Expired ones
 *  count too: connections opened with them are never re-checked, so the
 *  room may still be in use. Ending a session revokes them all. */
async function roomHasLiveInvites(room: RoomSession): Promise<boolean> {
  const row = await getDB().get<{ token: string }>(
    `SELECT token FROM collab_sessions
     WHERE project_id = ? AND script_id = ? AND session_nonce = ? AND active = 1
     LIMIT 1`,
    [room.project_id, room.script_id, room.session_nonce || ''],
  );
  return !!row;
}

/** Whether this user created an invite for the room, i.e. started it. */
async function roomStartedBy(room: RoomSession, userId: string): Promise<boolean> {
  const row = await getDB().get<{ token: string }>(
    `SELECT token FROM collab_sessions
     WHERE project_id = ? AND script_id = ? AND session_nonce = ? AND created_by = ?
     LIMIT 1`,
    [room.project_id, room.script_id, room.session_nonce || '', userId],
  );
  return !!row;
}

// Reset a document's persisted Yjs state (called by host before starting a new collab session)
app.post('/api/reset-document', async (req, res) => {
  const { token } = req.body ?? {};
  const room = parseRoomName(req.body?.documentName);
  if (!room || !token) {
    res.status(400).json({ error: 'documentName and token are required' });
    return;
  }
  const documentName = roomNameFor(room);

  // Validate the invite token to ensure the caller is authorized for this room
  const session = await validateInviteToken(token);
  if (!session || !sessionOpensRoom(session, documentName)) {
    res.status(403).json({ error: 'Invalid or expired token' });
    return;
  }

  // If the document is still in Hocuspocus memory, close connections to force unload.
  // This triggers onStoreDocument (which re-writes the file), so we must delete the file AFTER.
  const doc = hocuspocus.documents?.get(documentName);
  if (doc) {
    hocuspocus.closeConnections(documentName);
    // Brief wait for cleanup to complete
    await new Promise((r) => setTimeout(r, 100));
    console.log(`Document reset (connections closed): ${documentName}`);
  }

  // Delete the persisted .yjs file so the next connection starts fresh
  deleteReviewStateFiles(config.dataDir, path.basename(docPath(documentName)));
  console.log(`Document reset (persisted versions deleted): ${documentName}`);

  docLastActivity.delete(documentName);
  res.json({ status: 'ok' });
});

// Close all connections for a document (called by host after revoking all sessions)
app.post('/api/close-document', async (req, res) => {
  const room = parseRoomName(req.body?.documentName);
  if (!room) {
    res.status(400).json({ error: 'documentName must name a room' });
    return;
  }
  const documentName = roomNameFor(room);

  // A room that still has live invites may be closed only by someone who
  // started it. Once its invites are revoked or expired (what the host does
  // just before closing), closing needs no sign-in, as before.
  try {
    if (await roomHasLiveInvites(room)) {
      const header = req.headers.authorization;
      const caller = header?.startsWith('Bearer ') ? verifyAccessToken(header.slice(7)) : null;
      if (!caller) {
        res.status(401).json({ error: 'Sign in to end this session' });
        return;
      }
      if (!await roomStartedBy(room, caller.sub)) {
        res.status(403).json({ error: 'This session is still active' });
        return;
      }
    }
  } catch (err) {
    console.error('Close document check failed:', err);
    res.status(500).json({ error: 'Internal server error' });
    return;
  }

  // Close all active WebSocket connections for this document.
  // Guests will try to reconnect — their revoked tokens will fail auth,
  // triggering onAuthenticationFailed on the client which exits collab mode.
  hocuspocus.closeConnections(documentName);
  console.log(`Document closed (all connections kicked): ${documentName}`);

  // Also clean up the persisted Yjs file
  deleteReviewStateFiles(config.dataDir, path.basename(docPath(documentName)));
  console.log(`Persisted document versions deleted: ${documentName}`);

  docLastActivity.delete(documentName);
  res.json({ status: 'ok' });
});

// ── Bootstrap: init DB then start HTTP(S) server ──

async function main(): Promise<void> {
  // Initialize database (async — needed for PostgreSQL)
  await initDB();
  // Seed the demo user once the schema exists. No-op unless SEED_DEMO_USER is set.
  await seedDemoUser();

  const HOST = config.host;
  const PORT = config.port;
  let httpServer: http.Server | https.Server;

  if (config.tlsCert && config.tlsKey) {
    const cert = fs.readFileSync(config.tlsCert);
    const key = fs.readFileSync(config.tlsKey);
    httpServer = https.createServer({ cert, key }, app);
    console.log('TLS enabled (wss://)');
  } else {
    httpServer = http.createServer(app);
    console.log('TLS disabled (ws://)');
  }

  // WebSocket server (noServer mode — we handle upgrade manually)
  const wss = new WebSocketServer({ noServer: true });
  const cowriteWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  httpServer.on('upgrade', (request, socket, head) => {
    // In production everybody arrives through the proxy, so the socket's own
    // address is the proxy's: count by the address the proxy reports instead,
    // or all writers would share one address's limit.
    const forwarded = process.env.NODE_ENV === 'production' ? request.headers['x-forwarded-for'] : undefined;
    const ip = clientAddress(String(forwarded || ''), request.socket.remoteAddress || 'unknown');

    // Whole-server limit check
    if (config.wsMaxConnectionsTotal > 0) {
      const total = totalConnections();
      if (total >= config.wsMaxConnectionsTotal) {
        console.warn(`[upgrade] Server connection limit reached (${total}/${config.wsMaxConnectionsTotal})`);
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    // Per-IP connection limit check
    if (config.wsMaxConnectionsPerIp > 0) {
      const ipCount = connectionsPerIp.get(ip) || 0;
      if (ipCount >= config.wsMaxConnectionsPerIp) {
        console.warn(`[upgrade] IP connection limit reached for: ${ip} (${ipCount}/${config.wsMaxConnectionsPerIp})`);
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const isCowrite = (request.url || '').split('?')[0] === COWRITE_PATH;
    if (isCowrite && !cowriteRelay) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    (isCowrite ? cowriteWss : wss).handleUpgrade(request, socket, head, (ws) => {
      incrementCounter(connectionsPerIp, ip);

      ws.on('close', () => {
        decrementCounter(connectionsPerIp, ip);
      });

      if (isCowrite) {
        handleCowriteSocket(ws, ip);
        return;
      }

      // Pass the upgraded WebSocket connection to Hocuspocus
      hocuspocus.handleConnection(ws, request);
    });
  });

  // Start document eviction timer
  startDocumentEviction();
  liveStats.startSampling();
  auditService.startAuditRetention(config.auditRetentionDays);
  liveStats.setDocumentCountProvider(() => hocuspocus.documents.size);

  httpServer.listen(PORT, HOST, () => {
    const protocol = config.tlsCert ? 'wss' : 'ws';
    console.log(`OpenDraft Collaboration Server running on ${HOST}:${PORT}`);
    console.log(`  WebSocket: ${protocol}://${HOST}:${PORT}`);
    console.log(`  REST API:  ${config.tlsCert ? 'https' : 'http'}://${HOST}:${PORT}`);
    console.log(`  Backend:   ${config.backendUrl}`);
    console.log(`  Database:  ${config.dbType}`);
    console.log(`  Admin:     ${config.adminEmails.length ? `/admin (${config.adminEmails.length} admin account(s))` : 'disabled (set ADMIN_EMAILS to enable)'}`);
    console.log(`  WS limits: ${config.wsMaxConnectionsPerIp}/IP, ${config.wsMaxConnectionsPerUser}/user, ${config.wsMaxConnectionsTotal || 'unlimited'} in total`);
    console.log(`  Invite codes: ${cowriteRelay ? `on (up to ${config.inviteCodeMaxSessions} sessions, ${config.inviteCodesPerUser} codes/user, ${config.inviteCodesPerAddress}/address)` : 'off (set INVITE_CODE_SESSIONS=1 to enable)'}`);
    console.log(`  Audit log: ${config.auditRetentionDays ? `kept ${config.auditRetentionDays} days` : 'kept forever'}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
