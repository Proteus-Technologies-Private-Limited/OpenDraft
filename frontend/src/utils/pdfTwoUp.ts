/**
 * Sides two to a sheet: each pair of script pages side by side on one
 * landscape sheet of the script's own paper, scaled to fit — how sides are
 * handed out on set.
 *
 * Done after everything else, on the finished pages, rather than by laying
 * the script out a second time at a smaller size. Each page's content stream
 * is drawn onto the sheet through a scale-and-shift (`cm`), so what lands on
 * it is exactly the page the exporter already drew: its own page number, its
 * scene numbers, its cross-outs and watermark, merely smaller. jsPDF keeps one
 * resource dictionary — fonts, images, transparency — for every page, so a
 * page's stream reads the same wherever it is drawn. Encryption is applied at
 * output, after this, so a password covers the sheets like any other page.
 */
import type jsPDF from 'jspdf';
import { t } from '../i18n';

/** Where one script page sits on a sheet, in PDF space (origin bottom-left). */
export interface TwoUpSlot {
  /** The page's number in the file before composing, from 1. */
  page: number;
  x: number;
  y: number;
}

export interface TwoUpLayout {
  sheetWidth: number;
  sheetHeight: number;
  /** One factor for every page, so the two halves of a sheet match. */
  scale: number;
  /** The pages on each sheet, left then right. An odd last page sits alone, on the left. */
  sheets: TwoUpSlot[][];
}

/**
 * Pair `pageCount` pages of `pageWidth` × `pageHeight` onto landscape sheets
 * of the same paper. Each page fills half a sheet as far as it can without
 * distortion and is centred in that half — the page's own margins are the
 * white space round it, so nothing is lost to a printer that cannot print to
 * the edge.
 */
export function twoUpLayout(pageCount: number, pageWidth: number, pageHeight: number): TwoUpLayout {
  if (!(pageWidth > 0) || !(pageHeight > 0)) {
    throw new Error(t('messages:export.twoUpPageSize'));
  }
  const sheetWidth = Math.max(pageWidth, pageHeight);
  const sheetHeight = Math.min(pageWidth, pageHeight);
  const half = sheetWidth / 2;
  const scale = Math.min(half / pageWidth, sheetHeight / pageHeight);
  const drawnWidth = pageWidth * scale;
  const drawnHeight = pageHeight * scale;
  const y = (sheetHeight - drawnHeight) / 2;

  const sheets: TwoUpSlot[][] = [];
  for (let page = 1; page <= pageCount; page += 2) {
    const sheet: TwoUpSlot[] = [{ page, x: (half - drawnWidth) / 2, y }];
    if (page + 1 <= pageCount) sheet.push({ page: page + 1, x: half + (half - drawnWidth) / 2, y });
    sheets.push(sheet);
  }
  return { sheetWidth, sheetHeight, scale, sheets };
}

/** A number for a content stream: short, and never in exponent form. */
const num = (n: number) => String(Math.round(n * 10000) / 10000);

/** Pages in a grid of cells on each sheet: index cards, one or four to a sheet. */
export interface SheetGrid {
  /** The sheet, in points. */
  width: number;
  height: number;
  columns: number;
  rows: number;
  /** Each cell — a card — in points; a page is scaled to fill it. */
  cellWidth: number;
  cellHeight: number;
}

/**
 * Pages in `grid`'s cells, the grid centred on each sheet and each page
 * scaled to its cell. Throws when the cells do not fit the sheet.
 */
export function gridLayout(pageCount: number, pageWidth: number, pageHeight: number, grid: SheetGrid): TwoUpLayout {
  const gridWidth = grid.cellWidth * grid.columns;
  const gridHeight = grid.cellHeight * grid.rows;
  if (!(pageWidth > 0) || !(pageHeight > 0) || !(grid.cellWidth > 0) || !(grid.cellHeight > 0)
    || gridWidth > grid.width + 0.01 || gridHeight > grid.height + 0.01) {
    throw new Error(t('messages:export.sheetSize'));
  }
  const scale = Math.min(grid.cellWidth / pageWidth, grid.cellHeight / pageHeight);
  const inset = { x: (grid.cellWidth - pageWidth * scale) / 2, y: (grid.cellHeight - pageHeight * scale) / 2 };
  const left = (grid.width - gridWidth) / 2;
  // PDF space counts up from the bottom; the first row is the top one.
  const top = (grid.height + gridHeight) / 2;
  const perSheet = grid.columns * grid.rows;
  const sheets: TwoUpSlot[][] = [];
  for (let first = 1; first <= pageCount; first += perSheet) {
    const sheet: TwoUpSlot[] = [];
    for (let i = 0; i < perSheet && first + i <= pageCount; i++) {
      const column = i % grid.columns;
      const row = Math.floor(i / grid.columns);
      sheet.push({
        page: first + i,
        x: left + column * grid.cellWidth + inset.x,
        y: top - (row + 1) * grid.cellHeight + inset.y,
      });
    }
    sheets.push(sheet);
  }
  return { sheetWidth: grid.width, sheetHeight: grid.height, scale, sheets };
}

/**
 * Replace every page of `pdf` with landscape sheets holding two pages each.
 * `pageWidth` and `pageHeight` are the pages' size in points, as the file was
 * created with them.
 */
export function composeTwoUp(pdf: jsPDF, pageWidth: number, pageHeight: number): void {
  const layout = twoUpLayout(pdf.getNumberOfPages(), pageWidth, pageHeight);
  composeSheets(pdf, layout, (target) => {
    // A light rule down the middle, where the sheet is folded or cut.
    const mid = num(layout.sheetWidth / 2);
    const inset = layout.sheetHeight * 0.08;
    target.push(`q 0.75 G 0.5 w ${mid} ${num(inset)} m ${mid} ${num(layout.sheetHeight - inset)} l S Q`);
  });
}

/**
 * Replace every page of `pdf` with sheets holding the pages in `grid`'s
 * cells. With more than one cell to a sheet, each is outlined in a light
 * dashed line to cut along.
 */
export function composeGrid(pdf: jsPDF, pageWidth: number, pageHeight: number, grid: SheetGrid): void {
  const layout = gridLayout(pdf.getNumberOfPages(), pageWidth, pageHeight, grid);
  const cut = grid.columns * grid.rows > 1;
  composeSheets(pdf, layout, (target, sheet) => {
    if (!cut) return;
    for (const slot of sheet) {
      const x = slot.x - (grid.cellWidth - pageWidth * layout.scale) / 2;
      const y = slot.y - (grid.cellHeight - pageHeight * layout.scale) / 2;
      target.push(`q 0.7 G 0.5 w [3 3] 0 d ${num(x)} ${num(y)} ${num(grid.cellWidth)} ${num(grid.cellHeight)} re S Q`);
    }
  });
}

/** Draw the pages of `pdf` onto the sheets `layout` places them on, then drop the pages. */
function composeSheets(pdf: jsPDF, layout: TwoUpLayout, finish: (target: string[], sheet: TwoUpSlot[]) => void): void {
  const pages = (pdf as unknown as { internal: { pages?: unknown[] } }).internal.pages;
  const count = pdf.getNumberOfPages();
  if (!Array.isArray(pages) || count < 1) {
    throw new Error(t('messages:export.twoUpStructure'));
  }
  const streams: string[][] = [];
  for (let n = 1; n <= count; n++) {
    const stream = pages[n];
    if (!Array.isArray(stream)) {
      throw new Error(t('messages:export.twoUpPageStructure', { page: n }));
    }
    streams.push([...(stream as string[])]);
  }

  for (const sheet of layout.sheets) {
    pdf.addPage([layout.sheetWidth, layout.sheetHeight], layout.sheetWidth >= layout.sheetHeight ? 'landscape' : 'portrait');
    const target = pages[pdf.getNumberOfPages()] as string[];
    for (const slot of sheet) {
      // q … Q keeps whatever state the page leaves behind from reaching the
      // other half of the sheet.
      target.push('q', `${num(layout.scale)} 0 0 ${num(layout.scale)} ${num(slot.x)} ${num(slot.y)} cm`);
      target.push(...streams[slot.page - 1]);
      target.push('Q');
    }
    finish(target, sheet);
  }

  // Back to front, so deleting a page does not renumber the ones still to go.
  for (let n = count; n >= 1; n--) pdf.deletePage(n);
}
