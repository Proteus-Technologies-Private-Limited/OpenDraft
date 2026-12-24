/**
 * Format → Remove Formatting…: choose which styles come off the selection, or
 * off the whole element the cursor is in when nothing is selected
 * (editor/removeFormatting). Styles the text does not have are greyed out.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import {
  formattingPresent, isSuggestibleKind, removeFormattingTransaction, type FormattingKind,
} from '../editor/removeFormatting';

interface Props {
  editor: Editor;
  onClose: () => void;
}

/** The kinds a writer can pick, in the order shown. */
const CHOICES = [
  ['highlight', 'toolbar:layout.labels.highlight'],
  ['color', 'toolbar:toolbar.textColor'],
  ['fontFamily', 'toolbar:layout.labels.font'],
  ['fontSize', 'toolbar:toolbar.fontSize'],
  ['bold', 'menu:format.bold'],
  ['italic', 'menu:format.italic'],
  ['underline', 'menu:format.underline'],
  ['strike', 'menu:format.strikethrough'],
  ['subscript', 'menu:format.subscript'],
  ['superscript', 'menu:format.superscript'],
] as const satisfies ReadonlyArray<readonly [FormattingKind, string]>;

const RemoveFormattingDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['menu', 'toolbar', 'a11y', 'common']);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  // A collaborator may change the text while this is open.
  useEditorDoc(editor);
  const available = [...formattingPresent(editor.state)].filter((kind) => !suggesting || isSuggestibleKind(kind));
  // With one style there is nothing to choose between, so it starts ticked.
  const [chosen, setChosen] = useState<ReadonlySet<FormattingKind>>(
    () => new Set(available.length === 1 ? available : []),
  );
  const removing = available.filter((kind) => chosen.has(kind));
  const all = available.length > 0 && removing.length === available.length;

  const toggle = (kind: FormattingKind, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(kind); else next.delete(kind);
    setChosen(next);
  };

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (removing.length === 0) return;
    try {
      // The script may have become read-only since the dialog opened.
      if (editor.isDestroyed || !editor.isEditable) return;
      const tr = removeFormattingTransaction(editor.state, { suggesting, kinds: new Set(removing) });
      if (tr) editor.view.dispatch(tr);
      else showToast(t('menu:toasts.noFormattingToRemove'), 'info');
    } catch (err) {
      console.error('[remove formatting] failed', err);
      showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      onClose();
      if (!editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false });
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <form className="dialog-box remove-formatting-dialog" role="dialog" aria-modal="true"
        aria-labelledby="remove-formatting-title" onSubmit={apply}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="remove-formatting-title">{t('menu:format.removeFormatting')}</div>
        <div className="dialog-body">
          {suggesting && <p className="dialog-hint">{t('menu:toasts.removeFormattingSuggesting')}</p>}
          <fieldset className="dialog-fieldset">
            <legend>{editor.state.selection.empty ? t('a11y:language.thisElement') : t('a11y:language.selection')}</legend>
            <label className="remove-formatting-all">
              {/* Focus starts here, so Enter removes what is ticked. */}
              <input type="checkbox" autoFocus checked={all} disabled={available.length === 0}
                ref={(box) => { if (box) box.indeterminate = !all && removing.length > 0; }}
                onChange={(e) => setChosen(new Set(e.target.checked ? available : []))} />
              {t('menu:format.allFormatting')}
            </label>
            <div className="remove-formatting-kinds">
              {CHOICES.map(([kind, label]) => {
                const can = available.includes(kind);
                return (
                  <label key={kind} className={can ? undefined : 'is-disabled'}>
                    <input type="checkbox" checked={can && chosen.has(kind)} disabled={!can}
                      onChange={(e) => toggle(kind, e.target.checked)} />
                    {t(label)}
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>{t('common:cancel')}</button>
          <button type="submit" className="dialog-primary" disabled={removing.length === 0}>{t('common:remove')}</button>
        </div>
      </form>
    </ModalOverlay>
  );
};

export default RemoveFormattingDialog;
