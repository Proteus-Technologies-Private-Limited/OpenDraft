/** One PDF per recipient, each watermarked with its reader's name, packed together so the writer is asked where to save once. */
import type { PdfWatermark } from './pdfSecurity';
import { uniqueExportFilename } from './exportFilename';

export interface PdfCopy {
  watermark: PdfWatermark | null;
  recipient: string | null;
}

/** A .zip of the copies, called "<name> - <recipient>.pdf"; `render` gives one copy's bytes. */
export async function zipPdfCopies(
  copies: PdfCopy[], name: string, render: (watermark: PdfWatermark | null) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();
  for (const copy of copies) {
    // Two recipients with the same name must not overwrite each other.
    zip.file(`${uniqueExportFilename(`${name} - ${copy.recipient ?? 'Copy'}`, used)}.pdf`, await render(copy.watermark));
  }
  return zip.generateAsync({ type: 'uint8array' });
}
