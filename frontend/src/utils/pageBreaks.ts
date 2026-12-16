/**
 * Forced page breaks — shared by the PDF and DOCX exporters so both agree with
 * the editor's pagination plugin (editor/pagination.ts).
 *
 * An element opens a new page when either:
 *   - the writer flagged it manually (`startsNewPage` attribute, Format →
 *     Start On New Page), or
 *   - the active formatting template lists its element id in `forceBreakBefore`
 *     (e.g. TV formats break before every New Act).
 */

import type { JSONContent } from '@tiptap/react';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { startsLockedPage } from './lockedPages';
import { isNonPrintingType } from './nonPrinting';

/** Minimal node shape both exporters can satisfy. */
export interface BreakableNode {
  type?: string;
  attrs?: Record<string, unknown> | null;
}

/** Effective element id — custom elements are keyed by their template rule id. */
export function elementIdOf(node: BreakableNode): string {
  const typeName = node.type || 'general';
  if (typeName === 'customElement') {
    const id = node.attrs?.customTypeId;
    if (typeof id === 'string' && id) return id;
  }
  return typeName;
}

/**
 * Element ids the active formatting template requires to start a new page.
 * Read lazily and defensively: exporters must still produce a document when the
 * template store has not been hydrated (tests, headless export).
 */
export function getForceBreakIds(): Set<string> {
  try {
    const tpl = useFormattingTemplateStore.getState().getActiveTemplate();
    return new Set(tpl.forceBreakBefore ?? []);
  } catch (err) {
    console.warn('[pageBreaks] could not read template page-break rules', err);
    return new Set();
  }
}

/** Breaks a merged set took from the script's page layout and not from its format. */
const layoutOnlyBreaks = new WeakMap<ReadonlySet<string>, ReadonlySet<string>>();

/** The format's forced breaks with the script's own (PageLayout.pageBreaksBefore) added. */
export function withLayoutBreaks(ids: Set<string>, layout: { pageBreaksBefore?: unknown } | null | undefined): Set<string> {
  const extra = Array.isArray(layout?.pageBreaksBefore) ? layout.pageBreaksBefore.filter((id): id is string => typeof id === 'string' && !ids.has(id)) : [];
  if (!extra.length) return ids;
  const merged = new Set([...ids, ...extra]);
  layoutOnlyBreaks.set(merged, new Set(extra));
  return merged;
}

/**
 * True when this node must open its own page.
 *
 * `lockedPages` also honours a locked page's anchor (utils/lockedPages). Only
 * the paginated outputs ask for it — the editor and the PDF. Word lays its own
 * pages out, and a forced break at every page we would have turned is how a
 * DOCX ends up with half-empty sheets.
 */
export function startsOwnPage(
  node: BreakableNode,
  forceBreakIds: Set<string>,
  opts: { lockedPages?: boolean; after?: string | null } = {},
): boolean {
  if (node.attrs?.startsNewPage === true) return true;
  if (opts.lockedPages && startsLockedPage(node.attrs)) return true;
  const id = elementIdOf(node);
  return forceBreakIds.has(id) && templateBreakApplies(id, opts.after, forceBreakIds);
}

/**
 * Whether the forced break before element `id` still applies when `after` —
 * the element id printed just before it — precedes it.
 *
 * Only a break the script's page layout adds (a stage play's "each scene on a
 * new page") gives way to an act heading that opened the page itself, so the
 * act heads the page its first scene starts on instead of standing alone. A
 * format's own breaks always apply: a manuscript's Part and Chapter each take a
 * page, and a scene after an act heading in the middle of a page still breaks.
 */
export function templateBreakApplies(id: string, after: string | null | undefined, forceBreakIds?: ReadonlySet<string>): boolean {
  if (after !== 'newAct' || id === 'newAct' || !forceBreakIds) return true;
  return !(layoutOnlyBreaks.get(forceBreakIds)?.has(id) && forceBreakIds.has('newAct'));
}

/** The element id of the last printing node in `nodes` before index `index`, or null. */
export function printingIdBefore(nodes: readonly BreakableNode[], index: number): string | null {
  for (let j = index - 1; j >= 0; j--) {
    if (!isNonPrintingType(nodes[j].type)) return elementIdOf(nodes[j]);
  }
  return null;
}

/** Convenience wrapper for callers holding Tiptap JSON. */
export function jsonStartsOwnPage(node: JSONContent, forceBreakIds: Set<string>, after?: string | null): boolean {
  return startsOwnPage(node as BreakableNode, forceBreakIds, { after });
}

/**
 * Elements that are not a run of text and are drawn by a pass of their own —
 * an AV table with its own row pagination, a dual-dialogue pair of columns, an
 * inserted picture.
 *
 * They must never be swallowed into another element's block. A scene heading
 * takes the element after it so it is not orphaned at a page foot, and taking
 * one of these meant the exporter measured it as the empty run its flattened
 * text comes to, drew that nothing in place of the block, and skipped the pass
 * that would have drawn it properly — which is how a dual-dialogue exchange
 * introduced by a scene heading disappeared from the PDF.
 */
const SELF_LAYOUT_TYPES = new Set(['avBlock', 'dualDialogue', 'screenplayImage']);

export function laysItselfOut(typeName: string): boolean {
  return SELF_LAYOUT_TYPES.has(typeName);
}
