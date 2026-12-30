/**
 * Hands the editor what Character Name Colors needs (View → Highlights): whether
 * it is on, the page's colour under the current theme, and the colours chosen in
 * character profiles.
 */
import { useEffect } from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorStore } from '../stores/editorStore';
import { useAccessibilityStore } from '../stores/accessibilityStore';
import { NAME_CONTRAST, chosenNameColors } from '../utils/characterNameColors';
import { characterNameColorsKey, type NameColorConfig } from '../editor/extensions/CharacterNameColors';

/** The attributes on <html> that change the page's colour (utils/appearance, colorThemes, accessibility). */
const PAGE_ATTRIBUTES = ['data-theme', 'data-dark-pages', 'data-page-tone', 'data-color-theme', 'data-contrast'];

export function useCharacterNameColors(editor: Editor | null): void {
  const visible = useEditorStore((s) => s.characterNameColorsVisible);
  const profiles = useEditorStore((s) => s.characterProfiles);
  // A theme's colours can be edited without an attribute changing.
  const colorThemes = useEditorStore((s) => s.colorThemes);
  const contrast = useAccessibilityStore((s) => s.contrast);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const send = () => {
      if (editor.isDestroyed) return;
      // Nothing to turn off: spare the editor the transaction.
      if (!visible && !characterNameColorsKey.getState(editor.state)?.config) return;
      const root = document.documentElement;
      const config: NameColorConfig | null = visible ? {
        paper: getComputedStyle(root).getPropertyValue('--page-paper').trim(),
        minContrast: root.getAttribute('data-contrast') === 'more' ? NAME_CONTRAST.more : NAME_CONTRAST.standard,
        chosen: chosenNameColors(profiles),
      } : null;
      editor.view.dispatch(editor.state.tr.setMeta(characterNameColorsKey, config).setMeta('addToHistory', false));
    };
    send();
    if (!visible) return;
    const observer = new MutationObserver(send);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: PAGE_ATTRIBUTES });
    return () => observer.disconnect();
  }, [editor, visible, profiles, colorThemes, contrast]);
}
