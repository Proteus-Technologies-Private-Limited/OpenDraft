/** The format a saved script names, read from its content without opening it (stores/formattingTemplateStore). */
import type { ScriptMeta } from '../services/api';

/**
 * The format id a saved script names, and its snapshot read: `_templateId`,
 * or for a script saved before that field existed, the snapshot's own id.
 */
export function savedTemplateId(value: unknown, snapshot: unknown): { id: string | null; payload: unknown } {
  let payload = snapshot;
  if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
  const legacyId = value === undefined && payload && typeof payload === 'object' && 'id' in payload ? (payload as { id: unknown }).id : null;
  const selected = value ?? legacyId;
  return { id: typeof selected === 'string' && selected ? selected : null, payload };
}

/** What a script list says about each script's format, kept beside the script so that no list has to open one. */
export function scriptFormatMeta(content: unknown): Required<Pick<ScriptMeta, 'template_id' | 'template_for_series'>> {
  const saved = (content && typeof content === 'object' ? content : {}) as Record<string, unknown>;
  const { id, payload } = savedTemplateId(saved._templateId, saved._templateSnapshot);
  return { template_id: id, template_for_series: (payload as { forSeries?: unknown } | null | undefined)?.forSeries === true };
}
