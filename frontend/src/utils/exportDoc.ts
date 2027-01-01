import type { Editor } from '@tiptap/react';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { titlePageWordCountJSON } from '../editor/extensions/TitlePage';
import { useEditorStore } from '../stores/editorStore';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { withPrintedTargets } from './branches';
import { activeTargetStyle } from './branchTargetStyle';
import type { TextExportOptions } from './textExport';

/**
 * The script as it goes out of the app — files, print, sides, plugins: as it
 * stands before any pending suggestion, so nothing nobody has accepted reaches
 * paper (editor/suggestions).
 */
// The title page's word count is brought up to date first: in a shared session it is not rewritten as people type.
export const scriptJSON = (editor: Editor) => withoutSuggestionsJSON(titlePageWordCountJSON(editor.state));
// Where each choice leads is written out: only an .odraft can carry the link.
export const exportJSON = (editor: Editor) => withPrintedTargets(scriptJSON(editor), activeTargetStyle());

/** How File → Export writes the open script as plain text or HTML (utils/textExport). */
export function openTextExportOptions(): TextExportOptions {
  const s = useEditorStore.getState();
  return {
    template: useFormattingTemplateStore.getState().getActiveTemplate(),
    leftMargin: s.pageLayout.leftMargin,
    pageBreaksBefore: s.pageLayout.pageBreaksBefore,
    sceneNumbersVisible: s.sceneNumbersVisible,
    sceneHeadingSpaceBefore: s.sceneHeadingSpaceBefore,
  };
}
