import type { Node } from '@tiptap/pm/model';

// ProseMirror documents are immutable, so selection changes and repeated
// Outline jumps can reuse the positions until an edit replaces the document.
const byDocument = new WeakMap<Node, readonly number[]>();

export function sceneHeadingPositions(doc: Node): readonly number[] {
  const cached = byDocument.get(doc);
  if (cached) return cached;
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'sceneHeading') positions.push(pos);
    return !node.isTextblock;
  });
  byDocument.set(doc, positions);
  return positions;
}
