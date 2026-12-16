/**
 * The key to View → Highlights → Who Wrote What: each writer's colour and
 * name, most text first (editor/authorship). Shown above the page while the
 * colours are on.
 */
import type { Editor } from '@tiptap/react';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { authorColor, authorLine, authorsIn } from '../editor/authorship';
import { useSettledEditorDoc } from '../hooks/useEditorTransactions';
import { useEditorStore } from '../stores/editorStore';

const AuthorLegend: React.FC<{ editor: Editor | null }> = ({ editor }) => {
  const { t } = useTranslation('editor');
  const doc = useSettledEditorDoc(editor);
  const authors = useMemo(() => (doc ? authorsIn(doc) : []), [doc]);
  const setVisible = useEditorStore((s) => s.setAuthorsVisible);
  return (
    <div className="author-legend" role="group" aria-label={t('authors.title')}>
      <span className="author-legend-title">{t('authors.title')}</span>
      {authors.length === 0
        ? <span className="author-legend-empty">{t('authors.none')}</span>
        : authors.map(({ name }) => (
          <span key={name} className="author-legend-item">
            <span className="author-legend-swatch" style={{ background: authorColor(name) }} aria-hidden="true" />
              <span className="author-legend-line" style={{ textDecorationStyle: authorLine(name) }} aria-hidden="true">{"\u00a0".repeat(6)}</span>
            {name}
          </span>
        ))}
      <button type="button" className="author-legend-close" onClick={() => setVisible(false)} aria-label={t('authors.hide')} title={t('authors.hide')}>×</button>
    </div>
  );
};

export default AuthorLegend;
