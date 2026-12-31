/**
 * Hard-break-aware text extraction, shared by every consumer of a screenplay
 * block's inline content.
 *
 * Screenplay blocks contain `inline*`, which today means text nodes and
 * `hardBreak` leaves. A `hardBreak` carries no `text`, so the obvious
 * `node.content.map(c => c.text || '').join('')` drops it and glues the words
 * on either side together. Every exporter, every analysis pass and every
 * importer used to hand-roll that same broken walk; they all call in here now.
 *
 * Two domains, deliberately separate:
 *
 * - **JSON** (`JSONContent`) — what exporters, importers and analysis see.
 *   Nothing consults the ProseMirror schema, so `leafText` cannot help; these
 *   helpers do the substitution explicitly.
 * - **ProseMirror nodes** — `node.textContent` is already correct thanks to the
 *   `leafText` patch in `editor/extensions/ScreenplayHardBreak.ts`. The only
 *   helper needed here is `blockContentRange`, for position safety.
 *
 * Kept free of framework and Tauri imports (only a type-only ProseMirror
 * import) so it stays trivially unit-testable in the node test environment,
 * matching the convention in `docText.ts`.
 */
import type { JSONContent } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';

/** The node type name for an inline hard break. */
export const BREAK_TYPE = 'hardBreak';

// ── JSON side ───────────────────────────────────────────────────────────────

/**
 * Plain text of a JSON node, with `hardBreak` rendered as a newline.
 *
 * Recurses through container nodes (dual dialogue columns, AV cells) so a
 * single call covers nested structures. Leaves that are neither text nor a
 * break contribute nothing, which matches how they render.
 */
export function jsonBlockText(node: JSONContent | null | undefined): string {
  if (!node) return '';
  if (node.type === BREAK_TYPE) return '\n';
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  let out = '';
  for (const child of node.content) out += jsonBlockText(child);
  return out;
}

/** The text lines of a block: itself, or each line inside a container such as
 *  dual dialogue, an AV row or the title page. */
export function textBlocks(block: JSONContent): JSONContent[] {
  const inner = (block.content ?? []).filter((child) => child.type !== 'text' && child.type !== BREAK_TYPE);
  return inner.some((child) => Array.isArray(child.content)) ? inner.flatMap(textBlocks) : [block];
}

/** The block's text split into the lines the hard breaks divide it into. */
export function jsonBlockLines(node: JSONContent | null | undefined): string[] {
  return jsonBlockText(node).split('\n');
}

/** True when the node contains a hard break at any depth. */
export function jsonHasBreak(node: JSONContent | null | undefined): boolean {
  if (!node) return false;
  if (node.type === BREAK_TYPE) return true;
  if (!Array.isArray(node.content)) return false;
  return node.content.some(jsonHasBreak);
}

/**
 * One styled run per inline child. A hard break becomes an empty run flagged
 * `isBreak`, so serializers that have a native line-break primitive (DOCX
 * `TextRun({break:1})`, FDX `&#10;`) can emit it, and those that wrap text
 * themselves (PDF) can force a line boundary.
 *
 * A node with no content yields a single empty run — callers rely on that to
 * render a blank line rather than nothing at all.
 */
export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  isBreak: boolean;
  /**
   * Typeface this run was explicitly given, from the `textStyle` mark.
   * Absent — the common case — means the run follows the document's font,
   * which is what every exporter should fall back to.
   */
  fontFamily?: string;
  /**
   * The revision colour this run was written in (Revision Mode's `revision`
   * attribute on textStyle), for exporters that show revisions — the PDF's margin asterisks,
   * FDX's RevisionID. Absent on unrevised text.
   */
  revision?: string;
  /**
   * Text colour the writer gave this run (`textStyle.color`), as stored — a CSS
   * colour. Absent means the document's ink.
   */
  color?: string;
  /**
   * Highlight behind this run (the `highlight` mark's colour), as a CSS colour.
   * A highlight carrying no colour of its own is reported as
   * {@link DEFAULT_HIGHLIGHT}, which is what the editor draws for it.
   */
  highlight?: string;
}

/** The highlighter's own default, and what a colourless `<mark>` shows as. */
export const DEFAULT_HIGHLIGHT = '#ffff00';

const EMPTY_RUN: Run = { text: '', bold: false, italic: false, underline: false, strike: false, isBreak: false };

export function jsonBlockRuns(node: JSONContent | null | undefined): Run[] {
  if (!node || !Array.isArray(node.content) || node.content.length === 0) {
    return [{ ...EMPTY_RUN }];
  }
  return node.content.map((child): Run => {
    if (child.type === BREAK_TYPE) return { ...EMPTY_RUN, isBreak: true };
    let bold = false, italic = false, underline = false, strike = false;
    let fontFamily: string | undefined;
    let revision: string | undefined;
    let color: string | undefined;
    let highlight: string | undefined;
    if (child.marks) {
      for (const mark of child.marks) {
        if (mark.type === 'bold') bold = true;
        if (mark.type === 'italic') italic = true;
        if (mark.type === 'underline') underline = true;
        if (mark.type === 'strike') strike = true;
        if (mark.type === 'textStyle' && typeof mark.attrs?.fontFamily === 'string') {
          fontFamily = mark.attrs.fontFamily;
        }
        // Revision Mode keeps the revision on textStyle (see editor/revisionMarks).
        if (mark.type === 'textStyle' && typeof mark.attrs?.revision === 'string' && mark.attrs.revision) {
          revision = mark.attrs.revision;
        }
        if (mark.type === 'textStyle' && typeof mark.attrs?.color === 'string' && mark.attrs.color.trim()) {
          color = mark.attrs.color;
        }
        if (mark.type === 'highlight') {
          const c = mark.attrs?.color;
          highlight = typeof c === 'string' && c.trim() ? c : DEFAULT_HIGHLIGHT;
        }
      }
    }
    return {
      text: child.text || '', bold, italic, underline, strike, isBreak: false, fontFamily,
      ...(revision ? { revision } : {}),
      ...(color ? { color } : {}),
      ...(highlight ? { highlight } : {}),
    };
  });
}

/**
 * Coalesce neighbouring runs that carry identical formatting.
 *
 * {@link jsonBlockRuns} returns one run per inline child, and importers routinely
 * produce several children with the same marks — an FDX scene heading arrives as
 * `<Text Style="Bold">47 </Text><Text Style="Bold">EXT. FOO</Text>`. A delimiter-based
 * exporter must not emit those separately, or the output reads `**47 ****EXT. FOO**`,
 * which no longer parses back as one bold run.
 *
 * Breaks are never merged — they are boundaries, not text.
 *
 * Colour and highlight are deliberately not compared: the only caller is the
 * Fountain exporter, which cannot write either, and splitting on them would
 * bring back exactly the `****` seams this exists to prevent.
 */
export function mergeRuns(runs: Run[]): Run[] {
  const merged: Run[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !prev.isBreak &&
      !run.isBreak &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.underline === run.underline &&
      prev.strike === run.strike &&
      prev.fontFamily === run.fontFamily
    ) {
      merged[merged.length - 1] = { ...prev, text: prev.text + run.text };
      continue;
    }
    merged.push({ ...run });
  }
  return merged;
}

// ── ProseMirror side ────────────────────────────────────────────────────────

/**
 * The document range covering a block node's inline content.
 *
 * Always use this instead of `pos + 1 + node.textContent.length`. That form is
 * off by one per inline atom, and the resulting short range makes `insertText`
 * leave the tail of the block behind — duplicating it. Deriving from
 * `nodeSize` is correct regardless of what inline nodes the block contains.
 */
export function blockContentRange(node: PMNode, pos: number): { from: number; to: number } {
  return { from: pos + 1, to: pos + node.nodeSize - 1 };
}

// ── Normalization ───────────────────────────────────────────────────────────

/**
 * Collapse hard breaks (and the whitespace around them) into single spaces.
 *
 * For contexts that are one line by definition: a character-cue lookup key, a
 * scene-heading being parsed for location and time of day, a one-line UI label,
 * or a target format whose syntax a newline would break (a Fountain transition,
 * an FDX Character paragraph).
 */
export function singleLine(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').trim();
}

/**
 * Canonical lookup key for a character cue: one line, extensions like
 * `(CONT'D)` or `(V.O.)` removed, uppercased.
 *
 * This regex was copy-pasted across a dozen components. Any site that compares
 * a cue against a stored name must use this same normalization on BOTH sides or
 * the match silently fails.
 */
export function characterKey(raw: string): string {
  return singleLine(raw).replace(/\s*\([^)]*\)\s*/g, '').trim().toUpperCase();
}

/** A block's element id: its type, or a custom element's own id. */
export function elementIdOf(node: PMNode): string {
  if (node.type.name === 'customElement') {
    const id = node.attrs.customTypeId;
    if (typeof id === 'string' && id) return id;
  }
  return node.type.name;
}

/**
 * A scene's number as the editor shows it: its own (a locked or imported
 * number) or else its place among the scene headings, counting from 1.
 */
export function shownSceneNumber(attrs: Record<string, unknown> | undefined, index: number): string {
  const own = attrs?.sceneNumber;
  return own != null && String(own).trim() ? String(own) : String(index + 1);
}

/** Where the document's top-level node at `index` starts, or null past the end. */
export function topLevelPos(doc: PMNode, index: number): number | null {
  if (index < 0 || index >= doc.childCount) return null;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}
