/**
 * Export presets: a project's Export Scripts… choices kept under a name —
 * "PDF (reading copy, for Bright Lane) + Final Draft" — to run again in one
 * click. Kept on this device, like macros, for any project.
 */
import { SAVED_EXPORT_FORMATS, SAVED_EXPORT_LABELS, type SavedExportFormat } from './savedExportFormats';
import { t } from '../i18n';

/** What an export writes: its formats, and for a PDF how it is printed. */
export interface ExportChoice {
  formats: SavedExportFormat[];
  readingCopy: boolean;
  watermark: string;
}

export interface ExportPreset extends ExportChoice {
  id: string;
  name: string;
}

export const DEFAULT_EXPORT_CHOICE: ExportChoice = { formats: ['pdf'], readingCopy: false, watermark: '' };

/** The PDF options count only when a PDF is written. */
export function effectiveChoice(choice: ExportChoice): ExportChoice {
  const formats = SAVED_EXPORT_FORMATS.filter((f) => choice.formats.includes(f));
  const pdf = formats.includes('pdf');
  return { formats, readingCopy: pdf && choice.readingCopy, watermark: pdf ? choice.watermark.trim() : '' };
}

/**
 * A name that says what the preset writes, to start from. The PDF options are
 * the PDF's alone, so beside another format they are named with it:
 * "PDF (reading copy, for Bright Lane) + Final Draft".
 */
export function describeChoice(choice: ExportChoice): string {
  const { formats, readingCopy, watermark } = effectiveChoice(choice);
  const pdfOptions = [
    ...(readingCopy ? [t('projects:batchExport.preset.readingCopy')] : []),
    ...(watermark ? [t('projects:batchExport.preset.forRecipient', { name: watermark })] : []),
  ];
  if (formats.length === 1) return [SAVED_EXPORT_LABELS[formats[0]], ...pdfOptions].join(', ');
  return formats
    .map((f) => (f === 'pdf' && pdfOptions.length ? `${SAVED_EXPORT_LABELS.pdf} (${pdfOptions.join(', ')})` : SAVED_EXPORT_LABELS[f]))
    .join(' + ');
}

export function choiceOf(preset: ExportPreset): ExportChoice {
  return { formats: preset.formats, readingCopy: preset.readingCopy, watermark: preset.watermark };
}

/** Presets as stored, kept only where they still make sense. */
export function normalizeExportPresets(raw: unknown): ExportPreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ExportPreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const id = typeof p.id === 'string' ? p.id : '';
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const formats = Array.isArray(p.formats)
      ? SAVED_EXPORT_FORMATS.filter((f) => (p.formats as unknown[]).includes(f))
      : [];
    if (!id || !name || formats.length === 0 || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      ...effectiveChoice({ formats, readingCopy: p.readingCopy === true, watermark: typeof p.watermark === 'string' ? p.watermark : '' }),
    });
  }
  return out;
}
