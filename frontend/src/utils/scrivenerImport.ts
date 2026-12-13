/**
 * Scrivener projects (.scriv).
 *
 * A .scriv is a folder: `<Name>.scrivx` is the binder, an XML outline of every
 * document, and each document's text is an RTF file of its own — at
 * `Files/Data/<UUID>/content.rtf` in Scrivener 3, `Files/Docs/<ID>.rtf` in
 * Scrivener 2. The script is what Scrivener compiles: the documents in the
 * Draft folder, in binder order, leaving out any marked not to be included.
 * Each one is read as an RTF by layout, exactly as an .rtf import is.
 *
 * The importer takes the project as a zip, which is how a folder travels: the
 * archive a writer makes of it, or one the desktop app builds from the folder
 * picked in the file dialog (`scrivenerFolderZip`).
 */
import JSZip from 'jszip';
import { loadImportArchive, archiveFileNames } from './importArchive';
import { bytesAsText, readRtf, screenplayFromRtfDocuments, type Document } from './rtfImport';
import type { ParsedPdfScreenplay } from './pdfImport';
import { t } from '../i18n';

export interface ScrivenerText {
  /**
   * Where the document's text may be, relative to the .scriv folder, in the
   * order to try. Scrivener 2 keeps a document with images as an .rtfd bundle.
   */
  paths: string[];
  title: string;
}

const childElements = (el: Element, tag?: string): Element[] =>
  Array.from(el.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && (!tag || (n as Element).tagName === tag),
  );

const childText = (el: Element, tag: string) => childElements(el, tag)[0]?.textContent?.trim() ?? '';

/**
 * The binder's ids become part of a path, so anything but Scrivener's own
 * letters, digits and hyphens is refused: `../` in a crafted project must not
 * reach files outside it.
 */
const SAFE_ID = /^[A-Za-z0-9-]+$/;

function textPaths(item: Element): string[] {
  const uuid = item.getAttribute('UUID');
  if (uuid) return SAFE_ID.test(uuid) ? [`Files/Data/${uuid}/content.rtf`] : [];
  const id = item.getAttribute('ID');
  if (!id || !SAFE_ID.test(id)) return [];
  return [`Files/Docs/${id}.rtf`, `Files/Docs/${id}.rtfd/TXT.rtf`];
}

const compileFlag = (item: Element) => {
  const meta = childElements(item, 'MetaData')[0];
  return meta ? childElements(meta, 'IncludeInCompile')[0] : undefined;
};

/** The Draft folder's documents in binder order, without those left out of the compile. */
export function draftTexts(scrivx: string): ScrivenerText[] {
  const xml = new DOMParser().parseFromString(scrivx, 'text/xml');
  const binder = xml.getElementsByTagName('Binder')[0];
  const draft = binder && childElements(binder, 'BinderItem').find((el) => el.getAttribute('Type') === 'DraftFolder');
  if (!draft) return [];
  // Scrivener writes IncludeInCompile only as "Yes" and leaves it out when the
  // box is unticked. A binder with no flag at all wasn't written by Scrivener's
  // compile settings, so every document is taken.
  const flagged = Array.from(draft.getElementsByTagName('IncludeInCompile')).length > 0;
  const included = (item: Element) => !flagged || compileFlag(item)?.textContent?.trim() === 'Yes';
  const out: ScrivenerText[] = [];
  const walk = (parent: Element) => {
    for (const children of childElements(parent, 'Children')) {
      for (const item of childElements(children, 'BinderItem')) {
        if (!included(item)) continue;
        const paths = textPaths(item);
        if (paths.length) out.push({ paths, title: childText(item, 'Title') });
        walk(item);
      }
    }
  };
  walk(draft);
  return out;
}

/** The binder in a zipped project: the shallowest .scrivx, and the folder it is in. */
function findBinder(zip: JSZip): { path: string; folder: string } | null {
  const binders = archiveFileNames(zip)
    .filter((name) => /\.scrivx$/i.test(name))
    .sort((a, b) => a.split('/').length - b.split('/').length);
  if (!binders.length) return null;
  const path = binders[0];
  return { path, folder: path.slice(0, path.lastIndexOf('/') + 1) };
}

/** True when a zip holds a Scrivener project, so a plugin can have every other .zip. */
export async function isScrivenerZip(data: ArrayBuffer): Promise<boolean> {
  try {
    return findBinder(await JSZip.loadAsync(data)) !== null;
  } catch {
    return false;
  }
}

const projectName = (binderPath: string) => binderPath.replace(/^.*\//, '').replace(/\.scrivx$/i, '');

export async function parseScrivener(data: ArrayBuffer): Promise<ParsedPdfScreenplay> {
  const zip = await loadImportArchive(data, 'Scrivener', 'scriv');
  const binder = findBinder(zip);
  if (!binder) throw new Error(t('messages:import.scrivenerNoProject'));
  const texts = draftTexts(await zip.file(binder.path)!.async('string'));
  const docs: Document[] = [];
  for (const text of texts) {
    const entry = text.paths.map((path) => zip.file(binder.folder + path)).find(Boolean);
    // A document with no text has no file.
    if (!entry) continue;
    const doc = readRtf(bytesAsText(await entry.async('uint8array')));
    if (doc.paragraphs.some((p) => p.text.trim())) docs.push(doc);
  }
  if (!docs.length) throw new Error(t('messages:import.scrivenerEmpty'));
  const parsed = screenplayFromRtfDocuments(docs);
  return { ...parsed, title: parsed.title || projectName(binder.path) };
}

export interface ScrivenerFolderReader {
  /** The names of the .scrivx files directly in the folder. */
  binders: () => Promise<string[]>;
  readText: (path: string) => Promise<string>;
  /** Null when the file is not there, or not inside the folder. */
  readBytes: (path: string) => Promise<ArrayBuffer | null>;
}

/**
 * A .scriv folder on disk as the zip `parseScrivener` reads: its binder and
 * the text of each Draft document, nothing else (research, snapshots and
 * backups can be far larger than the script).
 */
export async function scrivenerFolderZip(reader: ScrivenerFolderReader): Promise<ArrayBuffer> {
  const [binder] = await reader.binders();
  if (!binder) throw new Error(t('messages:import.scrivenerNoProject'));
  const scrivx = await reader.readText(binder);
  const zip = new JSZip();
  zip.file(binder, scrivx);
  for (const { paths } of draftTexts(scrivx)) {
    for (const path of paths) {
      const bytes = await reader.readBytes(path);
      if (bytes) {
        zip.file(path, bytes);
        break;
      }
    }
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}
