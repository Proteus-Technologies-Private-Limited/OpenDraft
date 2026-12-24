/**
 * The draft tree: every draft and pass of a script, kept inside the script.
 *
 * One draft is always the current one, and its text is the document in the
 * editor, so printing, exports, reports and page counts see exactly one draft
 * without knowing the others exist. The rest are stored as the document's
 * top-level blocks, attributes and marks included.
 *
 * Drafts of one script are mostly the same lines, so a line is stored once
 * (`_draftBlocks`, keyed by a hash of its content) and each draft is a list of
 * keys. A tenth draft costs its changed lines, not another whole script.
 *
 * The current draft's own record keeps the text it had when it was last put
 * away. It is out of date while the draft is being written and is never shown,
 * but it means that no merge of two copies can leave a draft with no text.
 *
 * Saved as three keys beside the document (utils/saveContent): `_drafts`,
 * `_draftBlocks` and `_currentDraft`. Script merges (utils/scriptMerge) go
 * draft by draft, and never drop a line either side still holds.
 */
import type { JSONContent } from '@tiptap/core';
import { sha256Hex } from './sha256';
import { uuid } from './uuid';

export const DRAFTS_KEY = '_drafts';
export const DRAFT_BLOCKS_KEY = '_draftBlocks';
export const CURRENT_DRAFT_KEY = '_currentDraft';

/** A pass is work within a draft (a dialogue pass, a polish) and sits under it. */
export type DraftKind = 'draft' | 'pass';

export interface ScriptDraft {
  id: string;
  /** The draft this one was started from; null for the first. */
  parentId: string | null;
  kind: DraftKind;
  name: string;
  createdAt: string;
  /** Keys into the tree's blocks, in reading order. */
  blocks: string[];
}

export interface DraftTree {
  currentId: string;
  drafts: ScriptDraft[];
  blocks: Record<string, JSONContent>;
}

const blockKey = (block: JSONContent) => sha256Hex(JSON.stringify(block)).slice(0, 20);

/** `tree` with draft `id` holding `doc`'s text, and no lines that no draft uses. */
function withText(tree: DraftTree, id: string, doc: JSONContent): DraftTree {
  const added: Record<string, JSONContent> = {};
  const keys = (doc.content ?? []).map((block) => {
    const key = blockKey(block);
    added[key] = block;
    return key;
  });
  const drafts = tree.drafts.map((d) => (d.id === id ? { ...d, blocks: keys } : d));
  return pruned({ ...tree, drafts, blocks: { ...tree.blocks, ...added } });
}

function pruned(tree: DraftTree): DraftTree {
  const blocks: Record<string, JSONContent> = {};
  for (const draft of tree.drafts) for (const key of draft.blocks) blocks[key] = tree.blocks[key];
  return { ...tree, blocks };
}

/** The tree of a script that has none yet: the script itself, as its first draft. */
export function firstDraft(doc: JSONContent, name: string, now = new Date().toISOString()): DraftTree {
  const id = uuid();
  const draft: ScriptDraft = { id, parentId: null, kind: 'draft', name, createdAt: now, blocks: [] };
  return withText({ currentId: id, drafts: [draft], blocks: {} }, id, doc);
}

export function findDraft(tree: DraftTree, id: string | null): ScriptDraft | undefined {
  return tree.drafts.find((d) => d.id === id);
}

/** A draft's text. The current draft's is the document being edited. */
export function draftText(tree: DraftTree, id: string, live: JSONContent): JSONContent {
  if (id === tree.currentId) return live;
  return { type: 'doc', content: (findDraft(tree, id)?.blocks ?? []).map((key) => tree.blocks[key]) };
}

/** Put the current draft away with the text it has now, and make `id` current. */
export function switchDraft(tree: DraftTree, id: string, live: JSONContent): DraftTree {
  if (id === tree.currentId || !findDraft(tree, id)) return tree;
  return { ...withText(tree, tree.currentId, live), currentId: id };
}

/** Start a draft or pass from `fromId`'s text, and make it current. */
export function startDraft(
  tree: DraftTree, fromId: string, kind: DraftKind, name: string, live: JSONContent, now = new Date().toISOString(),
): DraftTree {
  const kept = withText(tree, tree.currentId, live);
  const from = findDraft(kept, fromId);
  if (!from) return tree;
  const draft: ScriptDraft = {
    id: uuid(), parentId: fromId, kind, name, createdAt: now, blocks: from.blocks,
  };
  return { ...kept, drafts: [...kept.drafts, draft], currentId: draft.id };
}

export function renameDraft(tree: DraftTree, id: string, name: string): DraftTree {
  return { ...tree, drafts: tree.drafts.map((d) => (d.id === id ? { ...d, name } : d)) };
}

/** Remove a draft. What was started from it hangs from its own parent instead.
 *  The current draft is the script, and cannot be removed. */
export function deleteDraft(tree: DraftTree, id: string): DraftTree {
  const gone = findDraft(tree, id);
  if (!gone || id === tree.currentId) return tree;
  return pruned({
    ...tree,
    drafts: tree.drafts
      .filter((d) => d.id !== id)
      .map((d) => (d.parentId === id ? { ...d, parentId: gone.parentId } : d)),
  });
}

/** The number for the next draft or pass: one more than there are of its kind. */
export function nextNumber(tree: DraftTree, kind: DraftKind): number {
  return tree.drafts.filter((d) => d.kind === kind).length + 1;
}

export interface DraftRow {
  draft: ScriptDraft;
  depth: number;
}

/**
 * The tree in display order. Passes sit under their draft. The first draft
 * started from another carries on at the same level, so a script that only
 * ever moves forward reads as a plain list; any further draft started from the
 * same one is a branch, and is indented.
 */
export function draftRows(tree: DraftTree): DraftRow[] {
  const known = new Set(tree.drafts.map((d) => d.id));
  const children = new Map<string | null, ScriptDraft[]>();
  for (const draft of [...tree.drafts].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const parent = draft.parentId && known.has(draft.parentId) ? draft.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), draft]);
  }
  const rows: DraftRow[] = [];
  const placed = new Set<string>();

  /** A draft and its passes; returns the drafts started from any of them. */
  const group = (draft: ScriptDraft, depth: number): ScriptDraft[] => {
    if (placed.has(draft.id)) return [];
    placed.add(draft.id);
    rows.push({ draft, depth });
    const next: ScriptDraft[] = [];
    let chained = false;
    for (const child of children.get(draft.id) ?? []) {
      if (child.kind === 'draft') { next.push(child); continue; }
      // A pass on a pass follows it; a second one beside it is a branch.
      next.push(...group(child, draft.kind === 'pass' && !chained ? depth : depth + 1));
      chained = true;
    }
    return next;
  };
  const line = (start: ScriptDraft, depth: number) => {
    let draft: ScriptDraft | undefined = start;
    while (draft) {
      const [onward, ...branches]: ScriptDraft[] = group(draft, depth)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      for (const branch of branches) line(branch, depth + 1);
      draft = onward;
    }
  };
  for (const root of children.get(null) ?? []) line(root, 0);
  // A loop of parents, from a hand-edited file: still list every draft.
  for (const draft of tree.drafts) if (!placed.has(draft.id)) line(draft, 0);
  return rows;
}

// ── In and out of the saved script ─────────────────────────────────────────

/** The keys a save adds for the tree: none until the script has one. */
export function draftTreeMetadata(tree: DraftTree | null): Record<string, unknown> {
  if (!tree) return {};
  return { [DRAFTS_KEY]: tree.drafts, [DRAFT_BLOCKS_KEY]: tree.blocks, [CURRENT_DRAFT_KEY]: tree.currentId };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The tree in a saved script, or null. Whatever is not a draft is left out. */
export function readDraftTree(content: unknown): DraftTree | null {
  if (!isRecord(content) || !Array.isArray(content[DRAFTS_KEY])) return null;
  const blocks: Record<string, JSONContent> = {};
  if (isRecord(content[DRAFT_BLOCKS_KEY])) {
    for (const [key, block] of Object.entries(content[DRAFT_BLOCKS_KEY])) {
      if (isRecord(block) && typeof block.type === 'string') blocks[key] = block as JSONContent;
    }
  }
  const drafts: ScriptDraft[] = [];
  const seen = new Set<string>();
  for (const item of content[DRAFTS_KEY]) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    drafts.push({
      id: item.id,
      parentId: text(item.parentId) || null,
      kind: item.kind === 'pass' ? 'pass' : 'draft',
      name: text(item.name),
      createdAt: text(item.createdAt),
      blocks: (Array.isArray(item.blocks) ? item.blocks : []).filter((key): key is string => typeof key === 'string' && key in blocks),
    });
  }
  if (!drafts.length) return null;
  const currentId = text(content[CURRENT_DRAFT_KEY]) || uuid();
  // The document belongs to a draft whose record is gone: list it again, so
  // switching away puts its text somewhere of its own.
  if (!seen.has(currentId)) {
    drafts.push({ id: currentId, parentId: null, kind: 'draft', name: '', createdAt: new Date().toISOString(), blocks: [] });
  }
  return { currentId, drafts, blocks };
}

/** Every line the stored drafts of a saved script hold, for finding the
 *  pictures in them. */
export function storedDraftBlocks(content: unknown): JSONContent[] {
  if (!isRecord(content) || !isRecord(content[DRAFT_BLOCKS_KEY])) return [];
  return Object.values(content[DRAFT_BLOCKS_KEY]) as JSONContent[];
}

// ── Merging two copies ─────────────────────────────────────────────────────

type Script = Record<string, unknown>;

const liveOf = (script: Script): JSONContent => ({ type: 'doc', content: (script.content as JSONContent[] | undefined) ?? [] });

/** A copy of the script with draft `id` as its document and every other draft put away as it stands. */
function withDraftOpen(script: Script, tree: DraftTree, id: string, storedAs: string[]): Script {
  const live = liveOf(script);
  const next = switchDraft(tree, id, live);
  // The open draft's own record is out of date by design; the same in every
  // copy, it is no difference between them.
  const drafts = next.drafts.map((d) => (d.id === id ? { ...d, blocks: storedAs } : d));
  return { ...script, content: draftText(tree, id, live).content, ...draftTreeMetadata({ ...next, drafts }) };
}

export interface AlignedDrafts {
  base: Script | null;
  device: Script;
  cloud: Script;
  /** The draft the device has open, to open again once merged. */
  open: string;
}

/**
 * Two copies of a script with different drafts open hold different texts as
 * their document, and merging those line by line would write one draft's
 * changes into another. This opens the same draft in every copy first, so each
 * draft is merged with itself. Null when there is nothing to do.
 */
export function alignDrafts(base: Script | null, device: Script, cloud: Script): AlignedDrafts | null {
  const deviceTree = readDraftTree(device);
  let cloudTree = readDraftTree(cloud);
  const started = deviceTree ?? cloudTree;
  if (!started) return null;
  // A copy from before the script had drafts is its first draft.
  const first = started.drafts[0];
  const asFirst: DraftTree = { currentId: first.id, drafts: [{ ...first, blocks: [] }], blocks: {} };
  const baseTree = base && (readDraftTree(base) ?? asFirst);
  if (base && !readDraftTree(base) && deviceTree && cloudTree) {
    // Both sides started drafts of the same script: its first draft is one draft.
    const theirs = cloudTree.drafts[0].id;
    const ours = (id: string) => (id === theirs ? first.id : id);
    cloudTree = {
      ...cloudTree,
      currentId: ours(cloudTree.currentId),
      drafts: cloudTree.drafts.map((d) => ({ ...d, id: ours(d.id), parentId: d.parentId && ours(d.parentId) })),
    };
  }
  const trees = { device: deviceTree ?? asFirst, cloud: cloudTree ?? asFirst };
  const all = [trees.device, trees.cloud, ...(baseTree ? [baseTree] : [])];
  if (all.every((tree) => tree.currentId === trees.device.currentId)) return null;
  const id = all.map((tree) => tree.currentId).find((candidate) => all.every((tree) => findDraft(tree, candidate)));
  if (!id) return null;
  const storedAs = findDraft(trees.device, id)!.blocks;
  return {
    base: base && baseTree && withDraftOpen(base, baseTree, id, storedAs),
    device: withDraftOpen(device, trees.device, id, storedAs),
    cloud: withDraftOpen(cloud, trees.cloud, id, storedAs),
    open: trees.device.currentId,
  };
}

/** A merged script with draft `id` open, if it still has it. */
export function openDraftIn(script: Script, id: string): Script {
  const tree = readDraftTree(script);
  if (!tree || !findDraft(tree, id) || tree.currentId === id) return script;
  const live = liveOf(script);
  return { ...script, content: draftText(tree, id, live).content, ...draftTreeMetadata(switchDraft(tree, id, live)) };
}
