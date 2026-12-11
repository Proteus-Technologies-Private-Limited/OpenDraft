/**
 * The storyboard as a PDF (Tools → Storyboard → Export PDF…): each scene with
 * frames, its heading, then its frames in rows, then each shot's. Scenes and
 * shots without frames are left out. Text is set in Helvetica; what Helvetica
 * cannot write — Cyrillic, Greek, Devanagari, accented Latin — is drawn in the
 * bundled faces the script export uses (utils/pdfUnicodeFont), and through the
 * same line drawing as the script (freeFlowText), so right-to-left lines are
 * reordered and Indic scripts shaped.
 */
import type { jsPDF } from 'jspdf';
import { embedUnicodeFonts, requiredUnicodeFaces, styleKey, type FontStyle, type StyledText } from './pdfUnicodeFont';
import { loadImageData, resolveImageUrl } from './imageAsset';
import type { StoryboardFrame, StoryboardScene } from './storyboard';

export interface StoryboardPdfText {
  title: string;
  frame: (number: number) => string;
  missing: string;
  page: (number: number, total: number) => string;
}

export type LoadedPicture = { dataUrl: string; width: number; height: number } | null;
export type PictureLoader = (frame: StoryboardFrame) => Promise<LoadedPicture>;

const loadFrame: PictureLoader = async (frame) => {
  const url = resolveImageUrl(frame);
  return url ? loadImageData(url) : null;
};

const MARGIN = 36;
const GAP = 14;
const PICTURE_RATIO = 9 / 16;
const CAPTION_LINES = 3;

/** The box a picture of `width` × `height` fills inside a `boxW` × `boxH` box, centred. */
export function fitPicture(width: number, height: number, boxW: number, boxH: number): { x: number; y: number; w: number; h: number } {
  const scale = Math.min(boxW / (width || 1), boxH / (height || 1));
  const w = width * scale;
  const h = height * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export async function storyboardToPdf(
  scenes: StoryboardScene[],
  scriptTitle: string,
  text: StoryboardPdfText,
  options: { perRow?: number; load?: PictureLoader } = {},
): Promise<Uint8Array> {
  const perRow = Math.max(1, Math.min(4, options.perRow ?? 3));
  const load = options.load ?? loadFrame;
  const { default: JsPDF } = await import('jspdf');
  const pdf: jsPDF = new JsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const usable = pageW - MARGIN * 2;
  const cellW = (usable - GAP * (perRow - 1)) / perRow;
  const pictureH = cellW * PICTURE_RATIO;
  const captionSize = 8.5;
  const captionLineH = captionSize * 1.25;
  const bottom = pageH - MARGIN - 14;

  const shown = scenes.filter((scene) => scene.frames.length || scene.shots.some((s) => s.frames.length));
  const allFrames = shown.flatMap((scene) => [...scene.frames, ...scene.shots.flatMap((s) => s.frames)]);
  // The same picture used for several frames is loaded once.
  const pictures = new Map<string, LoadedPicture>();
  const pictureKey = (frame: StoryboardFrame) => `${frame.projectId}/${frame.assetId}`;
  for (const frame of allFrames) {
    if (!pictures.has(pictureKey(frame))) pictures.set(pictureKey(frame), await load(frame).catch(() => null));
  }

  const caption = (frame: StoryboardFrame, number: number) =>
    `${text.frame(number)}${frame.caption.trim() ? ` — ${frame.caption.trim()}` : ''}`;
  const drawn: StyledText[] = [
    { text: text.title, bold: true },
    { text: scriptTitle },
    { text: text.missing },
    { text: text.page(1, 1) },
    ...shown.flatMap((scene) => [
      { text: `${scene.number ?? ''} ${scene.heading}`, bold: true },
      ...scene.frames.map((frame, i) => ({ text: caption(frame, i + 1) })),
      ...scene.shots.flatMap((shot) => [
        { text: shot.text, italic: true },
        ...shot.frames.map((frame, i) => ({ text: caption(frame, i + 1) })),
      ]),
    ]),
  ].map((item) => ({ ...item, sans: true }));
  const fonts = await embedUnicodeFonts(pdf, requiredUnicodeFaces(drawn), 0);

  const { freeFlowText } = await import('./pdfExporter');
  const textOut = freeFlowText(pdf, fonts);
  const isBold = (style: FontStyle) => style === 'bold' || style === 'bolditalic';
  const isItalic = (style: FontStyle) => style === 'italic' || style === 'bolditalic';
  const measure = (line: string, style: FontStyle) => textOut.measure(line, isBold(style), isItalic(style));
  /** One line, at the current size, measured and drawn in the faces that write it. */
  const write = (line: string, x: number, at: number, style: FontStyle,
    options: { align?: 'center' | 'right'; middle?: boolean } = {}) => {
    const width = options.align ? measure(line, style) : 0;
    const left = options.align === 'right' ? x - width : options.align === 'center' ? x - width / 2 : x;
    const baseline = options.middle ? at + pdf.getFontSize() * 0.35 : at;
    textOut.draw(line, left, baseline, isBold(style), isItalic(style));
  };
  /** Word-wrapped to `width` at the current size, measured as it will be drawn. */
  const wrap = (text: string, width: number, style: FontStyle): string[] => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next, style) <= width) {
        line = next;
        continue;
      }
      out.push(line);
      line = word;
    }
    if (line) out.push(line);
    // A word too long for the line on its own is broken where it overflows.
    return out.flatMap((l) => {
      if (measure(l, style) <= width) return [l];
      const parts: string[] = [];
      let part = '';
      for (const char of l) {
        if (part && measure(part + char, style) > width) { parts.push(part); part = ''; }
        part += char;
      }
      return part ? [...parts, part] : parts;
    });
  };

  let y = MARGIN;
  pdf.setFontSize(14);
  write(text.title, MARGIN, y + 10, 'bold');
  if (scriptTitle) {
    pdf.setFontSize(10);
    write(scriptTitle, pageW - MARGIN, y + 10, 'normal', { align: 'right' });
  }
  y += 30;

  const ensure = (height: number) => {
    if (y + height <= bottom || y <= MARGIN) return;
    pdf.addPage();
    y = MARGIN;
  };

  const heading = (label: string, size: number, bold: boolean) => {
    const style = styleKey(bold, !bold);
    pdf.setFontSize(size);
    const lines = wrap(label, usable, style);
    // A heading never ends a page: it keeps at least one row of frames with it.
    ensure(lines.length * size * 1.25 + 6 + pictureH + captionLineH * 2);
    lines.forEach((line, i) => write(line, MARGIN, y + size + i * size * 1.25, style));
    y += lines.length * size * 1.25 + 6;
  };

  const frames = (list: StoryboardFrame[]) => {
    for (let start = 0; start < list.length; start += perRow) {
      const row = list.slice(start, start + perRow);
      pdf.setFontSize(captionSize);
      const captions = row.map((frame, i) => {
        const label = caption(frame, start + i + 1);
        const lines = wrap(label, cellW, 'normal');
        if (lines.length > CAPTION_LINES) {
          lines.length = CAPTION_LINES;
          lines[CAPTION_LINES - 1] = `${lines[CAPTION_LINES - 1].replace(/\s*\S*$/, '')}…`;
        }
        return lines;
      });
      const rowH = pictureH + 4 + Math.max(...captions.map((c) => c.length)) * captionLineH;
      ensure(rowH);
      row.forEach((frame, i) => {
        const x = MARGIN + i * (cellW + GAP);
        pdf.setDrawColor(160);
        pdf.setLineWidth(0.5);
        pdf.rect(x, y, cellW, pictureH);
        const picture = pictures.get(pictureKey(frame));
        if (picture) {
          const box = fitPicture(picture.width, picture.height, cellW, pictureH);
          pdf.addImage(picture.dataUrl, 'PNG', x + box.x, y + box.y, box.w, box.h);
        } else {
          pdf.setTextColor(140);
          write(text.missing, x + cellW / 2, y + pictureH / 2, 'normal', { align: 'center', middle: true });
          pdf.setTextColor(0);
        }
        captions[i].forEach((line, n) => write(line, x, y + pictureH + 4 + captionSize + n * captionLineH, 'normal'));
      });
      y += rowH + GAP;
    }
  };

  for (const scene of shown) {
    const shots = scene.shots.filter((s) => s.frames.length);
    heading([scene.number, scene.heading].filter(Boolean).join('  '), 11, true);
    frames(scene.frames);
    for (const shot of shots) {
      heading(shot.text, 9.5, false);
      frames(shot.frames);
    }
    y += 6;
  }

  const total = pdf.getNumberOfPages();
  for (let page = 1; page <= total; page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    write(text.page(page, total), pageW / 2, pageH - MARGIN / 2, 'normal', { align: 'center' });
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}
