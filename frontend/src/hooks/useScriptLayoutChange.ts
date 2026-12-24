import { useEffect, useRef } from 'react';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { paginationPluginKey } from '../editor/pagination';

/**
 * Run `onChange` once now and then, at most once a frame, whenever the script's
 * blocks may have moved: its text changed, its page breaks did, or its box was
 * resized. Cursor moves and scrolling move nothing and never call it, which
 * long scripts would feel.
 */
export function useScriptLayoutChange(editor: Editor, onChange: () => void): void {
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!editor.isDestroyed) latest.current();
      });
    };
    schedule();
    let pagination = paginationPluginKey.getState(editor.state);
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      const next = paginationPluginKey.getState(editor.state);
      if (!transaction.docChanged && next === pagination) return;
      pagination = next;
      schedule();
    };
    editor.on('transaction', onTransaction);
    const observer = new ResizeObserver(schedule);
    observer.observe(editor.view.dom);
    return () => {
      editor.off('transaction', onTransaction);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [editor]);
}
