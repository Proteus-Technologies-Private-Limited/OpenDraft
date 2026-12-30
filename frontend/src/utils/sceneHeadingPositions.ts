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

const topLevelByDocument = new WeakMap<Node, readonly number[]>();

/**
 * Positions of the scenes the Outline lists: headings at the top of the
 * document, counted as its structure and scene lengths count them (not those
 * inside an AV script's table cells).
 */
export function topLevelSceneHeadingPositions(doc: Node): readonly number[] {
  const cached = topLevelByDocument.get(doc);
  if (cached) return cached;
  const positions: number[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name === 'sceneHeading') positions.push(offset);
  });
  topLevelByDocument.set(doc, positions);
  return positions;
}

/**
 * For each scene the Outline lists, its place among every scene heading
 * (AV cells included), which is how the scene navigator's list is numbered.
 */
export function topLevelSceneOrdinals(doc: Node): number[] {
  const all = new Map(sceneHeadingPositions(doc).map((pos, i) => [pos, i]));
  return topLevelSceneHeadingPositions(doc).map((pos) => all.get(pos)!);
}

/**
 * Which of `positions` (scene headings, in document order) starts the scene
 * that `pos` is in, or -1 before the first.
 */
export function sceneIndexAt(positions: readonly number[], pos: number): number {
  return positions.findLastIndex((heading) => heading < pos);
}
