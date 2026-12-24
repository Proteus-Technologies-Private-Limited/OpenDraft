/**
 * PDF pages in the colours of the screen (Export PDF › Page colors).
 *
 * A script is printed black on white. For a pitch deck, a tablet read or a
 * writer who reads in a dark room, the PDF can instead carry the page colors
 * of Dark Pages or Midnight (View › Theme): the paper becomes the screen's page
 * colour and black ink its text colour.
 *
 * It works on the finished page content streams, after everything is drawn,
 * so no drawing code needs to know about it:
 *  - every page gets a rectangle of the paper colour under all its content;
 *  - every grey (black text, rules, white boxes) is mapped from the
 *    black-to-white scale onto the ink-to-paper scale;
 *  - colours are kept, except where they would vanish: coloured text is
 *    lightened just enough to reach 4.5:1 on the page, and pale fills (highlights, coloured revision paper) are
 *    darkened into the page so light text stays readable on them.
 * Images are left as they are.
 */
import type { jsPDF } from 'jspdf';

export type PdfPageColors = 'paper' | 'dark-pages' | 'midnight';

type Rgb = [number, number, number];

interface Palette { paper: Rgb; ink: Rgb }

/** The page tokens of screenplay.css, as 0–1 RGB. */
const PALETTES: Record<Exclude<PdfPageColors, 'paper'>, Palette> = {
  'dark-pages': { paper: hex('#1e1e1e'), ink: hex('#d8d8d8') },
  midnight: { paper: hex('#2b2d31'), ink: hex('#e3e3e3') },
};

export function isPdfPageColors(v: unknown): v is PdfPageColors {
  return v === 'paper' || v === 'dark-pages' || v === 'midnight';
}

/** Recolour every page of `pdf`; 'paper' leaves it untouched. */
export function applyPdfPageColors(pdf: jsPDF, colours: PdfPageColors): void {
  if (colours === 'paper') return;
  const palette = PALETTES[colours];
  const internal = pdf.internal as unknown as {
    pages: Array<string[] | null>;
    getPageInfo: (n: number) => { pageContext: { mediaBox: { bottomLeftX: number; bottomLeftY: number; topRightX: number; topRightY: number } } };
  };
  for (let n = 1; n < internal.pages.length; n++) {
    const ops = internal.pages[n];
    if (!ops) continue;
    const box = internal.getPageInfo(n).pageContext.mediaBox;
    internal.pages[n] = recolourOps(ops, palette, box);
  }
}

/**
 * One page's content stream recoloured for `palette`, with the paper drawn
 * first across `box`. Exported for tests.
 */
export function recolourOps(
  ops: readonly string[],
  palette: Palette,
  box: { bottomLeftX: number; bottomLeftY: number; topRightX: number; topRightY: number },
): string[] {
  const [r, g, b] = palette.paper;
  const w = box.topRightX - box.bottomLeftX;
  const h = box.topRightY - box.bottomLeftY;
  const out = [`q ${num(r)} ${num(g)} ${num(b)} rg ${num(box.bottomLeftX)} ${num(box.bottomLeftY)} ${num(w)} ${num(h)} re f Q`];
  let inText = false;
  // jsPDF pushes some entries as several operators joined by newlines (a whole
  // text block is one entry), so each line is an operator to look at.
  for (const entry of ops) {
    for (const line of entry.split('\n')) {
      if (line === 'BT') inText = true;
      else if (line === 'ET') inText = false;
      out.push(recolourLine(line, palette, inText));
    }
  }
  return out;
}

const GREY = /^(-?[\d.]+) (g|G)$/;
const RGB = /^(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (rg|RG)$/;

function recolourLine(line: string, palette: Palette, inText: boolean): string {
  let m = GREY.exec(line);
  if (m) {
    const v = Number(m[1]);
    return colourOp(onScale(v, palette), m[2] === 'g' ? 'rg' : 'RG');
  }
  m = RGB.exec(line);
  if (!m) return line;
  const rgb: Rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
  return colourOp(recolour(rgb, palette, inText && m[4] === 'rg'), m[4]);
}

/** A colour for the dark page: greys onto the ink–paper scale, colours kept readable. */
export function recolour(rgb: Rgb, palette: Palette, isText: boolean): Rgb {
  const [r, g, b] = rgb;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 0.03) return onScale((r + g + b) / 3, palette);
  if (isText) return readableOn(rgb, palette.paper);
  return luminance(rgb) > 0.6 ? mix(rgb, palette.paper, 0.7) : rgb;
}

/** `rgb`, lightened towards white only as far as it takes to reach 4.5:1 on `paper` (WCAG AA). */
function readableOn(rgb: Rgb, paper: Rgb): Rgb {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(rgb, [1, 1, 1], t);
    if (contrast(c, paper) >= 4.5) return c;
  }
  return [1, 1, 1];
}

/** WCAG 2 contrast ratio of two colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 0 (black) → ink, 1 (white) → paper. */
function onScale(v: number, { paper, ink }: Palette): Rgb {
  const t = Math.min(1, Math.max(0, v));
  return mix(ink, paper, t);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function colourOp([r, g, b]: Rgb, op: string): string {
  return `${num(r)} ${num(g)} ${num(b)} ${op}`;
}

function num(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}

function hex(h: string): Rgb {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
