/**
 * File → Versions → Compare with File: a draft that came back from someone
 * else — Final Draft, Fountain, Word, PDF, any format Import reads — set
 * against the open script in the side-by-side diff (ScriptDiffView). The open
 * script is the older side, so what the file adds, cuts and rewrites shows as
 * additions, deletions and rewrites.
 *
 * The file is only read, never opened: nothing in the editor or its stores
 * changes.
 *
 * Title pages are left out of both sides: each app lays one out its own way,
 * and a script with none would show every line of the file's as added.
 */
import type { JSONContent } from '@tiptap/react';
import { parseScreenplayImport } from './importScreenplay';
import { withoutSuggestionsJSON } from '../editor/suggestions';

export interface FileComparison {
  name: string;
  mine: JSONContent;
  theirs: JSONContent;
  /** What the importer could not carry over from the file, as Import reports it. */
  warnings: string[];
}

const scriptBody = (doc: JSONContent): JSONContent => ({
  ...doc,
  content: (doc.content ?? []).filter((node) => node.type !== 'titlePage'),
});

export async function compareWithFile(name: string, data: string | ArrayBuffer, script: JSONContent): Promise<FileComparison> {
  const imported = await parseScreenplayImport(name, data, { hydrateStores: false, reviewPurpose: 'compare' });
  // As it prints: a collaborator's pending suggestions are not the script's yet.
  return { name, mine: scriptBody(withoutSuggestionsJSON(script)), theirs: scriptBody(imported.doc), warnings: imported.warnings };
}
