import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorStore } from '../stores/editorStore';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { promptScript, refreshPlaces } from '../utils/promptBook';

const SETTLE_MS = 800;

/** Keeps the prompt book's places as the script reads now, once typing pauses (utils/promptBook, refreshPlaces). Returns how to stop. */
export function followPromptBookPlaces(editor: Editor, switching: { readonly current: boolean }): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    const { promptBook, setPromptBook } = useEditorStore.getState();
    if (!promptBook || editor.isDestroyed || switching.current) return;
    const fresh = refreshPlaces(promptBook, promptScript(withoutSuggestionsJSON(editor.getJSON())));
    if (fresh !== promptBook) setPromptBook(fresh);
  };
  const later = () => {
    clearTimeout(timer);
    if (useEditorStore.getState().promptBook) timer = setTimeout(refresh, SETTLE_MS);
  };
  editor.on('update', later);
  return () => { clearTimeout(timer); editor.off('update', later); };
}

/** followPromptBookPlaces for as long as this script is the one being written: not for a live session's guest, nor an old version. */
export function usePromptBookPlaces(editor: Editor | null, enabled: boolean, switching: { readonly current: boolean }): void {
  useEffect(() => (editor && enabled ? followPromptBookPlaces(editor, switching) : undefined), [editor, enabled, switching]);
}
