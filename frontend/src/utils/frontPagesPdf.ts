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
      ...column.rows.flatMap((row, i) => [...(row.bold && i > 0 ? [null] : []), ...rowLines(row, width, lineHeight, pen)]),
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
      columns.forEach((lines, i) => {
        const x = left + i * (width + gutter);
        lines.slice(from, from + fits).forEach((line, n) => {
          if (line) drawLine(line, x, x + width, y + (n + 1) * lineHeight, pen);
        });
      });
      from += fits;
    }
  }
  return sheets;
}

function drawLine(line: Line, left: number, right: number, y: number, pen: FrontPagePen): void {
  const x = left + line.indent;
  const { value } = line;
  const valueX = value ? right - pen.measure(value, false) : right;
  pen.tag(line.heading ? 'H2' : 'P', () => {
    pen.draw(line.text, x, y, line.bold);
    if (value) pen.draw(value, valueX, y, false);
  });
  if (!value || !line.leader) return;
  // The dots stand on one grid from the right-hand edge, so they line up from row to row.
  const dot = pen.measure('.', false) * 2;
  const from = x + pen.measure(line.text, line.bold) + dot / 2;
  for (let at = right - Math.ceil((right - valueX + dot) / dot) * dot; at >= from; at -= dot) pen.draw('.', at, y, false);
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
