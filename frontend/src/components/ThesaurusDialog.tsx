/**
 * Tools → Thesaurus…: the meanings of a word with their synonyms, related
 * words and opposites (utils/thesaurus). It opens on the word at the cursor or
 * the selection; Replace puts the chosen word in its place, in the same case,
 * and Insert puts it at the cursor when no word was under it.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { insertAtCursor } from './insertAtCursor';
import { showToast } from './Toast';
import { loadThesaurus, lookUp, matchCase, wordAtSelection, type Thesaurus } from '../utils/thesaurus';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

const ThesaurusDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['tools', 'common']);
  const [target] = useState(() => (editor ? wordAtSelection(editor.state) : null));
  const [thesaurus, setThesaurus] = useState<Thesaurus | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState(target?.word ?? '');
  const [history, setHistory] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadThesaurus().then(setThesaurus).catch((err) => {
      console.error('[thesaurus] could not load', err);
      setFailed(true);
    });
    input.current?.select();
  }, []);

  const result = useMemo(() => (thesaurus ? lookUp(thesaurus, query) : null), [thesaurus, query]);

  const lookUpWord = (word: string) => {
    if (word === query) return;
    setHistory((h) => [...h, query]);
    setQuery(word);
    setChosen(null);
  };
  const back = () => {
    setQuery(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setChosen(null);
  };

  const put = () => {
    if (!editor || !chosen) return;
    const current = target && editor.state.doc.textBetween(target.from, target.to, '\n') === target.word;
    if (!current) {
      if (insertAtCursor(editor, chosen)) onClose();
      return;
    }
    if (!editor.isEditable) {
      showToast(t('insertText.readOnly'), 'info');
      return;
    }
    editor.view.dispatch(editor.state.tr.insertText(matchCase(chosen, target.word), target.from, target.to));
    onClose();
    editor.commands.focus();
  };

  const word = (w: string) => (
    <button
      key={w}
      type="button"
      className={`thesaurus-word${chosen === w ? ' is-chosen' : ''}`}
      aria-pressed={chosen === w}
      onClick={() => setChosen(w)}
      onDoubleClick={() => lookUpWord(w)}
    >
      {w}
    </button>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box thesaurus-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="thesaurus-title">
        <div className="dialog-header" id="thesaurus-title">{t('thesaurus.title')}</div>
        <div className="dialog-body thesaurus-body">
          <div className="thesaurus-search">
            <button type="button" onClick={back} disabled={!history.length} aria-label={t('thesaurus.back')} title={t('thesaurus.back')}>‹</button>
            <input
              ref={input}
              type="search"
              className="dialog-input"
              value={query}
              placeholder={t('thesaurus.placeholder')}
              aria-label={t('thesaurus.word')}
              onChange={(e) => { setQuery(e.target.value); setChosen(null); }}
            />
          </div>
          {failed ? (
            <p className="thesaurus-note">{t('thesaurus.loadFailed')}</p>
          ) : !thesaurus ? (
            <p className="thesaurus-note">{t('thesaurus.loading')}</p>
          ) : !query.trim() ? (
            <p className="thesaurus-note">{t('thesaurus.empty')}</p>
          ) : !result ? (
            <p className="thesaurus-note">{t('thesaurus.none', { word: query.trim() })}</p>
          ) : (
            <div className="thesaurus-results">
              {result.word !== query.trim().toLowerCase() && (
                <p className="thesaurus-note">{t('thesaurus.baseForm', { word: result.word })}</p>
              )}
              <ol className="thesaurus-meanings">
                {result.meanings.map((m, i) => (
                  <li key={i}>
                    <span className="thesaurus-pos">{t(`thesaurus.pos.${m.pos}`)}</span>
                    <div className="thesaurus-words">{m.synonyms.map(word)}</div>
                    {m.related.length > 0 && (
                      <div className="thesaurus-words"><span className="thesaurus-label">{t('thesaurus.related')}</span>{m.related.map(word)}</div>
                    )}
                    {m.opposites.length > 0 && (
                      <div className="thesaurus-words"><span className="thesaurus-label">{t('thesaurus.opposites')}</span>{m.opposites.map(word)}</div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className="thesaurus-source">{t('thesaurus.source')}</p>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button onClick={() => chosen && lookUpWord(chosen)} disabled={!chosen}>{t('thesaurus.lookUp')}</button>
          <button className="dialog-primary" onClick={put} disabled={!chosen || !editor}>
            {target ? t('thesaurus.replace') : t('thesaurus.insert')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ThesaurusDialog;
