/**
 * The storyboard as a PDF (Tools → Storyboard → Export PDF…): each scene with
 * frames, its heading, then its frames in rows, then each shot's. Scenes and
 * shots without frames are left out. Fonts are helvetica, as in every report.
 */
import type { jsPDF } from 'jspdf';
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

  const pictures = new Map<string, LoadedPicture>();
  for (const scene of scenes) {
    for (const frame of [...scene.frames, ...scene.shots.flatMap((s) => s.frames)]) {
      if (!pictures.has(frame.id)) pictures.set(frame.id, await load(frame).catch(() => null));
    }
  }

  let y = MARGIN;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(text.title, MARGIN, y + 10);
  if (scriptTitle) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(scriptTitle, pageW - MARGIN, y + 10, { align: 'right' });
  }
  y += 30;

  const ensure = (height: number) => {
    if (y + height <= bottom || y <= MARGIN) return;
    pdf.addPage();
    y = MARGIN;
  };

  const heading = (label: string, size: number, style: 'bold' | 'italic') => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(label, usable) as string[];
    // A heading never ends a page: it keeps at least one row of frames with it.
    ensure(lines.length * size * 1.25 + 6 + pictureH + captionLineH * 2);
    pdf.text(lines, MARGIN, y + size);
    y += lines.length * size * 1.25 + 6;
  };

  const frames = (list: StoryboardFrame[]) => {
    for (let start = 0; start < list.length; start += perRow) {
      const row = list.slice(start, start + perRow);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(captionSize);
      const captions = row.map((frame, i) => {
        const label = `${text.frame(start + i + 1)}${frame.caption.trim() ? ` — ${frame.caption.trim()}` : ''}`;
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
        const picture = pictures.get(frame.id);
        if (picture) {
          const box = fitPicture(picture.width, picture.height, cellW, pictureH);
          pdf.addImage(picture.dataUrl, 'PNG', x + box.x, y + box.y, box.w, box.h);
        } else {
          pdf.setTextColor(140);
          pdf.text(text.missing, x + cellW / 2, y + pictureH / 2, { align: 'center', baseline: 'middle' });
          pdf.setTextColor(0);
        }
        pdf.text(captions[i], x, y + pictureH + 4 + captionSize);
      });
      y += rowH + GAP;
    }
  };

  for (const scene of scenes) {
    const shots = scene.shots.filter((s) => s.frames.length);
    if (!scene.frames.length && !shots.length) continue;
    heading([scene.number, scene.heading].filter(Boolean).join('  '), 11, 'bold');
    frames(scene.frames);
    for (const shot of shots) {
      heading(shot.text, 9.5, 'italic');
      frames(shot.frames);
    }
    y += 6;
  }

  const total = pdf.getNumberOfPages();
  for (let page = 1; page <= total; page++) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    pdf.text(text.page(page, total), pageW / 2, pageH - MARGIN / 2, { align: 'center' });
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}
