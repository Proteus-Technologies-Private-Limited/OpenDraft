/**
 * File → Export → Book → Check a Print PDF: a book's interior PDF read the way
 * a print-on-demand service reads it, before it is uploaded.
 *
 * `readPrintPdf` goes through the file once with pdf.js and keeps what the
 * rules need: page sizes, how close text and artwork come to each edge, the
 * resolution pictures print at, and fonts that are not in the file.
 * `checkPrintPdf` is pure and holds the rules themselves, so changing the
 * service or the page size needs no second reading.
 *
 * Sources: KDP "Set Trim Size, Bleed, and Margins" and "Paperback Submission
 * Guidelines"; IngramSpark "File Requirements for Print Books".
 */
const PT = 72;

export const PRINT_SERVICES = ['kdp', 'ingramSpark'] as const;
export type PrintService = (typeof PRINT_SERVICES)[number];

/** What the page adds to the trim size: nothing, bleed on the three outer edges, or bleed on the spine side too. */
export const BLEED_MODES = ['none', 'outer', 'all'] as const;
export type BleedMode = (typeof BLEED_MODES)[number];

/** Bleed past the trim line, in inches. */
const BLEED = 0.125;
const MIN_DPI = 300;
/** Slack for rounding in the program that wrote the file, in inches. */
const TOLERANCE = 0.01;

/** The least inside margin KDP takes for a book this long, in inches. */
export function kdpGutter(pageCount: number): number {
  if (pageCount <= 150) return 0.375;
  if (pageCount <= 300) return 0.5;
  if (pageCount <= 500) return 0.625;
  if (pageCount <= 700) return 0.75;
  return 0.875;
}

interface ServiceRules {
  minPages: number;
  maxPages: number;
  gutter: (pageCount: number) => number;
  outside: number;
  /** Whether narrower margins are refused, or only advised against. */
  marginsRequired: boolean;
}

/** The page limits are the widest each service offers; some paper, ink and sizes allow fewer. */
const RULES: Record<PrintService, ServiceRules> = {
  kdp: { minPages: 24, maxPages: 828, gutter: kdpGutter, outside: 0.25, marginsRequired: true },
  ingramSpark: { minPages: 18, maxPages: 1200, gutter: () => 0.5, outside: 0.5, marginsRequired: false },
};

/** Trim sizes the services sell, in inches: how a page that includes bleed is told from one that does not. */
const KNOWN_TRIMS: ReadonlyArray<readonly [number, number]> = [
  [4, 6], [4, 7], [4.25, 7], [4.37, 7], [4.72, 7.48], [5, 7], [5, 8], [5.06, 7.81], [5.25, 8], [5.5, 8.25], [5.5, 8.5],
  [5.83, 8.27], [6, 9], [6.14, 9.21], [6.5, 6.5], [6.625, 10.25], [6.69, 9.61], [7, 10], [7.44, 9.69], [7.5, 9.25],
  [8, 8], [8, 10], [8, 10.88], [8.25, 6], [8.25, 8.25], [8.25, 11], [8.27, 11.69], [8.5, 8.5], [8.5, 9], [8.5, 11],
];

/** A rectangle in points from the top left of its page. */
export interface Box { left: number; top: number; right: number; bottom: number }

export interface PrintPage {
  /** In points. */
  width: number;
  height: number;
  /** Everything set as text, or null on a page without any. */
  text: Box | null;
  /** Pictures and drawn shapes that come near an edge. */
  art: Box[];
  /** The lowest resolution a picture on this page prints at. */
  dpi: number | null;
}

export interface PrintPdf {
  pages: PrintPage[];
  missingFonts: string[];
  /** Password or permission restrictions. */
  locked: boolean;
  /** Bound on the right, as Arabic and Hebrew books are. */
  rightToLeft: boolean;
}

export type PrintFindingId =
  | 'locked' | 'pageCount' | 'mixedSizes'
  | 'fonts' | 'fontsOk'
  | 'resolution' | 'resolutionOk' | 'noPictures'
  | 'bleedSpine' | 'bleedMissing' | 'bleedShort' | 'bleedOk'
  | 'gutter' | 'margin' | 'marginsOk';

export interface PrintFinding {
  id: PrintFindingId;
  /** `fix`: the service refuses it. `advice`: it prints, but not as the service recommends. */
  level: 'fix' | 'advice' | 'ok';
  /** Pages of the file it is on, counted from 1. Empty when it is about the whole file. */
  pages: number[];
  /** Numbers and names for the message, in inches where they are lengths. */
  values: Record<string, number | string>;
}

const same = (a: number, b: number, slack = 0.02) => Math.abs(a - b) <= slack;

/** The book's size once trimmed, in inches, from its page size. */
export function trimOf(page: { width: number; height: number }, bleed: BleedMode): { width: number; height: number } {
  const sides = { none: 0, outer: 1, all: 2 }[bleed];
  const inches = (points: number) => Math.round((points / PT) * 1000) / 1000;
  return {
    width: inches(page.width - sides * BLEED * PT),
    height: inches(page.height - (bleed === 'none' ? 0 : 2 * BLEED * PT)),
  };
}

/** Which bleed turns the page into a size books are sold in; none when no reading does. */
export function guessBleed(page: { width: number; height: number }): BleedMode {
  return BLEED_MODES.find((mode) => {
    const trim = trimOf(page, mode);
    return KNOWN_TRIMS.some(([w, h]) => same(trim.width, w) && same(trim.height, h));
  }) ?? 'none';
}

const SIDES = ['spine', 'outside', 'top', 'bottom'] as const;
type Side = (typeof SIDES)[number];

/** How far a box is from each trimmed edge of its page, in inches; negative past it. */
function distances(box: Box, page: PrintPage, spineLeft: boolean, bleed: BleedMode): Record<Side, number> {
  const outer = bleed === 'none' ? 0 : BLEED;
  const inner = bleed === 'all' ? BLEED : 0;
  const left = box.left / PT;
  const right = (page.width - box.right) / PT;
  return {
    spine: (spineLeft ? left : right) - inner,
    outside: (spineLeft ? right : left) - outer,
    top: box.top / PT - outer,
    bottom: (page.height - box.bottom) / PT - outer,
  };
}

export function checkPrintPdf(pdf: PrintPdf, service: PrintService, bleed: BleedMode): PrintFinding[] {
  const rules = RULES[service];
  const total = pdf.pages.length;
  const findings: PrintFinding[] = [];
  const add = (id: PrintFindingId, level: PrintFinding['level'], pages: number[] = [], values: PrintFinding['values'] = {}) =>
    findings.push({ id, level, pages, values });
  if (!total) return findings;

  if (pdf.locked) add('locked', 'fix');
  if (total < rules.minPages || total > rules.maxPages) {
    add('pageCount', 'fix', [], { total, min: rules.minPages, max: rules.maxPages });
  }
  const first = pdf.pages[0];
  const odd = pdf.pages.flatMap((p, i) =>
    (same(p.width / PT, first.width / PT) && same(p.height / PT, first.height / PT) ? [] : [i + 1]));
  if (odd.length) add('mixedSizes', 'fix', odd);

  if (pdf.missingFonts.length) add('fonts', 'fix', [], { fonts: pdf.missingFonts.join(', ') });
  else add('fontsOk', 'ok');

  const pictures = pdf.pages.flatMap((p, i) => (p.dpi === null ? [] : [{ page: i + 1, dpi: Math.round(p.dpi) }]));
  const coarse = pictures.filter((p) => p.dpi < MIN_DPI);
  if (coarse.length) add('resolution', 'advice', coarse.map((p) => p.page), { dpi: coarse.reduce((least, p) => Math.min(least, p.dpi), MIN_DPI) });
  else add(pictures.length ? 'resolutionOk' : 'noPictures', 'ok');

  // ── Bleed and margins ────────────────────────────────────────
  const edge: Record<Side, number> = {
    spine: bleed === 'all' ? -BLEED : 0,
    outside: bleed === 'none' ? 0 : -BLEED,
    top: bleed === 'none' ? 0 : -BLEED,
    bottom: bleed === 'none' ? 0 : -BLEED,
  };
  const gutter = rules.gutter(total);
  const toEdge: number[] = [];
  const short: number[] = [];
  const nearSpine = { pages: [] as number[], found: Infinity };
  const nearEdge = { pages: [] as number[], found: Infinity };
  pdf.pages.forEach((page, i) => {
    const n = i + 1;
    const spineLeft = (i % 2 === 0) !== pdf.rightToLeft;
    const art = page.art.map((box) => distances(box, page, spineLeft, bleed));
    const reaches = SIDES.filter((side) => art.some((d) => d[side] <= edge[side] + TOLERANCE));
    if (reaches.length) toEdge.push(n);
    if (bleed !== 'none' && (['outside', 'top', 'bottom'] as const).some((side) =>
      !reaches.includes(side) && art.some((d) => d[side] < -TOLERANCE))) short.push(n);

    // Artwork that bleeds is many shapes, any of which may end near the edge; there only text has margins to keep.
    const inside = reaches.length ? [] : art;
    if (page.text) inside.push(distances(page.text, page, spineLeft, bleed));
    // A loop, not Math.min(...inside): a detailed drawing has more shapes than a call takes arguments.
    let spine = Infinity;
    let outside = Infinity;
    for (const d of inside) {
      spine = Math.min(spine, d.spine);
      outside = Math.min(outside, d.outside, d.top, d.bottom);
    }
    if (spine < gutter - TOLERANCE) { nearSpine.pages.push(n); nearSpine.found = Math.min(nearSpine.found, spine); }
    if (outside < rules.outside - TOLERANCE) { nearEdge.pages.push(n); nearEdge.found = Math.min(nearEdge.found, outside); }
  });

  const trim = trimOf(first, bleed);
  const withBleed = { width: trim.width + BLEED, height: trim.height + 2 * BLEED };
  if (bleed === 'all') add('bleedSpine', 'fix', [], withBleed);
  if (bleed === 'none' && toEdge.length) add('bleedMissing', 'fix', toEdge, withBleed);
  if (short.length) add('bleedShort', 'fix', short);
  if (!findings.some((f) => f.id.startsWith('bleed'))) add('bleedOk', 'ok');

  const level = rules.marginsRequired ? 'fix' : 'advice';
  const shown = (inches: number) => Math.max(0, inches);
  if (nearSpine.pages.length) add('gutter', level, nearSpine.pages, { found: shown(nearSpine.found), needed: gutter });
  if (nearEdge.pages.length) add('margin', level, nearEdge.pages, { found: shown(nearEdge.found), needed: rules.outside });
  if (!nearSpine.pages.length && !nearEdge.pages.length) add('marginsOk', 'ok');
  return findings;
}

/** Page numbers as a reader writes them: 1–3, 7. At most `limit` ranges, then an ellipsis. */
export function pageRanges(pages: number[], limit = 12): string {
  const ranges: Array<[number, number]> = [];
  for (const n of pages) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  const text = ranges.slice(0, limit).map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
  return ranges.length > limit ? `${text}…` : text;
}

// ── Reading the file ─────────────────────────────────────────────

type Matrix = [number, number, number, number, number, number];
type Rect = ArrayLike<number>;

const multiply = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The box around a rectangle [x0, y0, x1, y1] drawn through a matrix. */
function boxOf(m: Matrix, r: Rect): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]]) {
    xs.push(m[0] * x + m[2] * y + m[4]);
    ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const intersect = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
});
const isEmpty = (b: Box) => b.right < b.left || b.bottom < b.top;

interface DrawState { matrix: Matrix; clip: Box; fill: string; stroke: string; lineWidth: number }

type Operators = Record<string, number>;

/** Follow a page's drawing operations: where its pictures and shapes land, and how finely its pictures print. */
function readArt(
  list: { fnArray: number[]; argsArray: unknown[] }, OPS: Operators, viewport: Matrix, page: Box,
): Pick<PrintPage, 'art' | 'dpi'> {
  const art: Box[] = [];
  let dpi: number | null = null;
  let state: DrawState = { matrix: viewport, clip: page, fill: '#000000', stroke: '#000000', lineWidth: 1 };
  const stack: DrawState[] = [];
  let clipNext = false;
  /** Depth inside a soft mask, which shapes other artwork and is not drawn itself. */
  let mask = 0;
  const fills = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  const mark = (box: Box): boolean => {
    const seen = intersect(box, state.clip);
    if (mask || isEmpty(seen)) return false;
    // Only artwork near an edge can break a rule, and a drawing can hold thousands of shapes.
    if (seen.left < PT || seen.top < PT || page.right - seen.right < PT || page.bottom - seen.bottom < PT) art.push(seen);
    return true;
  };
  const picture = (width: number, height: number) => {
    const [a, b, c, d] = state.matrix;
    // A picture a few dots across is a flat colour or a rule stretched into place.
    if (!mark(boxOf(state.matrix, [0, 0, 1, 1])) || width <= 4 || height <= 4) return;
    const at = Math.min((width * PT) / Math.hypot(a, b), (height * PT) / Math.hypot(c, d));
    if (Number.isFinite(at)) dpi = dpi === null ? at : Math.min(dpi, at);
  };

  list.fnArray.forEach((fn, i) => {
    const args = (list.argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save: stack.push({ ...state }); break;
      case OPS.restore: case OPS.paintFormXObjectEnd: state = stack.pop() ?? state; break;
      case OPS.transform: state.matrix = multiply(state.matrix, args as number[]); break;
      case OPS.paintFormXObjectBegin: {
        const [matrix, bbox] = args as [Rect | null, Rect | null];
        stack.push({ ...state });
        if (matrix) state.matrix = multiply(state.matrix, matrix);
        if (bbox) state.clip = intersect(state.clip, boxOf(state.matrix, bbox));
        break;
      }
      case OPS.beginGroup: {
        // A form with a transparency group carries its box here; the form operation that follows has none.
        const { matrix, bbox, smask } = args[0] as { matrix?: Rect | null; bbox?: Rect | null; smask?: unknown };
        if (mask || smask) mask += 1;
        stack.push({ ...state });
        if (bbox) state.clip = intersect(state.clip, boxOf(matrix ? multiply(state.matrix, matrix) : state.matrix, bbox));
        break;
      }
      case OPS.endGroup:
        if (mask) mask -= 1;
        state = stack.pop() ?? state;
        break;
      case OPS.setLineWidth: state.lineWidth = args[0] as number; break;
      case OPS.setFillRGBColor: state.fill = args[0] as string; break;
      case OPS.setStrokeRGBColor: state.stroke = args[0] as string; break;
      case OPS.setFillColorN: state.fill = ''; break;
      case OPS.setStrokeColorN: state.stroke = ''; break;
      case OPS.clip: case OPS.eoClip: clipNext = true; break;
      case OPS.shadingFill: mark(state.clip); break;
      case OPS.constructPath: {
        const [paint, , bounds] = args as [number, unknown, Rect | null];
        if (bounds && bounds[2] >= bounds[0]) {
          const box = boxOf(state.matrix, bounds);
          // White on white paper: the background most programs lay under the page.
          if (fills.has(paint) && state.fill.toLowerCase() !== '#ffffff') mark(box);
          if (strokes.has(paint) && state.stroke.toLowerCase() !== '#ffffff') {
            const half = (state.lineWidth * Math.hypot(state.matrix[0], state.matrix[1])) / 2;
            mark({ left: box.left - half, top: box.top - half, right: box.right + half, bottom: box.bottom + half });
          }
          if (clipNext) state.clip = intersect(state.clip, box);
        }
        clipNext = false;
        break;
      }
      case OPS.paintImageXObject: picture(args[1] as number, args[2] as number); break;
      case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject: {
        const image = args[0] as { width: number; height: number };
        picture(image.width, image.height);
        break;
      }
      case OPS.paintSolidColorImageMask: mark(boxOf(state.matrix, [0, 0, 1, 1])); break;
    }
  });
  return { art, dpi };
}

interface TextPiece { str: string; transform: number[]; width: number; fontName: string }

export interface ReadPrintPdfOptions {
  onProgress?: (page: number, total: number) => void;
  signal?: AbortSignal;
}

/**
 * Read what the print rules need from a PDF. Throws with a message for the
 * writer when the file needs a password or is not a PDF.
 */
export async function readPrintPdf(data: ArrayBuffer, { onProgress, signal }: ReadPrintPdfOptions = {}): Promise<PrintPdf> {
  const [{ openPdfDocument }, { OPS }] = await Promise.all([import('./pdfImport'), import('pdfjs-dist/legacy/build/pdf.mjs')]);
  const pdf = await openPdfDocument(data);
  try {
    const pages: PrintPage[] = [];
    const missing = new Set<string>();
    for (let n = 1; n <= pdf.numPages; n++) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError'); // i18n-ignore: never shown
      onProgress?.(n, pdf.numPages);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const matrix = viewport.transform as Matrix;
      const sheet: Box = { left: 0, top: 0, right: viewport.width, bottom: viewport.height };
      // The drawing operations come first: reading them is what loads the page's fonts.
      const list = await page.getOperatorList();
      const { items } = await page.getTextContent();
      let text: Box | null = null;
      for (const item of items as TextPiece[]) {
        if (!item.str?.trim()) continue;
        const [a, b, c, d, x, y] = item.transform;
        const along = Math.hypot(a, b) || 1;
        // From the baseline to the top of the capitals, as wide as the words without the space after them.
        const width = item.width * (item.str.trimEnd().length / item.str.length);
        const box = boxOf(multiply(matrix, [a / along, b / along, c, d, x, y]), [0, 0, width, 0.7]);
        if (isEmpty(intersect(box, sheet))) continue;
        text = text ? {
          left: Math.min(text.left, box.left), top: Math.min(text.top, box.top),
          right: Math.max(text.right, box.right), bottom: Math.max(text.bottom, box.bottom),
        } : box;
        if (page.commonObjs.has(item.fontName)) {
          const font = page.commonObjs.get(item.fontName) as { missingFile?: boolean; name?: string };
          if (font.missingFile) missing.add((font.name ?? item.fontName).replace(/^[A-Z]{6}\+/, ''));
        }
      }
      pages.push({ width: viewport.width, height: viewport.height, text, ...readArt(list, OPS as unknown as Operators, matrix, sheet) });
      page.cleanup();
    }
    const [permissions, preferences] = await Promise.all([pdf.getPermissions(), pdf.getViewerPreferences()]);
    return {
      pages,
      missingFonts: [...missing].sort(),
      locked: permissions !== null,
      rightToLeft: (preferences as { Direction?: string } | null)?.Direction === 'R2L',
    };
  } finally {
    await pdf.destroy();
  }
}
