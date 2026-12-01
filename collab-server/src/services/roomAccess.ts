/**
 * Which live room an invite belongs to.
 *
 * A room is named `projectId/scriptId[/nonce]`. The nonce keeps each live
 * session in its own Yjs document. An invite opens only the room it was
 * issued for, so knowing another room's name is not enough to join it.
 *
 * Pure functions, so they can be tested without a database or a socket.
 */

export interface RoomSession {
  project_id: string;
  script_id: string;
  session_nonce?: string | null;
}

/** The room name an invite was issued for. */
export function roomNameFor(session: RoomSession): string {
  const nonce = session.session_nonce || '';
  return `${session.project_id}/${session.script_id}${nonce ? `/${nonce}` : ''}`;
}

/** Whether an invite may open the named room. */
export function sessionOpensRoom(session: RoomSession, documentName: string): boolean {
  return typeof documentName === 'string' && documentName === roomNameFor(session);
}

/** The parts of a room name, or null when it is not one.
 *
 *  A room's saved state is stored under its name with '/' and '\\' turned
 *  into '--', so names using either of those inside a part would reach
 *  another room's file. Project ids, script ids and nonces never contain
 *  them, so such names are refused. */
export function parseRoomName(documentName: unknown): RoomSession | null {
  if (typeof documentName !== 'string') return null;
  const parts = documentName.split('/');
  if (parts.length < 2 || parts.length > 3) return null;
  if (parts.some((p) => !p || p.includes('--') || p.includes('\\') || p === '.' || p === '..')) return null;
  return { project_id: parts[0], script_id: parts[1], session_nonce: parts[2] || '' };
}
