/**
 * The encryption behind co-writing by invite code (WebCrypto throughout).
 *
 * One random AES-256-GCM key per session seals everything that leaves the
 * app. Each invite code yields two values: an id the server looks the invite
 * up by, and a key the server never gets, which unlocks the session key.
 */

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const IV_BYTES = 12;
const STRETCH_ITERATIONS = 600_000;

/** False on a web page served over plain http, where browsers withhold it. */
export function canEncrypt(): boolean {
  return !!globalThis.crypto?.subtle;
}

export function toBase64Url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Bytes {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

export function randomId(bytes = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function newSessionKeyBytes(): Bytes {
  return crypto.getRandomValues(new Uint8Array(32));
}

export function importKey(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export interface InviteSecrets {
  /** What the server knows the invite by. */
  id: string;
  /** What unlocks the session key. Never leaves the app. */
  key: CryptoKey;
}

export async function deriveInvite(code: string): Promise<InviteSecrets> {
  const typed = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveBits']);
  const stretched = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('opendraft-cowrite-1'), iterations: STRETCH_ITERATIONS },
    typed, 256,
  );
  const master = await crypto.subtle.importKey('raw', stretched, 'HKDF', false, ['deriveBits']);
  const expand = (info: string) => crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode(info) }, master, 256,
  );
  const [id, key] = await Promise.all([expand('invite-id'), expand('invite-key')]);
  return { id: toBase64Url(new Uint8Array(id)), key: await importKey(new Uint8Array(key)) };
}

/**
 * Encrypt, bound to `context`: what the bytes are for. Opening them as
 * anything else fails, so a server cannot pass one thing off as another.
 */
export async function seal(key: CryptoKey, context: string, data: Uint8Array): Promise<Bytes> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, key, data as Bytes,
  );
  const out = new Uint8Array(IV_BYTES + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), IV_BYTES);
  return out;
}

/** Throws when the key, the context or a single bit is wrong. */
export async function open(key: CryptoKey, context: string, sealed: Uint8Array): Promise<Bytes> {
  const opened = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.slice(0, IV_BYTES), additionalData: encoder.encode(context) },
    key, sealed.slice(IV_BYTES),
  );
  return new Uint8Array(opened);
}

export async function sealJson(key: CryptoKey, context: string, value: unknown): Promise<string> {
  return toBase64Url(await seal(key, context, encoder.encode(JSON.stringify(value))));
}

export async function openJson<T>(key: CryptoKey, context: string, sealed: string): Promise<T> {
  return JSON.parse(decoder.decode(await open(key, context, fromBase64Url(sealed)))) as T;
}
