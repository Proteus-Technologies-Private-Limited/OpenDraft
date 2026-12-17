import React from 'react';
import { useTranslation } from 'react-i18next';
import { Editor } from '@tiptap/react';
import Select from './Select';
import { useEditorSelector } from '../hooks/useEditorTransactions';
import { SCRIPT_LANGUAGES } from '../utils/scriptLanguages';


interface LanguageSelectorProps {
  editor: Editor | null;
  activeElement: string;
}

const DIALOGUE_ELEMENTS = ['dialogue', 'parenthetical', 'character'];

const LanguageSelector: React.FC<LanguageSelectorProps> = ({ editor, activeElement }) => {
  const { t } = useTranslation(['toolbar', 'common']);
  const isDialogue = DIALOGUE_ELEMENTS.includes(activeElement);
  // Selected, so the menu re-renders when the language changes rather than on every key.
  const currentLang = useEditorSelector<string>(
    isDialogue ? editor : null,
    (ed) => ed.getAttributes(activeElement)?.lang || '',
    '',
    'the dialogue language',
  );
  // Only show for dialogue-related elements
  if (!isDialogue) return null;
  if (!editor) return null;


  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedCode = e.target.value || null;
    const langOption = SCRIPT_LANGUAGES.find(l => (l.code || '') === (selectedCode || ''));
    const dir = langOption?.dir || 'ltr';

    editor
      .chain()
      .focus()
      .updateAttributes(activeElement, {
        lang: selectedCode,
        dir: selectedCode ? dir : null,
      })
      .run();
  };

  return (
    <Select
      className="language-selector"
      value={currentLang || ''}
      onChange={handleChange}
      title={t('languageSelector.title')}
    >
      {SCRIPT_LANGUAGES.map(lang => (
        <option key={lang.code || 'default'} value={lang.code || ''}>
          {lang.code === null ? t('common:default') : lang.label}
        </option>
      ))}
    </Select>
  );
};

export default LanguageSelector;
