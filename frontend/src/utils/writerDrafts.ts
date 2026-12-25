/** Which drafts the Writer Contributions report compares and who wrote each,
 *  remembered on this device for each script. */

export type DraftKindRef = 'version' | 'draft' | 'script';

export interface WriterDraft {
  /** A check-in's hash, a draft of the script (utils/draftTree), or another script of the project. */
  kind: DraftKindRef;
  id: string;
  name: string;
  writer: string;
}

export interface WriterDrafts {
  /** Oldest first. */
  drafts: WriterDraft[];
  /** Who wrote what is new in the script now. */
  writer: string;
}

/** Tells one draft from another, whatever it is called. */
export const refOf = (draft: Pick<WriterDraft, 'kind' | 'id'>) => `${draft.kind}:${draft.id}`;

const STORAGE_KEY = 'opendraft:writerDrafts';
const KINDS: ReadonlySet<unknown> = new Set<DraftKindRef>(['version', 'draft', 'script']);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

function readAll(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function loadWriterDrafts(scriptId: string | null): WriterDrafts {
  const saved = scriptId ? readAll()[scriptId] as Partial<WriterDrafts> | undefined : undefined;
  return {
    writer: text(saved?.writer),
    drafts: (Array.isArray(saved?.drafts) ? saved.drafts : []).flatMap((d: Partial<WriterDraft> | null) => (
      d && KINDS.has(d.kind) && text(d.id) ? [{ kind: d.kind!, id: text(d.id), name: text(d.name), writer: text(d.writer) }] : [])),
  };
}

export function saveWriterDrafts(scriptId: string | null, value: WriterDrafts): void {
  if (!scriptId) return;
  try {
    const all = readAll();
    if (value.drafts.length || value.writer) all[scriptId] = value;
    else delete all[scriptId];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the choices last as long as the dialog.
  }
}
