/**
 * Content Credentials through the real exporters: the signed files still open,
 * and what the manifest claims is worked out again from the file's own bytes.
 * Set C2PA_SAMPLES to a folder to keep the files for a C2PA validator.
 *
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { X509Certificate, createHash, verify } from 'node:crypto';
import type { JSONContent } from '@tiptap/core';
import JSZip from 'jszip';
import { cbor, signedOrPlain, signEpub, signPdf, type AiStatement } from './contentCredentials';
import { certificatePem, credentialSigner } from './contentCredentialSigner';
import { confirmAction } from './confirmAction';
import { proseToEpub } from './epubExporter';

vi.mock('./confirmAction', () => ({ confirmAction: vi.fn() }));

const testWindow = globalThis.window as unknown as Record<string, unknown> | undefined;
if (testWindow && typeof testWindow.atob !== 'function') {
  testWindow.atob = atob;
  testWindow.btoa = btoa;
}

const { renderPDF } = await import('./pdfExporter');
const { DEFAULT_PAGE_LAYOUT } = await import('../stores/editorStore');

const script: JSONContent = {
  type: 'doc',
  content: [
    { type: 'titlePage', attrs: { field: 'title', tpTitle: 'The Lamp', tpWrittenBy: 'Ada Wren' } },
    { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. LIGHTHOUSE - NIGHT' }] },
    { type: 'action', content: [{ type: 'text', text: 'Mara climbs the stairs. The lamp is out — again.' }] },
  ],
};
const NOW = new Date('2026-12-24T20:00:00Z');
const pdf = async (options = {}) => (await renderPDF(script, 'The Lamp', DEFAULT_PAGE_LAYOUT, options)).bytes;
const epub = () => proseToEpub(script, { title: 'The Lamp', language: 'en', contentsLabel: 'Contents', accessibilitySummary: 'Text only.' });

const latin1 = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const sha256 = (...parts: Uint8Array[]) => createHash('sha256').update(Buffer.concat(parts)).digest();

/** Enough CBOR to read a manifest back; a tag is dropped, map keys are strings. */
function decode(bytes: Uint8Array, at = { i: 0 }): unknown {
  const first = bytes[at.i++];
  const major = first >> 5;
  let n = first & 31;
  if (n >= 24 && n <= 26) {
    const size = 1 << (n - 24);
    n = 0;
    for (let k = 0; k < size; k++) n = n * 256 + bytes[at.i++];
  }
  if (major === 0) return n;
  if (major === 1) return -1 - n;
  if (major === 2) return bytes.slice(at.i, (at.i += n));
  if (major === 3) return Buffer.from(bytes.slice(at.i, (at.i += n))).toString('utf8');
  if (major === 4) return Array.from({ length: n }, () => decode(bytes, at));
  if (major === 5) return Object.fromEntries(Array.from({ length: n }, () => [String(decode(bytes, at)), decode(bytes, at)]));
  if (major === 6) return decode(bytes, at);
  return { 20: false, 21: true, 22: null }[n];
}

interface Box { label: string; inside: Uint8Array; children: Box[]; content?: Uint8Array }
/** The labelled boxes in `bytes`; `inside` is what a reference to one hashes. */
function boxes(bytes: Uint8Array): Box[] {
  const out: Box[] = [];
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at < bytes.length;) {
    const inside = bytes.subarray(at + 8, at + data.getUint32(at));
    at += inside.length + 8;
    const description = new DataView(inside.buffer, inside.byteOffset).getUint32(0);
    const label = latin1(inside.subarray(25, inside.indexOf(0, 25)));
    const rest = inside.subarray(description);
    const cborBox = latin1(rest.subarray(4, 8)) === 'cbor';
    out.push({ label, inside, children: cborBox ? [] : boxes(rest), ...(cborBox ? { content: rest.subarray(8) } : {}) });
  }
  return out;
}

type Reference = { url: string; hash: Uint8Array };
interface Claim { created_assertions: Reference[]; gathered_assertions?: Reference[]; claim_generator_info: { name: string } }

/** Read a manifest and check all that does not depend on the file around it. */
function readManifest(bytes: Uint8Array) {
  const [store] = boxes(bytes);
  expect(store.label).toBe('c2pa');
  const [assertions, claimBox, signatureBox] = store.children[0].children;
  const claim = decode(claimBox.content!) as Claim;
  const listed = [...claim.created_assertions, ...claim.gathered_assertions ?? []];
  expect(listed.map((r) => r.url.split('/').pop())).toHaveLength(assertions.children.length);
  for (const reference of listed) {
    const found = assertions.children.find((b) => reference.url.endsWith(`/${b.label}`))!;
    expect(Buffer.from(reference.hash)).toEqual(sha256(found.inside));
  }
  const [headers, , payload, signature] = decode(signatureBox.content!) as [Uint8Array, unknown, null, Uint8Array];
  expect(payload).toBeNull();
  const certificate = new X509Certificate(Buffer.from((decode(headers) as Record<string, Uint8Array>)['33']));
  const signed = cbor(['Signature1', headers, new Uint8Array(), claimBox.content!]);
  expect(verify('sha256', signed, { key: certificate.publicKey, dsaEncoding: 'ieee-p1363' }, signature)).toBe(true);
  const assertion = (label: string) => {
    const found = assertions.children.find((b) => b.label === label);
    return found && decode(found.content!) as Record<string, unknown>;
  };
  return { claim, certificate, assertion };
}

function pdfManifest(bytes: Uint8Array): Uint8Array {
  const text = latin1(bytes);
  const [match, length] = /\/Subtype \/application#2Fc2pa \/Length (\d+) >>\nstream\n/.exec(text)!;
  const start = text.indexOf(match) + match.length;
  return bytes.subarray(start, start + Number(length));
}

const sample = (name: string, bytes: Uint8Array) => {
  if (process.env.C2PA_SAMPLES) writeFileSync(`${process.env.C2PA_SAMPLES}/${name}`, bytes);
  return bytes;
};

/** The one record the signer keeps. `refuses` says which values the web view cannot store. */
const device = { record: undefined as { key: unknown; certificate: Uint8Array } | undefined, refuses: (() => false) as (key: unknown) => boolean };

/** As much of IndexedDB as the signer uses; Node has none. */
function fakeIndexedDB() {
  const later = (fn: () => void) => { setTimeout(fn, 0); };
  const transaction = () => {
    const tx: Record<string, unknown> = {
      error: null,
      objectStore: () => ({
        get: () => { later(() => (tx.oncomplete as () => void)()); return { result: device.record }; },
        put: (value: NonNullable<typeof device.record>) => {
          if (device.refuses(value.key)) throw new DOMException('not cloneable', 'DataCloneError');
          device.record = structuredClone(value);
          later(() => (tx.oncomplete as () => void)());
          return { result: undefined };
        },
      }),
    };
    return tx;
  };
  return {
    open: () => {
      const request: Record<string, unknown> = { result: { transaction, close: () => {} } };
      later(() => (request.onsuccess as () => void)());
      return request;
    },
  };
}

beforeEach(() => {
  device.record = undefined;
  device.refuses = () => false;
  vi.stubGlobal('indexedDB', fakeIndexedDB());
});

/** The signer as the app finds it after a restart. */
async function restarted() {
  vi.resetModules();
  return (await import('./contentCredentialSigner')).credentialSigner();
}
const signsForItsCertificate = async (signer: Awaited<ReturnType<typeof credentialSigner>>) => {
  const data = new TextEncoder().encode('INT. LIGHTHOUSE - NIGHT');
  const key = new X509Certificate(signer.certificate).publicKey;
  return verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, await signer.sign(data));
};

describe('cbor', () => {
  it('writes the shortest numbers and sorts map keys by their bytes', () => {
    expect(Buffer.from(cbor([0, 23, 24, 255, 256, 65536, -7])).toString('hex')).toBe('870017181818ff1901001a0001000026');
    expect(Buffer.from(cbor({ bb: 1, a: true, c: null })).toString('hex')).toBe('a36161f56163f662626201');
  });
});

describe('a signed PDF', () => {
  it('keeps the exported file as it was and vouches for every byte but the manifest', async () => {
    const original = await pdf();
    const signed = sample('plain.pdf', await signPdf(original, 'unsaid', NOW));
    expect(Buffer.from(signed.subarray(0, original.length)).equals(Buffer.from(original))).toBe(true);

    const store = pdfManifest(signed);
    const { assertion, claim } = readManifest(store);
    const binding = assertion('c2pa.hash.data') as { hash: Uint8Array; exclusions: Array<{ start: number; length: number }> };
    const [{ start, length }] = binding.exclusions;
    expect(Buffer.from(signed.subarray(start, start + length)).equals(Buffer.from(store))).toBe(true);
    expect(Buffer.from(binding.hash)).toEqual(sha256(signed.subarray(0, start), signed.subarray(start + length)));
    expect(claim.claim_generator_info.name).toBe('OpenDraft');
  });

  it('opens in a PDF reader with its pages and the manifest attached', async () => {
    const signed = await signPdf(await pdf(), 'none', NOW);
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await getDocument({ data: signed.slice(), useSystemFonts: true }).promise;
    expect(doc.numPages).toBeGreaterThan(0);
    const files = await doc.getAttachments() as Record<string, { content: Uint8Array }>;
    expect(Object.keys(files)).toEqual(['content_credential.c2pa']);
    expect(Buffer.from(files['content_credential.c2pa'].content).equals(Buffer.from(pdfManifest(signed)))).toBe(true);
    expect(((await doc.getMetadata()).info as { Title?: string }).Title).toBe('The Lamp');
  });

  it('is refused for a protected PDF, whose bytes the manifest may not join in the clear', async () => {
    await expect(signPdf(await pdf({ security: { userPassword: 'x' } }), 'none', NOW)).rejects.toThrow(/protected/);
  });
});

describe('a signed EPUB', () => {
  it('stores the manifest in META-INF and vouches for every file and the list of them', async () => {
    const original = await epub();
    const signed = sample('plain.epub', await signEpub(original, 'unsaid', NOW));
    const [before, after] = await Promise.all([JSZip.loadAsync(original), JSZip.loadAsync(signed, { checkCRC32: true })]);
    const path = 'META-INF/content_credential.c2pa';
    expect(Object.keys(after.files).sort()).toEqual([...Object.keys(before.files), path].sort());
    expect(await after.file('OEBPS/content.opf')!.async('string')).toBe(await before.file('OEBPS/content.opf')!.async('string'));
    expect(latin1(signed.subarray(30, 58))).toBe('mimetypeapplication/epub+zip');

    const { assertion } = readManifest(await after.file(path)!.async('uint8array'));
    const binding = assertion('c2pa.hash.collection.data') as { uris: Array<{ uri: string; hash: Uint8Array }>; zip_central_directory_hash: Uint8Array };
    expect(binding.uris.map((u) => u.uri).sort()).toEqual(Object.keys(before.files).sort());
    expect(Buffer.from(binding.uris[0].hash)).toEqual(sha256(signed.subarray(0, 58)));

    const data = Buffer.from(signed);
    const central = data.readUInt32LE(data.length - 6);
    const own = data.lastIndexOf(path) - 46;
    expect(Buffer.from(binding.zip_central_directory_hash)).toEqual(sha256(data.subarray(central, own + 16), data.subarray(own + 20)));
  });
});

describe('what the file says', () => {
  const actionsOf = async (statement: AiStatement) => {
    const signed = await signPdf(await pdf(), statement, NOW);
    sample(`${statement}.pdf`, signed);
    const { claim, assertion } = readManifest(pdfManifest(signed));
    return { claim, created: assertion('c2pa.actions.v2'), stated: assertion('c2pa.actions.v2__1') };
  };

  it('says only that OpenDraft made it when the writer says nothing about AI', async () => {
    const { claim, created, stated } = await actionsOf('unsaid');
    expect(created!.actions).toEqual([{ action: 'c2pa.created', when: '2026-12-24T20:00:00Z', digitalSourceType: 'http://c2pa.org/digitalsourcetype/empty' }]);
    expect(stated).toBeUndefined();
    expect(claim.gathered_assertions).toBeUndefined();
  });

  it.each([
    ['none', 'digitalCreation'], ['some', 'compositeWithTrainedAlgorithmicMedia'], ['all', 'trainedAlgorithmicMedia'],
  ] as const)('keeps the writer\'s "%s" apart from what the app vouches for', async (statement, source) => {
    const { claim, stated } = await actionsOf(statement);
    expect((stated!.actions as Array<{ digitalSourceType: string }>)[0].digitalSourceType).toBe(`http://cv.iptc.org/newscodes/digitalsourcetype/${source}`);
    expect(claim.gathered_assertions).toHaveLength(1);
  });

  it('does not name the writer', async () => {
    const store = latin1(pdfManifest(await signPdf(await pdf(), 'none', NOW)));
    expect(store).not.toMatch(/Ada|Wren|Lamp/);
  });
});

describe('the certificate', () => {
  it('is made once and kept, even when two files are signed at once', async () => {
    const [a, b] = await Promise.all([credentialSigner(), credentialSigner()]);
    const c = await credentialSigner();
    expect(a.certificate).toEqual(b.certificate);
    expect(c.certificate).toEqual(a.certificate);
  });

  it('is an end-entity certificate for signing that names nobody', async () => {
    const certificate = new X509Certificate(await certificatePem());
    expect(certificate.ca).toBe(false);
    expect(certificate.keyUsage).toEqual(['1.3.6.1.5.5.7.3.36', '1.3.6.1.5.5.7.3.4']);
    expect(certificate.subject).toBe('O=Self-signed\\, identity not verified\nCN=OpenDraft user');
    expect(certificate.issuer).not.toBe(certificate.subject);
    expect(certificate.validTo).toBe('Dec 31 23:59:59 2049 GMT');
  });

  it('is the same after a restart, with a key no script can read out', async () => {
    const first = await restarted();
    expect((device.record?.key as CryptoKey).extractable).toBe(false);
    const second = await restarted();
    expect(second.certificate).toEqual(first.certificate);
    expect(await signsForItsCertificate(second)).toBe(true);
  });

  it('is kept as bytes where the web view cannot store a key', async () => {
    device.refuses = (key) => !(key instanceof Uint8Array);
    const first = await restarted();
    expect(device.record?.key).toBeInstanceOf(Uint8Array);
    const second = await restarted();
    expect(second.certificate).toEqual(first.certificate);
    expect(await signsForItsCertificate(second)).toBe(true);
  });

  it('is replaced when what was saved cannot be read', async () => {
    device.record = { key: null, certificate: new Uint8Array(3) };
    expect(await signsForItsCertificate(await restarted())).toBe(true);
    expect(device.record.certificate.length).toBeGreaterThan(300);
  });

  it('stays the same for the session when nothing can be stored', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.resetModules();
    const { credentialSigner: signer } = await import('./contentCredentialSigner');
    expect((await signer()).certificate).toEqual((await signer()).certificate);
  });
});

describe('a file that cannot be signed', () => {
  const plain = Uint8Array.of(1, 2, 3);
  const fails = () => Promise.reject(new Error('no key'));

  it('is offered as it was', async () => {
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    expect(await signedOrPlain(plain, fails)).toBe(plain);
    expect(vi.mocked(confirmAction).mock.lastCall?.[0]).toContain('no key');
  });

  it('is not saved when the writer says no', async () => {
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    expect(await signedOrPlain(plain, fails)).toBeNull();
  });
});
