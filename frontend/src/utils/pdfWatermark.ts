/**
 * Stamp watermarks and PDF security directly onto an existing PDF's bytes,
 * preserving original pages, artwork, embedded fonts, and pagination.
 */
import { PDFDocument, StandardFonts, beginMarkedContent, degrees, endMarkedContent, rgb, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import { pdfEncryption, type PdfSecurity, type PdfWatermark } from './pdfSecurity';

export interface StampOriginalPdfOptions {
  watermark?: PdfWatermark | null;
  security?: PdfSecurity | null;
}

const WATERMARK_GRAY = rgb(110 / 255, 110 / 255, 110 / 255);

async function loadPdfDocument(pdfBytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(pdfBytes);
  } catch (err) {
    // Owner-only restricted PDFs open without a user password (empty string),
    // whereas user-password-locked PDFs still fail with NEEDS PASSWORD.
    const message = err instanceof Error ? err.message : String(err);
    if (!/encrypt/i.test(message)) throw err;
    const decrypted = await PDFDocument.load(pdfBytes, { password: '' });
    // Copy into a fresh PDFDocument so @cantoo/pdf-lib does not retain stale
    // source /Encrypt trailer state when saving without or with new security.
    const clean = await PDFDocument.create();
    const pages = await clean.copyPages(decrypted, decrypted.getPageIndices());
    for (const page of pages) clean.addPage(page);
    const title = decrypted.getTitle();
    if (title) clean.setTitle(title);
    const author = decrypted.getAuthor();
    if (author) clean.setAuthor(author);
    return clean;
  }
}

/** Asked of the font's own list: encodeText does not fail on a letter it lacks, it writes "?". */
function canEncode(font: PDFFont, text: string): boolean {
  const known = new Set(font.getCharacterSet());
  return Array.from(text).every((ch) => known.has(ch.codePointAt(0)!));
}

function sanitizeWinAnsi(font: PDFFont, text: string): string {
  return Array.from(text, (ch) => (canEncode(font, ch) ? ch : '?')).join('');
}

function renderWatermarkPng(
  text: string,
  fontSizePt: number,
  bold: boolean,
): { bytes: Uint8Array; widthPt: number; heightPt: number } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const scale = 3;
  const fontSpec = `${bold ? 'bold ' : ''}${fontSizePt}px Helvetica, Arial, sans-serif`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(text);
  const widthPt = Math.max(1, Math.ceil(metrics.width + 4));
  const ascent = metrics.actualBoundingBoxAscent || fontSizePt * 0.8;
  const descent = metrics.actualBoundingBoxDescent || fontSizePt * 0.25;
  const heightPt = Math.max(1, Math.ceil(ascent + descent + 4));

  canvas.width = widthPt * scale;
  canvas.height = heightPt * scale;
  ctx.scale(scale, scale);
  ctx.font = fontSpec;
  ctx.fillStyle = 'rgb(110, 110, 110)';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 2, ascent + 2);

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, widthPt, heightPt };
}

function visualGeometry(page: PDFPage) {
  const box = page.getCropBox() ?? { x: 0, y: 0, ...page.getSize() };
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const vw = rot === 90 || rot === 270 ? box.height : box.width;
  const vh = rot === 90 || rot === 270 ? box.width : box.height;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const rad = (rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const toPagePoint = (dx: number, dy: number) => ({
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  });
  return { vw, vh, rot, toPagePoint };
}

async function stampTextOnPages(
  pdfDoc: PDFDocument,
  watermark: PdfWatermark,
): Promise<void> {
  const text = watermark.text.trim();
  if (!text) return;

  const footer = watermark.style === 'footer';
  const opacity = Math.min(1, Math.max(0.03, watermark.opacity ?? (footer ? 0.6 : 0.15)));
  const font = await pdfDoc.embedFont(footer ? StandardFonts.Helvetica : StandardFonts.HelveticaBold);
  const winAnsi = canEncode(font, text);
  const pages = pdfDoc.getPages();

  if (!winAnsi) {
    // Browser fallback for non-WinAnsi Unicode scripts (e.g. Cyrillic, Arabic, Indic, CJK).
    const pngCache = new Map<number, { image: Awaited<ReturnType<PDFDocument['embedPng']>>; widthPt: number; heightPt: number }>();
    const drawImageStamp = async (page: PDFPage, size: number, dx: number, dy: number, angleDeg: number, toPagePoint: (x: number, y: number) => { x: number; y: number }) => {
      const key = Math.round(size);
      let entry = pngCache.get(key);
      if (!entry) {
        const rendered = renderWatermarkPng(text, key, !footer);
        if (!rendered) return false;
        const image = await pdfDoc.embedPng(rendered.bytes);
        entry = { image, widthPt: rendered.widthPt, heightPt: rendered.heightPt };
        pngCache.set(key, entry);
      }
      const pos = toPagePoint(dx, dy);
      page.drawImage(entry.image, {
        x: pos.x,
        y: pos.y,
        width: entry.widthPt,
        height: entry.heightPt,
        opacity,
        rotate: degrees(angleDeg),
      });
      return true;
    };

    for (const page of pages) {
      const { vw, vh, rot, toPagePoint } = visualGeometry(page);
      if (footer) {
        const rendered = renderWatermarkPng(text, 9, false);
        const w = rendered?.widthPt ?? font.widthOfTextAtSize(sanitizeWinAnsi(font, text), 9);
        const drew = await drawImageStamp(page, 9, -w / 2, -vh / 2 + 14, rot, toPagePoint);
        if (!drew) {
          const pos = toPagePoint(-w / 2, -vh / 2 + 18);
          page.drawText(sanitizeWinAnsi(font, text), { x: pos.x, y: pos.y, size: 9, font, color: WATERMARK_GRAY, opacity, rotate: degrees(rot) });
        }
      } else {
        const diagAngle = Math.atan2(vh, vw);
        const diagonal = Math.hypot(vw, vh);
        const probe = renderWatermarkPng(text, 100, true);
        const widthAt100 = probe?.widthPt || font.widthOfTextAtSize(sanitizeWinAnsi(font, text), 100) || 1;
        const size = Math.max(18, Math.min(72, (diagonal * 0.7 * 100) / widthAt100));
        const cos = Math.cos(diagAngle);
        const sin = Math.sin(diagAngle);
        const target = renderWatermarkPng(text, Math.round(size), true);
        const w = target?.widthPt ?? (widthAt100 * size) / 100;
        const h = target?.heightPt ?? size;
        const dx = -(w / 2) * cos + (h * 0.4) * sin;
        const dy = -(w / 2) * sin - (h * 0.4) * cos;
        const drew = await drawImageStamp(page, size, dx, dy, (diagAngle * 180) / Math.PI + rot, toPagePoint);
        if (!drew) {
          const pos = toPagePoint(dx, dy);
          page.drawText(sanitizeWinAnsi(font, text), {
            x: pos.x, y: pos.y, size, font, color: WATERMARK_GRAY, opacity, rotate: degrees((diagAngle * 180) / Math.PI + rot),
          });
        }
      }
    }
    return;
  }

  for (const page of pages) {
    const { vw, vh, rot, toPagePoint } = visualGeometry(page);
    if (footer) {
      const size = 9;
      const w = font.widthOfTextAtSize(text, size);
      const pos = toPagePoint(-w / 2, -vh / 2 + 18);
      page.drawText(text, {
        x: pos.x,
        y: pos.y,
        size,
        font,
        color: WATERMARK_GRAY,
        opacity,
        rotate: degrees(rot),
      });
    } else {
      const diagAngle = Math.atan2(vh, vw);
      const diagonal = Math.hypot(vw, vh);
      const widthAt100 = font.widthOfTextAtSize(text, 100) || 1;
      const size = Math.max(18, Math.min(72, (diagonal * 0.7 * 100) / widthAt100));
      const w = font.widthOfTextAtSize(text, size);
      const cos = Math.cos(diagAngle);
      const sin = Math.sin(diagAngle);
      // PDF y grows upward, so shifting down-right perpendicular to the diagonal uses (+sin, -cos).
      const dx = -(w / 2) * cos + size * 0.33 * sin;
      const dy = -(w / 2) * sin - size * 0.33 * cos;
      const pos = toPagePoint(dx, dy);
      page.drawText(text, {
        x: pos.x,
        y: pos.y,
        size,
        font,
        color: WATERMARK_GRAY,
        opacity,
        rotate: degrees((diagAngle * 180) / Math.PI + rot),
      });
    }
  }
}

/**
 * Stamp a watermark and/or encryption onto an existing PDF without re-rendering
 * or altering its original pages, artwork, or pagination.
 */
export async function stampOriginalPdf(
  pdfBytes: Uint8Array,
  options: StampOriginalPdfOptions,
): Promise<Uint8Array> {
  const pdfDoc = await loadPdfDocument(pdfBytes);

  if (options.watermark?.text.trim()) {
    // An artifact, so a screen reader skips it in a tagged file.
    const pages = pdfDoc.getPages();
    pages.forEach((page) => page.pushOperators(beginMarkedContent('Artifact')));
    await stampTextOnPages(pdfDoc, options.watermark);
    pages.forEach((page) => page.pushOperators(endMarkedContent()));
  }

  const encryption = pdfEncryption(options.security);
  if (encryption) {
    await pdfDoc.encrypt({
      userPassword: encryption.userPassword ?? '',
      ownerPassword: encryption.ownerPassword,
      permissions: {
        printing: encryption.userPermissions.includes('print') ? 'highResolution' : undefined,
        copying: encryption.userPermissions.includes('copy'),
        modifying: false,
        annotating: false,
        fillingForms: false,
        contentAccessibility: true,
        documentAssembly: false,
      },
    });
  }

  return await pdfDoc.save();
}
