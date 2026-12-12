/**
 * What switching a script from one format to another will actually change.
 *
 * A format switch only restyles: it never rewrites the writer's text (see
 * docs/FORMAT_SWITCHING_PLAN.md). Two formats can therefore look identical on
 * an existing script — Film Screenplay and 1-Hour TV Drama share every indent —
 * and a switch that changes nothing visible reads as a switch that failed.
 * This module answers "what will I see change?" for the confirmation dialog,
 * limited to the elements the script actually contains.
 *
 * Pure functions over template objects and Tiptap JSON, so they are tested
 * without an editor (templateDiff.test.ts).
 */

import type { JSONContent } from '@tiptap/core';
import type { FormattingElementRule, FormattingTemplate } from '../stores/formattingTypes';
import { BUILT_IN_ELEMENT_IDS } from '../stores/formattingTypes';
import { firstLineIndentIn } from './firstLineIndent';

/** The rule fields a reader can see on the page, in the order they are listed. */
export const VISIBLE_RULE_FIELDS = [
  'leftIndent', 'rightIndent', 'firstLineIndent', 'textAlign', 'marginTop', 'lineHeight',
  'textTransform', 'bold', 'italic', 'underline', 'strikethrough',
  'fontFamily', 'fontSize', 'numbering',
] as const;

export type RuleField = typeof VISIBLE_RULE_FIELDS[number];

export type FieldValue = string | number | boolean | null;

export interface FieldChange {
  field: RuleField;
  from: FieldValue;
  to: FieldValue;
}

export interface ElementDiff {
  /** Element id: a built-in type or a custom element's id. */
  id: string;
  /** The target format's label for it. */
  label: string;
  /** How many of these the script contains. */
  count: number;
  changes: FieldChange[];
}

export interface ElementCount {
  id: string;
  label: string;
  count: number;
}

export interface TemplateDiff {
  /** Elements present in the script whose look changes. */
  elements: ElementDiff[];
  /** Screen time of one page, when it differs. */
  pageTime: { from: number; to: number } | null;
  /** Script-wide line spacing, when it differs (1 = standard). */
  lineSpacing: { from: number; to: number } | null;
  /** Elements that will start / stop starting a new page, with how many the script has. */
  forcedBreaks: { added: ElementCount[]; removed: ElementCount[] };
  /** Locked ('enforce') versus free ('override') formatting, when it differs. */
  mode: { from: FormattingTemplate['mode']; to: FormattingTemplate['mode'] } | null;
  /** True when none of the above would show on this script's pages. */
  noVisibleChange: boolean;
}

export interface DiffOptions {
  /**
   * A document pinned to its own scene-heading spacing (editorStore's
   * `sceneHeadingSpaceBefore`) keeps it under every format, so a difference in
   * the formats' Scene Heading space-before would never show.
   */
  sceneHeadingSpacePinned?: boolean;
}

/** Element id of a block node, or null for structure that is not an element. */
function elementIdOf(node: JSONContent): string | null {
  if (node.type === 'customElement') {
    const id = node.attrs?.customTypeId;
    return typeof id === 'string' && id ? id : null;
  }
  return node.type && BUILT_IN_ELEMENT_IDS.includes(node.type) ? node.type : null;
}

/**
 * How many of each element the document contains, at any depth — dual
 * dialogue columns and AV cells hold elements too.
 */
export function countElements(doc: JSONContent | null | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  const walk = (node: JSONContent) => {
    const id = elementIdOf(node);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const child of node.content ?? []) {
      if (child && typeof child === 'object' && child.type !== 'text') walk(child);
    }
  };
  if (doc) walk(doc);
  return counts;
}

function fieldValue(template: FormattingTemplate, rule: FormattingElementRule, field: RuleField): FieldValue {
  if (field === 'lineHeight') return template.lineHeightMultiplier?.[rule.id] ?? 1;
  if (field === 'firstLineIndent') return firstLineIndentIn(template, rule.id);
  // Running numbers beside the element (a podcast's numbered lines): shown or not.
  if (field === 'numbering') return !!rule.numbering?.enabled;
  const value = rule[field];
  return value === undefined ? null : value;
}

function sameValue(a: FieldValue, b: FieldValue): boolean {
  // Indents and spacing are stored as floats; 1.5 and 1.50000001 are the same line.
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.005;
  return a === b;
}

function labelFor(id: string, to: FormattingTemplate, from: FormattingTemplate): string {
  return to.rules[id]?.label || from.rules[id]?.label || id;
}

/**
 * Compare two formats as they would apply to `doc`.
 *
 * Elements the target disables or lacks are not listed: those are conflicts,
 * which `detectTemplateConflicts` reports with a choice of replacement.
 */
export function diffTemplates(
  from: FormattingTemplate,
  to: FormattingTemplate,
  doc: JSONContent | null | undefined,
  options: DiffOptions = {},
): TemplateDiff {
  const counts = countElements(doc);
  const elements: ElementDiff[] = [];

  for (const [id, count] of counts) {
    const before = from.rules[id];
    const after = to.rules[id];
    if (!before || !after || !after.enabled) continue;
    const changes: FieldChange[] = [];
    for (const field of VISIBLE_RULE_FIELDS) {
      if (field === 'marginTop' && id === 'sceneHeading' && options.sceneHeadingSpacePinned) continue;
      const a = fieldValue(from, before, field);
      const b = fieldValue(to, after, field);
      if (!sameValue(a, b)) changes.push({ field, from: a, to: b });
    }
    if (changes.length) elements.push({ id, label: after.label || id, count, changes });
  }
  // Script order is not known here; the format's own rule order is the next
  // best thing, and keeps Scene Heading, Action, Character… in the usual order.
  const order = Object.keys(to.rules);
  elements.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  const pageTimeFrom = from.pageTimeSeconds ?? 60;
  const pageTimeTo = to.pageTimeSeconds ?? 60;
  const lineSpacingFrom = from.lineSpacing ?? 1;
  const lineSpacingTo = to.lineSpacing ?? 1;

  const breaksFrom = new Set(from.forceBreakBefore ?? []);
  const breaksTo = new Set(to.forceBreakBefore ?? []);
  const asCount = (id: string): ElementCount => ({ id, label: labelFor(id, to, from), count: counts.get(id) ?? 0 });
  const added = [...breaksTo].filter((id) => !breaksFrom.has(id)).map(asCount);
  const removed = [...breaksFrom].filter((id) => !breaksTo.has(id)).map(asCount);

  const diff: TemplateDiff = {
    elements,
    pageTime: pageTimeFrom !== pageTimeTo ? { from: pageTimeFrom, to: pageTimeTo } : null,
    lineSpacing: Math.abs(lineSpacingFrom - lineSpacingTo) > 0.001 ? { from: lineSpacingFrom, to: lineSpacingTo } : null,
    forcedBreaks: { added, removed },
    mode: from.mode !== to.mode ? { from: from.mode, to: to.mode } : null,
    noVisibleChange: false,
  };
  // Page time and mode do not show on the page; a page break only shows if
  // the script has the element it breaks before.
  diff.noVisibleChange = elements.length === 0
    && diff.lineSpacing === null
    && !added.some((b) => b.count > 0)
    && !removed.some((b) => b.count > 0);
  return diff;
}
