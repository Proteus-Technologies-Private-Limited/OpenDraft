/**
 * The book as an EPUB: title page, copyright, dedication, contents, then each
 * part and chapter, then About the Author. Parts and chapters each get a file
 * of their own, so every reader starts them on a new screen.
 */
import { buildEpub, escapeXml as esc, type EpubDetails, type EpubDocument } from './epubExporter';
import {
  ORNAMENT_TEXT, bookDirection, opensSection, type Book, type BookBlock, type BookLabels, type BookLayout, type BookMatter,
} from './bookModel';
import type { Run } from './nodeText';

export interface BookEpubOptions {
  language: string;
  layout: BookLayout;
  matter: BookMatter;
  labels: BookLabels;
  /** What shops and libraries list the book by. */
  details?: EpubDetails;
  identifier?: string;
  modified?: Date;
}

const MARK_TAGS: Array<[keyof Run, string]> = [['bold', 'strong'], ['italic', 'em'], ['underline', 'u'], ['strike', 's']];

function runsHtml(runs: Run[]): string {
  return runs.map((run) => {
    if (run.isBreak) return '<br/>';
    let html = esc(run.text);
    for (const [flag, tag] of MARK_TAGS) if (run[flag]) html = `<${tag}>${html}</${tag}>`;
    return html;
  }).join('');
}

/** Lines the writer typed, one paragraph each. */
const lines = (text: string, className: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => `<p class="${className}">${esc(l)}</p>`).join('');

function blocksHtml(blocks: BookBlock[], layout: BookLayout): string {
  let firstParagraph = true;
  return blocks.map((b, i) => {
    if (b.kind === 'sceneBreak') {
      if (layout.ornament === 'rule') return '<hr class="break"/>';
      return `<p class="break">${esc(ORNAMENT_TEXT[layout.ornament]) || '&#160;'}</p>`;
    }
    if (b.kind === 'message') return `<p class="message">${runsHtml(b.runs)}</p>`;
    if (b.kind === 'closing') return `<p class="closing">${esc(b.text)}</p>`;
    const classes = [opensSection(blocks, i) && 'first', firstParagraph && layout.dropCaps && 'dropcap'].filter(Boolean);
    firstParagraph = false;
    return `<p${classes.length ? ` class="${classes.join(' ')}"` : ''}>${runsHtml(b.runs)}</p>`;
  }).join('\n');
}

function css(layout: BookLayout): string {
  const heading = layout.chapterStyle === 'modern'
    ? 'h1 { text-align: left; font-weight: bold; font-size: 1.6em; margin: 2em 0 1.5em; padding-bottom: 0.3em; border-bottom: 1px solid currentColor; }'
    : 'h1 { text-align: center; font-weight: normal; font-size: 1.5em; letter-spacing: 0.08em; margin: 3em 0 2em; }';
  return `body { font-family: serif; line-height: 1.5; margin: 0 5%; }
${heading}
[dir="rtl"] h1 { text-align: right; }
p { margin: 0; text-indent: 1.5em; text-align: justify; }
p.first { text-indent: 0; }
p.dropcap::first-letter { float: left; font-size: 3.4em; line-height: 0.8; margin: 0.06em 0.08em 0 0; }
p.break { text-align: center; text-indent: 0; margin: 1em 0; }
p.message { text-indent: 0; text-align: start; font-style: italic; margin: 0.4em 2em; }
hr.break { width: 20%; margin: 1.5em auto; border: 0; border-top: 1px solid currentColor; }
p.closing { text-align: center; text-indent: 0; margin-top: 2em; text-transform: uppercase; letter-spacing: 0.1em; }
.part h1 { margin-top: 30%; text-align: center; border: 0; }
.titlepage { text-align: center; margin-top: 30%; }
.titlepage h1 { text-align: center; font-size: 2em; border: 0; margin: 0 0 1em; }
p.author { text-align: center; text-indent: 0; font-size: 1.2em; }
p.copyright { text-indent: 0; text-align: left; font-size: 0.85em; margin-bottom: 0.5em; }
.copyright-page { margin-top: 50%; }
p.dedication { text-indent: 0; text-align: center; font-style: italic; }
.dedication { margin-top: 30%; }
p.about { text-indent: 0; margin-bottom: 0.8em; text-align: left; }
[dir="rtl"] p.copyright, [dir="rtl"] p.about { text-align: right; }
[dir="rtl"] p.dropcap::first-letter { float: right; margin: 0.06em 0 0 0.08em; }
`;
}

export async function bookToEpub(book: Book, options: BookEpubOptions): Promise<Uint8Array> {
  const { layout, matter, labels } = options;
  const documents: EpubDocument[] = [];
  documents.push({
    title: book.title,
    contents: false,
    body: `<section epub:type="titlepage" class="titlepage"><h1>${esc(book.title)}</h1>${book.author ? `<p class="author">${esc(book.author)}</p>` : ''}</section>`,
  });
  if (matter.copyright.trim()) {
    documents.push({ title: book.title, contents: false, body: `<section epub:type="copyright-page" class="copyright-page">${lines(matter.copyright, 'copyright')}</section>` });
  }
  if (matter.dedication.trim()) {
    documents.push({ title: book.title, contents: false, body: `<section epub:type="dedication" class="dedication">${lines(matter.dedication, 'dedication')}</section>` });
  }
  // A book without titled chapters has nothing for a contents page to list; the reader's own navigation still opens it.
  const contentsAt = layout.contents && book.sections.some((s) => s.title) ? documents.length : undefined;
  const direction = bookDirection(book);
  for (const section of book.sections) {
    const heading = section.title ? `<h1>${esc(section.title)}</h1>` : '';
    documents.push({
      title: section.title || book.title,
      contents: !!section.title,
      body: `<section epub:type="${section.kind}" class="${section.kind}">${heading}${blocksHtml(section.blocks, layout)}</section>`,
    });
  }
  if (matter.aboutAuthor.trim()) {
    documents.push({
      title: labels.aboutAuthor,
      contents: true,
      body: `<section epub:type="appendix" class="about-author"><h1>${esc(labels.aboutAuthor)}</h1>${lines(matter.aboutAuthor, 'about')}</section>`,
    });
  }
  return buildEpub({
    title: book.title,
    author: book.author,
    details: options.details,
    language: options.language,
    contentsLabel: labels.contents,
    identifier: options.identifier,
    modified: options.modified,
    css: css(layout),
    documents,
    contentsAt,
    direction,
    accessibilitySummary: labels.accessibilitySummary,
  });
}
