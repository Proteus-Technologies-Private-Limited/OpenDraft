import type { Editor } from '@tiptap/core';
import { AV_BLOCK_RULE_ID } from '../stores/formattingTypes';

/**
 * Turn the line the caret is on into another element, for every control that
 * lists them. An element only a template has, such as Text Message, is no node
 * of its own: it is a customElement that carries the element's id.
 */
export function applyElement(editor: Editor, type: string, rules: Record<string, { label: string } | undefined>): boolean {
  // "AV Columns" inserts a two-column body rather than restyling the line.
  if (type === AV_BLOCK_RULE_ID) return editor.chain().focus().insertAvRow('below').run();
  if (editor.schema.nodes[type]) return editor.chain().focus().setNode(type).run();
  const rule = rules[type];
  return !!rule && editor.chain().focus().setNode('customElement', { customTypeId: type, customLabel: rule.label }).run();
}
