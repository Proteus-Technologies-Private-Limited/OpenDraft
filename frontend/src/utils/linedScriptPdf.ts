/**
 * The lined script on the PDF: a line down the page for each setup, over the
 * part of the scene it covers (utils/shootLog). Straight where the setup has
 * the speaker on camera, wavy where they are off it, with the slate at the top
 * of the line on every page and a short bar where the setup ends. A slate has a
 * question mark when where its setup starts or ends is a guess.
 */
import type { jsPDF } from 'jspdf';
import type { Placement } from './pdfExporter';
import { laneColor, type Camera, type Tramline } from './shootLog';

/** One stretch of a line on a page, on or off camera all the way. */
export interface LineRun {
  camera: Camera;
  top: number;
  bottom: number;
}

/** A setup's line on one sheet, unbroken from its first element there to its last; null when it is not on it. */
export function lineRuns(line: Tramline, placements: readonly Placement[], sheet: number): { runs: LineRun[]; ends: boolean } | null {
  const cameras = new Map(line.nodes.map((n) => [n.nodeIndex, n.camera]));
  const mine = placements.filter((p) => cameras.has(p.srcIndex));
  const here = mine.filter((p) => p.sheet === sheet).sort((a, b) => a.top - b.top);
  if (here.length === 0) return null;
  const runs: LineRun[] = [];
  for (const p of here) {
    const camera = cameras.get(p.srcIndex)!;
    const open = runs[runs.length - 1];
    if (open?.camera === camera) { open.bottom = Math.max(open.bottom, p.bottom); continue; }
    // The gap between two elements belongs to the one above.
    if (open) open.bottom = p.top;
    runs.push({ camera, top: p.top, bottom: p.bottom });
  }
  return { runs, ends: !mine.some((p) => p.sheet > sheet) };
}

const LANE_STEP_PT = 24;
const WAVE_PT = 6;

/** Where a lane runs: from the right-hand edge of the text inwards, closer together when a scene has many. */
export function laneX(lane: number, lanes: number, leftPt: number, rightPt: number): number {
  const step = Math.min(LANE_STEP_PT, (rightPt - leftPt) / Math.max(1, lanes));
  return rightPt - 6 - lane * step;
}

export function drawLinedScript(
  pdf: jsPDF, lines: readonly Tramline[], placements: readonly Placement[], sheet: number,
  edges: { left: number; right: number }, drawSlate: (text: string, x: number, y: number) => void,
): void {
  for (const line of lines) {
    const found = lineRuns(line, placements, sheet);
    if (!found) continue;
    const x = laneX(line.lane, line.lanes, edges.left, edges.right);
    pdf.setDrawColor(laneColor(line.lane));
    pdf.setTextColor(laneColor(line.lane));
    pdf.setLineWidth(1);
    // An element's text starts a little below its top; a run's foot takes in the descenders.
    const top = found.runs[0].top + 3;
    const foot = found.runs[found.runs.length - 1].bottom + 4;
    drawSlate(line.check ? `${line.slate}?` : line.slate, x, top - 2);
    found.runs.forEach((run, i) => {
      const from = i === 0 ? top : run.top;
      const to = i === found.runs.length - 1 ? foot : run.bottom;
      if (to <= from) return;
      if (run.camera === 'on') pdf.line(x, from, x, to);
      else drawWave(pdf, x, from, to);
    });
    if (found.ends) pdf.line(x - 4, foot, x + 4, foot);
  }
  pdf.setDrawColor(0, 0, 0);
  pdf.setTextColor(0, 0, 0);
}

/** A wave down the page that starts and ends on the line. */
function drawWave(pdf: jsPDF, x: number, from: number, to: number): void {
  const count = Math.max(1, Math.round((to - from) / WAVE_PT));
  const step = (to - from) / count;
  const curves = Array.from({ length: count }, (_, i) => {
    const side = i % 2 ? -3.5 : 3.5;
    return [side, step / 3, side, (step * 2) / 3, 0, step];
  });
  pdf.lines(curves, x, from);
}
