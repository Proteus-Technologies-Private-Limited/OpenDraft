/**
 * The phone layout of the script screen: one bar at the top, the writer's own
 * buttons at the bottom, and the elements above the keyboard while writing
 * (components/PhoneBars.tsx). Classic bars, Hidden, Focus Mode and a foldable
 * held half open keep the arrangement they have always had.
 */
import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorFields } from '../stores/editorStore';
import { useFoldState } from './useFoldState';
import { usePhoneScreen } from './usePhoneScreen';

export function usePhoneBars(): boolean {
  const phone = usePhoneScreen();
  const fold = useFoldState();
  const { toolbarLayout, toolbarMode, focusMode } = useEditorFields('toolbarLayout', 'toolbarMode', 'focusMode');
  return phone && !!toolbarLayout.phoneBar && toolbarMode !== 'hidden' && !focusMode && fold.fold === 'flat';
}

/** What may take the keyboard from the script without ending the writing. */
const WRITING_CONTROLS = '.phone-elements, .bar-popover, .od-select-popup, .font-picker-popup, .color-picker-popup, .smarttype-popup, .element-picker';

/** Whether the writer is typing in the script: it has the keyboard, which is up where the app can tell. */
export function useWritingOnPhone(editor: Editor | null, enabled: boolean): boolean {
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (!editor || !enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => { clearTimeout(timer); if (editor.isEditable) setWriting(true); };
    const stop = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!editor.isDestroyed && editor.isFocused) return;
        if (document.activeElement?.closest(WRITING_CONTROLS)) return;
        setWriting(false);
      }, 120);
    };
    // The system's own key can put the keyboard away and leave the caret.
    const root = document.documentElement;
    let keyboard = root.classList.contains('keyboard-open');
    const observer = new MutationObserver(() => {
      const open = root.classList.contains('keyboard-open');
      if (open === keyboard) return;
      keyboard = open;
      if (!open) setWriting(false);
      else if (!editor.isDestroyed && editor.isFocused) start();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    if (editor.isFocused) start();
    editor.on('focus', start);
    editor.on('blur', stop);
    return () => { clearTimeout(timer); setWriting(false); observer.disconnect(); editor.off('focus', start); editor.off('blur', stop); };
  }, [editor, enabled]);
  return writing;
}
