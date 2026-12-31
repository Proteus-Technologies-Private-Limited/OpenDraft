/**
 * Renaming a character or a location in every script of a project.
 *
 * The project's scripts are saved documents, not open editors, so the rename
 * works on their saved JSON — rewriting only the text nodes it changes, each
 * keeping its marks, and leaving every node and attribute it does not
 * understand exactly as it was. Where the name is found follows the editor's
 * own rename (editor/characterRename): a character's cues are always renamed,
 * keeping their extensions; a location's scene headings are renamed when the
 * heading names that location; any other place the name appears is only
 * offered, since a name can also be an ordinary word.
 *
 * Renaming a character also renames it in each scene's details, each shot's
 * costume choice, and the script's profiles, relationships and cast tags, as
 * the editor does — in a script where every one of its cues is renamed, so
 * the details never move to a name the script does not use.
 *
 * In a script with Revision Mode on, the new text is marked in its revision
 * colour, as the editor marks a rename.
 */
import type { JSONContent } from '@tiptap/react';
import { characterNameInBlock, isAllLower, wholeWordMatches } from '../editor/characterRename';
import { renameCharacterData, type CharacterData } from '../stores/editorStore';
import { renamedCharacterAttr } from './sceneDetails';
import { normalizeBudget, renameInBudget } from './budget';
import { normalizeLineNotes, renameInLineNotes } from './lineNotes';
import { normalizeShootLog, renameInShootLog } from './shootLog';
import { normalizeScheduleBaseline, renameInBaseline } from './scheduleBaseline';
import { sceneSnapshots } from './sceneSnapshots';
import { savedReportInput } from './savedReportInput';
import { normalizePromptBook, renameInPromptBook } from './promptBook';
import { characterFieldIds, normalizeSceneFieldSetup } from './sceneStatus';
import { locationNamed, normalizeLocationName, parseLocationFromHeading } from './locationData';
import type { LocationEntry } from '../services/api';
import { characterKey } from './nodeText';
import { readRevisionState } from './revisionState';
import { REVISION_ATTR, REVISION_CARRIER } from '../editor/revisionMarks';
import { normalizePluginData } from './pluginData';
import { STORY_BIBLE_KEY, readStoryBible, renameBibleCharacter, storyBibleValue } from './storyBible';

export type RenameKind = 'character' | 'location';

export interface RenameChange {
  /** Stable within one script's content: the block's path and the offset in it. */
  id: string;
  /** A cue or a heading is renamed with the rest; a mention is offered. */
  kind: 'cue' | 'heading' | 'mention';
  text: string;
  replacement: string;
  blockType: string;
  /** The block on one line, for showing the change in context. */
  context: string;
  contextOffset: number;
}

interface TextBlock {
  node: JSONContent;
  path: number[];
  text: string;
}

/**
 * A block's inline content as text in which every non-text inline node (a
 * hard break, an image, a footnote marker) takes one character, as the
 * editor's rename reads a block, so offsets line up with its children.
 */
function inlineText(node: JSONContent): string {
  return (node.content ?? []).map((child) => (
    child.type === 'text' ? child.text ?? '' : child.type === 'hardBreak' ? '\n' : '￼'
  )).join('');
}

/** Every block holding text, with where it sits in the document. */
function textBlocks(doc: JSONContent): TextBlock[] {
  const out: TextBlock[] = [];
  const walk = (node: JSONContent, path: number[]) => {
    const children = node.content ?? [];
    if (children.some((c) => c.type === 'text')) {
      out.push({ node, path, text: inlineText(node) });
      return;
    }
    children.forEach((child, i) => walk(child, [...path, i]));
  };
  walk(doc, []);
  return out;
}

const sameLocation = (a: string, b: string) => normalizeLocationName(a) === normalizeLocationName(b);

/** Where `oldName` would change to `newName` in one script. */
export function findRenameChanges(doc: JSONContent, kind: RenameKind, oldName: string, newName: string): RenameChange[] {
  const changes: RenameChange[] = [];
  const key = kind === 'character' ? characterKey(oldName) : normalizeLocationName(oldName);
  if (!key || !newName.trim()) return changes;
  for (const block of textBlocks(doc)) {
    const type = block.node.type ?? '';
    let found: Array<{ at: number; end: number; text: string; replacement: string; kind: RenameChange['kind'] }>;
    if (kind === 'character') {
      found = characterNameInBlock(type, block.text, key, newName).matches;
    } else {
      const all = wholeWordMatches(block.text, key, newName);
      if (type === 'sceneHeading' && sameLocation(parseLocationFromHeading(block.text), key)) {
        found = all.slice(0, 1).map((m) => ({ ...m, kind: 'heading' }));
      } else {
        found = type === 'character' ? [] : all.filter((m) => !isAllLower(m.text)).map((m) => ({ ...m, kind: 'mention' }));
      }
    }
    const context = block.text.replace(/[\n￼]/g, ' ');
    for (const m of found) {
      changes.push({
        id: `${block.path.join('.')}:${m.at}`, kind: m.kind, text: m.text, replacement: m.replacement,
        blockType: type, context, contextOffset: m.at,
      });
    }
  }
  return changes;
}

/**
 * A block's children with each range replaced, the new text keeping the
 * marks of the text it starts in. Ranges hold only letters and spaces, so
 * they never cross an inline node.
 */
export function rewriteInline(
  children: JSONContent[],
  ranges: Array<{ at: number; end: number; replacement: string }>,
  revision: string | null = null,
): JSONContent[] {
  const sorted = [...ranges].sort((a, b) => a.at - b.at);
  const out: JSONContent[] = [];
  const replaced = (child: JSONContent, text: string): JSONContent => {
    if (!revision) return { ...child, text };
    const marks = child.marks ?? [];
    const style = marks.find((m) => m.type === REVISION_CARRIER);
    const others = marks.filter((m) => m !== style);
    return { ...child, text, marks: [...others, { type: REVISION_CARRIER, attrs: { ...(style?.attrs ?? {}), [REVISION_ATTR]: revision } }] };
  };
  const piece = (text: string, child: JSONContent) => {
    if (text) out.push({ ...child, text });
  };
  let pos = 0;
  let r = 0;
  for (const child of children) {
    if (child.type !== 'text') {
      out.push(child);
      pos += 1;
      continue;
    }
    const text = child.text ?? '';
    const start = pos;
    let cursor = 0;
    // A range begun in an earlier text node runs on into this one: its
    // replacement is already out, so the text it covers here is dropped.
    if (r < sorted.length && sorted[r].at < start) {
      const end = sorted[r].end - start;
      if (end >= text.length) {
        if (end === text.length) r++;
        pos += text.length;
        continue;
      }
      cursor = end;
      r++;
    }
    while (r < sorted.length && sorted[r].at < start + text.length) {
      const range = sorted[r];
      piece(text.slice(cursor, range.at - start), child);
      out.push(replaced(child, range.replacement));
      if (range.end <= start + text.length) {
        cursor = range.end - start;
        r++;
      } else {
        cursor = text.length;
        break;
      }
    }
    piece(text.slice(cursor), child);
    pos += text.length;
  }
  // Join neighbouring text with the same marks, as the editor keeps it.
  return out.reduce<JSONContent[]>((joined, node) => {
    const last = joined[joined.length - 1];
    if (last?.type === 'text' && node.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])) {
      joined[joined.length - 1] = { ...last, text: (last.text ?? '') + (node.text ?? '') };
    } else {
      joined.push(node);
    }
    return joined;
  }, []);
}

function parsed<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    try { return JSON.parse(value) as T; } catch { return fallback; }
  }
  return (value as T) ?? fallback;
}

/** A node at `path` in a copy-on-write tree: each step copied on the way down. */
function cloneTo(root: JSONContent, path: number[]): JSONContent {
  let node = root;
  for (const i of path) {
    const content = [...(node.content ?? [])];
    content[i] = { ...content[i] };
    node.content = content;
    node = content[i];
  }
  return node;
}

/**
 * Whether a script's character details follow the rename: only when every
 * cue is renamed, or the script would keep cues for a name whose profile,
 * relationships and tags had moved away.
 */
export function renamesCharacterData(changes: readonly RenameChange[], chosen: ReadonlySet<string>): boolean {
  return changes.every((c) => c.kind !== 'cue' || chosen.has(c.id));
}

/**
 * The character's details renamed in `next` (a copy of `content` whose tree
 * is copied as it is written to): scene details and shot costumes wherever
 * they are, and the profiles, relationships and cast tags. How many changed.
 */
function renameCharacterDetails(content: Record<string, unknown>, next: Record<string, unknown>, from: string, to: string): number {
  const root = next as JSONContent;
  let changed = 0;
  const characterFields = characterFieldIds(normalizeSceneFieldSetup(content._sceneFields));
  const walk = (node: JSONContent, path: number[]) => {
    const update = renamedCharacterAttr(node.type ?? '', node.attrs, from, to, characterFields);
    if (update) {
      const copy = cloneTo(root, path);
      copy.attrs = { ...copy.attrs, [update.attr]: update.value };
      changed++;
    }
    (node.content ?? []).forEach((child, i) => walk(child, [...path, i]));
  };
  walk(content as JSONContent, []);
  const data: CharacterData = {
    characterProfiles: parsed(content._characterProfiles, []),
    characterRelationships: parsed(content._characterRelationships, []),
    tags: parsed(content._tags, []),
  };
  const renamed = renameCharacterData(data, from, to);
  const keys = { characterProfiles: '_characterProfiles', characterRelationships: '_characterRelationships', tags: '_tags' } as const;
  for (const [field, saved] of Object.entries(keys) as Array<[keyof CharacterData, string]>) {
    if (JSON.stringify(renamed[field]) !== JSON.stringify(data[field])) {
      next[saved] = renamed[field];
      changed++;
    }
  }
  const budget = normalizeBudget(content._budget);
  const renamedBudget = renameInBudget(budget, from, to);
  if (renamedBudget !== budget) {
    next._budget = renamedBudget;
    changed++;
  }
  const shootLog = normalizeShootLog(content._shootLog);
  const renamedLog = renameInShootLog(shootLog, from, to);
  if (renamedLog !== shootLog) {
    next._shootLog = renamedLog;
    changed++;
  }
  const promptBook = normalizePromptBook(content._promptBook);
  const renamedBook = renameInPromptBook(promptBook, from, to);
  if (renamedBook !== promptBook) {
    next._promptBook = renamedBook;
    changed++;
  }
  const lineNotes = normalizeLineNotes(content._lineNotes);
  const renamedNotes = renameInLineNotes(lineNotes, from, to);
  if (renamedNotes !== lineNotes) {
    next._lineNotes = renamedNotes;
    changed++;
  }
  // The Story Bible's links to the character follow it, as a rename in the open script does.
  const plugins = normalizePluginData(content._pluginData);
  if (plugins[STORY_BIBLE_KEY] !== undefined) {
    const before = readStoryBible(plugins[STORY_BIBLE_KEY]);
    const after = renameBibleCharacter(before, from, to);
    if (after !== before) {
      next._pluginData = { ...plugins, [STORY_BIBLE_KEY]: storyBibleValue(after) };
      changed++;
    }
  }
  return changed;
}

/** How many of a script's character details a rename would change, its text aside. */
export function characterDetailChanges(content: Record<string, unknown>, oldName: string, newName: string): number {
  const from = characterKey(oldName);
  const to = characterKey(newName);
  return from && to && from !== to ? renameCharacterDetails(content, { ...content }, from, to) : 0;
}

/**
 * The script's content with the chosen changes made. Returns the new content
 * and how many places changed; the content comes back unchanged (the same
 * object) when nothing did.
 */
export function applyRenameChanges(
  content: Record<string, unknown>,
  kind: RenameKind,
  oldName: string,
  newName: string,
  chosen: ReadonlySet<string>,
): { content: Record<string, unknown>; changed: number } {
  const doc = content as JSONContent;
  const all = findRenameChanges(doc, kind, oldName, newName);
  const changes = all.filter((c) => chosen.has(c.id));
  const next: Record<string, unknown> = { ...content };
  const root = next as JSONContent;
  const revisions = readRevisionState(content);
  const revision = revisions.revisionMode ? revisions.revisionColor : null;
  let changed = 0;

  const byBlock = new Map<string, Array<{ at: number; end: number; replacement: string }>>();
  for (const c of changes) {
    const [path, at] = c.id.split(':');
    const list = byBlock.get(path) ?? [];
    list.push({ at: Number(at), end: Number(at) + c.text.length, replacement: c.replacement });
    byBlock.set(path, list);
  }
  for (const [path, ranges] of byBlock) {
    const node = cloneTo(root, path ? path.split('.').map(Number) : []);
    node.content = rewriteInline(node.content ?? [], ranges, revision);
    changed += ranges.length;
  }

  if (kind === 'character' && renamesCharacterData(all, chosen)) {
    const from = characterKey(oldName);
    const to = characterKey(newName);
    if (from && to && from !== to) {
      changed += renameCharacterDetails(content, next, from, to);
      const baseline = changed ? normalizeScheduleBaseline(content._scheduleBaseline) : null;
      if (baseline) {
        const scenes = (of: Record<string, unknown>) => sceneSnapshots(savedReportInput(of));
        next._scheduleBaseline = renameInBaseline(baseline, from, to, scenes(content), scenes(next));
      }
    }
  }
  return changed ? { content: next, changed } : { content, changed: 0 };
}

/** The characters (from cues) and locations (from scene headings) a script names. */
export function namesInScript(doc: JSONContent): { characters: string[]; locations: string[] } {
  const characters = new Set<string>();
  const locations = new Set<string>();
  for (const block of textBlocks(doc)) {
    if (block.node.type === 'character') {
      const name = characterKey(block.text.replace(/\n/g, ' ').replace(/￼/g, ''));
      if (name) characters.add(name);
    } else if (block.node.type === 'sceneHeading') {
      const name = parseLocationFromHeading(block.text);
      if (name) locations.add(name);
    }
  }
  return { characters: [...characters], locations: [...locations] };
}

/**
 * The change a project's Location Database needs once a location's headings
 * are renamed: its record takes the new name and keeps the old one as an
 * alias, so anything still written the old way (an older draft, another
 * copy) finds it too. Nothing when no record has the old name, or one
 * already has the new name — the renamed headings belong to that one.
 */
export function locationRenamePatch(
  locations: readonly LocationEntry[],
  oldName: string,
  newName: string,
): { id: string; patch: Pick<LocationEntry, 'name' | 'aliases'> } | null {
  const from = normalizeLocationName(oldName);
  const to = normalizeLocationName(newName);
  const entry = locationNamed(locations, from);
  if (!entry || !to || from === to || locationNamed(locations, to)) return null;
  // Its own name: renamed, the old one kept as an alias. One of its aliases:
  // the new name joins them, so the renamed headings still find it.
  const renamed = entry.name === from;
  return {
    id: entry.id,
    patch: {
      name: renamed ? to : entry.name,
      aliases: [...new Set([...entry.aliases, renamed ? from : to])].filter((alias) => alias !== (renamed ? to : entry.name)),
    },
  };
}

/**
 * Names one rename — kind, old name and new name, compared as the dialog
 * compares them — so a dialog that stays open keeps a single version per
 * rename: clicking Rename again for the scripts left alone needs none, but a
 * different rename in the same dialog gets its own.
 */
export function renameVersionId(kind: RenameKind, from: string, to: string): string {
  const name = kind === 'character' ? characterKey : normalizeLocationName;
  return `${kind}|${name(from)}|${name(to)}`;
}

/**
 * The scripts a rename dialog stays open on after a rename that left some
 * alone: the renamed ones drop out, and one that changed in the meantime is
 * shown as it is now. `ticks` loses the choices made against a changed
 * script's old text (keyed `scriptId|changeId`), so they start afresh.
 */
export function remainingAfterRename<T extends { meta: { id: string }; content: Record<string, unknown> }>(
  scripts: readonly T[],
  ticks: ReadonlyMap<string, boolean>,
  renamed: ReadonlySet<string>,
  refreshed: ReadonlyMap<string, Record<string, unknown>>,
): { scripts: T[]; ticks: Map<string, boolean> } {
  return {
    scripts: scripts
      .filter((s) => !renamed.has(s.meta.id))
      .map((s) => (refreshed.has(s.meta.id) ? { ...s, content: refreshed.get(s.meta.id)! } : s)),
    ticks: new Map([...ticks].filter(([key]) => {
      const scriptId = key.slice(0, key.indexOf('|'));
      return !renamed.has(scriptId) && !refreshed.has(scriptId);
    })),
  };
}
