/**
 * Content Credentials (C2PA 2.4, https://spec.c2pa.org) for an exported PDF or
 * EPUB: a signed statement inside the file of what made it and when, and, if
 * the writer chooses to say, whether AI was used. A tool that reads C2PA shows
 * changes made without signing the file again (contentCredentialSigner says
 * what that is worth).
 *
 * Everything happens on the device. No timestamp is asked for, because that
 * means sending something to a timestamp server at every export.
 *
 * What the app knows and what the writer says are kept apart, as C2PA asks:
 * "OpenDraft made this file" is a created assertion, the writer's word on AI a
 * gathered one. The app never fills that in, since it cannot see text pasted
 * from elsewhere.
 */
import { concatBytes, sha256Bytes, utf8 } from './bytes';
import { credentialSigner, type CredentialSigner } from './contentCredentialSigner';
import { pdfManifestSlot, zipCentralHash, zipParts, zipWithManifest } from './contentCredentialFiles';
import { readAppVersion } from '../services/appVersion';
import { t } from '../i18n';
import { confirmAction } from './confirmAction';
import { uuid } from './uuid';

export const AI_STATEMENTS = ['unsaid', 'none', 'some', 'all'] as const;
/** What the writer says about AI in the text; "unsaid" puts nothing in the file. */
export type AiStatement = typeof AI_STATEMENTS[number];

const SPEC_VERSION = '2.4.0';
const EMPTY = 'http://c2pa.org/digitalsourcetype/empty';
const IPTC = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
/** IPTC's terms for how a work was made, the ones C2PA readers know. */
const SOURCE_TYPES: Record<Exclude<AiStatement, 'unsaid'>, string> = {
  none: `${IPTC}digitalCreation`,
  some: `${IPTC}compositeWithTrainedAlgorithmicMedia`,
  all: `${IPTC}trainedAlgorithmicMedia`,
};

// --- CBOR, in the deterministic form C2PA asks for ---

class Tagged {
  readonly tag: number;
  readonly value: Cbor;
  constructor(tag: number, value: Cbor) {
    this.tag = tag;
    this.value = value;
  }
}
type Cbor = number | string | boolean | null | Uint8Array | Tagged | Cbor[] | Map<number, Cbor> | { [key: string]: Cbor };

function head(major: number, n: number): Uint8Array {
  const top = major << 5;
  if (n < 24) return Uint8Array.of(top | n);
  if (n < 0x100) return Uint8Array.of(top | 24, n);
  if (n < 0x10000) return Uint8Array.of(top | 25, n >> 8, n & 0xff);
  return Uint8Array.of(top | 26, n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
}

const compareBytes = (a: Uint8Array, b: Uint8Array) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
};

export function cbor(value: Cbor): Uint8Array {
  if (value === null) return Uint8Array.of(0xf6);
  if (typeof value === 'boolean') return Uint8Array.of(value ? 0xf5 : 0xf4);
  if (typeof value === 'number') return value < 0 ? head(1, -1 - value) : head(0, value);
  if (typeof value === 'string') {
    const text = utf8(value);
    return concatBytes(head(3, text.length), text);
  }
  if (value instanceof Uint8Array) return concatBytes(head(2, value.length), value);
  if (value instanceof Tagged) return concatBytes(head(6, value.tag), cbor(value.value));
  if (Array.isArray(value)) return concatBytes(head(4, value.length), ...value.map(cbor));
  const pairs = (value instanceof Map ? [...value] : Object.entries(value))
    .map(([k, v]): [Uint8Array, Uint8Array] => [cbor(k), cbor(v)])
    .sort((a, b) => compareBytes(a[0], b[0]));
  return concatBytes(head(5, pairs.length), ...pairs.flat());
}

// --- JUMBF, the boxes a manifest is kept in ---

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concatBytes(...parts);
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, body.length + 8);
  return concatBytes(length, utf8(type), body);
}

/** Every box type C2PA uses is four letters and this tail. */
const BOX_UUID_TAIL = Uint8Array.of(0x00, 0x11, 0x00, 0x10, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71);

/** A labelled box; `salt` keeps two assertions that say the same from hashing alike. */
function superbox(type: string, label: string, parts: Uint8Array[], salt?: Uint8Array): Uint8Array {
  const toggles = salt ? 0x13 : 0x03;
  return box('jumb', box('jumd', utf8(type), BOX_UUID_TAIL, Uint8Array.of(toggles), utf8(`${label}\0`),
    ...(salt ? [box('c2sh', salt)] : [])), ...parts);
}

// --- The manifest ---

type HardBinding = { label: 'c2pa.hash.data' | 'c2pa.hash.collection.data'; value: Cbor };

/** What stays the same however often a manifest is drawn up to find its length. */
interface Draft {
  id: string;
  instance: string;
  salts: Uint8Array[];
  /** Assertions besides the one that binds the manifest to the file. */
  created: Cbor;
  stated: Cbor | null;
  generator: Cbor;
  signer: CredentialSigner;
}

async function draft(statement: AiStatement, now: Date): Promise<Draft> {
  const when = new Tagged(0, now.toISOString().replace(/\.\d+Z$/, 'Z'));
  return {
    id: `urn:c2pa:${uuid()}`,
    instance: `xmp:iid:${uuid()}`,
    salts: [0, 1, 2].map(() => crypto.getRandomValues(new Uint8Array(16))),
    // The file started empty and OpenDraft wrote it. Not all that was done to the script before is listed.
    created: { actions: [{ action: 'c2pa.created', when, digitalSourceType: EMPTY }], allActionsIncluded: false },
    stated: statement === 'unsaid' ? null : {
      actions: [{
        action: 'c2pa.edited', digitalSourceType: SOURCE_TYPES[statement],
        description: 'Stated by the writer at export; not checked by OpenDraft.', /* i18n-ignore: written into the file for C2PA readers */
      }],
      allActionsIncluded: false,
    },
    generator: { name: 'OpenDraft', version: await readAppVersion(), specVersion: SPEC_VERSION },
    signer: await credentialSigner(),
  };
}

async function manifest(d: Draft, binding: HardBinding): Promise<Uint8Array> {
  const assertion = async (label: string, value: Cbor, salt: Uint8Array) => {
    const bytes = superbox('cbor', label, [box('cbor', cbor(value))], salt);
    // A box is hashed without its own 8-byte header.
    return { bytes, reference: { url: `self#jumbf=c2pa.assertions/${label}`, hash: await sha256Bytes(bytes.subarray(8)) } };
  };
  const actions = await assertion('c2pa.actions.v2', d.created, d.salts[0]);
  const hash = await assertion(binding.label, binding.value, d.salts[1]);
  const stated = d.stated ? await assertion('c2pa.actions.v2__1', d.stated, d.salts[2]) : null;
  const claim = cbor({
    alg: 'sha256',
    instanceID: d.instance,
    claim_generator_info: d.generator,
    signature: `self#jumbf=/c2pa/${d.id}/c2pa.signature`,
    created_assertions: [actions.reference, hash.reference],
    ...(stated ? { gathered_assertions: [stated.reference] } : {}),
  });
  // COSE: ES256, with the certificate among the headers the signature covers.
  const headers = cbor(new Map<number, Cbor>([[1, -7], [33, d.signer.certificate]]));
  const signature = await d.signer.sign(cbor(['Signature1', headers, new Uint8Array(), claim]));
  return superbox('c2pa', 'c2pa', [superbox('c2ma', d.id, [
    superbox('c2as', 'c2pa.assertions', [actions.bytes, hash.bytes, ...(stated ? [stated.bytes] : [])]),
    superbox('c2cl', 'c2pa.claim.v2', [box('cbor', claim)]),
    superbox('c2cs', 'c2pa.signature', [box('cbor', cbor(new Tagged(18, [headers, {}, null, signature])))]),
  ])]);
}

/**
 * The manifest says where it sits in the file, and where it sits can depend on
 * how long it is, so it is drawn up again until its length stops changing.
 */
async function settled(build: (length: number) => Promise<Uint8Array>): Promise<Uint8Array> {
  let length = 0;
  for (let round = 0; round < 6; round++) {
    const bytes = await build(length);
    if (bytes.length === length) return bytes;
    length = bytes.length;
  }
  throw new Error('Content Credentials did not settle on a length' /* i18n-ignore: internal */);
}

export async function signPdf(pdf: Uint8Array, statement: AiStatement, now = new Date()): Promise<Uint8Array> {
  const d = await draft(statement, now);
  const bytes = await settled(async (length) => {
    const { before, after } = pdfManifestSlot(pdf, length);
    return manifest(d, {
      label: 'c2pa.hash.data',
      value: {
        alg: 'sha256', name: 'jumbf manifest', pad: new Uint8Array(),
        exclusions: [{ start: before.length, length }],
        hash: await sha256Bytes(before, after),
      },
    });
  });
  const { before, after } = pdfManifestSlot(pdf, bytes.length);
  return concatBytes(before, bytes, after);
}

export async function signEpub(epub: Uint8Array, statement: AiStatement, now = new Date()): Promise<Uint8Array> {
  const d = await draft(statement, now);
  const parts = await zipParts(epub);
  const bytes = await settled(async (length) => manifest(d, {
    label: 'c2pa.hash.collection.data',
    value: {
      alg: 'sha256',
      uris: parts.hashes.map(({ uri, hash }) => ({ uri, hash })),
      zip_central_directory_hash: await zipCentralHash(parts, length),
    },
  }));
  return zipWithManifest(parts, bytes);
}

/**
 * The signed file or, when signing fails, the file as it was if the writer
 * wants it that way. Null when they don't.
 */
export async function signedOrPlain(file: Uint8Array, sign: () => Promise<Uint8Array>): Promise<Uint8Array | null> {
  try {
    return await sign();
  } catch (err) {
    console.error('[content credentials] not signed:', err);
    const message = err instanceof Error ? err.message : String(err);
    return await confirmAction(t('tools:contentCredentials.saveUnsigned', { message })) ? file : null;
  }
}
