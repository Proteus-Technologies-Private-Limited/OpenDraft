/**
 * Shared PDF watermark text and PDF standard-encryption configuration used by
 * both screenplay PDF generation (pdfExporter) and original-PDF stamping
 * (pdfWatermark).
 */

export interface PdfWatermark {
  text: string;
  /** 0–1. Absent: 0.15 diagonal, 0.6 footer — light enough to read the script through. */
  opacity?: number;
  /** Across the middle of the page, or one small line at its foot. Absent: diagonal. */
  style?: 'diagonal' | 'footer';
}

/**
 * The watermark one copy carries. `{recipient}` in the text is replaced by the
 * name; text without it gets the name appended, and no text at all is the
 * name alone.
 */
export function watermarkFor(text: string, recipient: string | null): string {
  const base = text.trim();
  if (!recipient) return base.replace(/\s*\{recipient\}\s*/gi, ' ').trim();
  if (/\{recipient\}/i.test(base)) return base.replace(/\{recipient\}/gi, recipient).trim();
  return base ? `${base} — ${recipient}` : recipient;
}

export interface PdfSecurity {
  /** Needed to open the file at all. Blank: anyone can open it. */
  userPassword?: string;
  /**
   * Needed to change the permissions. Blank: a random one, so the
   * restrictions below cannot be lifted by a reader who has no password.
   */
  ownerPassword?: string;
  /** Absent: allowed. */
  allowPrinting?: boolean;
  /** Absent: allowed. */
  allowCopying?: boolean;
}

export type PdfPermission = 'print' | 'modify' | 'copy' | 'annot-forms';

function randomOwnerPassword(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** PDF encryption settings for `security`, or null for an open file. */
export function pdfEncryption(security: PdfSecurity | null | undefined): {
  userPassword?: string;
  ownerPassword: string;
  userPermissions: PdfPermission[];
} | null {
  if (!security) return null;
  const userPassword = security.userPassword ?? '';
  const allowPrinting = security.allowPrinting !== false;
  const allowCopying = security.allowCopying !== false;
  // Nothing to protect: no password and nothing withheld.
  if (!userPassword && allowPrinting && allowCopying) return null;
  const userPermissions: PdfPermission[] = [];
  if (allowPrinting) userPermissions.push('print');
  if (allowCopying) userPermissions.push('copy');
  return {
    ...(userPassword ? { userPassword } : {}),
    ownerPassword: security.ownerPassword || randomOwnerPassword(),
    userPermissions,
  };
}
