/**
 * Line notes as they go into a merge of two copies of a script
 * (utils/scriptMerge), which matches them by id: a tablet used at rehearsal
 * and notes typed up on a laptop are both kept. The writer is asked only about
 * a detail of one note changed differently on both sides.
 */
import { settleIncluded, settleRecords, settleValue } from './distributionMerge';
import { normalizeLineNotes, type LineNote, type LineNotes } from './lineNotes';

export const LINE_NOTES_KEY = '_lineNotes';

export interface LineNotesCopies {
  /** Undefined when there is no common copy to compare with. */
  base: LineNote[] | undefined;
  device: LineNote[];
  cloud: LineNote[];
  includeInExports: boolean;
}

export function lineNotesCopies(base: unknown, device: unknown, cloud: unknown, twoWay: boolean): LineNotesCopies {
  const read = (value: unknown): LineNotes => normalizeLineNotes(value) ?? { notes: [], includeInExports: false };
  const b = twoWay ? null : read(base);
  const d = read(device);
  const c = read(cloud);
  const notes = settleRecords(b?.notes, d.notes, c.notes, (was, mine, theirs) => {
    // The chosen words are an object of their own in each copy.
    if (JSON.stringify(mine) === JSON.stringify(theirs)) return { value: mine };
    // With nothing to say which came first, words typed on one side only are kept.
    if (!was && (mine === undefined || theirs === undefined)) return { value: mine ?? theirs };
    return settleValue(was, mine, theirs);
  });
  return { base: b ? notes.base : undefined, device: notes.device, cloud: notes.cloud, includeInExports: settleIncluded(b, d, c) };
}
