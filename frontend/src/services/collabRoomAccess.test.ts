import { describe, expect, it } from 'vitest';
import { parseRoomName, roomNameFor, sessionOpensRoom } from '../../../collab-server/src/services/roomAccess';

const invite = { project_id: 'p1', script_id: 's1', session_nonce: 'abc123' };

describe('collab room access', () => {
  it('names the room an invite was issued for, as the editor does', () => {
    expect(roomNameFor(invite)).toBe('p1/s1/abc123');
    expect(roomNameFor({ project_id: 'p1', script_id: 's1', session_nonce: '' })).toBe('p1/s1');
    expect(roomNameFor({ project_id: 'p1', script_id: 's1', session_nonce: null })).toBe('p1/s1');
  });

  it('lets an invite open only its own room', () => {
    expect(sessionOpensRoom(invite, 'p1/s1/abc123')).toBe(true);
    expect(sessionOpensRoom(invite, 'p1/s1/other')).toBe(false);
    expect(sessionOpensRoom(invite, 'p1/s2/abc123')).toBe(false);
    expect(sessionOpensRoom(invite, 'p2/s1/abc123')).toBe(false);
    expect(sessionOpensRoom(invite, 'p1/s1')).toBe(false);
    expect(sessionOpensRoom({ ...invite, session_nonce: '' }, 'p1/s1')).toBe(true);
    expect(sessionOpensRoom({ ...invite, session_nonce: '' }, 'p1/s1/abc123')).toBe(false);
  });

  it('reads room names and refuses anything else', () => {
    expect(parseRoomName('p1/s1/abc123')).toEqual(invite);
    expect(parseRoomName('p1/s1')).toEqual({ project_id: 'p1', script_id: 's1', session_nonce: '' });
    for (const bad of ['', 'p1', 'p1//abc', '/s1/abc', 'a/b/c/d', 'p1--s1/abc', 'p1/s1--abc', 'p1\\s1/abc', '../s1', 'p1/..', 42, null, undefined]) {
      expect(parseRoomName(bad)).toBeNull();
    }
  });
});
