/**
 * File → Export → Plain Text (.txt) and Web Page (.html).
 *
 * Both lay the script out by its formatting template, as the page shows it:
 * each element at its indent and width, in its case and alignment, with the
 * blank lines the template puts before it. Plain text is ten characters to
 * the inch, the pitch of Courier at 12 points, so it lines up in any
 * monospaced font. The web page is a single file with its styles inside.
 *
 * Notes and anything that is not a line of the script are left out. Plain
 * text leaves pictures out too; the web page shows each with its alt text
 * (utils/altText), declares the script's language, and marks acts and scenes
 * as headings, so a screen reader can move through it by them.
 */
import type { JSONContent } from '@tiptap/react';
import type { FormattingElementRule, FormattingTemplate } from '../stores/formattingTypes';
import { spaceBeforeFor } from './elementSpacing';
import { titlePageEntries } from './fountainExporter';
import { jsonBlockRuns, mergeRuns, type Run } from './nodeText';
import { elementIdOf, startsOwnPage } from './pageBreaks';
import { isNonPrintingType } from './nonPrinting';
import { sanitizeExportFilename } from './exportFilename';
import { exportAlt, readAltText } from './altText';
import { documentLanguage } from './documentLanguage';
import { loadImageData, resolveImageUrl } from './imageAsset';

export interface TextExportOptions {
  template: FormattingTemplate;
  /** The page's left margin in inches: indents are measured from it. */
  leftMargin: number;
  sceneNumbersVisible: boolean;
  sceneHeadingSpaceBefore?: number | null;
  /** The web page's pictures, as data URLs, keyed by their node. Missing = left out, as in plain text. */
  images?: ReadonlyMap<JSONContent, string>;
  /** The language the page declares (utils/documentLanguage); none when it is not clear. */
  language?: string | null;
}

interface Picture {
  src: string;
  alt: string;
  align: string;
  titlePage: boolean;
}

interface Block {
  id: string;
  rule: FormattingElementRule | undefined;
  runs: Run[];
  number: string | null;
  linesBefore: number;
  newPage: boolean;
  /** A picture, on the web page only. */
  picture?: Picture;
}

/** Never printed, so never exported either: the title page is written separately, and sections and notes are not on the page (utils/nonPrinting). */
const SKIPPED = new Set(['titlePage', 'screenplayImage', 'avImage']);
const COLUMNS_PER_INCH = 10;
const PAGE_COLUMNS = 60;

function isLeaf(node: JSONContent): boolean {
  return !node.content || node.content.every((c) => c.type === 'text' || c.type === 'hardBreak');
}

function collectBlocks(doc: JSONContent, options: TextExportOptions): Block[] {
  const space = spaceBeforeFor(options.template, options.sceneHeadingSpaceBefore);
  const forceBreakIds = new Set(options.template.forceBreakBefore ?? []);
  const blocks: Block[] = [];
  const visit = (node: JSONContent) => {
    const src = node.type === 'screenplayImage' ? options.images?.get(node) : undefined;
    if (src) {
      blocks.push({
        id: 'picture', rule: undefined, runs: [], number: null, linesBefore: 1, newPage: false,
        picture: {
          src, alt: exportAlt(readAltText(node.attrs)), align: String(node.attrs?.align ?? 'center'),
          // A picture before the script's first line belongs to the title page (utils/titlePageRegion).
          titlePage: !blocks.some((b) => !b.picture),
        },
      });
      return;
    }
    if (!node.type || SKIPPED.has(node.type) || isNonPrintingType(node.type)) return;
    if (!isLeaf(node)) {
      node.content?.forEach(visit);
      return;
    }
    const id = elementIdOf({ type: node.type, attrs: node.attrs });
    const number = node.type === 'sceneHeading' && options.sceneNumbersVisible && typeof node.attrs?.sceneNumber === 'string'
      ? node.attrs.sceneNumber.trim() || null
      : null;
    blocks.push({
      id,
      rule: options.template.rules[id] ?? options.template.rules.action,
      runs: mergeRuns(jsonBlockRuns(node)),
      number,
      linesBefore: space[id] ?? 0,
      newPage: startsOwnPage(node, forceBreakIds),
    });
  };
  doc.content?.forEach(visit);
  return blocks;
}

const transform = (text: string, rule: FormattingElementRule | undefined) =>
  rule?.textTransform === 'uppercase' ? text.toLocaleUpperCase()
    : rule?.textTransform === 'lowercase' ? text.toLocaleLowerCase() : text;

/** The indent and width of an element, in columns. */
function columns(rule: FormattingElementRule | undefined, leftMargin: number): { indent: number; width: number } {
  if (!rule) return { indent: 0, width: PAGE_COLUMNS };
  const indent = Math.max(0, Math.round((rule.leftIndent - leftMargin) * COLUMNS_PER_INCH));
  const width = Math.max(10, Math.round((rule.rightIndent - rule.leftIndent) * COLUMNS_PER_INCH));
  return { indent, width };
}

/** Lines of at most `width` characters, broken between words where it can. */
export function wrapText(text: string, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let rest = word;
      while (rest.length > width) {
        if (line) { out.push(line); line = ''; }
        out.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      if (!line) line = rest;
      else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
      else { out.push(line); line = rest; }
    }
    out.push(line);
  }
  return out;
}

function placeLine(line: string, indent: number, width: number, align: FormattingElementRule['textAlign'] | undefined): string {
  const room = Math.max(0, width - line.length);
  const shift = align === 'right' ? room : align === 'center' ? Math.floor(room / 2) : 0;
  return `${' '.repeat(indent + shift)}${line}`.trimEnd();
}

function titleLines(content: readonly JSONContent[]): { centred: string[]; corner: string[]; hasTitle: boolean } {
  const e = titlePageEntries(content);
  const centred = [e.Title?.toLocaleUpperCase(), e.Credit, e.Author, e.Source].filter((v): v is string => !!v);
  const corner = [e.Draft, e['Draft date'], e.Contact, e.Copyright, e.Notes, e['WGA registration']].filter((v): v is string => !!v);
  return { centred, corner, hasTitle: !!e.Title };
}

/** The elements the web page marks as headings: acts above scenes. */
const HEADINGS: Record<string, string> = { newAct: 'h2', sceneHeading: 'h3' };

export function exportPlainText(doc: JSONContent, options: TextExportOptions): string {
  const lines: string[] = [];
  const { centred, corner } = titleLines(doc.content ?? []);
  if (centred.length || corner.length) {
    for (const value of centred) {
      for (const line of wrapText(value, PAGE_COLUMNS)) lines.push(placeLine(line, 0, PAGE_COLUMNS, 'center'));
      lines.push('');
    }
    for (const value of corner) lines.push(...value.split('\n'));
    lines.push('', '\f');
  }
  for (const block of collectBlocks(doc, options)) {
    if (block.picture) continue;
    // A page is already started after the title page: a second form feed would leave it empty.
    if (block.newPage && lines.length) { if (lines[lines.length - 1] !== '\f') lines.push('\f'); }
    else if (lines.length) for (let i = 0; i < block.linesBefore; i++) lines.push('');
    const { indent, width } = columns(block.rule, options.leftMargin);
    const text = transform(block.runs.map((r) => (r.isBreak ? '\n' : r.text)).join(''), block.rule);
    const wrapped = wrapText(text, width).map((line) => placeLine(line, indent, width, block.rule?.textAlign));
    if (block.number) {
      // The number hangs in the margin before the heading, as on the page.
      const tag = `${block.number}  `;
      const lead = wrapped[0].length - wrapped[0].trimStart().length;
      wrapped[0] = lead >= tag.length ? `${tag.padStart(lead)}${wrapped[0].slice(lead)}` : `${tag}${wrapped[0]}`;
    }
    lines.push(...wrapped);
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return `${lines.join('\n').replace(/\n*\f\n*/g, '\n\f\n')}\n`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function runsHtml(runs: Run[]): string {
  return runs.map((r) => {
    if (r.isBreak) return '<br>';
    let html = escapeHtml(r.text);
    if (r.bold) html = `<b>${html}</b>`;
    if (r.italic) html = `<i>${html}</i>`;
    if (r.underline) html = `<u>${html}</u>`;
    if (r.strike) html = `<s>${html}</s>`;
    return html;
  }).join('');
}

const ALIGNS = new Set(['left', 'center', 'right', 'justify']);
const TRANSFORMS = new Set(['uppercase', 'lowercase']);

const inches = (n: number) => `${Math.round(n * 1000) / 1000}in`;

function ruleCss(id: string, rule: FormattingElementRule, leftMargin: number): string {
  const css = [
    `margin-left:${inches(Math.max(0, rule.leftIndent - leftMargin))}`,
    `width:${inches(Math.max(1, rule.rightIndent - rule.leftIndent))}`,
  ];
  if (ALIGNS.has(rule.textAlign)) css.push(`text-align:${rule.textAlign}`);
  if (TRANSFORMS.has(rule.textTransform)) css.push(`text-transform:${rule.textTransform}`);
  if (rule.bold) css.push('font-weight:bold');
  if (rule.italic) css.push('font-style:italic');
  if (rule.underline) css.push('text-decoration:underline');
  return `.el-${id.replace(/[^\w-]/g, '_')}{${css.join(';')}}`;
}

export function exportHtml(doc: JSONContent, title: string, options: TextExportOptions): string {
  const blocks = collectBlocks(doc, options);
  const ids = [...new Set(blocks.filter((b) => !b.picture).map((b) => b.id))];
  const rules = ids.map((id) => [id, options.template.rules[id] ?? options.template.rules.action] as const);
  const styles = rules.map(([id, rule]) => (rule ? ruleCss(id, rule, options.leftMargin) : '')).join('\n');
  // As wide as the widest element reaches, so none runs past the page.
  const bodyWidth = Math.max(6, ...rules.map(([, rule]) => (rule ? rule.rightIndent - options.leftMargin : 0)));
  const pictureHtml = (picture: Picture) => {
    const margin = picture.align === 'left' ? '0 auto 0 0' : picture.align === 'right' ? '0 0 0 auto' : '0 auto';
    return `<p class="picture"><img src="${escapeHtml(picture.src)}" alt="${escapeHtml(picture.alt)}" style="margin:${margin}"></p>`;
  };
  const titlePictures = blocks.flatMap((b) => (b.picture?.titlePage ? [pictureHtml(b.picture)] : []));
  const { centred, corner, hasTitle } = titleLines(doc.content ?? []);
  const titlePage = centred.length || corner.length || titlePictures.length
    ? `<header class="title-page">\n${titlePictures.map((p) => `${p}\n`).join('')}${centred.map((v, i) => {
      // The title is the page's one top-level heading.
      const tag = i === 0 && hasTitle ? 'h1' : 'p';
      return `<${tag} class="title-centred" dir="auto">${escapeHtml(v).replace(/\n/g, '<br>')}</${tag}>`;
    }).join('\n')}\n${
      corner.map((v) => `<p class="title-corner" dir="auto">${escapeHtml(v).replace(/\n/g, '<br>')}</p>`).join('\n')}\n</header>\n`
    : '';
  const body = blocks.filter((b) => !b.picture?.titlePage).map((b, i) => {
    if (b.picture) return pictureHtml(b.picture);
    const classes = [`el-${b.id.replace(/[^\w-]/g, '_')}`, b.newPage && i > 0 ? 'new-page' : ''].filter(Boolean).join(' ');
    const space = i > 0 && !b.newPage && b.linesBefore ? ` style="margin-top:${b.linesBefore}em"` : '';
    const number = b.number ? `<span class="scene-number">${escapeHtml(b.number)}</span>` : '';
    // Acts and scenes are the page's headings, under the title.
    const tag = HEADINGS[b.id] ?? 'p';
    return `<${tag} class="${classes}" dir="auto"${space}>${number}${runsHtml(b.runs) || '<br>'}</${tag}>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html${options.language ? ` lang="${escapeHtml(options.language)}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="OpenDraft">
<title>${escapeHtml(title)}</title>
<style>
body{margin:0;background:#fff;color:#000}
main{font-family:"Courier Prime","Courier New",Courier,monospace;font-size:12pt;line-height:1;max-width:${inches(bodyWidth)};margin:1in auto;padding:0 0.5in 0 0.75in}
p,h1,h2,h3{margin:0;font:inherit;white-space:pre-wrap;overflow-wrap:break-word;max-width:100%}
.picture img{display:block;max-width:100%;height:auto}
.scene-number{display:inline-block;margin-inline-start:-0.75in;width:0.75in}
.title-page{min-height:9in;display:flex;flex-direction:column;justify-content:center;gap:1em;text-align:center;break-after:page}
.title-corner{text-align:start}
.new-page{break-before:page;margin-top:2em}
${styles}
</style>
</head>
<body>
<main>
${titlePage}${body}
</main>
</body>
</html>
`;
}

/** Every picture in the script that can be loaded, as a data URL the single-file page can hold. */
async function pageImages(doc: JSONContent): Promise<Map<JSONContent, string>> {
  const out = new Map<JSONContent, string>();
  const visit = async (node: JSONContent) => {
    if (node.type === 'screenplayImage') {
      const url = resolveImageUrl((node.attrs ?? {}) as Record<string, unknown>);
      const data = url ? await loadImageData(url).catch(() => null) : null;
      if (data) out.set(node, data.dataUrl);
      return;
    }
    for (const child of node.content ?? []) await visit(child);
  };
  await visit(doc);
  return out;
}

/** Ask where to save the script as plain text or a web page, and write it. */
export async function downloadTextExport(kind: 'txt' | 'html', doc: JSONContent, title: string, options: TextExportOptions): Promise<void> {
  const name = title || 'Untitled';
  const content = kind === 'txt' ? exportPlainText(doc, options)
    : exportHtml(doc, name, { ...options, images: await pageImages(doc), language: options.language ?? documentLanguage(doc) });
  const { saveFile } = await import('./fileOps');
  await saveFile(content, `${sanitizeExportFilename(name)}.${kind}`, [
    kind === 'txt' ? { name: 'Text', extensions: ['txt'] } : { name: 'HTML', extensions: ['html'] },
  ]);
}
