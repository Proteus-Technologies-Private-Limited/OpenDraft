/**
 * Act and sequence colour bands — the coloured lines beside the script that
 * show at a glance which act and which sequence each line belongs to.
 *
 * An act's colour is on its `newAct` marker (`actColor`) and covers everything
 * up to its `endOfAct` or the next act. A sequence's colour is on each of its
 * scene headings (`sequenceColor`) and covers that scene, up to the next scene
 * heading or act marker. The editor, the Navigator and the PDF exporter all
 * read the bands from here, so they always agree.
 */
import { safeSequenceColor } from './formatAnnotations';

export interface StructureBand {
  act: string | null;
  sequence: string | null;
}

export interface BandBlock {
  type?: string;
  attrs?: Record<string, unknown> | null;
}

/** The band of each top-level block, by index. */
export function structureBands(blocks: readonly BandBlock[]): StructureBand[] {
  let act: string | null = null;
  let sequence: string | null = null;
  return blocks.map((block) => {
    const stamped = stampedBand(block);
    if (stamped) return stamped;
    if (block.type === 'newAct') {
      act = safeSequenceColor(block.attrs?.actColor) || null;
      sequence = null;
    } else if (block.type === 'sceneHeading') {
      sequence = block.attrs?.sequenceId ? safeSequenceColor(block.attrs.sequenceColor) || null : null;
    }
    const band: StructureBand = { act, sequence };
    if (block.type === 'endOfAct') {
      act = null;
      sequence = null;
    }
    return band;
  });
}

/** Attribute that carries a block's band into an export cut from the script. */
const BAND_ATTR = 'structureBand';

function stampedBand(block: BandBlock): StructureBand | null {
  const band = block.attrs?.[BAND_ATTR] as Partial<StructureBand> | undefined;
  if (!band || typeof band !== 'object') return null;
  return {
    act: safeSequenceColor(band.act) || null,
    sequence: safeSequenceColor(band.sequence) || null,
  };
}

/**
 * The blocks with their band written on them, read from the whole script.
 * Exporting a scene range cuts the script before it is laid out, which would
 * lose the act marker of a range that starts mid-act; stamping first keeps the
 * bands each block has in the full script.
 */
export function withStructureBands<T extends BandBlock>(blocks: readonly T[]): T[] {
  const bands = structureBands(blocks);
  return blocks.map((block, i) => ({ ...block, attrs: { ...(block.attrs ?? {}), [BAND_ATTR]: bands[i] } }));
}

/** Whether any block carries a band — nothing to draw otherwise. */
export function hasStructureBands(bands: readonly StructureBand[]): boolean {
  return bands.some((band) => band.act || band.sequence);
}

/** Where the bands sit in the left margin, in inches from the page's edge. */
export const ACT_BAND_X_IN = 0.3;
export const SEQUENCE_BAND_X_IN = 0.42;
export const BAND_WIDTH_IN = 0.06;
