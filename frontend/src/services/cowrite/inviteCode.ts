/**
 * Invite codes: what a host reads out or sends, and a guest types in.
 *
 * Sixteen characters of Crockford's base 32 (no I, L, O or U), so 80 random
 * bits. That is what keeps the script private: the session key is locked with
 * the code, and nobody, the server included, can try 2^80 codes.
 *
 * A code alone means the public server. A session on any other server carries
 * its address after an @, so the guest needs no settings to join.
 */
import { PUBLIC_COLLAB_WS } from '../../config';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 16;

export interface ParsedInviteCode {
  code: string;
  wsUrl: string;
}

/** A new code, without its dashes. */
export function newInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('');
}

function serverSuffix(wsUrl: string): string {
  const url = wsUrl.replace(/\/+$/, '');
  if (url === PUBLIC_COLLAB_WS) return '';
  return `@${url.replace(/^wss:\/\//, '')}`;
}

/** The code as it is shown and copied: XXXX-XXXX-XXXX-XXXX, plus the server. */
export function formatInviteCode(code: string, wsUrl: string): string {
  return `${code.match(/.{4}/g)!.join('-')}${serverSuffix(wsUrl)}`;
}

/** What somebody typed, or null when it is not an invite code. */
export function parseInviteCode(input: string): ParsedInviteCode | null {
  const at = input.indexOf('@');
  const typed = at < 0 ? input : input.slice(0, at);
  // Letters easily misread for digits are taken as those digits.
  const code = typed.toUpperCase().replace(/[\s\-\u2010-\u2015]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== CODE_LENGTH || [...code].some((c) => !ALPHABET.includes(c))) return null;
  if (at < 0) return { code, wsUrl: PUBLIC_COLLAB_WS };

  const server = input.slice(at + 1).trim().replace(/\/+$/, '');
  try {
    const wsUrl = /^wss?:\/\//i.test(server) ? server : `wss://${server}`;
    const url = new URL(wsUrl);
    return url.hostname && !/[\s?#@]/.test(server) ? { code, wsUrl } : null;
  } catch {
    return null;
  }
}
