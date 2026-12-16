/**
 * The storyboard as a PDF (Tools → Storyboard → Export PDF…): each scene with
 * frames, its heading, then its frames in rows, then each shot's. Scenes and
 * shots without frames are left out. Text is set in Helvetica; what Helvetica
 * cannot write — Cyrillic, Greek, Devanagari, accented Latin — is drawn in the
 * bundled faces the script export uses (utils/pdfUnicodeFont), and through the
 * same line drawing as the script (freeFlowText), so right-to-left lines are
 * reordered and Indic scripts shaped.
 *
 * The file is tagged (utils/pdfTags): headings, each frame as a figure with
 * its alt text (utils/altText) and its caption, so a screen reader reads the
 * storyboard in order; page numbers and frame borders are artifacts.
 */
import type { jsPDF } from 'jspdf';
import { embedUnicodeFonts, requiredUnicodeFaces, styleKey, type StyledText } from './pdfUnicodeFont';
import { pdfTextKit } from './pdfTextKit';
import { loadImageData, resolveImageUrl } from './imageAsset';
import type { StoryboardFrame, StoryboardScene } from './storyboard';
import { tagPdf } from './pdfTags';
import { setDocumentInfo } from './pdfDocumentInfo';
import { exportAlt, readAltText } from './altText';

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
  options: { perRow?: number; load?: PictureLoader; language?: string | null } = {},
): Promise<Uint8Array> {
  const perRow = Math.max(1, Math.min(4, options.perRow ?? 3));
  const load = options.load ?? loadFrame;
  const { default: JsPDF } = await import('jspdf');
  const pdf: jsPDF = new JsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
  const tags = tagPdf(pdf);
  setDocumentInfo(pdf, { title: [text.title, scriptTitle].filter(Boolean).join(' — '), author: '', language: options.language ?? null, encrypted: false });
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

  const { write, wrap } = await pdfTextKit(pdf, fonts);

  let y = MARGIN;
  pdf.setFontSize(14);
  tags.tag('H1', () => write(text.title, MARGIN, y + 10, 'bold'));
  if (scriptTitle) {
    pdf.setFontSize(10);
    tags.tag('P', () => write(scriptTitle, pageW - MARGIN, y + 10, 'normal', { align: 'right' }));
  }
  y += 30;

  const ensure = (height: number) => {
    if (y + height <= bottom || y <= MARGIN) return;
    pdf.addPage();
    y = MARGIN;
  };

  const heading = (label: string, size: number, bold: boolean, role: 'H2' | 'H3') => {
    const style = styleKey(bold, !bold);
    pdf.setFontSize(size);
    const lines = wrap(label, usable, style);
    // A heading never ends a page: it keeps at least one row of frames with it.
    ensure(lines.length * size * 1.25 + 6 + pictureH + captionLineH * 2);
    tags.tag(role, () => lines.forEach((line, i) => write(line, MARGIN, y + size + i * size * 1.25, style)));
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
        tags.artifact(() => {
          pdf.setDrawColor(160);
          pdf.setLineWidth(0.5);
          pdf.rect(x, y, cellW, pictureH);
        });
        const picture = pictures.get(pictureKey(frame));
        if (picture) {
          const box = fitPicture(picture.width, picture.height, cellW, pictureH);
          const draw = () => pdf.addImage(picture.dataUrl, 'PNG', x + box.x, y + box.y, box.w, box.h);
          // A decorative frame is decoration; any other is a figure, described by its alt
          // text, or else by its caption, which a reader then hears with it.
          const alt = readAltText(frame);
          if (alt.decorative) tags.artifact(draw);
          else tags.tag('Figure', draw, exportAlt(alt) || frame.caption.trim() || text.frame(start + i + 1));
        } else {
          pdf.setTextColor(140);
          tags.tag('P', () => write(text.missing, x + cellW / 2, y + pictureH / 2, 'normal', { align: 'center', middle: true }));
          pdf.setTextColor(0);
        }
        // Only a frame the writer captioned has a Caption; the bare "Frame 3" label is a paragraph.
        tags.tag(frame.caption.trim() ? 'Caption' : 'P', () => captions[i].forEach((line, n) => write(line, x, y + pictureH + 4 + captionSize + n * captionLineH, 'normal')));
      });
      y += rowH + GAP;
    }
  };

  for (const scene of shown) {
    const shots = scene.shots.filter((s) => s.frames.length);
    heading([scene.number, scene.heading].filter(Boolean).join('  '), 11, true, 'H2');
    frames(scene.frames);
    for (const shot of shots) {
      heading(shot.text, 9.5, false, 'H3');
      frames(shot.frames);
    }
    y += 6;
  }

  const total = pdf.getNumberOfPages();
  for (let page = 1; page <= total; page++) {
    pdf.setPage(page);
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    tags.artifact(() => write(text.page(page, total), pageW / 2, pageH - MARGIN / 2, 'normal', { align: 'center' }));
  }
  return new Uint8Array(pdf.output('arraybuffer'));
}
