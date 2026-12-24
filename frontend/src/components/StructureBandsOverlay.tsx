/**
 * The act and sequence colour bands in the page's left margin
 * (View → Highlights → Act and Sequence Colours).
 *
 * Drawn over the page rather than on each element, so every band sits at the
 * same distance from the paper's edge whatever the element's indent, and the
 * script's own layout — and so its pagination — is never touched.
 */
import React, { useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useScriptLayoutChange } from '../hooks/useScriptLayoutChange';
import { offsetWithin } from '../utils/scriptLayout';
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
    // A paragraph or dual dialogue split across pages carries the gap between
    // the pages inside it; each piece gets its own band, so none crosses it.
    // A new page opens with the gap that stands for the foot of the last one;
    // a band must not run across it.
    const pieces: Array<[number, number, boolean]> = [];
    let from = top;
    let breaks = el.classList.contains('sp-page-start');
    for (const gap of el.querySelectorAll<HTMLElement>('.sp-paragraph-page-break, .sp-dual-page-break')) {
      const gapTop = offsetWithin(gap, container);
      if (gapTop > from) pieces.push([from, gapTop, breaks]);
      from = Math.max(from, gapTop + gap.offsetHeight);
      breaks = true;
    }
    pieces.push([from, Math.max(from, bottom), breaks]);
    pieces.forEach(([pieceTop, pieceBottom, pageBreak], piece) => {
      for (const [lane] of LANES) {
        const color = bands[index][lane];
        const current = open[lane];
        if (current && current.color === color && !pageBreak) {
          current.height = pieceBottom - current.top;
          continue;
        }
        close(lane);
        if (color) open[lane] = { key: `${lane}-${index}-${piece}`, lane, top: pieceTop, height: pieceBottom - pieceTop, color };
      }
    });
  });
  for (const [lane] of LANES) close(lane);
  return rects;
}

const sameRects = (a: BandRect[], b: BandRect[]) => a.length === b.length
  && a.every((r, i) => r.key === b[i].key && r.top === b[i].top && r.height === b[i].height && r.color === b[i].color);

const StructureBandsOverlay: React.FC<{ editor: Editor }> = ({ editor }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rects, setRects] = useState<BandRect[]>([]);

  // Only a change to the script or to where its pages break moves a band.
  useScriptLayoutChange(editor, () => {
    const container = ref.current?.parentElement;
    if (!container) return;
    const next = measure(editor, container);
    setRects((prev) => (sameRects(prev, next) ? prev : next));
  });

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
