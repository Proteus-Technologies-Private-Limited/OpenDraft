/**
 * File → Export → Book: a Manuscript-format script read as a book.
 *
 * The Manuscript format writes a novel with the screenplay elements renamed:
 * Part is New Act, Chapter is the Scene Heading, a Paragraph is Action, and the
 * Scene Break is the format's own custom element. This module reads the script
 * that way once, so the EPUB and the print PDF lay out the same book.
 *
 * Front matter (title, author, copyright, dedication) and back matter (about
 * the author) come from the title page and the export dialog; nothing here
 * reaches the script itself.
 */
import type { JSONContent } from '@tiptap/core';
import { MANUSCRIPT_SCENE_BREAK } from '../stores/templates/manuscriptTemplate';
import { TEXT_MESSAGE_ID } from '../stores/formattingTypes';
import { titlePageEntries } from './fountainExporter';
import { jsonBlockRuns, mergeRuns, type Run } from './nodeText';
import { elementIdOf } from './pageBreaks';
import { isNonPrintingType } from './nonPrinting';
import { hasRtl } from './bidi';
import { scriptLanguage } from './pdfDocumentInfo';

export type BookBlock =
  | { kind: 'paragraph'; runs: Run[] }
  /** A text message: inset, in italics, one block a message. */
  | { kind: 'message'; runs: Run[] }
  | { kind: 'sceneBreak' }
  | { kind: 'closing'; text: string };

export interface BookSection {
  kind: 'part' | 'chapter';
  title: string;
  blocks: BookBlock[];
}

export interface Book {
  title: string;
  author: string;
  sections: BookSection[];
}

/** What the writer chose in the export dialog. */
export interface BookMatter {
  copyright: string;
  dedication: string;
  aboutAuthor: string;
}

export type ChapterStyle = 'classic' | 'modern';
export type SceneOrnament = 'asterisks' | 'asterism' | 'dots' | 'rule' | 'blank';
export const SCENE_ORNAMENTS: readonly SceneOrnament[] = ['asterisks', 'asterism', 'dots', 'rule', 'blank'];
export const CHAPTER_STYLES: readonly ChapterStyle[] = ['classic', 'modern'];

export interface BookLayout {
  chapterStyle: ChapterStyle;
  ornament: SceneOrnament;
  dropCaps: boolean;
  contents: boolean;
}

/** Headings and labels the book prints, in the writer's language. */
export interface BookLabels {
  contents: string;
  aboutAuthor: string;
  /** A sentence for an EPUB's accessibility metadata; left out, the book has none. */
  accessibilitySummary?: string;
}

/** Never in the book: the title page is front matter, pictures are not laid out. */
const SKIPPED = new Set(['titlePage', 'screenplayImage', 'avImage']);

const isLeaf = (node: JSONContent) =>
  !node.content || node.content.every((c) => c.type === 'text' || c.type === 'hardBreak');

export const runsText = (runs: Run[]) => runs.map((r) => (r.isBreak ? '\n' : r.text)).join('');

/** The script as a book. Text before the first chapter opens the book untitled. */
export function scriptToBook(doc: JSONContent, fallbackTitle: string): Book {
  const meta = titlePageEntries(doc.content ?? []);
  const title = (meta.Title ?? '').replace(/\s*\n\s*/g, ' ').trim() || fallbackTitle.trim();
  const author = (meta.Author ?? '').replace(/\s*\n\s*/g, ' ').trim();
  const sections: BookSection[] = [];
  const current = (): BookSection => {
    if (!sections.length || sections[sections.length - 1].kind === 'part') {
      sections.push({ kind: 'chapter', title: '', blocks: [] });
    }
    return sections[sections.length - 1];
  };

  const visit = (node: JSONContent) => {
    if (!node.type || SKIPPED.has(node.type) || isNonPrintingType(node.type)) return;
    if (!isLeaf(node)) { node.content?.forEach(visit); return; }
    const id = elementIdOf({ type: node.type, attrs: node.attrs });
    const runs = mergeRuns(jsonBlockRuns(node));
    const text = runsText(runs).trim();
    if (id === 'newAct' || id === 'sceneHeading') {
      if (!text) return;
      sections.push({ kind: id === 'newAct' ? 'part' : 'chapter', title: text.replace(/\s*\n\s*/g, ' '), blocks: [] });
    } else if (id === MANUSCRIPT_SCENE_BREAK) {
      const blocks = current().blocks;
      // A break opening a chapter or following another one marks nothing.
      if (blocks.length && ['paragraph', 'message'].includes(blocks[blocks.length - 1].kind)) blocks.push({ kind: 'sceneBreak' });
    } else if (id === 'endOfAct') {
      if (text) current().blocks.push({ kind: 'closing', text });
    } else if (id === TEXT_MESSAGE_ID) {
      if (text) current().blocks.push({ kind: 'message', runs });
    } else if (text) {
      current().blocks.push({ kind: 'paragraph', runs });
    }
  };
  doc.content?.forEach(visit);

  for (const section of sections) {
    const last = section.blocks[section.blocks.length - 1];
    if (last?.kind === 'sceneBreak') section.blocks.pop();
  }
  return { title, author, sections };
}

/** Each chapter's paragraphs that open it or follow a scene break: set flush, and where a drop cap goes. */
export function opensSection(blocks: BookBlock[], index: number): boolean {
  const previous = blocks[index - 1];
  return !previous || (previous.kind !== 'paragraph' && previous.kind !== 'message');
}

/** The ornament between scenes, as text; the rule and the blank line are drawn, not written. */
export const ORNAMENT_TEXT: Record<SceneOrnament, string> = {
  asterisks: '*   *   *',
  asterism: '⁂',
  dots: '•   •   •',
  rule: '',
  blank: '',
};

/** The book's prose, up to `limit` characters: enough to tell its language and direction. */
function sample(book: Book, limit = 20000): string {
  let out = '';
  for (const s of book.sections) {
    out += `${s.title}\n`;
    for (const b of s.blocks) {
      if (b.kind === 'paragraph' || b.kind === 'message') out += `${runsText(b.runs)}\n`;
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** The language the book is written in, or null when the text does not say. */
export const bookLanguage = (book: Book): string | null => scriptLanguage(sample(book));

/** Right to left when the book's first strong letter is Hebrew or Arabic script. */
export const bookDirection = (book: Book): 'rtl' | 'ltr' => textDirection(sample(book, 2000));

/** Right to left when the text's first strong letter is Hebrew or Arabic script. */
export function textDirection(text: string): 'rtl' | 'ltr' {
  for (const ch of text) {
    if (hasRtl(ch)) return 'rtl';
    if (/\p{L}/u.test(ch)) return 'ltr';
  }
  return 'ltr';
}
