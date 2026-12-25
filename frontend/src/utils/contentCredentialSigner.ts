/**
 * The key and certificate this device signs Content Credentials with
 * (utils/contentCredentials), made the first time a writer asks for them.
 *
 * Nobody vouches for this certificate, so a checker reports the signer as not
 * recognised, and the names in it say as much. Anyone can make one like it and
 * sign a changed file again, so a signature alone shows only changes made
 * without signing again. Whoever was given this certificate can tell the files
 * signed here from the rest.
 *
 * C2PA checkers refuse a certificate that signed itself, so a second key signs
 * this one and is then thrown away: nothing else can ever be issued by it.
 */
import { concatBytes, sha256Bytes, utf8 } from './bytes';

const EC = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const ES256 = { name: 'ECDSA', hash: 'SHA-256' } as const;

export interface CredentialSigner {
  /** X.509, DER. */
  certificate: Uint8Array;
  /** 64 bytes, r then s, as COSE wants it. */
  sign: (data: Uint8Array) => Promise<Uint8Array>;
}

/** A browser offers signing only on a secure page, and the web app is often reached over plain http. */
export const canSign = (): boolean => !!globalThis.crypto?.subtle;

// --- DER, as much of it as one certificate needs ---

function der(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const body = concatBytes(...parts);
  const n = body.length;
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return concatBytes(Uint8Array.of(tag, ...length), body);
}
const seq = (...parts: Uint8Array[]) => der(0x30, ...parts);
const octets = (body: Uint8Array) => der(0x04, body);
const bits = (body: Uint8Array, unused = 0) => der(0x03, Uint8Array.of(unused), body);
const utcTime = (d: Date) => der(0x17, utf8(`${d.toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:T]/g, '').slice(2)}`));

/** A positive integer: no leading zeros, and one put back where the top bit would read as a sign. */
function integer(bytes: Uint8Array): Uint8Array {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const body = bytes.subarray(start);
  return der(0x02, body[0] & 0x80 ? Uint8Array.of(0) : new Uint8Array(), body);
}

function oid(dotted: string): Uint8Array {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [a * 40 + b];
  for (const n of rest) {
    const groups = [n & 0x7f];
    for (let v = n >>> 7; v; v >>>= 7) groups.unshift((v & 0x7f) | 0x80);
    out.push(...groups);
  }
  return der(0x06, Uint8Array.from(out));
}

const name = (organization: string, commonName: string) => seq(
  der(0x31, seq(oid('2.5.4.10'), der(0x0c, utf8(organization)))),
  der(0x31, seq(oid('2.5.4.3'), der(0x0c, utf8(commonName)))),
);
const extension = (id: string, value: Uint8Array, critical = false) =>
  seq(oid(id), ...(critical ? [der(0x01, Uint8Array.of(0xff))] : []), octets(value));

const ecdsaWithSha256 = () => seq(oid('1.2.840.10045.4.3.2'));

async function signWith(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign(ES256, key, data as BufferSource));
}

const spkiOf = async (key: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('spki', key));
/** An uncompressed P-256 point is the last 65 bytes of its SubjectPublicKeyInfo. */
const keyId = async (spki: Uint8Array) => (await sha256Bytes(spki.subarray(-65))).subarray(0, 20);

// Certificate text a checker shows, not interface text. It names no one: the
// same certificate goes in every file, blind submissions included.
/* i18n-ignore-start */
const SUBJECT = ['Self-signed, identity not verified', 'OpenDraft user'] as const;
const ISSUER = ['Self-signed, identity not verified', 'OpenDraft on this device'] as const;
/* i18n-ignore-end */

async function makeCertificate(publicKey: CryptoKey, now: Date): Promise<Uint8Array> {
  const issuer = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']);
  const spki = await spkiOf(publicKey);
  const serial = crypto.getRandomValues(new Uint8Array(16));
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const tbs = seq(
    der(0xa0, integer(Uint8Array.of(2))), // v3
    integer(serial),
    ecdsaWithSha256(),
    name(...ISSUER),
    // From yesterday, for a reader whose clock is behind. There is no
    // timestamp in the file, so it stops checking out when this runs out:
    // 2049 is the last year UTCTime can say.
    seq(utcTime(new Date(now.getTime() - 86_400_000)), utcTime(new Date(Date.UTC(2049, 11, 31, 23, 59, 59)))),
    name(...SUBJECT),
    spki,
    der(0xa3, seq(
      extension('2.5.29.19', seq(), true), // not a certificate authority
      extension('2.5.29.15', bits(Uint8Array.of(0x80), 7), true), // digitalSignature
      extension('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.36'), oid('1.3.6.1.5.5.7.3.4'))), // documentSigning, emailProtection
      extension('2.5.29.14', octets(await keyId(spki))),
      extension('2.5.29.35', seq(der(0x80, await keyId(await spkiOf(issuer.publicKey))))),
    )),
  );
  const raw = await signWith(issuer.privateKey, tbs);
  return seq(tbs, ecdsaWithSha256(), bits(seq(integer(raw.subarray(0, 32)), integer(raw.subarray(32)))));
}

// --- Kept on this device ---

// In IndexedDB, which can hold a key that no script on the page can read out.
const DB_NAME = 'opendraft-content-credentials';
const STORE = 'signer';
const RECORD = 'device';

interface SavedSigner {
  /** The key itself, or its PKCS #8 bytes where the web view cannot store a CryptoKey. */
  key: CryptoKey | Uint8Array;
  certificate: Uint8Array;
}

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  } finally {
    db.close();
  }
}

const importKey = (pkcs8: Uint8Array) => crypto.subtle.importKey('pkcs8', pkcs8 as BufferSource, EC, false, ['sign']);

async function savedSigner(): Promise<CredentialSigner | null> {
  const saved = await inStore<SavedSigner | undefined>('readonly', (store) => store.get(RECORD));
  if (!saved) return null;
  try {
    const key = saved.key instanceof Uint8Array ? await importKey(saved.key) : saved.key;
    await signWith(key, new Uint8Array()); // a key that came back damaged shows it here
    return { certificate: saved.certificate, sign: (data) => signWith(key, data) };
  } catch (err) {
    console.warn('[content credentials] saved key unreadable:', err);
    return null;
  }
}

async function newSigner(): Promise<CredentialSigner> {
  const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  const certificate = await makeCertificate(pair.publicKey, new Date());
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const key = await importKey(pkcs8);
  for (const kept of [key, pkcs8]) {
    try {
      await inStore('readwrite', (store) => store.put({ key: kept, certificate } satisfies SavedSigner, RECORD));
      // Read back, and used as read: some web views take a CryptoKey but do
      // not return it, and another window may have saved its own meanwhile.
      const saved = await savedSigner();
      if (saved) return saved;
    } catch (err) {
      console.warn('[content credentials] key not kept:', err);
    }
  }
  return { certificate, sign: (data) => signWith(key, data) };
}

let signer: Promise<CredentialSigner> | null = null;

/** This device's signer, made on first use and the same until the app closes, even where nothing can be stored. */
export function credentialSigner(): Promise<CredentialSigner> {
  signer ??= savedSigner()
    .catch((err: unknown) => {
      console.warn('[content credentials] no storage for the key:', err);
      return null;
    })
    .then((saved) => saved ?? newSigner())
    .catch((err: unknown) => {
      signer = null;
      throw err;
    });
  return signer;
}

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));

/** The certificate as a .pem file, for someone who wants to recognise files signed here. */
export async function certificatePem(): Promise<string> {
  const lines = toBase64((await credentialSigner()).certificate).match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}
