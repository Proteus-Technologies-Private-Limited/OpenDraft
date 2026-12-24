/**
 * Where a C2PA manifest goes in a finished PDF or EPUB, and which of the
 * file's bytes it vouches for (C2PA 2.4, appendix A.4 and A.6).
 *
 * Both work on the bytes an exporter has already made, so no exporter has to
 * know about Content Credentials.
 */
import { concatBytes, sha256Bytes, utf8 } from './bytes';

const latin1 = (bytes: Uint8Array) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
};

// --- PDF ---

export interface PdfManifestSlot {
  /** The file up to the manifest's first byte, and from its last byte on. */
  before: Uint8Array;
  after: Uint8Array;
}

/**
 * The PDF with room for a manifest of `length` bytes, attached to the document
 * as an embedded file. It is added the way PDF adds anything to a finished
 * file: as an update after its end, leaving every existing byte alone.
 */
export function pdfManifestSlot(pdf: Uint8Array, length: number): PdfManifestSlot {
  const tail = latin1(pdf.subarray(Math.max(0, pdf.length - 2048)));
  const trailer = tail.slice(tail.lastIndexOf('trailer'));
  const number = (pattern: RegExp) => {
    const found = pattern.exec(trailer);
    if (!found) throw new Error('This PDF has no trailer to add Content Credentials to' /* i18n-ignore: internal */);
    return Number(found[1]);
  };
  if (/\/Encrypt\b/.test(trailer)) throw new Error('Content Credentials cannot be added to a protected PDF' /* i18n-ignore: internal */);
  const size = number(/\/Size\s+(\d+)/);
  const root = number(/\/Root\s+(\d+)\s+0\s+R/);
  const previous = number(/startxref\s+(\d+)/);

  // jsPDF writes one classic table that starts at object 0, 20 bytes an entry.
  const table = latin1(pdf.subarray(previous, previous + 64));
  const head = /^xref\s+0\s+\d+\s*?\n/.exec(table);
  const entry = head ? latin1(pdf.subarray(previous + head[0].length + root * 20, previous + head[0].length + root * 20 + 20)) : '';
  const rootAt = Number(/^(\d{10}) \d{5} n/.exec(entry)?.[1] ?? NaN);
  const catalog = Number.isNaN(rootAt) ? null
    : /^\s*\d+ 0 obj\s*<<([\s\S]*)>>\s*$/.exec(latin1(pdf.subarray(rootAt, previous)).split('endobj')[0]);
  if (!catalog) throw new Error('This PDF has no catalog to add Content Credentials to' /* i18n-ignore: internal */);
  if (/\/(?:Names|AF)\b/.test(catalog[1])) throw new Error('This PDF already has attached files' /* i18n-ignore: internal */);

  const stream = size;
  const spec = size + 1;
  const name = '(content_credential.c2pa)';
  const type = '/Subtype /application#2Fc2pa';
  const start = `\n${stream} 0 obj\n<< /Type /EmbeddedFile ${type} /Length ${length} >>\nstream\n`;
  const specObject = `${spec} 0 obj\n<< /Type /Filespec /F ${name} /UF ${name} ${type} /AFRelationship /C2PA_Manifest /Desc (Content Credentials) /EF << /F ${stream} 0 R >> >>\nendobj\n`;
  const rootObject = `${root} 0 obj\n<<${catalog[1]}\n/AF [${spec} 0 R]\n/Names << /EmbeddedFiles << /Names [${name} ${spec} 0 R] >> >>\n>>\nendobj\n`;
  const streamEnd = '\nendstream\nendobj\n';

  const streamAt = pdf.length + 1;
  const specAt = pdf.length + start.length + length + streamEnd.length;
  const newRootAt = specAt + specObject.length;
  const xrefAt = newRootAt + rootObject.length;
  const row = (at: number) => `${String(at).padStart(10, '0')} 00000 n \n`;
  const keep = ['Info', 'ID'].map((key) => new RegExp(`/${key}\\s*(?:\\d+\\s+0\\s+R|\\[[^\\]]*\\])`).exec(trailer)?.[0]).filter(Boolean);
  const end = `xref\n${root} 1\n${row(newRootAt)}${stream} 2\n${row(streamAt)}${row(specAt)}`
    + `trailer\n<<\n/Size ${size + 2}\n/Root ${root} 0 R\n${keep.join('\n')}\n/Prev ${previous}\n>>\nstartxref\n${xrefAt}\n%%EOF\n`;
  // The catalog may hold bytes beyond ASCII, so the text goes back as it came: one byte a character.
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
  return { before: concatBytes(pdf, bytes(start)), after: bytes(streamEnd + specObject + rootObject + end) };
}

// --- EPUB, or any ZIP ---

const MANIFEST_PATH = 'META-INF/content_credential.c2pa';
const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END_RECORD = 22;
const CRC_IN_CENTRAL = 16;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFileHash { uri: string; hash: Uint8Array }

export interface ZipParts {
  /** Every file of the archive, its header and its bytes as stored, one after another. */
  files: Uint8Array;
  hashes: ZipFileHash[];
  /** The archive's own list of them, and how many there are. */
  central: Uint8Array;
  count: number;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Take apart a ZIP with no comment at its end, as JSZip writes one. */
export async function zipParts(zip: Uint8Array): Promise<ZipParts> {
  const data = view(zip);
  const end = zip.length - END_RECORD;
  if (end < 0 || data.getUint32(end, true) !== 0x06054b50) {
    throw new Error('This file is not a ZIP that Content Credentials can be added to' /* i18n-ignore: internal */);
  }
  const count = data.getUint16(end + 10, true);
  const centralAt = data.getUint32(end + 16, true);
  const entries: Array<{ uri: string; at: number }> = [];
  for (let at = centralAt; at < end;) {
    const nameLength = data.getUint16(at + 28, true);
    entries.push({
      uri: new TextDecoder().decode(zip.subarray(at + CENTRAL_HEADER, at + CENTRAL_HEADER + nameLength)),
      at: data.getUint32(at + 42, true),
    });
    at += CENTRAL_HEADER + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
  }
  entries.sort((a, b) => a.at - b.at);
  const hashes = await Promise.all(entries.map(async ({ uri, at }, i) => (
    { uri, hash: await sha256Bytes(zip.subarray(at, entries[i + 1]?.at ?? centralAt)) })));
  return { files: zip.subarray(0, centralAt), hashes, central: zip.subarray(centralAt, end), count };
}

/** The manifest's entry in the archive's list, then the record that ends the file. */
function zipEnd(parts: ZipParts, length: number, crc: number): Uint8Array {
  const path = utf8(MANIFEST_PATH);
  const out = new Uint8Array(CENTRAL_HEADER + path.length + END_RECORD);
  const data = view(out);
  data.setUint32(0, 0x02014b50, true);
  data.setUint16(4, 20, true); // made by, and needed to read it: ZIP 2.0
  data.setUint16(6, 20, true);
  data.setUint16(14, 0x21, true); // 1 January 1980, the first day ZIP has
  data.setUint32(CRC_IN_CENTRAL, crc, true);
  data.setUint32(20, length, true);
  data.setUint32(24, length, true);
  data.setUint16(28, path.length, true);
  data.setUint32(42, parts.files.length, true);
  out.set(path, CENTRAL_HEADER);
  const end = CENTRAL_HEADER + path.length;
  data.setUint32(end, 0x06054b50, true);
  data.setUint16(end + 8, parts.count + 1, true);
  data.setUint16(end + 10, parts.count + 1, true);
  data.setUint32(end + 12, parts.central.length + end, true);
  data.setUint32(end + 16, parts.files.length + LOCAL_HEADER + path.length + length, true);
  return out;
}

/**
 * The hash of the archive's list with a manifest of `length` bytes in it. The
 * manifest's own checksum is left out: it is not known until this hash is in it.
 */
export function zipCentralHash(parts: ZipParts, length: number): Promise<Uint8Array> {
  const end = zipEnd(parts, length, 0);
  return sha256Bytes(parts.central, end.subarray(0, CRC_IN_CENTRAL), end.subarray(CRC_IN_CENTRAL + 4));
}

export function zipWithManifest(parts: ZipParts, manifest: Uint8Array): Uint8Array {
  const crc = crc32(manifest);
  const path = utf8(MANIFEST_PATH);
  const local = new Uint8Array(LOCAL_HEADER + path.length);
  const data = view(local);
  data.setUint32(0, 0x04034b50, true);
  data.setUint16(4, 20, true);
  data.setUint16(12, 0x21, true);
  data.setUint32(14, crc, true);
  data.setUint32(18, manifest.length, true);
  data.setUint32(22, manifest.length, true);
  data.setUint16(26, path.length, true);
  local.set(path, LOCAL_HEADER);
  return concatBytes(parts.files, local, manifest, parts.central, zipEnd(parts, manifest.length, crc));
}
