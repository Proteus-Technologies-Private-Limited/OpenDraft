/**
 * Bold, italic, underline, the rest of the formatting and Add note, beside
 * words selected with the mouse. Settings > Appearance turns it off. It never
 * shows for a selection made with the keyboard or a finger: one has shortcuts,
 * the other has the system's own menu in the same place.
 */
import type { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditorStore } from '../stores/editorStore';
import { BubbleControls } from './Toolbar';

const GAP = 8;

const FormattingBubble: React.FC<{ editor: Editor | null }> = ({ editor }) => {
  const on = useEditorStore((s) => s.selectionBubble);
  const [range, setRange] = useState<{ top: number; bottom: number; left: number } | null>(null);
  const [at, setAt] = useState<React.CSSProperties>({ visibility: 'hidden' });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editor || !on) return;
    const hide = () => setRange(null);
    let fromScript = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onUp = (e: PointerEvent) => {
      if (!fromScript || e.pointerType !== 'mouse' || e.button !== 0 || !(e.target instanceof Node) || box.current?.contains(e.target)) return;
      // The selection settles after the release; a double-click's word a little later.
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (editor.isDestroyed || !editor.isEditable || !editor.isFocused) return;
        const { selection } = editor.state;
        if (!(selection instanceof TextSelection) || selection.empty) { hide(); return; }
        try {
          const start = editor.view.coordsAtPos(selection.from);
          const end = editor.view.coordsAtPos(selection.to);
          setRange({ top: start.top, bottom: end.bottom, left: Math.min(start.left, end.left) });
        } catch (err) { console.warn('[bubble] could not place the formatting beside the selection', err); }
      }, 60);
    };
    const onSelection = () => { if (editor.state.selection.empty) hide(); };
    const onKey = (e: KeyboardEvent) => { if (!box.current?.contains(e.target as Node)) hide(); };
    const onDown = (e: PointerEvent) => {
      clearTimeout(settle);
      fromScript = !editor.isDestroyed && editor.view.dom.contains(e.target as Node);
      if (!(e.target as Element).closest?.('.format-bubble, .bar-popover, .od-select-popup, .font-picker-popup, .color-picker-popup')) hide();
    };
    const onScroll = (e: Event) => { if ((e.target as Element).classList?.contains('editor-main')) hide(); };
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    editor.on('selectionUpdate', onSelection);
    return () => {
      clearTimeout(settle);
      hide();
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      editor.off('selectionUpdate', onSelection);
    };
  }, [editor, on]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!range || !el) return;
    const bars = document.querySelector('.editor-main')?.getBoundingClientRect().top ?? 0;
    const above = range.top - el.offsetHeight - GAP;
    const top = above >= bars ? above : Math.min(range.bottom + GAP, window.innerHeight - el.offsetHeight - GAP);
    setAt({ top, left: Math.max(GAP, Math.min(range.left, window.innerWidth - el.offsetWidth - GAP)) });
  }, [range]);

  if (!range || !editor) return null;
  return createPortal(
    <div ref={box} className="format-bubble" style={at} onMouseDown={(e) => e.preventDefault()}>
      <BubbleControls editor={editor} />
    </div>,
    document.body,
  );
};

export default FormattingBubble;
