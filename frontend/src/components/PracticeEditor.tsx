/**
 * A small script page of its own, for Rewrite Practice: the script's elements,
 * with Enter and Tab moving between them as the format says, and nothing that
 * reaches the open script.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import Text from '@tiptap/extension-text';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import History from '@tiptap/extension-history';
import Select from './Select';
import { isBlankBlock } from '../editor/blankLine';
import {
  Action, CastList, Character, CustomElement, Dialogue, EndOfAct, General, Lyrics, NewAct, Parenthetical, SceneHeading, Shot, ShowEpisode,
  Transition,
} from '../editor/extensions';
import { AutoParentheses } from '../editor/extensions/AutoParentheses';
import { HardBreakLeafText, ScreenplayHardBreak } from '../editor/extensions/ScreenplayHardBreak';
import { SmartPunctuation } from '../editor/extensions/SmartPunctuation';
import { DEFAULT_NEXT_TYPE } from '../editor/nextElement';
import { splitInto, tabToElement } from '../editor/tabToElement';
import { useEditorTransactions } from '../hooks/useEditorTransactions';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import type { ElementType } from '../stores/editorStore';
import { pickerElementTypes } from '../utils/elementPickerOrder';
import { PRACTICE_ELEMENTS } from '../utils/rewritePractice';
import { templateElementLabel } from '../utils/templateLabels';

const format = () => useFormattingTemplateStore.getState().getActiveTemplate();

/** An element as a node and its attributes: a format's own elements share one node. */
function asNode(id: string): [string, Record<string, unknown>] {
  if (PRACTICE_ELEMENTS.has(id) && id !== 'customElement') return [id, {}];
  return ['customElement', { customTypeId: id, customLabel: format().rules[id]?.label ?? id }];
}

/** The element the cursor is in, by its id in the format. */
function currentElement(editor: Editor): string {
  const { parent } = editor.state.selection.$from;
  return parent.type.name === 'customElement' ? String(parent.attrs.customTypeId) : parent.type.name;
}

const ElementKeys = Extension.create({
  name: 'practiceElementKeys',
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection;
        // Everything selected: the cursor is in the page itself, not in a line of it.
        if (!$from.parent.isTextblock) return false;
        const current = currentElement(editor);
        const { state, view } = editor;
        // A blank line that isn't description becomes it; one that is gets another below.
        if (isBlankBlock($from.parent)) return current === 'action' ? splitInto(state, view.dispatch, 'action', {}) : editor.commands.setNode('action');
        // Before the first letter: a blank line above.
        if (state.selection.empty && $from.parentOffset === 0) {
          view.dispatch(state.tr.insert($from.before(), state.schema.nodes.action.create()).scrollIntoView());
          return true;
        }
        const next = format().rules[current]?.nextOnEnter || DEFAULT_NEXT_TYPE[current] || current;
        return splitInto(state, view.dispatch, ...asNode(next));
      },
      Tab: ({ editor }) => {
        const next = format().rules[currentElement(editor)]?.nextOnTab;
        return next ? tabToElement(editor, ...asNode(next)) : false;
      },
      // Leaves the page, so Tab can reach the buttons; pressed again, Escape closes the window.
      Escape: ({ editor }) => {
        editor.view.dom.closest<HTMLElement>('[role="dialog"]')?.focus();
        return true;
      },
    };
  },
});

const EXTENSIONS = [
  Document, Text, ScreenplayHardBreak, HardBreakLeafText, Bold, Italic, Underline, History,
  SceneHeading, Action, Character, Dialogue, Parenthetical, Transition, General, Shot, NewAct, EndOfAct, Lyrics, ShowEpisode, CastList,
  CustomElement, AutoParentheses, SmartPunctuation, ElementKeys,
];

const ElementSelect: React.FC<{ editor: Editor }> = ({ editor }) => {
  const { t } = useTranslation('tools');
  useEditorTransactions(editor);
  const template = useFormattingTemplateStore((s) => s.getActiveTemplate());
  const current = currentElement(editor);
  const types = pickerElementTypes(template, 'action' as ElementType).filter((id) => template.rules[id]?.isBuiltIn === false || PRACTICE_ELEMENTS.has(id));
  if (!types.includes(current as ElementType)) types.unshift(current as ElementType);
  return (
    <Select aria-label={t('practice.element')} value={current}
      onChange={(e) => { editor.chain().focus().setNode(...asNode(e.target.value)).run(); }}>
      {types.map((id) => <option key={id} value={id}>{templateElementLabel(template, id)}</option>)}
    </Select>
  );
};

/** `content` is read once, when the page opens; without `onChange` the page is only to read. */
const PracticeEditor: React.FC<{ content: JSONContent[]; label: string; onChange?: (blocks: JSONContent[]) => void }> = ({
  content, label, onChange,
}) => {
  const editable = !!onChange;
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: { type: 'doc', content },
    editable,
    autofocus: editable ? 'end' : false,
    editorProps: {
      attributes: { 'aria-label': label, role: editable ? 'textbox' : 'document', 'aria-multiline': 'true', spellcheck: 'true', tabindex: '0' },
    },
    onUpdate: ({ editor: page }) => onChange?.(page.getJSON().content ?? []),
  });
  return (
    <div className="practice-page">
      {editable && editor && <div className="practice-element"><ElementSelect editor={editor} /></div>}
      <EditorContent editor={editor} className="practice-paper" />
    </div>
  );
};

export default PracticeEditor;
