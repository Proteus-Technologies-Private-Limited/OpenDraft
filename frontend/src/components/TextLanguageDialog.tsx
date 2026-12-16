/**
 * Format › Language of Text…: mark a passage, or everything a character says,
 * as another language (editor/extensions/Language.ts). Screen readers then
 * read it with the right voice, spell check leaves it to that language's
 * dictionary, and Table Read picks a voice that speaks it.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { SCRIPT_LANGUAGES } from '../utils/scriptLanguages';
import { cleanLanguageTag, cueName, LANG_ATTR, languageDir } from '../editor/extensions/Language';
import { caretPlace } from '../utils/whereAmI';
import { languageName } from '../utils/languageNames';

interface Props {
  editor: Editor;
  onClose: () => void;
}

type Scope = 'selection' | 'character';

const OTHER = '__other__';
// i18n-ignore: a BCP 47 code, the same in every language
const CODE_EXAMPLE = 'pt-BR';

const TextLanguageDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['a11y', 'common']);
  const speaker = useMemo(() => caretPlace(editor.state).speaker, [editor]);
  const current = useMemo(() => {
    const mark = editor.getAttributes('textStyle')?.[LANG_ATTR];
    if (typeof mark === 'string' && mark) return mark;
    const block = editor.state.selection.$from.parent.attrs?.lang;
    return typeof block === 'string' ? block : '';
  }, [editor]);
  const known = SCRIPT_LANGUAGES.some((l) => l.code === current);
  const [choice, setChoice] = useState(current ? (known ? current : OTHER) : 'fr');
  const [other, setOther] = useState(known ? '' : current);
  const [scope, setScope] = useState<Scope>('selection');
  const tag = choice === OTHER ? cleanLanguageTag(other) : choice;
  const otherInvalid = choice === OTHER && other.trim() !== '' && !tag;

  const apply = (value: string | null) => {
    const chain = editor.chain().focus();
    if (scope === 'character' && speaker) {
      chain.setCharacterLanguage(speaker, value).run();
    } else if (editor.state.selection.empty) {
      // With nothing selected, the whole element the caret is in: its own
      // language (the toolbar's picker) and any marked words in it, so Remove
      // really leaves it unmarked. The caret stays where it was.
      const { state } = editor;
      const $from = state.selection.$from;
      const tr = state.tr;
      const block = $from.parent;
      if ('lang' in (block.attrs ?? {})) {
        tr.setNodeMarkup($from.before(), undefined, {
          ...block.attrs, lang: value, ...('dir' in block.attrs ? { dir: value ? languageDir(value) : null } : {}),
        });
      }
      const textStyle = state.schema.marks.textStyle;
      // A line that cannot carry a language of its own gets it on its text.
      const runLang = 'lang' in (block.attrs ?? {}) ? null : value;
      if (textStyle) {
        state.doc.nodesBetween($from.start(), $from.end(), (node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find((m) => m.type === textStyle);
          if ((mark?.attrs[LANG_ATTR] ?? null) === runLang) return;
          const attrs = { ...(mark?.attrs ?? {}), [LANG_ATTR]: runLang };
          if (mark) tr.removeMark(pos, pos + node.nodeSize, mark);
          if (Object.values(attrs).some((v) => v != null)) tr.addMark(pos, pos + node.nodeSize, textStyle.create(attrs));
        });
      }
      if (tr.docChanged) editor.view.dispatch(tr);
      editor.commands.focus();
    } else {
      chain.setTextLanguage(value).run();
    }
    onClose();
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box text-language-dialog" role="dialog" aria-modal="true"
        aria-labelledby="text-language-title" aria-describedby="text-language-desc"
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="dialog-header" id="text-language-title">{t('language.title')}</div>
        <div className="dialog-body">
          <p id="text-language-desc" className="dialog-hint">{t('language.description')}</p>
          <div className="dialog-row">
            <label htmlFor="text-language-select">{t('language.label')}</label>
            <Select id="text-language-select" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {SCRIPT_LANGUAGES.filter((l) => l.code).map((l) => (
                <option key={l.code} value={l.code!}>{l.label}</option>
              ))}
              <option value={OTHER}>{t('language.other')}</option>
            </Select>
          </div>
          {choice === OTHER && (
            <div className="dialog-row">
              <label htmlFor="text-language-other">{t('language.code')}</label>
              <input id="text-language-other" value={other} onChange={(e) => setOther(e.target.value)}
                placeholder={CODE_EXAMPLE} autoComplete="off" aria-invalid={otherInvalid}
                aria-describedby={otherInvalid ? 'text-language-error' : undefined} />
            </div>
          )}
          {otherInvalid && <p id="text-language-error" className="dialog-error" role="alert">{t('language.invalidCode')}</p>}
          {tag && choice === OTHER && <p className="dialog-hint">{languageName(tag)}</p>}
          <fieldset className="dialog-fieldset">
            <legend>{t('language.applyTo')}</legend>
            <label>
              <input type="radio" name="text-language-scope" checked={scope === 'selection'} onChange={() => setScope('selection')} />
              {editor.state.selection.empty ? t('language.thisElement') : t('language.selection')}
            </label>
            <label>
              <input type="radio" name="text-language-scope" checked={scope === 'character'} disabled={!speaker}
                onChange={() => setScope('character')} />
              {speaker ? t('language.everyLine', { name: cueName(speaker) }) : t('language.everyLineNone')}
            </label>
          </fieldset>
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={() => apply(null)}>{t('language.remove')}</button>
          <button type="button" onClick={onClose}>{t('common:cancel')}</button>
          <button type="button" className="dialog-primary" disabled={!tag} onClick={() => apply(tag)}>{t('common:apply')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default TextLanguageDialog;
