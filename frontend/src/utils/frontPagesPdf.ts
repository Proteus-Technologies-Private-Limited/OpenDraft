/**
 * Draws the front pages (utils/frontPages) into the script's PDF, in its own
 * font and margins. Each list starts a sheet and runs on to as many as it
 * needs; its columns run down the page side by side.
 */
import type { FrontPage, FrontPageRow } from './frontPages';

/** The exporter's own drawing, at the script's type size. */
export interface FrontPagePen {
  measure: (text: string, bold: boolean) => number;
  draw: (text: string, x: number, baseline: number, bold: boolean) => void;
  /** Wrap a drawing for screen readers; what is drawn outside one is skipped. */
  tag: (role: 'H1' | 'H2' | 'P', draw: () => void) => void;
  newSheet: () => void;
}

export interface FrontPageArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
  lineHeight: number;
}

interface Line {
  text: string;
  bold: boolean;
  indent: number;
  heading?: boolean;
  value?: string;
  leader?: boolean;
  number?: string;
  page?: string;
  center?: boolean;
  /** Goes on from the line above, on the same sheet. */
  joined?: boolean;
  /** How far short of the right-hand edge `value` ends, to leave room for `page`. */
  inset?: number;
}

/** Draw every page; returns how many sheets they took. The first goes on the sheet already open, and none is opened after the last. */
export function drawFrontPages(pages: readonly FrontPage[], title: string, area: FrontPageArea, pen: FrontPagePen): number {
  const { lineHeight, top, bottom, left, right } = area;
  let sheets = 0;
  for (const page of pages) {
    const gutter = lineHeight * 2;
    const width = (right - left - gutter * (page.columns.length - 1)) / page.columns.length;
    const columns = page.columns.map((column): Array<Line | null> => [
      ...(column.heading ? [...wrap(column.heading, width, true, pen).map((text): Line => ({ text, bold: true, indent: 0, heading: true })), null] : []),
      // A bold row opens a group of its own.
      ...column.rows.flatMap((row, i) => {
        if (row.center) return [...(i > 0 ? [null] : []), ...wrap(row.text, width, false, pen).map((text): Line => ({ text, bold: false, indent: 0, heading: true, center: true })), null];
        if (row.page !== undefined) return songLines(row, column.rows, width, pen);
        return [...(row.bold && i > 0 ? [null] : []), ...rowLines(row, width, lineHeight, pen)];
      }),
    ]);
    const heads = [title.toUpperCase(), page.title.toUpperCase()].filter((s) => s.trim());
    for (let from = 0; from === 0 || columns.some((lines) => lines.length > from);) {
      if (sheets > 0) pen.newSheet();
      sheets++;
      let y = top;
      heads.forEach((head, i) => {
        for (const text of wrap(head, right - left, true, pen)) {
          y += lineHeight;
          const at = y;
          pen.tag(i === heads.length - 1 ? 'H1' : 'P', () => pen.draw(text, (left + right - pen.measure(text, true)) / 2, at, true));
        }
      });
      y += lineHeight * 2;
      const fits = Math.max(1, Math.floor((bottom - y) / lineHeight + 1e-6));
      const shown = linesThatStay(columns, from, fits);
      columns.forEach((lines, i) => {
        const x = left + i * (width + gutter);
        lines.slice(from, from + shown).forEach((line, n) => {
          if (line) drawLine(line, x, x + width, y + (n + 1) * lineHeight, pen);
        });
      });
      from += shown;
    }
  }
  return sheets;
}

/** How many lines to put on a sheet: all that fit, without splitting a song or leaving an act's heading at the foot. */
function linesThatStay(columns: ReadonlyArray<Array<Line | null>>, from: number, fits: number): number {
  const [lines] = columns;
  if (columns.length > 1 || lines.length <= from + fits) return fits;
  let end = from + fits;
  while (end > from && (lines[end]?.joined || (lines[end - 1] ?? lines[end - 2])?.center)) end--;
  return end > from ? end - from : fits; // a song longer than a sheet has to be split
}

function drawLine(line: Line, left: number, right: number, y: number, pen: FrontPagePen): void {
  const x = line.center ? (left + right - pen.measure(line.text, line.bold)) / 2 : left + line.indent;
  const { value, number, page } = line;
  const valueEnd = right - (line.inset ?? 0);
  const valueX = value ? valueEnd - pen.measure(value, false) : valueEnd;
  pen.tag(line.heading ? 'H2' : 'P', () => {
    if (number) pen.draw(number, left, y, false);
    if (line.text) pen.draw(line.text, x, y, line.bold);
    if (value) pen.draw(value, valueX, y, false);
    if (page) pen.draw(page, right - pen.measure(page, false), y, false);
  });
  if (!line.leader || (!value && !page)) return;
  // The dots stand on one grid from the right-hand edge, so they line up from row to row.
  const dot = pen.measure('.', false) * 2;
  const from = x + pen.measure(line.text, line.bold) + dot / 2;
  for (let at = valueEnd - Math.ceil((valueEnd - valueX + dot) / dot) * dot; at >= from; at -= dot) pen.draw('.', at, y, false);
}

/** A row as lines: on one when its two ends fit, otherwise the far end goes under it. */
function rowLines(row: FrontPageRow, width: number, lineHeight: number, pen: FrontPagePen): Line[] {
  const bold = !!row.bold;
  const indent = row.indent ? lineHeight * 1.5 : 0;
  const room = width - indent;
  const gap = pen.measure('...', false);
  if (row.value && pen.measure(row.text, bold) + gap + pen.measure(row.value, false) <= room) {
    return [{ text: row.text, bold, indent, value: row.value, leader: row.leader }];
  }
  const under = lineHeight * 1.5;
  // A line carried on is set in further than the row, so it does not read as a row of its own.
  const lines = wrap(row.text, room, bold, pen, room - under).map((text, i): Line => ({ text, bold, indent: i ? indent + under : indent }));
  if (row.value) lines.push(...wrap(row.value, room - under, false, pen).map((text): Line => ({ text, bold: false, indent: indent + under })));
  return lines;
}

/**
 * A song: its number, title, singers and page. Singers who do not fit beside
 * the title go on under each other at the right; when the title leaves them no
 * room they start on the next line, and the page number goes down with them.
 */
function songLines(row: FrontPageRow, rows: readonly FrontPageRow[], width: number, pen: FrontPagePen): Line[] {
  const widest = (texts: Array<string | undefined>) => Math.max(0, ...texts.map((text) => pen.measure(text ?? '', false)));
  const gap = pen.measure('...', false);
  const numbers = widest(rows.map((r) => r.number && `${r.number}.`));
  const indent = numbers ? numbers + gap : 0;
  const inset = widest(rows.map((r) => r.page)) + gap;
  const room = width - indent - inset;
  const titles = wrap(row.text, room, false, pen);
  const singers = row.value ?? '';
  const names = singers.split(', ').map((name, i, all) => (i < all.length - 1 ? `${name},` : name));
  const beside = room - gap - pen.measure(titles[titles.length - 1] ?? '', false);
  const shares = pen.measure(singers, false) <= beside || beside >= Math.max(room / 3, widest(names));
  if (!shares) titles.push('');
  // Under a title of its own line the dots start at the title's edge.
  const across = shares ? beside : room - gap;
  // A line is broken between singers, not inside a name.
  const values: string[] = [];
  for (const name of names) {
    const joined = values.length ? `${values[values.length - 1]} ${name}` : name;
    if (pen.measure(joined, false) <= across) values.splice(-1, 1, joined);
    else values.push(...wrap(name, across, false, pen));
  }
  const last = titles.length - 1;
  return [
    ...titles.map((text, i): Line => ({
      text, bold: false, indent, inset, joined: i > 0,
      ...(i === 0 && row.number ? { number: `${row.number}.` } : {}),
      ...(i === last ? { value: values[0] || undefined, leader: row.leader, page: row.page } : {}),
    })),
    ...values.slice(1).map((value): Line => ({ text: '', bold: false, indent, inset, value, joined: true })),
  ];
}

/** Words onto lines no wider than `width` (`rest` after the first); a word too long for a line is broken. */
function wrap(text: string, width: number, bold: boolean, pen: FrontPagePen, rest = width): string[] {
  const lines: string[] = [];
  let line = '';
  const room = () => (lines.length ? rest : width);
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (pen.measure(next, bold) <= room()) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const char of word) {
      if (line && pen.measure(line + char, bold) > room()) { lines.push(line); line = ''; }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}
