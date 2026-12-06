/**
 * Global character rename.
 *
 * Renaming a character is more than Find & Replace: every cue has to change
 * while keeping its extension — `SARAH (V.O.)` becomes `SAM (V.O.)`, not `SAM` —
 * and the name's appearances in action, dialogue and headings are only
 * *offered*, because a name like WILL or HOPE is also an ordinary word.
 *
 * The edit is made text node by text node in a single transaction, so it is one
 * undo step, keeps the marks already on the name (script notes, tags, revision
 * highlights, bold) and rides through collaboration like any other edit.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { characterKey } from '../utils/nodeText';

export interface RenameMatch {
  /** Document range of the matched name. */
  from: number;
  to: number;
  /** The text as it stands in the script. */
  text: string;
  /** What it becomes — the new name in the same case style. */
  replacement: string;
  /** A cue is always renamed; a mention is offered for review. */
  kind: 'cue' | 'mention';
  /** Node type of the block the match is in, e.g. `action`. */
  blockType: string;
  /** The block's text on one line, for showing the match in context. */
  context: string;
  /** Offset of the match inside `context`. */
  contextOffset: number;
}

export interface RenameMatches {
  cues: RenameMatch[];
  mentions: RenameMatch[];
  /** Cues of this character the name could not be located in (e.g. split by a line break). */
  skippedCues: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A whole-word, case-insensitive pattern for `name`. Spaces in the name match
 * any run of spaces, so `MARY  JANE` typed with two spaces still matches.
 */
function namePattern(name: string): RegExp {
  const words = name.trim().split(/\s+/).map(escapeRegExp);
  // The leading word boundary is checked by `followsWordChar`, not a
  // lookbehind: Safari before 16.4 (iOS 15, macOS 12) cannot compile
  // `(?<!…)` and throws, so the rename dialog would fail there.
  return new RegExp(`${words.join('[ \\t]+')}(?![\\p{L}\\p{N}])`, 'giu');
}

/** Whether the character just before `at` is a letter or digit (so a match there is mid-word). */
function followsWordChar(text: string, at: number): boolean {
  if (at <= 0) return false;
  // Two code units so a letter outside the BMP (a surrogate pair) is read whole.
  return /[\p{L}\p{N}]$/u.test(text.slice(Math.max(0, at - 2), at));
}

function isAllCaps(s: string): boolean {
  return s === s.toUpperCase() && s !== s.toLowerCase();
}

function isAllLower(s: string): boolean {
  return s === s.toLowerCase() && s !== s.toUpperCase();
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function isTitleCase(s: string): boolean {
  return !isAllCaps(s) && s === titleCase(s);
}

/**
 * The new name written the way the old one was: SARAH → SAM, Sarah → Sam.
 * Anything else (mixed case like McKENZIE) takes the new name as typed.
 */
export function matchCase(found: string, replacement: string): string {
  if (isAllCaps(found)) return replacement.toUpperCase();
  if (isAllLower(found)) return replacement.toLowerCase();
  if (isTitleCase(found)) return titleCase(replacement);
  return replacement;
}

/**
 * A textblock's inline content as a string in which offset `i` sits at
 * document position `start + i`: every non-text inline node (a hard break, an
 * image, a footnote marker) stands in as one character per position it takes.
 */
function blockString(node: PMNode): string {
  let out = '';
  node.forEach((child) => {
    if (child.isText) out += child.text ?? '';
    else out += child.type.name === 'hardBreak' ? '\n' : '￼'.repeat(child.nodeSize);
  });
  return out;
}

/** Ranges of `text` inside parentheses — a cue's extensions. */
function parenRanges(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const re = /\([^)]*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push([m.index, m.index + m[0].length]);
  return out;
}

/** A name found in one block's text, at `at`..`end` of it. */
export interface BlockNameMatch {
  at: number;
  end: number;
  text: string;
  replacement: string;
  kind: 'cue' | 'mention';
}

/**
 * Where the character `oldKey` is named in one block, given its text as
 * `blockString` builds it, and what each becomes as `newName`. A cue of this
 * character yields its name, outside the extensions; a cue of anyone else
 * yields nothing; any other block yields the whole-word mentions not written
 * all in lower case (so the name WILL does not take the verb "will").
 * `skippedCue`: a cue of this character the name could not be found in.
 *
 * Shared by the editor's rename and a project's rename of saved scripts.
 */
export function characterNameInBlock(
  blockType: string,
  text: string,
  oldKey: string,
  newName: string,
): { matches: BlockNameMatch[]; skippedCue: boolean } {
  const matches: BlockNameMatch[] = [];
  const isCue = blockType === 'character';
  if (isCue && characterKey(text.replace(/\n/g, ' ').replace(/￼/g, '')) !== oldKey) return { matches, skippedCue: false };
  const parens = isCue ? parenRanges(text) : [];
  for (const m of wholeWordMatches(text, oldKey, newName)) {
    if (isCue) {
      // The name is the part of the cue outside its extensions.
      if (parens.some(([a, b]) => m.at < b && m.end > a)) continue;
      matches.push({ ...m, kind: 'cue' });
      return { matches, skippedCue: false };
    }
    if (isAllLower(m.text)) continue;
    matches.push({ ...m, kind: 'mention' });
  }
  return { matches, skippedCue: isCue };
}

/** Every whole-word, case-insensitive occurrence of `name` in `text`, with its replacement in the same case style. */
export function wholeWordMatches(text: string, name: string, newName: string): Array<Omit<BlockNameMatch, 'kind'>> {
  const out: Array<Omit<BlockNameMatch, 'kind'>> = [];
  if (!name.trim() || !newName.trim()) return out;
  const pattern = namePattern(name);
  const target = newName.trim().replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const at = m.index;
    if (followsWordChar(text, at)) {
      // Mid-word: retry from the next position, as a lookbehind would have.
      pattern.lastIndex = at + 1;
      continue;
    }
    out.push({ at, end: at + m[0].length, text: m[0], replacement: matchCase(m[0], target) });
  }
  return out;
}

export { isAllLower };

/**
 * Every place the character named `oldName` would change if renamed to
 * `newName`. Cues are found by their canonical key, so `Sarah (cont'd)` is a
 * cue of SARAH; mentions are whole-word matches outside cues.
 */
export function findCharacterRenameMatches(doc: PMNode, oldName: string, newName: string): RenameMatches {
  const oldKey = characterKey(oldName);
  const cues: RenameMatch[] = [];
  const mentions: RenameMatch[] = [];
  let skippedCues = 0;
  if (!oldKey || !newName.trim()) return { cues, mentions, skippedCues };

  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const start = pos + 1;
    const text = blockString(node);
    const context = text.replace(/[\n￼]/g, ' ');
    const found = characterNameInBlock(node.type.name, text, oldKey, newName);
    if (found.skippedCue) skippedCues++;
    for (const m of found.matches) {
      (m.kind === 'cue' ? cues : mentions).push({
        from: start + m.at, to: start + m.end, text: m.text, replacement: m.replacement,
        kind: m.kind, blockType: node.type.name, context, contextOffset: m.at,
      });
    }
    return false;
  });

  return { cues, mentions, skippedCues };
}

/**
 * Rewrites every match into `tr`, each keeping the marks of the text it
 * replaces. Returns how many were changed.
 */
export function applyCharacterRename(tr: Transaction, matches: RenameMatch[]): number {
  let changed = 0;
  const ordered = [...matches].sort((a, b) => a.from - b.from);
  for (const m of ordered) {
    if (m.text === m.replacement) continue;
    const from = tr.mapping.map(m.from);
    const to = tr.mapping.map(m.to, -1);
    if (from >= to) continue;
    const marks = tr.doc.nodeAt(from)?.marks ?? [];
    tr.replaceWith(from, to, tr.doc.type.schema.text(m.replacement, marks));
    changed++;
  }
  return changed;
}
