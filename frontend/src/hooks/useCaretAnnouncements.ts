/**
 * Spoken orientation in the script (WCAG 1.3.1, 2.4.8; the "where am I"
 * command screenwriting software offers screen-reader users).
 *
 *  - When the caret lands in a different element type or a different scene —
 *    Tab or Enter changing the element, arrowing into the next scene — a
 *    polite announcement names the element, scene and page. Typing inside one
 *    element says nothing. Off under Settings › Accessibility.
 *  - Where Am I (Mod-Alt-P, or View › Where Am I?) says everything about
 *    the caret's place, including what the page shows only in colour.
 */
import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { announce } from '../components/Toast';
import { useAccessibilityStore } from '../stores/accessibilityStore';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { topLevelSceneHeadingPositions } from '../utils/sceneHeadingPositions';
import { matchesShortcut } from '../utils/shortcuts';
import { caretPlace, placeDetails, placeElementName, placeSummary } from '../utils/whereAmI';

/**
 * Free in the editor and the browser: Mod-Shift-L is TipTap's Align Left, and
 * the editor would act on it as well. Caught before the editor sees the key.
 */
export const WHERE_AM_I_SHORTCUT = 'Mod-Alt-p';
/** Dispatched on window by the menu item. */
export const WHERE_AM_I_EVENT = 'opendraft:where-am-i';

function templateLabel(id: string): string | undefined {
  try {
    return useFormattingTemplateStore.getState().getActiveTemplate().rules?.[id]?.label;
  } catch {
    return undefined;
  }
}

/** Cheap identity of the caret's element and scene, checked on every move. */
function placeKey(editor: Editor): string {
  const { selection, doc } = editor.state;
  const block = selection.$from.parent;
  const element = block.type.name === 'customElement' ? String(block.attrs?.customTypeId) : block.type.name;
  const scenes = topLevelSceneHeadingPositions(doc);
  let lo = 0;
  let hi = scenes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (scenes[mid] <= selection.from) lo = mid + 1; else hi = mid;
  }
  return `${element}|${lo}`;
}

export function describeCaret(editor: Editor): string {
  const place = caretPlace(editor.state);
  const store = useEditorStore.getState();
  return placeDetails(place, {
    element: placeElementName(place, templateLabel(place.element)),
    tagCategory: (id) => store.tagCategories.find((c) => c.id === id)?.name ?? null,
    pageCount: store.scriptPageCount ?? 0,
  });
}

export function useCaretAnnouncements(editor: Editor | null, active: boolean): void {
  useEffect(() => {
    if (!editor || !active) return;
    let last: string | null = null;
    let timer = 0;
    const check = () => {
      timer = 0;
      if (editor.isDestroyed || !editor.view.hasFocus()) return;
      const key = placeKey(editor);
      if (key === last) return;
      // The first place is a baseline: focusing the script is announced by the
      // screen reader itself, and must not talk over a message just announced.
      const first = last === null;
      last = key;
      if (first || !useAccessibilityStore.getState().announceNavigation) return;
      const place = caretPlace(editor.state);
      announce(placeSummary(place, placeElementName(place, templateLabel(place.element))));
    };
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(check, 250);
    };
    const whereAmI = () => {
      if (editor.isDestroyed) return;
      announce(describeCaret(editor));
    };
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, WHERE_AM_I_SHORTCUT) || !editor.view.hasFocus()) return;
      // The editor must not see the key, so Where Am I never edits the script.
      e.preventDefault();
      e.stopPropagation();
      whereAmI();
    };
    editor.on('selectionUpdate', schedule);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener(WHERE_AM_I_EVENT, whereAmI);
    return () => {
      if (timer) window.clearTimeout(timer);
      editor.off('selectionUpdate', schedule);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener(WHERE_AM_I_EVENT, whereAmI);
    };
  }, [editor, active]);
}
