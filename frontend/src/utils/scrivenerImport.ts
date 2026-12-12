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
  /** Where the document's text is, relative to the .scriv folder. */
  path: string;
  title: string;
}

const childElements = (el: Element, tag?: string): Element[] =>
  Array.from(el.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && (!tag || (n as Element).tagName === tag),
  );

const childText = (el: Element, tag: string) => childElements(el, tag)[0]?.textContent?.trim() ?? '';

function textPath(item: Element): string | null {
  const uuid = item.getAttribute('UUID');
  if (uuid) return `Files/Data/${uuid}/content.rtf`;
  const id = item.getAttribute('ID');
  return id ? `Files/Docs/${id}.rtf` : null;
}

function includedInCompile(item: Element): boolean {
  const meta = childElements(item, 'MetaData')[0];
  return !meta || childText(meta, 'IncludeInCompile') !== 'No';
}

/** The Draft folder's documents in binder order, without those left out of the compile. */
export function draftTexts(scrivx: string): ScrivenerText[] {
  const xml = new DOMParser().parseFromString(scrivx, 'text/xml');
  const binder = xml.getElementsByTagName('Binder')[0];
  const draft = binder && childElements(binder, 'BinderItem').find((el) => el.getAttribute('Type') === 'DraftFolder');
  if (!draft) return [];
  const out: ScrivenerText[] = [];
  const walk = (parent: Element) => {
    for (const children of childElements(parent, 'Children')) {
      for (const item of childElements(children, 'BinderItem')) {
        if (!includedInCompile(item)) continue;
        const path = textPath(item);
        if (path) out.push({ path, title: childText(item, 'Title') });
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

const projectName = (binderPath: string) => binderPath.replace(/^.*\//, '').replace(/\.scrivx$/i, '');

export async function parseScrivener(data: ArrayBuffer): Promise<ParsedPdfScreenplay> {
  const zip = await loadImportArchive(data, 'Scrivener', 'scriv');
  const binder = findBinder(zip);
  if (!binder) throw new Error(t('messages:import.scrivenerNoProject'));
  const texts = draftTexts(await zip.file(binder.path)!.async('string'));
  const docs: Document[] = [];
  for (const text of texts) {
    const entry = zip.file(binder.folder + text.path);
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
  /** Null when the file is not there. */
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
  for (const { path } of draftTexts(scrivx)) {
    const bytes = await reader.readBytes(path);
    if (bytes) zip.file(path, bytes);
  }
  return zip.generateAsync({ type: 'arraybuffer' });
}
