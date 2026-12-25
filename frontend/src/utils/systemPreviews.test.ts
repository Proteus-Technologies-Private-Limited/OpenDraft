/**
 * The previews in Finder and Explorer are laid out by a small Rust reader
 * (src-tauri/preview), because the system's preview process cannot run the
 * app's own importers. This is what stops the two drifting apart: the app
 * reads the same fixtures here and has to match the listing the Rust tests
 * check theirs against (src-tauri/preview/tests/fixtures.rs).
 *
 * If a change to an importer alters a listing on purpose, run this file with
 * `-u` and bring the Rust reader into line.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { DOMParser as XmlDOMParser } from '@xmldom/xmldom';
import type { JSONContent } from '@tiptap/react';
import { parseScreenplayImport } from './importScreenplay';
import { isNonPrintingType } from './nonPrinting';

/**
 * The suite's XML DOM has no querySelector, which the Final Draft importer is
 * built on. This is the part of it the importer uses: tag names, one
 * `[attr="value"]`, and the child (`>`) and descendant combinators.
 */
class SelectorDOMParser {
  parseFromString(xml: string, type: string) {
    const doc = new XmlDOMParser().parseFromString(xml, type);
    const nodes = [doc, ...Array.from(doc.getElementsByTagName('*'))] as unknown as Element[];
    for (const node of nodes) {
      const all = (selector: string) => select(node, selector);
      Object.assign(node, { querySelectorAll: all, querySelector: (selector: string) => all(selector)[0] ?? null });
    }
    return doc;
  }
}

function select(scope: Element, selector: string): Element[] {
  const parts = selector.replace(/^:scope\s*>\s*/, '> ').match(/>|[^\s>[]+(\[[^\]]+\])?/g)!;
  const matches = (el: Element, at: number): boolean => {
    const [, tag, name, value] = /^([^[]+)(?:\[(\w+)="([^"]*)"\])?$/.exec(parts[at])!;
    if (el.tagName !== tag || (name && el.getAttribute(name) !== value)) return false;
    if (at === 0) return true;
    const parent = el.parentNode as Element | null;
    if (parts[at - 1] === '>') return at === 1 ? parent === scope : !!parent?.tagName && matches(parent, at - 2);
    for (let up = parent; up?.tagName; up = up.parentNode as Element | null) if (matches(up, at - 1)) return true;
    return false;
  };
  return Array.from(scope.getElementsByTagName('*')).filter((el) => matches(el, parts.length - 1));
}

vi.stubGlobal('DOMParser', SelectorDOMParser);

const root = resolve(__dirname, '../../../src-tauri/preview');
const fixtures = join(root, 'tests/fixtures');
/** Folders are zipped into the archive format they are named after. */
const ARCHIVES: Record<string, string> = { fadein: 'fadein', highland: 'highland', writerduet: 'wdz', celtx: 'celtx' };

async function load(name: string): Promise<JSONContent> {
  const path = join(fixtures, name);
  if (!statSync(path).isDirectory()) {
    return (await parseScreenplayImport(name, readFileSync(path, 'utf8'), { hydrateStores: false })).doc;
  }
  const zip = new JSZip();
  for (const file of readdirSync(path)) zip.file(file, readFileSync(join(path, file)));
  const buffer = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  return (await parseScreenplayImport(`script.${ARCHIVES[name]}`, buffer, { hydrateStores: false })).doc;
}

/** Text with its bold, italic and underline marked, adjacent like runs joined. */
function inline(node: JSONContent): string {
  const runs: { text: string; style: string }[] = [];
  for (const child of node.content ?? []) {
    const marks = new Set((child.marks ?? []).map((m) => m.type));
    const isBreak = child.type === 'hardBreak';
    const style = isBreak ? runs.at(-1)?.style ?? '' : ['bold', 'italic', 'underline'].filter((m) => marks.has(m)).map((m) => m[0]).join('');
    const text = isBreak ? '\\n' : child.text ?? '';
    const last = runs.at(-1);
    if (last?.style === style) last.text += text;
    else runs.push({ text, style });
  }
  return runs.map(({ text, style }) => (style ? `<${style}:${text}>` : text)).join('');
}

function line(node: JSONContent, column = ''): string {
  const a = node.attrs ?? {};
  const flags = [
    column,
    a.sceneNumber ? `#${a.sceneNumber}` : '',
    ['center', 'right'].includes(a.textAlign) ? a.textAlign : '',
    a.startsNewPage ? 'new-page' : '',
  ].filter(Boolean).map((flag) => ` [${flag}]`).join('');
  return `${node.type}${flags} | ${inline(node)}`;
}

function listing(doc: JSONContent): string {
  const out: string[] = [];
  for (const node of doc.content ?? []) {
    if (node.type === 'titlePage') {
      // The preview shows the title page as plain lines.
      const text = (node.content ?? []).map((c) => (c.type === 'hardBreak' ? '\n' : c.text ?? '')).join('').trim();
      if (text) out.push(`titlePage | ${text.replace(/\n/g, '\\n')}`);
    } else if (node.type === 'dualDialogue') {
      node.content?.forEach((column, i) => column.content?.forEach((speech) => out.push(line(speech, i ? 'right' : 'left'))));
    } else if (!isNonPrintingType(node.type)) {
      out.push(line(node));
    }
  }
  return `${out.join('\n')}\n`;
}

describe('file previews read scripts as the app does', () => {
  const names = readdirSync(fixtures);

  it('covers every format the previews are registered for', () => {
    expect(names.length).toBeGreaterThan(0);
    const covered = names.map((name) => ARCHIVES[name] ?? name.split('.').pop());
    for (const ext of ['odraft', 'fdx', 'fountain', 'fadein', 'highland', 'wdz', 'celtx', 'osf']) expect(covered).toContain(ext);
  });

  it.each(names)('%s', async (name) => {
    const expected = join(root, 'tests/expected', `${name}.txt`);
    if (process.env.CI) expect(existsSync(expected)).toBe(true);
    await expect(listing(await load(name))).toMatchFileSnapshot(expected);
  });
});
