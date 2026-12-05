/**
 * Exporting several of a project's scripts at once: one format chosen for all
 * of them, each laid out by its own saved settings (utils/savedScriptExport),
 * saved together in one ZIP with a unique name per script.
 *
 * A script that cannot be read or exported is left out and named, rather than
 * stopping the others: an archive of seven episodes is still worth having
 * when the eighth will not open.
 */
import JSZip from 'jszip';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { exportSavedScript, uniqueFileNames, SAVED_EXPORT_EXTENSIONS, type SavedExportFormat, type SavedScriptFile } from './savedScriptExport';

export interface BatchExportResult {
  zip: Uint8Array;
  /** The scripts left out, with why. */
  failed: Array<{ id: string; title: string; error: string }>;
  /** What the exporter noted about the scripts it wrote. */
  warnings: string[];
  written: number;
}

export interface BatchExportDeps {
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  exportScript?: (meta: ScriptMeta, saved: Record<string, unknown>, format: SavedExportFormat) => Promise<SavedScriptFile>;
  /** Told after each script, for a progress line. */
  onProgress?: (done: number, total: number) => void;
}

export async function batchExport(
  scripts: ScriptMeta[],
  format: SavedExportFormat,
  { readScript, exportScript = exportSavedScript, onProgress }: BatchExportDeps,
): Promise<BatchExportResult> {
  const names = uniqueFileNames(scripts.map((s) => s.title), SAVED_EXPORT_EXTENSIONS[format]);
  const zip = new JSZip();
  const failed: BatchExportResult['failed'] = [];
  const warnings: string[] = [];
  let written = 0;
  for (const [i, meta] of scripts.entries()) {
    try {
      const response = await readScript(meta.id);
      const file = await exportScript(response.meta ?? meta, response.content ?? { type: 'doc', content: [] }, format);
      zip.file(names[i], file.data);
      if (file.warning) warnings.push(`${meta.title}: ${file.warning}`);
      written++;
    } catch (err) {
      console.error('[batch export] could not export', meta.title, err);
      failed.push({ id: meta.id, title: meta.title, error: err instanceof Error ? err.message : String(err) });
    }
    onProgress?.(i + 1, scripts.length);
  }
  return { zip: await zip.generateAsync({ type: 'uint8array' }), failed, warnings, written };
}

/** The archive's name: the project and the format ("Season Two - PDF.zip"). */
export function batchExportName(projectName: string, format: SavedExportFormat, sanitize: (s: string) => string): string {
  // i18n-ignore: written to disk, as the project export names its archive
  const label = format === 'pdf' ? 'PDF' : format === 'fdx' ? 'Final Draft' : 'OpenDraft';
  return `${sanitize(projectName || 'Project')} - ${label}.zip`;
}
