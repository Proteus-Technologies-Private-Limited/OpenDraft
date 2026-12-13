/**
 * The act and sequence colour bands in the page's left margin
 * (View → Highlights → Act and Sequence Colours).
 *
 * Drawn over the page rather than on each element, so every band sits at the
 * same distance from the paper's edge whatever the element's indent, and the
 * script's own layout — and so its pagination — is never touched.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  ACT_BAND_X_IN, BAND_WIDTH_IN, SEQUENCE_BAND_X_IN, hasStructureBands, structureBands, type StructureBand,
} from '../utils/structureBands';

interface BandRect {
  key: string;
  lane: keyof StructureBand;
  top: number;
  height: number;
  color: string;
}

const LANES: Array<[keyof StructureBand, number]> = [['act', ACT_BAND_X_IN], ['sequence', SEQUENCE_BAND_X_IN]];

/** An element's top relative to `container`, in layout pixels (zoom transforms ignored). */
function offsetWithin(el: HTMLElement, container: HTMLElement): number {
  let top = 0;
  let node: HTMLElement | null = el;
  while (node && node !== container) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return top;
}

function measure(editor: Editor, container: HTMLElement): BandRect[] {
  const doc = editor.state.doc;
  const blocks: Array<{ type: string; attrs: Record<string, unknown> }> = [];
  doc.forEach((child) => { blocks.push({ type: child.type.name, attrs: child.attrs }); });
  const bands = structureBands(blocks);
  if (!hasStructureBands(bands)) return [];

  const rects: BandRect[] = [];
  const open: Partial<Record<keyof StructureBand, BandRect>> = {};
  const close = (lane: keyof StructureBand) => {
    const rect = open[lane];
    if (rect) rects.push(rect);
    delete open[lane];
  };
  doc.forEach((_child, offset, index) => {
    const el = editor.view.nodeDOM(offset);
    if (!(el instanceof HTMLElement) || el.offsetParent === null) {
      for (const [lane] of LANES) close(lane);
      return;
    }
    const top = offsetWithin(el, container);
    const bottom = top + el.offsetHeight;
    // A new page opens with the gap that stands for the foot of the last one;
    // a band must not run across it.
    const pageStart = el.classList.contains('sp-page-start');
    for (const [lane] of LANES) {
      const color = bands[index][lane];
      const current = open[lane];
      if (current && current.color === color && !pageStart) {
        current.height = bottom - current.top;
        continue;
      }
      close(lane);
      if (color) open[lane] = { key: `${lane}-${index}`, lane, top, height: bottom - top, color };
    }
  });
  for (const [lane] of LANES) close(lane);
  return rects;
}

const StructureBandsOverlay: React.FC<{ editor: Editor }> = ({ editor }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rects, setRects] = useState<BandRect[]>([]);

  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const container = ref.current?.parentElement;
        if (!container || editor.isDestroyed) return;
        setRects(measure(editor, container));
      });
    };
    schedule();
    // Pagination moves elements in transactions of its own, which `update` skips.
    editor.on('transaction', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(editor.view.dom);
    return () => {
      editor.off('transaction', schedule);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [editor]);

  const xOf = Object.fromEntries(LANES) as Record<keyof StructureBand, number>;
  return (
    <div ref={ref} className="structure-bands" aria-hidden="true">
      {rects.map((rect) => (
        <div
          key={rect.key}
          className="structure-band"
          style={{
            top: rect.top,
            height: rect.height,
            left: `${xOf[rect.lane]}in`,
            width: `${BAND_WIDTH_IN}in`,
            background: rect.color,
          }}
        />
      ))}
    </div>
  );
};

export default StructureBandsOverlay;
