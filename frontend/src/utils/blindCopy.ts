/**
 * File → Export → PDF, "Blind copy": the script for a contest or a reader who
 * must not know who wrote it. The writer comes off the title page, the header
 * and footer, the file name and the file's properties, as in the Submission
 * Package's anonymous read (utils/submissionPackage). The story itself is
 * never changed: where it still names the writer, the dialog says so.
 */
import type { JSONContent } from '@tiptap/react';
import type { PageLayout } from '../stores/editorStore';
import type { FrontPage } from './frontPages';
import { jsonBlockText } from './nodeText';
import { isNonPrintingType } from './nonPrinting';
import { titlePageAuthor } from './pdfDocumentInfo';
import { submissionScript } from './submissionPackage';
import { findTitlePageRegion, titlePageNodeInfo } from './titlePageRegion';
import { nameFinder, namesInStory, namesWriter, titleWithoutWriter, writersIn, type Writer } from './writerNames';

const titlePageLength = (nodes: JSONContent[]) => findTitlePageRegion(
  nodes.map((node) => titlePageNodeInfo(String(node.type ?? ''), jsonBlockText(node), node.attrs)),
).length;

/** What the title page says under one of its fields, as set in the dialog or typed on a designed page. */
function titlePageField(doc: JSONContent, key: 'tpContact' | 'tpTitle', field: string): string {
  const page = (doc.content ?? []).filter((node) => node.type === 'titlePage');
  const kept = page.map((node) => node.attrs?.[key]).find((value) => typeof value === 'string' && value.trim());
  return (kept ?? page.filter((node) => node.attrs?.field === field).map(jsonBlockText).join('\n')).trim();
}

/** The writer as the project has them and as the title page credits them: a pen name may be on only one. */
export function blindWriter(doc: JSONContent, project: Writer): Writer {
  const authors = [...writersIn(project.author), ...writersIn(titlePageAuthor(doc.content ?? []))];
  const seen = new Set<string>();
  return {
    author: authors.filter((name) => {
      const key = name.toLowerCase();
      return !seen.has(key) && seen.add(key);
    }).join(', '),
    contact: [...new Set([...project.contact.split('\n'), ...titlePageField(doc, 'tpContact', 'contact').split('\n')]
      .map((line) => line.trim()).filter(Boolean))].join('\n'),
  };
}

/** The script with the writer off its title page. */
export const blindDocument = (doc: JSONContent, writer: Writer, layout: PageLayout): JSONContent =>
  submissionScript(doc, { anonymous: true, contact: null, writer }, layout);

/**
 * The script's title for the file name, the {title} field and the file's
 * properties: "Harbour - Jane Doe" gives "Harbour". One that cannot do without
 * the name gives way to the title page's, or else stays as it is: titleNames
 * then has the dialog say so.
 */
export function blindTitle(title: string, doc: JSONContent, writer: Writer): string {
  const own = titleWithoutWriter(title, writer);
  if (own && !titleNames(own, writer)) return own;
  const page = titleWithoutWriter(titlePageField(doc, 'tpTitle', 'title').replace(/\s+/g, ' '), writer);
  return page && !titleNames(page, writer) ? page : own || title;
}

/** Whether a title still names the writer. */
export const titleNames = (title: string, writer: Writer): boolean => namesWriter(title, namesInStory(writer));

/** The front pages, with the actor's side of a line left blank where the writer plays the part. */
export function blindFrontPages(pages: FrontPage[], writer: Writer): FrontPage[] {
  const found = nameFinder(namesInStory(writer));
  return pages.map((page) => ({
    ...page,
    columns: page.columns.map((column) => ({
      ...column,
      rows: column.rows.map((row) => (row.value && found(row.value) ? { ...row, value: undefined, leader: false } : row)),
    })),
  }));
}

export interface NameLeft {
  /** The scene it is in, counted from 0; null before the first one. */
  scene: number | null;
  titlePage: boolean;
  /** The line that names the writer. */
  text: string;
}

/** The printed lines of a block, each cell and column of a table or dual dialogue on its own. */
function printedLines(node: JSONContent): string[] {
  const children = node.content ?? [];
  if (isNonPrintingType(node.type)) return [];
  if (children.some((child) => child.type === 'text')) return [jsonBlockText(node).replace(/\s+/g, ' ').trim()];
  return children.flatMap(printedLines);
}

/** Where a blind copy still names the writer: its scenes, and a title that has the name in it. */
export function namesLeft(blind: JSONContent, writer: Writer): NameLeft[] {
  const found = nameFinder(namesInStory(writer));
  const nodes = blind.content ?? [];
  const pageEnd = titlePageLength(nodes);
  const left: NameLeft[] = [];
  let scene: number | null = null;
  nodes.forEach((node, index) => {
    if (node.type === 'sceneHeading') scene = scene === null ? 0 : scene + 1;
    for (const text of printedLines(node)) {
      if (found(text)) left.push({ scene, titlePage: index < pageEnd, text });
    }
  });
  return left;
}
