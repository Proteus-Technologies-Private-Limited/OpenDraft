/**
 * Exporting several of a project's scripts at once: in one or more formats,
 * each laid out by its own saved settings (utils/savedScriptExport), a PDF
 * optionally as a reading copy or watermarked, saved together in one ZIP with
 * a unique name per script and format.
 *
 * A script that cannot be read or exported is left out and named, rather than
 * stopping the others: an archive of seven episodes is still worth having
 * when the eighth will not open.
 */
import JSZip from 'jszip';
import type { ScriptMeta, ScriptResponse } from '../services/api';
import { exportSavedScript, uniqueFileNames, SAVED_EXPORT_EXTENSIONS, SAVED_EXPORT_LABELS, type SavedExportFormat } from './savedScriptExport';
import { effectiveChoice, type ExportChoice } from './exportPresets';

export interface BatchExportFailure {
  id: string;
  title: string;
  /** The format that failed; absent when the script could not be read at all. */
  format?: SavedExportFormat;
  error: string;
}

export interface BatchExportResult {
  zip: Uint8Array;
  /** What was left out, with why. */
  failed: BatchExportFailure[];
  /** What the exporter noted about the scripts it wrote. */
  warnings: string[];
  /** What was left out of them by choice. */
  notices: string[];
  /** Files written. */
  written: number;
}

export interface BatchExportDeps {
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  exportScript?: typeof exportSavedScript;
  /** Told after each script, for a progress line. */
  onProgress?: (done: number, total: number) => void;
}

/** Each script read once and written in every chosen format. */
export async function batchExport(
  scripts: ScriptMeta[],
  choice: ExportChoice,
  { readScript, exportScript = exportSavedScript, onProgress }: BatchExportDeps,
): Promise<BatchExportResult> {
  const { formats, readingCopy, watermark } = effectiveChoice(choice);
  const names = new Map(formats.map((f) => [f, uniqueFileNames(scripts.map((s) => s.title), SAVED_EXPORT_EXTENSIONS[f])]));
  const zip = new JSZip();
  const failed: BatchExportFailure[] = [];
  const warnings: string[] = [];
  const notices: string[] = [];
  let written = 0;
  for (const [i, meta] of scripts.entries()) {
    const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
    let response: ScriptResponse | null = null;
    try {
      response = await readScript(meta.id);
    } catch (err) {
      console.error('[batch export] could not read', meta.title, err);
      failed.push({ id: meta.id, title: meta.title, error: message(err) });
    }
    for (const format of response ? formats : []) {
      try {
        const file = await exportScript(response!.meta ?? meta, response!.content ?? { type: 'doc', content: [] }, format, { readingCopy, watermark });
        zip.file(names.get(format)![i], file.data);
        if (file.warning) warnings.push(`${meta.title}: ${file.warning}`);
        if (file.notice) notices.push(`${meta.title}: ${file.notice}`);
        written++;
      } catch (err) {
        console.error('[batch export] could not export', meta.title, format, err);
        failed.push({ id: meta.id, title: meta.title, format, error: message(err) });
      }
    }
    onProgress?.(i + 1, scripts.length);
  }
  return { zip: await zip.generateAsync({ type: 'uint8array' }), failed, warnings, notices, written };
}

/**
 * The archive's name: the project, the format ("Season Two - PDF.zip") or
 * "Scripts" for several, and whose copy it is when everything in it is a
 * watermarked PDF — beside a Final Draft or OpenDraft file, which is written
 * whole, the archive is not a copy for one reader.
 */
export function batchExportName(projectName: string, choice: ExportChoice, sanitize: (s: string) => string): string {
  const { formats, watermark } = effectiveChoice(choice);
  // i18n-ignore: written to disk, as the project export names its archive
  const label = formats.length === 1 ? SAVED_EXPORT_LABELS[formats[0]] : 'Scripts';
  // i18n-ignore: written to disk
  const forReader = watermark && formats.length === 1;
  return `${[sanitize(projectName || 'Project'), label, ...(forReader ? [sanitize(watermark)] : [])].join(' - ')}.zip`;
}
