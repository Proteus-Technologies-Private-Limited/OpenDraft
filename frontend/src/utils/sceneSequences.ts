/**
 * Putting scenes in sequences. A sequence is a label on its scene headings
 * (utils/scriptStructure), so giving a scene one is an edit to its heading.
 */
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { safeSequenceColor } from './formatAnnotations';

export interface SequenceInfo {
  id: string;
  name: string;
  color: string;
}

export function newSequence(name: string): SequenceInfo {
  return { id: `seq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, color: '#64748b' };
}

/** Puts the scene heading at `pos` in a sequence, or takes it out of the one it is in. */
export function sceneSequenceTransaction(state: EditorState, pos: number, sequence: SequenceInfo | null): Transaction {
  return state.tr
    .setNodeAttribute(pos, 'sequenceId', sequence?.id ?? null)
    .setNodeAttribute(pos, 'sequenceName', sequence?.name ?? null)
    .setNodeAttribute(pos, 'sequenceColor', safeSequenceColor(sequence?.color) || null);
}
