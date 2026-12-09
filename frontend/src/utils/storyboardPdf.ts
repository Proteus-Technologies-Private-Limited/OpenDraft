/**
 * The storyboard as a PDF (Tools → Storyboard → Export PDF…): each scene with
 * frames, its heading, then its frames in rows, then each shot's. Scenes and
 * shots without frames are left out. Text is set in Helvetica; what Helvetica
 * cannot write — Cyrillic, Greek, Devanagari, accented Latin — is drawn in the
 * bundled faces the script export uses (utils/pdfUnicodeFont).
 */
import type { jsPDF } from 'jspdf';
import {
  embedUnicodeFonts, requiredUnicodeFaces, segmentByFace, styleKey, type FontStyle, type StyledText,
} from './pdfUnicodeFont';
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
  for (const frame of allFrames) {
    if (!pictures.has(frame.assetId)) pictures.set(frame.assetId, await load(frame).catch(() => null));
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

  const segments = (line: string) => segmentByFace(line, fonts, { sansBase: true });
  /** Set the face `sample` is measured in, so it wraps at the width it is drawn at. */
  const setFontFor = (sample: string, style: FontStyle) => {
    const [first, ...rest] = segments(sample);
    pdf.setFont(!rest.length && first.fallback ? first.fallback.id : 'helvetica', style);
  };
  /** One line, each part in the face that can write it. */
  const write = (line: string, x: number, at: number, style: FontStyle,
    options: { align?: 'center' | 'right'; baseline?: 'middle' } = {}) => {
    const parts = segments(line);
    const face = (part: (typeof parts)[number]) => part.fallback?.id ?? 'helvetica';
    if (parts.length === 1) {
      pdf.setFont(face(parts[0]), style);
      pdf.text(line, x, at, options);
      return;
    }
    const widths = parts.map((part) => { pdf.setFont(face(part), style); return pdf.getTextWidth(part.text); });
    const total = widths.reduce((a, b) => a + b, 0);
    let left = options.align === 'right' ? x - total : options.align === 'center' ? x - total / 2 : x;
    parts.forEach((part, i) => {
      pdf.setFont(face(part), style);
      pdf.text(part.text, left, at, { baseline: options.baseline });
      left += widths[i];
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
    setFontFor(label, style);
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(label, usable) as string[];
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
        setFontFor(label, 'normal');
        const lines = pdf.splitTextToSize(label, cellW) as string[];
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
        const picture = pictures.get(frame.assetId);
        if (picture) {
          const box = fitPicture(picture.width, picture.height, cellW, pictureH);
          pdf.addImage(picture.dataUrl, 'PNG', x + box.x, y + box.y, box.w, box.h);
        } else {
          pdf.setTextColor(140);
          write(text.missing, x + cellW / 2, y + pictureH / 2, 'normal', { align: 'center', baseline: 'middle' });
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
