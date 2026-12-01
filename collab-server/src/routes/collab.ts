import { Router } from 'express';
import * as crypto from 'crypto';
import { getDB } from '../db';
import type { CollabSessionRow } from '../db';
import { validateInviteToken } from '../services/collabValidation';
import { requireAuth } from '../middleware/auth';

const router = Router();

/** Generate a URL-safe random token. */
function generateToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

/** Generate a session nonce (shorter, for Yjs room grouping). */
function generateNonce(): string {
  return crypto.randomBytes(8).toString('hex');
}

// ── Create a collaboration invite ────────────────────────────────────────────

router.post('/invite', requireAuth, async (req, res) => {
  try {
    const {
      project_id,
      script_id,
      collaborator_name,
      role = 'editor',
      expires_in_hours = 1,
      session_nonce,
    } = req.body;

    if (!project_id || !script_id || !collaborator_name) {
      res.status(400).json({ error: 'project_id, script_id, and collaborator_name are required' });
      return;
    }
    // What the server enforces: editors edit, suggesters suggest
    // (services/suggestionGuard), viewers only read.
    if (!['editor', 'suggester', 'viewer'].includes(role)) {
      res.status(400).json({ error: 'role must be editor, suggester or viewer' });
      return;
    }

    const db = getDB();
    const token = generateToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + expires_in_hours * 60 * 60 * 1000);
    const createdBy = req.user!.id;

    // Determine session nonce: reuse this user's active nonce for the same
    // project/script, use the provided one, or generate a new one. A nonce
    // names a live room, so only the user who started that room may add
    // invites to it. Anyone else gets a room of their own.
    let nonce = typeof session_nonce === 'string' ? session_nonce : '';
    if (nonce) {
      const owned = await db.get<CollabSessionRow>(
        `SELECT token FROM collab_sessions
         WHERE project_id = ? AND script_id = ? AND session_nonce = ? AND created_by = ?
         LIMIT 1`,
        [project_id, script_id, nonce, createdBy],
      );
      if (!owned) {
        res.status(403).json({ error: 'Only the person who started this session can invite to it' });
        return;
      }
    } else {
      const existing = await db.get<CollabSessionRow>(
        `SELECT session_nonce FROM collab_sessions
         WHERE project_id = ? AND script_id = ? AND active = 1 AND session_nonce != '' AND created_by = ?
         ORDER BY created_at DESC LIMIT 1`,
        [project_id, script_id, createdBy],
      );
      nonce = existing?.session_nonce || generateNonce();
    }

    await db.run(
      `INSERT INTO collab_sessions (token, project_id, script_id, collaborator_name, role, active, session_nonce, created_by, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [token, project_id, script_id, collaborator_name, role, nonce, createdBy, now.toISOString(), expiresAt.toISOString()],
    );

    res.status(201).json({
      token,
      project_id,
      script_id,
      collaborator_name,
      role,
      active: true,
      session_nonce: nonce,
      created_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    });
  } catch (err) {
    console.error('Create invite error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Validate a session token ─────────────────────────────────────────────────
// Uses validateInviteToken which checks the collab server's own DB first,
// then falls back to the Python backend for web-created sessions.

router.get('/session/:token', async (req, res) => {
  const tokenPreview = req.params.token.slice(0, 8) + '...';
  console.log(`[collab] GET /session/${tokenPreview} from ${req.ip}`);
  try {
    const session = await validateInviteToken(req.params.token);

    if (!session) {
      console.log(`[collab] GET /session/${tokenPreview} → 404 not found`);
      res.status(404).json({ error: 'Invalid or expired invite' });
      return;
    }

    console.log(`[collab] GET /session/${tokenPreview} → 200 (project: ${session.project_id})`);
    res.json(session);
  } catch (err) {
    console.error(`[collab] GET /session/${tokenPreview} → 500:`, err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── List the caller's active sessions for a project/script ──────────────────

router.get('/sessions/:projectId/:scriptId', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    const now = new Date().toISOString();

    const sessions = await db.all<CollabSessionRow>(
      `SELECT * FROM collab_sessions
       WHERE project_id = ? AND script_id = ? AND active = 1 AND expires_at > ? AND created_by = ?
       ORDER BY created_at DESC`,
      [req.params.projectId, req.params.scriptId, now, req.user!.id],
    );

    res.json(sessions.map(s => ({
      token: s.token,
      project_id: s.project_id,
      script_id: s.script_id,
      collaborator_name: s.collaborator_name,
      role: s.role,
      active: Boolean(s.active),
      session_nonce: s.session_nonce,
      created_at: s.created_at,
      expires_at: s.expires_at,
    })));
  } catch (err) {
    console.error('List sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Revoke one of the caller's invites ──────────────────────────────────────

router.delete('/session/:token', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    const result = await db.run(
      'UPDATE collab_sessions SET active = 0 WHERE token = ? AND created_by = ?',
      [req.params.token, req.user!.id],
    );
    if (!result.changes) {
      res.status(404).json({ error: 'No such invite of yours' });
      return;
    }
    res.json({ message: 'Session revoked' });
  } catch (err) {
    console.error('Revoke session error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Revoke all of the caller's invites for a project/script ─────────────────

router.delete('/sessions/:projectId/:scriptId', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    await db.run(
      'UPDATE collab_sessions SET active = 0 WHERE project_id = ? AND script_id = ? AND created_by = ?',
      [req.params.projectId, req.params.scriptId, req.user!.id],
    );
    res.json({ message: 'All sessions revoked' });
  } catch (err) {
    console.error('Revoke all sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── Revoke all invites created by the authenticated user ────────────────────
// Called on logout to clean up all sessions the user created.

router.delete('/my-sessions', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    const result = await db.run(
      'UPDATE collab_sessions SET active = 0 WHERE created_by = ? AND active = 1',
      [req.user!.id],
    );
    console.log(`[collab] Revoked all sessions for user ${req.user!.id}`);
    res.json({ message: 'All your sessions revoked', count: (result as any)?.changes || 0 });
  } catch (err) {
    console.error('Revoke my sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
