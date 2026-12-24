/**
 * The outline beside the script: which cards it has, and which of the script's
 * blocks and pages each one covers. Measuring and drawing are in
 * components/ParallelOutline.tsx.
 */
import type { Node } from '@tiptap/pm/model';
import { singleLine } from './nodeText';
import { safeSequenceColor } from './formatAnnotations';
import { defaultActName } from './scriptStructure';

export interface OutlineBlock {
  kind: 'act' | 'section' | 'scene';
  /** The card's place among its own kind; for a scene, its index in the Outline. */
  index: number;
  label: string;
  synopsis: string;
  color: string;
  sequenceName: string;
  sequenceColor: string;
  /** The first and last of the document's top-level nodes the card covers. */
  firstNode: number;
  lastNode: number;
}

/** The script's acts, sections and scenes in order, each running to the next one. */
export function outlineBlocks(doc: Node): OutlineBlock[] {
  const blocks: OutlineBlock[] = [];
  const counts = { act: 0, section: 0, scene: 0 };
  const open = (kind: OutlineBlock['kind'], node: Node, nodeIndex: number, label: string) => {
    const scene = kind === 'scene';
    blocks.push({
      kind,
      index: counts[kind]++,
      label,
      synopsis: (node.attrs.synopsis as string) || '',
      color: scene ? safeSequenceColor(node.attrs.sceneColor) : '',
      sequenceName: scene && node.attrs.sequenceId ? (node.attrs.sequenceName as string) || '' : '',
      sequenceColor: scene && node.attrs.sequenceId ? safeSequenceColor(node.attrs.sequenceColor) : '',
      firstNode: nodeIndex,
      lastNode: nodeIndex,
    });
  };
  doc.forEach((node, _offset, nodeIndex) => {
    const text = () => singleLine(node.textContent);
    if (node.type.name === 'newAct') {
      const number = Number(node.attrs.actNumber) || counts.act + 1;
      open('act', node, nodeIndex, node.attrs.customName || text() || node.attrs.actName || defaultActName(number));
    } else if (node.type.name === 'section') {
      open('section', node, nodeIndex, text());
    } else if (node.type.name === 'sceneHeading') {
      open('scene', node, nodeIndex, text());
    } else if (blocks.length > 0) {
      blocks[blocks.length - 1].lastNode = nodeIndex;
    }
  });
  return blocks;
}

/** Where a page begins, in the page element's own pixels, in script order. */
export interface PageStart {
  top: number;
  pageNumber: number;
}

/** The first and last page a stretch of the script from `top` to `bottom` is on. */
export function pagesCovered(top: number, bottom: number, starts: readonly PageStart[]): [number, number] {
  let first = 1;
  let last = 1;
  for (const start of starts) {
    if (start.top <= top) first = start.pageNumber;
    // Half a pixel, for the rounding in measured heights.
    if (start.top <= top || start.top < bottom - 0.5) last = start.pageNumber;
    else break;
  }
  return [first, last];
}
