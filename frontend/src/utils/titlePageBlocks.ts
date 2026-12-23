/**
 * The laid-out title page, as document nodes.
 *
 * A title page is not one node. It is a *run* of `titlePage` nodes — blank
 * spacers positioning the title about a third down the page, the title, the
 * credit, then a gap wide enough to push the draft/contact/copyright/notes
 * block onto the last few lines. Every consumer measures that run: the
 * paginator counts its lines to place the page break, and both exporters draw
 * it in document order.
 *
 * The importers did not build it. `parseFountain`, `parseFDXFull` and
 * `parseOSF` each produced a *single* `titlePage` node carrying the fields as
 * attributes with no laid-out run behind them, and nothing expanded it on load.
 * The result was an imported title page that exported as one nearly-blank page
 * and lost every field but the title, until the writer happened to open
 * Format ▸ Title Page and press Apply (issue #52).
 *
 * They call this instead, so an imported title page is the same shape as one
 * the dialog builds and `findTitlePageRegion` reports it as a real region.
 *
 * NOTE: `buildTitlePageBlocks` in `components/TitlePageEditor.tsx` still holds
 * its own ProseMirror-node copy of this layout, including the image handling
 * that only the dialog needs. The two are meant to converge on this one — the
 * dialog's becoming a thin wrapper — which is a separate change to a file
 * another session is currently holding. Keep the arithmetic here identical to
 * that copy until they are merged.
 */
import { DEFAULT_PAGE_LAYOUT, type PageLayout } from '../stores/editorStore';
import { getPageMetrics } from '../editor/pagination';
import type { TitlePageLayout } from '../stores/formattingTypes';

/** Structurally the `TipTapNode` each parser declares for itself. */
export interface TitlePageBlock {
  type: string;
  content?: { type: string; text?: string }[];
  attrs?: Record<string, unknown>;
}

/** The fields the Title Page dialog reads and writes. */
export interface TitlePageFields {
  tpTitle?: string;
  tpGenre?: string;
  tpCredit?: string;
  tpWrittenBy?: string;
  tpBasedOn?: string;
  tpDraft?: string;
  tpDraftDate?: string;
  tpContact?: string;
  tpCopyright?: string;
  tpWgaRegistration?: string;
  tpNotes?: string;
  tpWordCount?: string;
  [key: string]: unknown;
}

/** A line of the page outside the title and credit: its field, text, and any alignment of its own. */
export interface TitlePageRow {
  field: string;
  text: string;
  align?: 'left' | 'right';
}

/**
 * The rows above the title (`head`) and in the block at the foot (`foot`), in
 * page order. Shared by both title-page builders so they place them alike.
 */
export function titlePageRows(data: TitlePageFields, layout: TitlePageLayout = 'standard'): { head: TitlePageRow[]; foot: TitlePageRow[] } {
  const { draftLine, copyrightLine } = deriveTitlePageLines(data);
  const row = (field: string, text: string, align?: TitlePageRow['align']): TitlePageRow[] =>
    (text ? [{ field, text, ...(align ? { align } : {}) }] : []);
  const contact = str(data.tpContact);
  const wordCount = str(data.tpWordCount);
  const notes = str(data.tpNotes);
  if (layout === 'shortStory') {
    return {
      head: [...row('wordCount', wordCount, 'right'), ...row('contact', contact, 'left')],
      foot: [...row('draft', draftLine), ...row('copyright', copyrightLine), ...row('date', notes)],
    };
  }
  return {
    head: [],
    // A play's copyright sits at the bottom left.
    foot: [...row('draft', draftLine), ...row('contact', contact), ...row('wordCount', wordCount),
      ...row('copyright', copyrightLine, layout === 'play' ? 'left' : undefined), ...row('date', notes)],
  };
}

/** Lines a run of rows takes on the page. */
export function titlePageRowLines(rows: readonly TitlePageRow[]): number {
  return rows.reduce((sum, row) => sum + row.text.split('\n').length, 0);
}

/**
 * The label above the author when the writer has not named one.
 *
 * Every screenplay has one; almost every screenplay's is this. It stays a
 * default rather than a stored value so existing documents, which have no
 * credit field at all, keep reading the way they always have.
 */
export const DEFAULT_TITLE_PAGE_CREDIT = 'Written by';

/**
 * The rendered credit lines, derived from the raw fields.
 *
 * Mirrors `deriveFields` in TitlePageEditor.tsx: the source is on the file,
 * and the WGA registration shares the copyright block rather than getting a
 * line of its own.
 *
 * The credit is a line of its own above the author, not a prefix to it. It used
 * to be the hard-coded words "Written by" glued to the front of the name, which
 * left Fountain's `Credit:` — the field that says exactly this, and may say
 * "Screenplay by" or "Story by" instead — with nowhere to go. It was filed
 * under "based on" and printed a second time below the author (issue #87).
 */
export function deriveTitlePageLines(data: TitlePageFields): {
  byLine: string;
  draftLine: string;
  copyrightLine: string;
} {
  const writtenBy = str(data.tpWrittenBy);
  const basedOn = str(data.tpBasedOn);
  const credit = str(data.tpCredit) || DEFAULT_TITLE_PAGE_CREDIT;
  const byLine = withGenre(str(data.tpGenre), writtenBy
    ? [credit, writtenBy, basedOn].filter(Boolean).join('\n')
    : '');
  const draftLine = [str(data.tpDraft), str(data.tpDraftDate)].filter(Boolean).join(' - ');
  const copyrightLine = [str(data.tpCopyright), str(data.tpWgaRegistration)]
    .filter(Boolean)
    .join('\n');
  return { byLine, draftLine, copyrightLine };
}

/** Whether any field carries something worth putting on a page. */
export function hasTitlePageContent(data: TitlePageFields): boolean {
  const { byLine, draftLine, copyrightLine } = deriveTitlePageLines(data);
  return Boolean(
    str(data.tpTitle) || byLine || draftLine || copyrightLine || str(data.tpContact) || str(data.tpNotes) || str(data.tpWordCount),
  );
}

/** A play's genre line heads the credit block, under the title and above "by". */
export function withGenre(genre: string, byLine: string): string {
  return [genre, byLine].filter(Boolean).join('\n');
}

/**
 * The line the title sits on, from the top of a page of `linesPerPage`.
 * `byLineLines` is the height of the credit block under it, which a play's
 * layout centres along with the title.
 */
export function titleLineFor(linesPerPage: number, arrangement: TitlePageLayout = 'standard', byLineLines = 0): number {
  if (arrangement === 'play') {
    const block = 1 + (byLineLines ? 2 + byLineLines : 0);
    return Math.max(3, Math.round(linesPerPage / 2 - block / 2));
  }
  return Math.max(3, Math.round(linesPerPage / 3.6));
}

/**
 * The arrangement to lay out a script's title page in. A play's layout reaches
 * a page that does not exist yet or already has it; a page laid out the
 * standard way, as plays were before the format had a layout of its own, keeps
 * it, so saving the Title Page dialog does not move every line.
 */
export function keptArrangement(
  formatArrangement: TitlePageLayout,
  nodes: readonly { attrs?: Record<string, unknown> | null }[],
  linesPerPage: number,
): TitlePageLayout {
  if (formatArrangement !== 'play') return formatArrangement;
  const titleAt = nodes.findIndex((node) => node.attrs?.field === 'title');
  if (titleAt < 0) return formatArrangement;
  const between = (titleLineFor(linesPerPage, 'standard') + titleLineFor(linesPerPage, 'play')) / 2;
  return titleAt >= between ? 'play' : 'standard';
}

/** Where the title sits (~⅓ down) and the line the bottom block ends on. */
export function titlePageLines(
  layout: PageLayout = DEFAULT_PAGE_LAYOUT,
  arrangement: TitlePageLayout = 'standard',
  byLineLines = 0,
): { titleLine: number; pageLines: number } {
  const { linesPerPage } = getPageMetrics(layout);
  const titleLine = titleLineFor(linesPerPage, arrangement, byLineLines);
  return { titleLine, pageLines: Math.max(titleLine + 4, linesPerPage - 4) };
}

/**
 * Lay the fields out as a run of `titlePage` nodes.
 *
 * `layout` decides how tall the page is: the line counts are derived from it
 * rather than fixed, because the constants they replaced assumed 54-line US
 * Letter while the default layout is A4 at 58, which left the bottom block four
 * lines short on every A4 script and would have overflowed a shorter page.
 *
 * Pass the layout the file itself carries. Reading it from the editor store
 * would be wrong here — during an import the store still holds the layout of
 * the document being replaced.
 *
 * Returns `[]` when there is nothing to show, so a file with an empty title
 * page imports as a screenplay with no title page rather than a blank sheet.
 */
export function buildTitlePageBlocks(
  data: TitlePageFields,
  layout: PageLayout = DEFAULT_PAGE_LAYOUT,
  arrangement: TitlePageLayout = 'standard',
): TitlePageBlock[] {
  if (!hasTitlePageContent(data)) return [];

  const { byLine } = deriveTitlePageLines(data);
  const { head, foot } = titlePageRows(data, arrangement);
  const byLineLines = byLine ? byLine.split('\n').length : 0;
  const { titleLine: TITLE_LINE, pageLines: PAGE_LINES } = titlePageLines(layout, arrangement, byLineLines);

  const blocks: TitlePageBlock[] = [];

  // The title node carries the structured fields, which is where the dialog
  // reads them back from and what `titlePageAttrsCarryData` keys off.
  const titleAttrs: Record<string, unknown> = { ...data, field: 'title' };

  for (const r of head) blocks.push(rowNode(r));
  const headLines = titlePageRowLines(head);
  const topSpacers = Math.max(2, TITLE_LINE - 1 - headLines);
  for (let i = 0; i < topSpacers; i++) blocks.push(blank());
  blocks.push(node(titleAttrs, str(data.tpTitle)));
  let used = headLines + topSpacers + 1;

  if (byLine) {
    blocks.push(blank(), blank(), node({ field: 'author' }, byLine));
    // The credit block is as many lines as it holds, not one: it carries the
    // credit, the author and any source. Counting it as a single line left the
    // bottom block one or two lines lower than the gap arithmetic intended.
    used += 2 + byLine.split('\n').length;
  }

  if (foot.length) {
    const gap = Math.max(2, PAGE_LINES - used - titlePageRowLines(foot));
    for (let i = 0; i < gap; i++) blocks.push(blank());
    for (const r of foot) blocks.push(rowNode(r));
  }

  return blocks;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function blank(): TitlePageBlock {
  return { type: 'titlePage', attrs: { field: 'blank' }, content: [] };
}

function rowNode(row: TitlePageRow): TitlePageBlock {
  return node(row.align ? { field: row.field, tpAlign: row.align } : { field: row.field }, row.text);
}

function node(attrs: Record<string, unknown>, text: string): TitlePageBlock {
  return {
    type: 'titlePage',
    attrs,
    content: text ? [{ type: 'text', text }] : [],
  };
}
