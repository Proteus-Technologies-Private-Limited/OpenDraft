/**
 * A dry-run adapter for the assistant's insertion preview.
 *
 * Commands run against this instead of the editor: `insertDialogue` still
 * validates its arguments and reports what it would do, but the typed blocks
 * are only recorded. The panel shows them, and Accept runs the same commands
 * against the real TipTap adapter.
 */
import type {
  BlockSpec,
  CommandElement,
  EditorAdapter,
  ScriptContext,
} from './types';
import { countWords } from '../../../utils/writingGoals';

export type PreviewOp =
  | { kind: 'blocks'; blocks: BlockSpec[] }
  | { kind: 'element'; type: CommandElement }
  | { kind: 'replace'; text: string; element?: CommandElement }
  | { kind: 'text'; text: string };

/**
 * The blocks a plain-text op puts in the script. A newline starts a new block,
 * as the real insert splits it, so the preview and the block limit count what
 * the writer will actually get.
 */
export function previewTextLines(op: Extract<PreviewOp, { kind: 'text' | 'replace' }>): string[] {
  return op.text.split(/\r?\n/);
}

/** How many words the ops put in the script. */
export function previewWords(ops: PreviewOp[]): number {
  return ops.reduce((n, op) => {
    if (op.kind === 'element') return n;
    return n + (op.kind === 'blocks' ? op.blocks.reduce((m, b) => m + countWords(b.text), 0) : countWords(op.text));
  }, 0);
}

export interface PreviewAdapter {
  adapter: EditorAdapter;
  ops: PreviewOp[];
}

export function createPreviewAdapter(context: ScriptContext): PreviewAdapter {
  const ops: PreviewOp[] = [];
  const adapter: EditorAdapter = {
    context: () => context,
    insertBlocks: (blocks) => { ops.push({ kind: 'blocks', blocks }); },
    setElement: (type) => { ops.push({ kind: 'element', type }); },
    replaceSelection: (text, element) => { ops.push({ kind: 'replace', text, element }); },
    insertText: (text) => { ops.push({ kind: 'text', text }); },
    // Undoing or redoing a change that was never applied is not a preview.
    undo: () => {},
    redo: () => {},
  };
  return { adapter, ops };
}
