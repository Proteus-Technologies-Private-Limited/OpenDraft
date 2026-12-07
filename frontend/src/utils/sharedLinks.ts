/**
 * Importing files shared by link: a Dropbox file or folder, a Google Drive
 * file or a Google Doc, pasted into a project's Import.
 *
 * A share link is turned into the link that downloads the file (a Dropbox
 * folder downloads as a ZIP of it, a Google Doc as Word). The desktop and
 * mobile apps fetch it themselves; the web app cannot read another site's
 * download, so its server fetches it (backend/app/api/link_import.py), from
 * these services only. Either way the file comes back with its name in
 * Content-Disposition, since a Drive link names only an ID.
 *
 * A Google Drive folder cannot be read without Google's API, so its link is
 * refused with a way round: share the files, or a ZIP of them, which is
 * opened like a folder.
 */
import JSZip from 'jszip';
import { getApiBase } from '../config';
import { authedFetch } from '../services/authedFetch';
import { isTauri, PAYLOAD_TOO_LARGE, platformFetch } from '../services/platform';
import { isHiddenName, type PickedImportFile } from './fileOps';
import { extensionOf } from './importScreenplay';
import { t } from '../i18n';

export interface ShareLink {
  /** The link that downloads the file, or a Dropbox folder as a ZIP. */
  url: string;
  folder: boolean;
  /** The name to use when the download does not carry one. */
  name: string;
}

/** Why a link could not be imported; the codes match the server's. */
export type LinkFailure = 'unsupported' | 'driveFolder' | 'notShared' | 'tooLarge' | 'busy' | 'interrupted' | 'badZip' | 'signIn' | 'network';

/** The largest file the apps download themselves; the web server sets its own (LINK_IMPORT_MAX_MB). */
export const MAX_LINK_MB = 25;
/** What a shared ZIP may unpack to, all its scripts together. */
export const MAX_ZIP_MB = 100;
/** Links downloaded at once: the web server allows an account five. */
export const LINK_DOWNLOADS_AT_ONCE = 5;

const MB = 1024 * 1024;

export class LinkImportError extends Error {
  readonly code: LinkFailure;
  constructor(code: LinkFailure, limitMb = code === 'tooLarge' ? MAX_LINK_MB : undefined) {
    super(t(`projects:batchImport.link.error.${code}`, { mb: limitMb }));
    this.name = 'LinkImportError';
    this.code = code;
  }
}

const ID = /^[\w-]{10,}$/;

/** The links in what the writer pasted: one per line, or separated by spaces. */
export function linksIn(text: string): string[] {
  return [...new Set(text.split(/\s+/).map((s) => s.trim()).filter(Boolean))];
}

/** A path part as text; a malformed escape is kept as written. */
function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The download behind a share link, or why there is none. */
export function parseShareLink(text: string): ShareLink | LinkFailure {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return 'unsupported';
  }
  if (url.protocol !== 'https:') return 'unsupported';
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    // /s/<id>/<name>, /scl/fi/<id>/<name> (files); /sh/…, /scl/fo/<id>/… (folders).
    const folder = parts[0] === 'sh' || (parts[0] === 'scl' && parts[1] === 'fo');
    const file = parts[0] === 's' || (parts[0] === 'scl' && parts[1] === 'fi');
    if (!folder && !file) return 'unsupported';
    url.hostname = 'www.dropbox.com';
    url.searchParams.set('dl', '1');
    const last = decodePart(parts[parts.length - 1] ?? '');
    return { url: url.toString(), folder, name: folder ? `${last}.zip` : last };
  }

  if (host === 'drive.google.com') {
    if (parts.includes('folders')) return 'driveFolder';
    const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : url.searchParams.get('id');
    if (!id || !ID.test(id)) return 'unsupported';
    // confirm=t passes the warning Drive shows before a large file.
    return { url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, folder: false, name: id };
  }

  if (host === 'docs.google.com' && parts[0] === 'document') {
    // /document/u/<n>/d/<id>: a link copied while signed in to several accounts.
    const doc = parts[1] === 'u' && /^\d+$/.test(parts[2] ?? '') ? parts.slice(3) : parts.slice(1);
    if (doc[0] === 'd' && ID.test(doc[1] ?? '')) {
      return { url: `https://docs.google.com/document/d/${doc[1]}/export?format=docx`, folder: false, name: `${doc[1]}.docx` };
    }
  }
  return 'unsupported';
}

/** The file name a download carries (RFC 6266), the encoded form first. */
export function dispositionFileName(header: string | null): string | null {
  if (!header) return null;
  const encoded = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ''));
    } catch { /* fall back to the plain name */ }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header);
  const name = (plain?.[2] ?? plain?.[1] ?? '').trim();
  return name ? name.split(/[\\/]/).pop()! : null;
}

/** Extensions for a download that carries no name, by what it says it is. */
const TYPE_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/rtf': 'rtf',
  'text/rtf': 'rtf',
  'text/plain': 'txt',
  'application/zip': 'zip',
};

/** A download's name: its own, or the link's, given an extension by its type when it has none. */
export function downloadName(disposition: string | null, contentType: string | null, fallback: string): string {
  const name = dispositionFileName(disposition) || fallback;
  if (/\.\w+$/.test(name)) return name;
  const ext = TYPE_EXTENSIONS[(contentType ?? '').split(';')[0].trim().toLowerCase()];
  return ext ? `${name}.${ext}` : name;
}

/** What JSZip records of an entry before unpacking it. */
const unpackedSize = (entry: JSZip.JSZipObject): number =>
  (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;

/**
 * The files directly in a downloaded folder ZIP, not hidden, by name. Only
 * the ones `extensions` can import are unpacked, and only while they add up
 * to `maxMb`; the rest are listed, unread, as a picked folder lists them.
 */
export async function zipFolderFiles(bytes: ArrayBuffer, extensions: string[], maxMb = MAX_ZIP_MB): Promise<PickedImportFile[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new LinkImportError('badZip');
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  const paths = entries.map((f) => f.name.replace(/^\/+/, ''));
  // Some services put everything under the folder's own name.
  const top = paths[0]?.split('/')[0];
  const shared = paths.length > 0 && paths.every((p) => p.startsWith(`${top}/`)) ? `${top}/` : '';
  const files: PickedImportFile[] = [];
  let unpacked = 0;
  for (let i = 0; i < entries.length; i++) {
    const path = paths[i].slice(shared.length);
    if (path.includes('/') || isHiddenName(path)) continue;
    if (!extensions.includes(extensionOf(path))) {
      files.push({ name: path, bytes: null, fromFolder: true });
      continue;
    }
    unpacked += unpackedSize(entries[i]);
    if (unpacked > maxMb * MB) throw new LinkImportError('tooLarge', maxMb);
    try {
      files.push({ name: path, bytes: await entries[i].async('arraybuffer'), fromFolder: true });
    } catch {
      throw new LinkImportError('badZip');
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchDownload(url: string): Promise<Response> {
  try {
    // The apps download it themselves, and stop reading past their own limit;
    // on the web the server keeps to the one its administrator set (LINK_IMPORT_MAX_MB).
    if (isTauri()) return await platformFetch(url, { headers: { Accept: 'application/octet-stream' }, maxBytes: MAX_LINK_MB * MB });
    return await authedFetch(`${getApiBase()}/import/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  } catch (err) {
    console.error('[link import] could not reach', url, err);
    throw new LinkImportError('network');
  }
}

// A service too slow to answer is told as a link that could not be reached, not as one that is not shared.
const SERVER_CODES: Record<string, LinkFailure> = {
  unsupported: 'unsupported', not_shared: 'notShared', too_large: 'tooLarge', busy: 'busy', timeout: 'network',
};

async function failureOf(res: Response): Promise<LinkImportError> {
  if (res.status === 401) return new LinkImportError('signIn');
  if (isTauri() && res.status === PAYLOAD_TOO_LARGE) return new LinkImportError('tooLarge');
  if (!isTauri()) {
    const body = await res.json().catch(() => null) as { detail?: { error?: string; limit_mb?: number } } | null;
    const code = SERVER_CODES[body?.detail?.error ?? ''];
    if (code) return new LinkImportError(code, body?.detail?.limit_mb);
  }
  return new LinkImportError('notShared');
}

/** The files a share link leads to: one, or those in a Dropbox folder. */
export async function downloadShareLink(link: ShareLink, extensions: string[]): Promise<PickedImportFile[]> {
  const res = await fetchDownload(link.url);
  // The web server passes the file on as plain bytes and says what the service called it.
  const type = res.headers.get('X-Download-Type') || res.headers.get('Content-Type');
  // A link that does not lead to the file gets a page (a sign-in, "not
  // found") instead, sometimes with a 200.
  if (!res.ok || /text\/html/i.test(type ?? '')) throw await failureOf(res);
  let bytes: ArrayBuffer;
  try {
    bytes = await res.arrayBuffer();
  } catch (err) {
    // The server cuts a download off past its size limit or deadline.
    console.error('[link import] download stopped short', link.url, err);
    throw new LinkImportError('interrupted');
  }
  const name = downloadName(res.headers.get('Content-Disposition'), type, link.name);
  // A ZIP is a folder's files, a Dropbox folder's or one a writer zipped to share.
  if (link.folder || /\.zip$/i.test(name)) return zipFolderFiles(bytes, extensions);
  return [{ name, bytes }];
}

/** `run` over every item, a few at a time, results in order. */
async function inTurns<T, R>(items: T[], atOnce: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
  return results;
}

/**
 * Each pasted link's files. A link that cannot be imported is listed as a
 * failed file, named by the link, with why.
 */
export async function filesFromLinks(text: string, extensions: string[]): Promise<PickedImportFile[]> {
  const results = await inTurns(linksIn(text), LINK_DOWNLOADS_AT_ONCE, async (raw): Promise<PickedImportFile[]> => {
    try {
      const link = parseShareLink(raw);
      if (typeof link === 'string') throw new LinkImportError(link);
      return await downloadShareLink(link, extensions);
    } catch (err) {
      const error = err instanceof LinkImportError ? err.message : t('projects:batchImport.link.error.notShared');
      if (!(err instanceof LinkImportError)) console.error('[link import] could not import', raw, err);
      return [{ name: raw, bytes: null, error }];
    }
  });
  return results.flat();
}
