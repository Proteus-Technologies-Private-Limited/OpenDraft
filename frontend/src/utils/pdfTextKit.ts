/**
 * Measuring, wrapping and drawing free text in a jsPDF document, in the faces
 * that write it (utils/pdfUnicodeFont) and through the script's own line
 * drawing, so right-to-left lines are reordered and Indic scripts shaped.
 * For PDFs laid out by hand: the storyboard, the pitch document.
 */
import type { jsPDF } from 'jspdf';
import type { FontStyle, UnicodeFallbacks } from './pdfUnicodeFont';

export interface PdfTextKit {
  measure: (line: string, style: FontStyle) => number;
  /** One line, at the current size. */
  write: (line: string, x: number, at: number, style: FontStyle, options?: { align?: 'center' | 'right'; middle?: boolean }) => void;
  /** Word-wrapped to `width` at the current size, measured as it will be drawn. */
  wrap: (text: string, width: number, style: FontStyle) => string[];
}

export async function pdfTextKit(pdf: jsPDF, fonts: UnicodeFallbacks): Promise<PdfTextKit> {
  const { freeFlowText } = await import('./pdfExporter');
  const textOut = freeFlowText(pdf, fonts);
  const isBold = (style: FontStyle) => style === 'bold' || style === 'bolditalic';
  const isItalic = (style: FontStyle) => style === 'italic' || style === 'bolditalic';
  const measure = (line: string, style: FontStyle) => textOut.measure(line, isBold(style), isItalic(style));
  const write = (line: string, x: number, at: number, style: FontStyle,
    options: { align?: 'center' | 'right'; middle?: boolean } = {}) => {
    const width = options.align ? measure(line, style) : 0;
    const left = options.align === 'right' ? x - width : options.align === 'center' ? x - width / 2 : x;
    const baseline = options.middle ? at + pdf.getFontSize() * 0.35 : at;
    textOut.draw(line, left, baseline, isBold(style), isItalic(style));
  };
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

  return { measure, write, wrap };
}
